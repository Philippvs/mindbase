import { DomainError } from '../../shared/errors'
import { definedFields, parseInput } from '../../shared/validation'
import { LIMITS } from '../limits'
import { contentHash, knowledgeDedupeKey } from '../identity'
import type { MindbaseRepository } from '../repository'
import { knowledgeIdSchema, updateKnowledgeSchema } from '../schemas'
import { indexEntryFor } from '../search/indexEntry'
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

    const [sources, topics, relationships] = await Promise.all([
      this.repo.getSources(knowledge.sourceIds),
      this.repo.getTopics(knowledge.topicIds),
      this.repo.listRelationshipsTouching([knowledge.id]),
    ])

    return {
      knowledge: toKnowledge(knowledge),
      sources: sources.map(toSource),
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
      if (parsed.topicIds) await requireTopics(tx, topicIds)

      const next: StoredKnowledge = {
        ...current,
        title: parsed.title ?? current.title,
        content: parsed.content ?? current.content,
        summary: parsed.summary ?? current.summary,
        topicIds,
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
      tx.stageIndex(indexEntryFor(next))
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
