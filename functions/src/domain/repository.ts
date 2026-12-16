import type { AnalysisQueueItem, AnalysisRun, AnalysisSettings } from './analysis/types'
import type {
  SearchIndexEntry,
  StoredKnowledge,
  StoredRelationship,
  StoredSource,
  StoredTopic,
} from './types'

export interface IndexScan {
  token: string
  after?: { updatedAt: string; id: string }
  limit: number
}

export interface TopicIndexScan {
  topicId: string
  after?: { updatedAt: string; id: string }
  limit: number
}

export interface IndexScanPage {
  entries: SearchIndexEntry[]
  exhausted: boolean
}

/**
 * Reads happen before staged writes. A Firestore transaction rejects the
 * other order, and the in-memory repository does the same.
 */
export interface MindbaseTransaction {
  getKnowledge(id: string): Promise<StoredKnowledge | null>
  findKnowledgeByDedupeKey(dedupeKey: string): Promise<StoredKnowledge | null>
  getSource(id: string): Promise<StoredSource | null>
  getSources(ids: readonly string[]): Promise<StoredSource[]>
  findSourceByDedupeKey(dedupeKey: string): Promise<StoredSource | null>
  findTopicByDedupeKey(dedupeKey: string): Promise<StoredTopic | null>
  findTopicsByAliasKey(aliasKey: string): Promise<StoredTopic[]>
  getTopics(ids: readonly string[]): Promise<StoredTopic[]>
  getRelationship(id: string): Promise<StoredRelationship | null>
  stageSource(source: StoredSource): void
  stageKnowledge(knowledge: StoredKnowledge): void
  stageTopic(topic: StoredTopic): void
  stageRelationship(relationship: StoredRelationship): void
  stageIndex(entry: SearchIndexEntry): void
}

export interface MindbaseRepository {
  transact<T>(fn: (tx: MindbaseTransaction) => Promise<T>): Promise<T>
  getKnowledge(id: string): Promise<StoredKnowledge | null>
  getKnowledgeMany(ids: readonly string[]): Promise<StoredKnowledge[]>
  getSources(ids: readonly string[]): Promise<StoredSource[]>
  getTopics(ids: readonly string[]): Promise<StoredTopic[]>
  listRelationshipsTouching(knowledgeIds: readonly string[]): Promise<StoredRelationship[]>
  listKnowledge(): Promise<StoredKnowledge[]>
  listSources(): Promise<StoredSource[]>
  listTopics(): Promise<StoredTopic[]>
  listRelationships(): Promise<StoredRelationship[]>
  scanIndex(scan: IndexScan): Promise<IndexScanPage>
  scanIndexByTopic(scan: TopicIndexScan): Promise<IndexScanPage>
  getAnalysisRun(id: string): Promise<AnalysisRun | null>
  listAnalysisRuns(limit: number): Promise<AnalysisRun[]>
  saveAnalysisRun(run: AnalysisRun): Promise<void>
  getAnalysisSettings(): Promise<AnalysisSettings>
  saveAnalysisSettings(settings: AnalysisSettings): Promise<void>
  enqueueAnalysis(items: readonly AnalysisQueueItem[]): Promise<void>
  listAnalysisQueue(limit: number): Promise<AnalysisQueueItem[]>
  removeAnalysisQueue(knowledgeIds: readonly string[]): Promise<void>
  retryAnalysisQueue(knowledgeIds: readonly string[]): Promise<void>
}
