import { DomainError } from '../../shared/errors'
import { definedFields, parseInput } from '../../shared/validation'
import { LIMITS } from '../limits'
import { contentHash, knowledgeDedupeKey } from '../identity'
import type { MindbaseRepository } from '../repository'
import { knowledgeIdSchema, updateKnowledgeSchema } from '../schemas'
import { indexEntryFor } from '../search/indexEntry'
import { requireSources } from '../sources/requireSources'
import { requireTopics } from '../topics/requireTopics'
import { toSource } from '../sources/source.service'
import { toTopic } from '../topics/topic.service'
import type { Knowledge, Relationship, Source, StoredKnowledge, Topic } from '../types'

export interface KnowledgeDetail {
  knowledge: Knowledge
  sources: Source[]
  topics: Topic[]
  relationships: Relationship[]
}

export class KnowledgeService {
  constructor(
    private readonly repo: MindbaseRepository,
    private readonly now: () => Date,
  ) {}

  async get(input: unknown): Promise<KnowledgeDetail> {
    const parsed = parseInput(knowledgeIdSchema, input)
    const knowledge = await this.repo.getKnowledge(parsed.knowledgeId)
    if (!knowledge) throw new DomainError('not_found', 'Knowledge was not found.')

    const [linked, topics, relationships] = await Promise.all([
      this.repo.getSources(knowledge.sourceIds),
      this.repo.getTopics(knowledge.topicIds),
      this.repo.listRelationshipsTouching([knowledge.id]),
    ])
    const linkedIds = new Set(knowledge.sourceIds)
    const extraIds = [
      ...new Set(linked.flatMap((source) => source.originalSourceIds ?? [])),
    ].filter((id) => !linkedIds.has(id))
    const extras =
      extraIds.length > 0 ? await this.repo.getSources(extraIds.slice(0, LIMITS.maxSourceIds)) : []

    return {
      knowledge: toKnowledge(knowledge),
      sources: [...linked, ...extras].map(toSource),
      topics: topics.map(toTopic),
      relationships: relationships.slice(0, LIMITS.maxRelationshipsReturned),
    }
  }

  async update(input: unknown): Promise<Knowledge> {
    const parsed = parseInput(updateKnowledgeSchema, input)
    return this.repo.transact(async (tx) => {
      const current = await tx.getKnowledge(parsed.knowledgeId)
      if (!current) throw new DomainError('not_found', 'Knowledge was not found.')

      const topicIds = parsed.topicIds ?? current.topicIds
      const sourceIds = parsed.sourceIds ?? current.sourceIds
      const topics = parsed.topicIds
        ? await requireTopics(tx, topicIds)
        : await tx.getTopics(topicIds)
      if (parsed.sourceIds) await requireSources(tx, sourceIds)
      const provenance = parsed.provenance
        ? definedFields({ ...current.provenance, ...definedFields(parsed.provenance) })
        : current.provenance

      const next: StoredKnowledge = {
        ...current,
        title: parsed.title ?? current.title,
        content: parsed.content ?? current.content,
        summary: parsed.summary ?? current.summary,
        topicIds,
        sourceIds,
        provenance,
        updatedAt: this.now().toISOString(),
        dedupeKey: current.dedupeKey,
        contentHash: current.contentHash,
      }
      next.dedupeKey = knowledgeDedupeKey(next.type, next.title)
      next.contentHash = contentHash(next.content)

      if (next.dedupeKey !== current.dedupeKey) {
        const other = await tx.findKnowledgeByDedupeKey(next.dedupeKey)
        if (other && other.id !== current.id) {
          throw new DomainError('conflict', 'Another entry already uses this title.')
        }
      }

      tx.stageKnowledge(next)
      tx.stageIndex(indexEntryFor(next, topics))
      return toKnowledge(next)
    })
  }
}

export function toKnowledge(knowledge: StoredKnowledge): Knowledge {
  return definedFields({
    id: knowledge.id,
    type: knowledge.type,
    title: knowledge.title,
    content: knowledge.content,
    summary: knowledge.summary,
    sourceIds: knowledge.sourceIds,
    topicIds: knowledge.topicIds,
    provenance: definedFields(knowledge.provenance),
    createdAt: knowledge.createdAt,
    updatedAt: knowledge.updatedAt,
  })
}
