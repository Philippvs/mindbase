import { DomainError } from '../../shared/errors'
import { LIMITS } from '../limits'
import type { AnalysisService } from './analysis.service'
import type { AnalysisQueueItem } from './types'

export interface ClaimedAnalysis extends AnalysisQueueItem {
  uid: string
}

export interface AnalysisQueueDirectory {
  claim(limit: number): Promise<ClaimedAnalysis[]>
  complete(uid: string, knowledgeIds: readonly string[]): Promise<void>
  retry(uid: string, knowledgeIds: readonly string[]): Promise<void>
}

export interface QueueProcessResult {
  completed: number
  retried: number
  dropped: number
}

/**
 * One pass over the oldest queued entries. Each enabled user is limited to
 * `batchSize` entries. The pass prepares context with candidate search.
 * It does not judge meaning and it does not store a relationship or a synthesis.
 * Disabled users lose queued work so a turned-off schedule does not keep running.
 */
export async function processAnalysisQueue(input: {
  directory: AnalysisQueueDirectory
  servicesFor: (uid: string) => { analysis: AnalysisService }
  claimLimit?: number
}): Promise<QueueProcessResult> {
  const claimed = await input.directory.claim(input.claimLimit ?? LIMITS.analysisQueueClaim)
  const byUser = new Map<string, ClaimedAnalysis[]>()
  for (const item of claimed) {
    const list = byUser.get(item.uid) ?? []
    list.push(item)
    byUser.set(item.uid, list)
  }

  const result: QueueProcessResult = { completed: 0, retried: 0, dropped: 0 }
  for (const [uid, items] of byUser) {
    await processUser(input.directory, input.servicesFor(uid).analysis, uid, items, result)
  }
  return result
}

async function processUser(
  directory: AnalysisQueueDirectory,
  analysis: AnalysisService,
  uid: string,
  items: readonly ClaimedAnalysis[],
  result: QueueProcessResult,
): Promise<void> {
  const settings = await analysis.getSettings()
  if (!settings.enabled) {
    await directory.complete(
      uid,
      items.map((item) => item.knowledgeId),
    )
    result.dropped += items.length
    return
  }

  const batch = items.slice(0, settings.batchSize)
  const topicIds = [...new Set(batch.flatMap((item) => item.topicIds))].slice(0, 3)
  try {
    const run = await analysis.start({
      knowledgeIds: batch.map((item) => item.knowledgeId),
      topicIds: topicIds.length > 0 ? topicIds : undefined,
    })
    if (run.status === 'failed') {
      await settleFailure(directory, uid, batch, result)
      return
    }
    await directory.complete(
      uid,
      batch.map((item) => item.knowledgeId),
    )
    result.completed += batch.length
  } catch (error) {
    const permanent =
      error instanceof DomainError && (error.code === 'not_found' || error.code === 'validation')
    if (permanent) {
      await directory.complete(
        uid,
        batch.map((item) => item.knowledgeId),
      )
      result.dropped += batch.length
      return
    }
    await settleFailure(directory, uid, batch, result)
  }
}

async function settleFailure(
  directory: AnalysisQueueDirectory,
  uid: string,
  batch: readonly ClaimedAnalysis[],
  result: QueueProcessResult,
): Promise<void> {
  const drop = batch.filter((item) => item.attempts + 1 >= LIMITS.analysisAttempts)
  const retry = batch.filter((item) => item.attempts + 1 < LIMITS.analysisAttempts)
  if (drop.length > 0) {
    await directory.complete(
      uid,
      drop.map((item) => item.knowledgeId),
    )
    result.dropped += drop.length
  }
  if (retry.length > 0) {
    await directory.retry(
      uid,
      retry.map((item) => item.knowledgeId),
    )
    result.retried += retry.length
  }
}
