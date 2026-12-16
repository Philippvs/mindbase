import { DomainError } from '../../shared/errors'
import { newId } from '../../shared/hash'
import { definedFields, parseInput } from '../../shared/validation'
import { contentHash, knowledgeDedupeKey, sourceDedupeKey } from '../identity'
import type { MindbaseRepository } from '../repository'
import { saveDiscussionSchema } from '../schemas'
import { indexEntryFor } from '../search/indexEntry'
import { requireOriginalSources } from '../sources/requireSources'
import { requireTopics } from '../topics/requireTopics'
import type { ClaimKind, Provenance, RecordStatus, StoredKnowledge, StoredSource } from '../types'

export interface SaveDiscussionResult {
  source: { id: string; title: string; status: 'created' | 'reused' }
  knowledge: Array<{ id: string; title: string; status: RecordStatus }>
}

/**
 * Saves one discussion source and its curated findings in one transaction.
 * An identical source or finding is reused. A finding with the same type and
 * title but different content is left unchanged and reported as a conflict.
 */
export async function saveDiscussion(
  repo: MindbaseRepository,
  now: () => Date,
  input: unknown,
): Promise<SaveDiscussionResult> {
  const parsed = parseInput(saveDiscussionSchema, input)
  const seen = new Set<string>()
  for (const item of parsed.knowledge) {
    const key = knowledgeDedupeKey(item.type, item.title)
    if (seen.has(key)) {
      throw new DomainError('validation', `The request repeats "${item.title}".`)
    }
    seen.add(key)
  }

  const topicIds = [...new Set(parsed.knowledge.flatMap((item) => item.topicIds ?? []))]
  const originalSourceIds = parsed.source.originalSourceIds ?? []

  return repo.transact(async (tx) => {
    const topics = await requireTopics(tx, topicIds)
    const sourceKey = sourceDedupeKey(parsed.source)
    const existingSource = await tx.findSourceByDedupeKey(sourceKey)
    await requireOriginalSources(tx, originalSourceIds, existingSource?.id)
    const topicsById = new Map(topics.map((topic) => [topic.id, topic]))
    const existingKnowledge = []
    for (const item of parsed.knowledge) {
      existingKnowledge.push(
        await tx.findKnowledgeByDedupeKey(knowledgeDedupeKey(item.type, item.title)),
      )
    }

    const timestamp = now().toISOString()
    const source = resolveSource(existingSource, parsed.source, sourceKey, timestamp)
    if (source !== existingSource) tx.stageSource(source)

    const knowledge: SaveDiscussionResult['knowledge'] = []
    for (let index = 0; index < parsed.knowledge.length; index += 1) {
      const item = parsed.knowledge[index]
      if (!item) continue
      const existing = existingKnowledge[index]
      if (existing) {
        knowledge.push({
          id: existing.id,
          title: existing.title,
          status: existing.contentHash === contentHash(item.content) ? 'reused' : 'conflict',
        })
        continue
      }

      const dedupeKey = knowledgeDedupeKey(item.type, item.title)
      const created = newKnowledge(item, source.id, dedupeKey, timestamp)
      const itemTopics = (item.topicIds ?? []).flatMap((id) => {
        const topic = topicsById.get(id)
        return topic ? [topic] : []
      })
      tx.stageKnowledge(created)
      tx.stageIndex(indexEntryFor(created, itemTopics))
      knowledge.push({ id: created.id, title: created.title, status: 'created' })
    }

    return {
      source: {
        id: source.id,
        title: source.title,
        status: existingSource ? 'reused' : 'created',
      },
      knowledge,
    }
  })
}

function resolveSource(
  existing: StoredSource | null,
  input: { title: string; description?: string; originalSourceIds?: string[] },
  dedupeKey: string,
  timestamp: string,
): StoredSource {
  if (!existing) return newSource(input, dedupeKey, timestamp)
  if (!input.originalSourceIds) return existing
  if (sameIds(existing.originalSourceIds ?? [], input.originalSourceIds)) return existing
  return {
    ...existing,
    originalSourceIds: input.originalSourceIds,
    updatedAt: timestamp,
  }
}

function newSource(
  input: { title: string; description?: string; originalSourceIds?: string[] },
  dedupeKey: string,
  timestamp: string,
): StoredSource {
  const source: StoredSource = {
    id: newId(),
    type: 'discussion',
    title: input.title,
    dedupeKey,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  if (input.description !== undefined) source.description = input.description
  if (input.originalSourceIds !== undefined) source.originalSourceIds = input.originalSourceIds
  return source
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index])
}

function newKnowledge(
  item: {
    type: StoredKnowledge['type']
    title: string
    content: string
    summary: string
    topicIds?: string[]
    provenance?: {
      origin?: string
      sourceReference?: string
      page?: string
      chapter?: string
      location?: string
      claimKind?: ClaimKind
    }
  },
  sourceId: string,
  dedupeKey: string,
  timestamp: string,
): StoredKnowledge {
  const provenance: Provenance = definedFields({
    origin: item.provenance?.origin ?? 'discussion',
    sourceReference: item.provenance?.sourceReference ?? sourceId,
    page: item.provenance?.page,
    chapter: item.provenance?.chapter,
    location: item.provenance?.location,
    claimKind: item.provenance?.claimKind,
  })

  return {
    id: newId(),
    type: item.type,
    title: item.title,
    content: item.content,
    summary: item.summary,
    sourceIds: [sourceId],
    topicIds: item.topicIds ?? [],
    provenance,
    dedupeKey,
    contentHash: contentHash(item.content),
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}
