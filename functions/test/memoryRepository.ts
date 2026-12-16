import type {
  AnalysisQueueItem,
  AnalysisRun,
  AnalysisSettings,
} from '../lib/domain/analysis/types.js'
import { LIMITS } from '../lib/domain/limits.js'
import type {
  IndexScan,
  IndexScanPage,
  MindbaseRepository,
  MindbaseTransaction,
  TopicIndexScan,
} from '../lib/domain/repository.js'
import type {
  SearchIndexEntry,
  StoredKnowledge,
  StoredRelationship,
  StoredSource,
  StoredTopic,
} from '../lib/domain/types.js'

export class MemoryMindbaseRepository implements MindbaseRepository {
  private readonly knowledge = new Map<string, StoredKnowledge>()
  private readonly sources = new Map<string, StoredSource>()
  private readonly topics = new Map<string, StoredTopic>()
  private readonly relationships = new Map<string, StoredRelationship>()
  private readonly index = new Map<string, SearchIndexEntry>()
  private readonly analysisRuns = new Map<string, AnalysisRun>()
  private readonly analysisQueue = new Map<string, AnalysisQueueItem>()
  private analysisSettings: AnalysisSettings = {
    enabled: false,
    batchSize: LIMITS.analysisBatchDefault,
    updatedAt: '1970-01-01T00:00:00.000Z',
  }

  knowledgeCount(): number {
    return this.knowledge.size
  }

  sourceCount(): number {
    return this.sources.size
  }

  seed(data: {
    knowledge?: StoredKnowledge[]
    sources?: StoredSource[]
    topics?: StoredTopic[]
    relationships?: StoredRelationship[]
    index?: SearchIndexEntry[]
  }): void {
    for (const item of data.knowledge ?? []) this.knowledge.set(item.id, item)
    for (const item of data.sources ?? []) this.sources.set(item.id, item)
    for (const item of data.topics ?? []) this.topics.set(item.id, item)
    for (const item of data.relationships ?? []) this.relationships.set(item.id, item)
    for (const item of data.index ?? []) this.index.set(item.id, item)
  }

  dump(): {
    knowledge: StoredKnowledge[]
    sources: StoredSource[]
    topics: StoredTopic[]
    relationships: StoredRelationship[]
  } {
    return {
      knowledge: [...this.knowledge.values()],
      sources: [...this.sources.values()],
      topics: [...this.topics.values()],
      relationships: [...this.relationships.values()],
    }
  }

  async transact<T>(fn: (tx: MindbaseTransaction) => Promise<T>): Promise<T> {
    const staged = {
      knowledge: new Map<string, StoredKnowledge>(),
      sources: new Map<string, StoredSource>(),
      topics: new Map<string, StoredTopic>(),
      relationships: new Map<string, StoredRelationship>(),
      index: new Map<string, SearchIndexEntry>(),
    }
    let writing = false
    const guard = (): void => {
      if (writing) throw new Error('Reads must happen before writes.')
    }
    const tx: MindbaseTransaction = {
      getKnowledge: async (id) => {
        guard()
        return this.knowledge.get(id) ?? null
      },
      findKnowledgeByDedupeKey: async (dedupeKey) => {
        guard()
        return [...this.knowledge.values()].find((item) => item.dedupeKey === dedupeKey) ?? null
      },
      getSource: async (id) => {
        guard()
        return this.sources.get(id) ?? null
      },
      getSources: async (ids) => {
        guard()
        return ids.flatMap((id) => {
          const source = this.sources.get(id)
          return source ? [source] : []
        })
      },
      findSourceByDedupeKey: async (dedupeKey) => {
        guard()
        return [...this.sources.values()].find((item) => item.dedupeKey === dedupeKey) ?? null
      },
      findTopicByDedupeKey: async (dedupeKey) => {
        guard()
        return [...this.topics.values()].find((item) => item.dedupeKey === dedupeKey) ?? null
      },
      findTopicsByAliasKey: async (aliasKey) => {
        guard()
        return [...this.topics.values()]
          .filter((item) => item.aliasKeys?.includes(aliasKey))
          .slice(0, 2)
      },
      getTopics: async (ids) => {
        guard()
        return ids.flatMap((id) => {
          const topic = this.topics.get(id)
          return topic ? [topic] : []
        })
      },
      getRelationship: async (id) => {
        guard()
        return this.relationships.get(id) ?? null
      },
      stageSource: (source) => {
        writing = true
        staged.sources.set(source.id, source)
      },
      stageKnowledge: (item) => {
        writing = true
        staged.knowledge.set(item.id, item)
      },
      stageTopic: (topic) => {
        writing = true
        staged.topics.set(topic.id, topic)
      },
      stageRelationship: (relationship) => {
        writing = true
        staged.relationships.set(relationship.id, relationship)
      },
      stageIndex: (entry) => {
        writing = true
        staged.index.set(entry.id, entry)
      },
    }

    const result = await fn(tx)
    for (const [id, value] of staged.sources) this.sources.set(id, value)
    for (const [id, value] of staged.knowledge) this.knowledge.set(id, value)
    for (const [id, value] of staged.topics) this.topics.set(id, value)
    for (const [id, value] of staged.relationships) this.relationships.set(id, value)
    for (const [id, value] of staged.index) this.index.set(id, value)
    return result
  }

  async getKnowledge(id: string): Promise<StoredKnowledge | null> {
    return this.knowledge.get(id) ?? null
  }

  async getKnowledgeMany(ids: readonly string[]): Promise<StoredKnowledge[]> {
    return ids.flatMap((id) => {
      const item = this.knowledge.get(id)
      return item ? [item] : []
    })
  }

  async getSources(ids: readonly string[]): Promise<StoredSource[]> {
    return ids.flatMap((id) => {
      const item = this.sources.get(id)
      return item ? [item] : []
    })
  }

  async getTopics(ids: readonly string[]): Promise<StoredTopic[]> {
    return ids.flatMap((id) => {
      const item = this.topics.get(id)
      return item ? [item] : []
    })
  }

  async listKnowledge(): Promise<StoredKnowledge[]> {
    return [...this.knowledge.values()]
  }

  async listSources(): Promise<StoredSource[]> {
    return [...this.sources.values()]
  }

  async listTopics(): Promise<StoredTopic[]> {
    return [...this.topics.values()]
  }

  async listRelationships(): Promise<StoredRelationship[]> {
    return [...this.relationships.values()]
  }

  async listRelationshipsTouching(knowledgeIds: readonly string[]): Promise<StoredRelationship[]> {
    const ids = new Set(knowledgeIds)
    return [...this.relationships.values()]
      .filter((item) => ids.has(item.fromKnowledgeId) || ids.has(item.toKnowledgeId))
      .slice(0, LIMITS.maxRelationshipsReturned)
  }

  async scanIndex(scan: IndexScan): Promise<IndexScanPage> {
    const pageSize = Math.min(Math.max(scan.limit, 1), LIMITS.scanPageSize)
    const ranked = [...this.index.values()]
      .filter((entry) => entry.entityType === 'knowledge' && entry.tokens.includes(scan.token))
      .filter((entry) => (scan.after ? isAfterCursor(entry, scan.after) : true))
      .sort(byRecent)
    return {
      entries: ranked.slice(0, pageSize),
      exhausted: ranked.length <= pageSize,
    }
  }

  async getAnalysisRun(id: string): Promise<AnalysisRun | null> {
    return this.analysisRuns.get(id) ?? null
  }

  async listAnalysisRuns(limit: number): Promise<AnalysisRun[]> {
    return [...this.analysisRuns.values()]
      .sort((left, right) => (left.createdAt < right.createdAt ? 1 : -1))
      .slice(0, limit)
  }

  async saveAnalysisRun(run: AnalysisRun): Promise<void> {
    this.analysisRuns.set(run.id, run)
  }

  async getAnalysisSettings(): Promise<AnalysisSettings> {
    return this.analysisSettings
  }

  async saveAnalysisSettings(settings: AnalysisSettings): Promise<void> {
    this.analysisSettings = settings
  }

  async enqueueAnalysis(items: readonly AnalysisQueueItem[]): Promise<void> {
    for (const item of items) {
      if (!this.analysisQueue.has(item.knowledgeId)) this.analysisQueue.set(item.knowledgeId, item)
    }
  }

  async listAnalysisQueue(limit: number): Promise<AnalysisQueueItem[]> {
    return [...this.analysisQueue.values()]
      .sort((left, right) => (left.enqueuedAt < right.enqueuedAt ? -1 : 1))
      .slice(0, limit)
  }

  async removeAnalysisQueue(knowledgeIds: readonly string[]): Promise<void> {
    for (const id of knowledgeIds) this.analysisQueue.delete(id)
  }

  async retryAnalysisQueue(knowledgeIds: readonly string[]): Promise<void> {
    for (const id of knowledgeIds) {
      const item = this.analysisQueue.get(id)
      if (!item) continue
      this.analysisQueue.set(id, { ...item, attempts: item.attempts + 1 })
    }
  }

  async scanIndexByTopic(scan: TopicIndexScan): Promise<IndexScanPage> {
    const pageSize = Math.min(Math.max(scan.limit, 1), LIMITS.scanPageSize)
    const ranked = [...this.index.values()]
      .filter((entry) => entry.entityType === 'knowledge' && entry.topicIds.includes(scan.topicId))
      .filter((entry) => (scan.after ? isAfterCursor(entry, scan.after) : true))
      .sort(byRecent)
    return {
      entries: ranked.slice(0, pageSize),
      exhausted: ranked.length <= pageSize,
    }
  }
}

function byRecent(left: SearchIndexEntry, right: SearchIndexEntry): number {
  if (left.updatedAt !== right.updatedAt) return left.updatedAt < right.updatedAt ? 1 : -1
  if (left.id === right.id) return 0
  return left.id < right.id ? 1 : -1
}

function isAfterCursor(
  entry: SearchIndexEntry,
  cursor: { updatedAt: string; id: string },
): boolean {
  if (entry.updatedAt < cursor.updatedAt) return true
  if (entry.updatedAt > cursor.updatedAt) return false
  return entry.id < cursor.id
}

export function tickingClock(start = '2026-01-01T00:00:00.000Z'): () => Date {
  let tick = Date.parse(start)
  return () => {
    tick += 1000
    return new Date(tick)
  }
}
