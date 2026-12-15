import { newId } from '../../shared/hash'
import { definedFields, parseInput } from '../../shared/validation'
import type { MindbaseRepository } from '../repository'
import { sourceInputSchema } from '../schemas'
import type { RecordStatus, Source, StoredSource } from '../types'
import { sourceDedupeKey } from '../identity'

export class SourceService {
  constructor(
    private readonly repo: MindbaseRepository,
    private readonly now: () => Date,
  ) {}

  async create(input: unknown): Promise<{ source: Source; status: RecordStatus }> {
    const parsed = parseInput(sourceInputSchema, input)
    return this.repo.transact(async (tx) => {
      const dedupeKey = sourceDedupeKey(parsed)
      const existing = await tx.findSourceByDedupeKey(dedupeKey)
      if (existing) return { source: toSource(existing), status: 'reused' }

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
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  })
}
