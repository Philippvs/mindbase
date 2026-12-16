import { DomainError } from '../../shared/errors'
import type { MindbaseTransaction } from '../repository'
import type { StoredTopic } from '../types'

export async function requireTopics(
  tx: MindbaseTransaction,
  ids: readonly string[],
): Promise<StoredTopic[]> {
  if (ids.length === 0) return []
  const found = await tx.getTopics(ids)
  if (found.length !== ids.length) {
    const foundIds = new Set(found.map((topic) => topic.id))
    const missing = ids.filter((id) => !foundIds.has(id))
    throw new DomainError('validation', `Unknown topic: ${missing.join(', ')}.`)
  }
  const byId = new Map(found.map((topic) => [topic.id, topic]))
  return ids.flatMap((id) => {
    const topic = byId.get(id)
    return topic ? [topic] : []
  })
}
