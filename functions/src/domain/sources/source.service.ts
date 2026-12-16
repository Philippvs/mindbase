import { DomainError } from '../../shared/errors'
import { newId } from '../../shared/hash'
import { definedFields, parseInput } from '../../shared/validation'
import { sourceDedupeKey } from '../identity'
import type { MindbaseRepository } from '../repository'
import { setOriginalSourcesSchema, sourceInputSchema } from '../schemas'
import type { RecordStatus, Source, StoredSource } from '../types'
import { canLinkOriginalSources, requireOriginalSources } from './requireSources'

export class SourceService {
  constructor(
    private readonly repo: MindbaseRepository,
    private readonly now: () => Date,
  ) {}

  async create(input: unknown): Promise<{ source: Source; status: RecordStatus }> {
    const parsed = parseInput(sourceInputSchema, input)
    if (parsed.originalSourceIds && !canLinkOriginalSources(parsed.type)) {
      throw new DomainError('validation', 'Only a discussion or a note can link original sources.')
    }

    return this.repo.transact(async (tx) => {
      const dedupeKey = sourceDedupeKey(parsed)
      const existing = await tx.findSourceByDedupeKey(dedupeKey)
      await requireOriginalSources(tx, parsed.originalSourceIds ?? [], existing?.id)

      if (existing) {
        if (!parsed.originalSourceIds) return { source: toSource(existing), status: 'reused' }
        if (sameIds(existing.originalSourceIds ?? [], parsed.originalSourceIds)) {
          return { source: toSource(existing), status: 'reused' }
        }
        const next: StoredSource = {
          ...existing,
          originalSourceIds: parsed.originalSourceIds,
          updatedAt: this.now().toISOString(),
        }
        tx.stageSource(next)
        return { source: toSource(next), status: 'reused' }
      }

      const timestamp = this.now().toISOString()
      const source: StoredSource = {
        ...definedFields(parsed),
        id: newId(),
        dedupeKey,
        createdAt: timestamp,
        updatedAt: timestamp,
      }
      tx.stageSource(source)
      return { source: toSource(source), status: 'created' }
    })
  }

  /** Replace the original-source links on one discussion or note. */
  async setOriginalSources(input: unknown): Promise<Source> {
    const parsed = parseInput(setOriginalSourcesSchema, input)
    return this.repo.transact(async (tx) => {
      const current = await tx.getSource(parsed.sourceId)
      if (!current) throw new DomainError('not_found', 'Source was not found.')
      if (!canLinkOriginalSources(current.type)) {
        throw new DomainError(
          'validation',
          'Only a discussion or a note can link original sources.',
        )
      }
      await requireOriginalSources(tx, parsed.originalSourceIds, current.id)
      if (sameIds(current.originalSourceIds ?? [], parsed.originalSourceIds))
        return toSource(current)

      const next: StoredSource = {
        ...current,
        originalSourceIds: parsed.originalSourceIds,
        updatedAt: this.now().toISOString(),
      }
      tx.stageSource(next)
      return toSource(next)
    })
  }
}

export function toSource(source: StoredSource): Source {
  return definedFields({
    id: source.id,
    type: source.type,
    title: source.title,
    authors: source.authors,
    url: source.url,
    publisher: source.publisher,
    publishedAt: source.publishedAt,
    accessedAt: source.accessedAt,
    description: source.description,
    metadata: source.metadata,
    originalSourceIds: source.originalSourceIds,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  })
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index])
}
