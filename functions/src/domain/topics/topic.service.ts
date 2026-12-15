import { newId } from '../../shared/hash'
import { definedFields, parseInput } from '../../shared/validation'
import { topicDedupeKey } from '../identity'
import type { MindbaseRepository } from '../repository'
import { topicInputSchema } from '../schemas'
import type { RecordStatus, StoredTopic, Topic } from '../types'

export class TopicService {
  constructor(
    private readonly repo: MindbaseRepository,
    private readonly now: () => Date,
  ) {}

  async create(input: unknown): Promise<{ topic: Topic; status: RecordStatus }> {
    const parsed = parseInput(topicInputSchema, input)
    return this.repo.transact(async (tx) => {
      const dedupeKey = topicDedupeKey(parsed.name)
      const existing = await tx.findTopicByDedupeKey(dedupeKey)
      if (existing) return { topic: toTopic(existing), status: 'reused' }

      const timestamp = this.now().toISOString()
      const topic: StoredTopic = {
        ...definedFields(parsed),
        id: newId(),
        dedupeKey,
        createdAt: timestamp,
        updatedAt: timestamp,
      }
      tx.stageTopic(topic)
      return { topic: toTopic(topic), status: 'created' }
    })
  }
}

export function toTopic(topic: StoredTopic): Topic {
  return definedFields({
    id: topic.id,
    name: topic.name,
    description: topic.description,
    createdAt: topic.createdAt,
    updatedAt: topic.updatedAt,
  })
}
