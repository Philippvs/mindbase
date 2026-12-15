import { DomainError } from '../../shared/errors'
import type { MindbaseTransaction } from '../repository'

export async function requireTopics(
  tx: MindbaseTransaction,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return
  const found = await tx.getTopics(ids)
  if (found.length === ids.length) return
  const foundIds = new Set(found.map((topic) => topic.id))
  const missing = ids.filter((id) => !foundIds.has(id))
  throw new DomainError('validation', `Unknown topic: ${missing.join(', ')}.`)
}
