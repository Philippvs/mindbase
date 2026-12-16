import {
  FieldPath,
  FieldValue,
  Timestamp,
  type CollectionReference,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore'

import {
  analysisQueueItemSchema,
  analysisSettingsSchema,
  storedAnalysisRunSchema,
} from '../domain/analysis/recordSchema'
import type { AnalysisQueueItem, AnalysisRun, AnalysisSettings } from '../domain/analysis/types'
import { definedFields, parseInput } from '../shared/validation'
import { ID_PATTERN, LIMITS } from '../domain/limits'
import type {
  IndexScan,
  IndexScanPage,
  MindbaseRepository,
  MindbaseTransaction,
  TopicIndexScan,
} from '../domain/repository'
import {
  searchIndexSchema,
  storedKnowledgeSchema,
  storedRelationshipSchema,
  storedSourceSchema,
  storedTopicSchema,
} from '../domain/schemas'
import type {
  SearchIndexEntry,
  StoredKnowledge,
  StoredRelationship,
  StoredSource,
  StoredTopic,
} from '../domain/types'

export class FirestoreMindbaseRepository implements MindbaseRepository {
  constructor(
    private readonly db: Firestore,
    private readonly uid: string,
  ) {
    if (!ID_PATTERN.test(uid) || uid.length > LIMITS.idMax) {
      throw new Error('Invalid user id.')
    }
  }

  async transact<T>(fn: (tx: MindbaseTransaction) => Promise<T>): Promise<T> {
    return this.db.runTransaction(async (tx) => {
      const wrapper = new FirestoreTransaction(tx, this)
      const result = await fn(wrapper)
      wrapper.apply()
      return result
    })
  }

  async getKnowledge(id: string): Promise<StoredKnowledge | null> {
    const snap = await this.knowledge().doc(id).get()
    return snap.exists ? readKnowledge(snap) : null
  }

  async getKnowledgeMany(ids: readonly string[]): Promise<StoredKnowledge[]> {
    return readMany(this.db, ids, LIMITS.searchMax, (id) => this.knowledge().doc(id), readKnowledge)
  }

  async getSources(ids: readonly string[]): Promise<StoredSource[]> {
    return readMany(
      this.db,
      ids,
      LIMITS.maxContextSources,
      (id) => this.sources().doc(id),
      readSource,
    )
  }

  async getTopics(ids: readonly string[]): Promise<StoredTopic[]> {
    return readMany(this.db, ids, LIMITS.maxTopicIds, (id) => this.topics().doc(id), readTopic)
  }

  async listKnowledge(): Promise<StoredKnowledge[]> {
    return listDocs(this.knowledge(), readKnowledge)
  }

  async listSources(): Promise<StoredSource[]> {
    return listDocs(this.sources(), readSource)
  }

  async listTopics(): Promise<StoredTopic[]> {
    return listDocs(this.topics(), readTopic)
  }

  async listRelationships(): Promise<StoredRelationship[]> {
    return listDocs(this.relationships(), readRelationship)
  }

  async listRelationshipsTouching(knowledgeIds: readonly string[]): Promise<StoredRelationship[]> {
    if (knowledgeIds.length === 0) return []
    if (knowledgeIds.length > 30) throw new Error('Too many knowledge ids.')
    const [fromSnap, toSnap] = await Promise.all([
      this.relationships()
        .where('fromKnowledgeId', 'in', [...knowledgeIds])
        .limit(LIMITS.maxRelationshipsReturned)
        .get(),
      this.relationships()
        .where('toKnowledgeId', 'in', [...knowledgeIds])
        .limit(LIMITS.maxRelationshipsReturned)
        .get(),
    ])
    const byId = new Map<string, StoredRelationship>()
    for (const doc of [...fromSnap.docs, ...toSnap.docs]) byId.set(doc.id, readRelationship(doc))
    return [...byId.values()]
  }

  async scanIndex(scan: IndexScan): Promise<IndexScanPage> {
    const pageSize = Math.min(Math.max(scan.limit, 1), LIMITS.scanPageSize)
    let query = this.searchIndex()
      .where('entityType', '==', 'knowledge')
      .where('tokens', 'array-contains', scan.token)
      .orderBy('updatedAt', 'desc')
      .orderBy(FieldPath.documentId(), 'desc')
      .limit(pageSize + 1)

    if (scan.after) {
      query = query.startAfter(Timestamp.fromDate(new Date(scan.after.updatedAt)), scan.after.id)
    }

    const snap = await query.get()
    return {
      entries: snap.docs.slice(0, pageSize).map(readIndex),
      exhausted: snap.size <= pageSize,
    }
  }

  async scanIndexByTopic(scan: TopicIndexScan): Promise<IndexScanPage> {
    const pageSize = Math.min(Math.max(scan.limit, 1), LIMITS.scanPageSize)
    let query = this.searchIndex()
      .where('entityType', '==', 'knowledge')
      .where('topicIds', 'array-contains', scan.topicId)
      .orderBy('updatedAt', 'desc')
      .orderBy(FieldPath.documentId(), 'desc')
      .limit(pageSize + 1)

    if (scan.after) {
      query = query.startAfter(Timestamp.fromDate(new Date(scan.after.updatedAt)), scan.after.id)
    }

    const snap = await query.get()
    return {
      entries: snap.docs.slice(0, pageSize).map(readIndex),
      exhausted: snap.size <= pageSize,
    }
  }

  knowledge(): CollectionReference {
    return this.user().collection('knowledge')
  }

  sources(): CollectionReference {
    return this.user().collection('sources')
  }

  topics(): CollectionReference {
    return this.user().collection('topics')
  }

  relationships(): CollectionReference {
    return this.user().collection('relationships')
  }

  searchIndex(): CollectionReference {
    return this.user().collection('search_index')
  }

  analysisRuns(): CollectionReference {
    return this.user().collection('analysis_runs')
  }

  analysisQueue(): CollectionReference {
    return this.user().collection('analysis_queue')
  }

  async getAnalysisRun(id: string): Promise<AnalysisRun | null> {
    const snap = await this.analysisRuns().doc(id).get()
    return snap.exists ? readAnalysis(snap) : null
  }

  async listAnalysisRuns(limit: number): Promise<AnalysisRun[]> {
    const snap = await this.analysisRuns()
      .orderBy('createdAt', 'desc')
      .limit(Math.min(Math.max(limit, 1), LIMITS.searchMax))
      .get()
    return snap.docs.map(readAnalysis)
  }

  async saveAnalysisRun(run: AnalysisRun): Promise<void> {
    await this.analysisRuns().doc(run.id).set(analysisToDoc(run))
  }

  async getAnalysisSettings(): Promise<AnalysisSettings> {
    const snap = await this.user().collection('analysis_settings').doc('config').get()
    if (!snap.exists) {
      return {
        enabled: false,
        batchSize: LIMITS.analysisBatchDefault,
        updatedAt: '1970-01-01T00:00:00.000Z',
      }
    }
    return parseInput(analysisSettingsSchema, {
      ...snap.data(),
      updatedAt: iso(snap.data()?.updatedAt),
    })
  }

  async saveAnalysisSettings(settings: AnalysisSettings): Promise<void> {
    await this.user()
      .collection('analysis_settings')
      .doc('config')
      .set({
        enabled: settings.enabled,
        batchSize: settings.batchSize,
        updatedAt: stamp(settings.updatedAt),
      })
  }

  async enqueueAnalysis(items: readonly AnalysisQueueItem[]): Promise<void> {
    for (const item of items) {
      const ref = this.analysisQueue().doc(item.knowledgeId)
      const snap = await ref.get()
      if (snap.exists) continue
      await ref.set(queueToDoc(item))
    }
  }

  async listAnalysisQueue(limit: number): Promise<AnalysisQueueItem[]> {
    const snap = await this.analysisQueue()
      .orderBy('enqueuedAt', 'asc')
      .limit(Math.min(Math.max(limit, 1), LIMITS.analysisQueueClaim))
      .get()
    return snap.docs.map(readQueueItem)
  }

  async removeAnalysisQueue(knowledgeIds: readonly string[]): Promise<void> {
    await Promise.all(knowledgeIds.map((id) => this.analysisQueue().doc(id).delete()))
  }

  async retryAnalysisQueue(knowledgeIds: readonly string[]): Promise<void> {
    await Promise.all(
      knowledgeIds.map((id) =>
        this.analysisQueue()
          .doc(id)
          .update({ attempts: FieldValue.increment(1) }),
      ),
    )
  }

  private user() {
    return this.db.collection('users').doc(this.uid)
  }
}

class FirestoreTransaction implements MindbaseTransaction {
  private readonly writes: Array<(tx: Transaction) => void> = []

  constructor(
    private readonly tx: Transaction,
    private readonly repo: FirestoreMindbaseRepository,
  ) {}

  async getKnowledge(id: string): Promise<StoredKnowledge | null> {
    this.assertRead()
    const snap = await this.tx.get(this.repo.knowledge().doc(id))
    return snap.exists ? readKnowledge(snap) : null
  }

  async findKnowledgeByDedupeKey(dedupeKey: string): Promise<StoredKnowledge | null> {
    this.assertRead()
    const snap = await this.tx.get(
      this.repo.knowledge().where('dedupeKey', '==', dedupeKey).limit(1),
    )
    const doc = snap.docs[0]
    return doc ? readKnowledge(doc) : null
  }

  async getSource(id: string): Promise<StoredSource | null> {
    this.assertRead()
    const snap = await this.tx.get(this.repo.sources().doc(id))
    return snap.exists ? readSource(snap) : null
  }

  async getSources(ids: readonly string[]): Promise<StoredSource[]> {
    this.assertRead()
    if (ids.length === 0) return []
    const snaps = await this.tx.getAll(...ids.map((id) => this.repo.sources().doc(id)))
    return snaps.flatMap((snap) => (snap.exists ? [readSource(snap)] : []))
  }

  async findSourceByDedupeKey(dedupeKey: string): Promise<StoredSource | null> {
    this.assertRead()
    const snap = await this.tx.get(this.repo.sources().where('dedupeKey', '==', dedupeKey).limit(1))
    const doc = snap.docs[0]
    return doc ? readSource(doc) : null
  }

  async findTopicByDedupeKey(dedupeKey: string): Promise<StoredTopic | null> {
    this.assertRead()
    const snap = await this.tx.get(this.repo.topics().where('dedupeKey', '==', dedupeKey).limit(1))
    const doc = snap.docs[0]
    return doc ? readTopic(doc) : null
  }

  async findTopicsByAliasKey(aliasKey: string): Promise<StoredTopic[]> {
    this.assertRead()
    const snap = await this.tx.get(
      this.repo.topics().where('aliasKeys', 'array-contains', aliasKey).limit(2),
    )
    return snap.docs.map(readTopic)
  }

  async getTopics(ids: readonly string[]): Promise<StoredTopic[]> {
    this.assertRead()
    if (ids.length === 0) return []
    const snaps = await this.tx.getAll(...ids.map((id) => this.repo.topics().doc(id)))
    return snaps.flatMap((snap) => (snap.exists ? [readTopic(snap)] : []))
  }

  async getRelationship(id: string): Promise<StoredRelationship | null> {
    this.assertRead()
    const snap = await this.tx.get(this.repo.relationships().doc(id))
    return snap.exists ? readRelationship(snap) : null
  }

  stageSource(source: StoredSource): void {
    this.writes.push((tx) => tx.set(this.repo.sources().doc(source.id), sourceToDoc(source)))
  }

  stageKnowledge(knowledge: StoredKnowledge): void {
    this.writes.push((tx) =>
      tx.set(this.repo.knowledge().doc(knowledge.id), knowledgeToDoc(knowledge)),
    )
  }

  stageTopic(topic: StoredTopic): void {
    this.writes.push((tx) => tx.set(this.repo.topics().doc(topic.id), topicToDoc(topic)))
  }

  stageRelationship(relationship: StoredRelationship): void {
    this.writes.push((tx) =>
      tx.set(this.repo.relationships().doc(relationship.id), relationshipToDoc(relationship)),
    )
  }

  stageIndex(entry: SearchIndexEntry): void {
    this.writes.push((tx) => tx.set(this.repo.searchIndex().doc(entry.id), indexToDoc(entry)))
  }

  apply(): void {
    for (const write of this.writes) write(this.tx)
  }

  private assertRead(): void {
    if (this.writes.length > 0) throw new Error('Reads must happen before writes.')
  }
}

const LIST_LIMIT = 500

async function listDocs<T>(
  collection: CollectionReference,
  read: (snap: DocumentSnapshot) => T,
): Promise<T[]> {
  const snap = await collection.limit(LIST_LIMIT + 1).get()
  if (snap.size > LIST_LIMIT) throw new Error('The collection is too large to list.')
  return snap.docs.map(read)
}

async function readMany<T>(
  db: Firestore,
  ids: readonly string[],
  max: number,
  refFor: (id: string) => DocumentReference,
  read: (snap: DocumentSnapshot) => T,
): Promise<T[]> {
  if (ids.length === 0) return []
  if (ids.length > max) throw new Error('Too many ids.')
  const snaps = await db.getAll(...ids.map(refFor))
  return snaps.flatMap((snap) => (snap.exists ? [read(snap)] : []))
}

function readKnowledge(snap: DocumentSnapshot): StoredKnowledge {
  return parseInput(storedKnowledgeSchema, withTimes(snap))
}

function readSource(snap: DocumentSnapshot): StoredSource {
  return parseInput(storedSourceSchema, withTimes(snap))
}

function readTopic(snap: DocumentSnapshot): StoredTopic {
  return parseInput(storedTopicSchema, withTimes(snap))
}

function readRelationship(snap: DocumentSnapshot): StoredRelationship {
  const data = withTimes(snap)
  return parseInput(storedRelationshipSchema, {
    ...data,
    createdAt: data.createdAt ?? data.updatedAt,
  })
}

function readIndex(snap: DocumentSnapshot): SearchIndexEntry {
  return parseInput(searchIndexSchema, withTimes(snap))
}

function withTimes(snap: DocumentSnapshot): Record<string, unknown> {
  const data = snap.data()
  if (!data) throw new Error('Stored document is empty.')
  return {
    ...data,
    id: snap.id,
    createdAt: data.createdAt ? iso(data.createdAt) : undefined,
    updatedAt: data.updatedAt ? iso(data.updatedAt) : undefined,
  }
}

function iso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString()
  throw new Error('Stored time is invalid.')
}

function stamp(value: string): Timestamp {
  return Timestamp.fromDate(new Date(value))
}

function knowledgeToDoc(knowledge: StoredKnowledge): Record<string, unknown> {
  return definedFields({
    id: knowledge.id,
    type: knowledge.type,
    title: knowledge.title,
    content: knowledge.content,
    summary: knowledge.summary,
    sourceIds: knowledge.sourceIds,
    topicIds: knowledge.topicIds,
    provenance: definedFields(knowledge.provenance),
    dedupeKey: knowledge.dedupeKey,
    contentHash: knowledge.contentHash,
    createdAt: stamp(knowledge.createdAt),
    updatedAt: stamp(knowledge.updatedAt),
  })
}

function sourceToDoc(source: StoredSource): Record<string, unknown> {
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
    dedupeKey: source.dedupeKey,
    originalSourceIds: source.originalSourceIds,
    createdAt: stamp(source.createdAt),
    updatedAt: stamp(source.updatedAt),
  })
}

function topicToDoc(topic: StoredTopic): Record<string, unknown> {
  return definedFields({
    id: topic.id,
    name: topic.name,
    description: topic.description,
    aliases: topic.aliases,
    aliasKeys: topic.aliasKeys,
    dedupeKey: topic.dedupeKey,
    createdAt: stamp(topic.createdAt),
    updatedAt: stamp(topic.updatedAt),
  })
}

function relationshipToDoc(relationship: StoredRelationship): Record<string, unknown> {
  return definedFields({
    id: relationship.id,
    fromKnowledgeId: relationship.fromKnowledgeId,
    toKnowledgeId: relationship.toKnowledgeId,
    type: relationship.type,
    description: relationship.description,
    classification: relationship.classification,
    confidence: relationship.confidence,
    limitations: relationship.limitations,
    claims: relationship.claims,
    recordedBy: relationship.recordedBy,
    createdAt: stamp(relationship.createdAt),
  })
}

function readAnalysis(snap: DocumentSnapshot): AnalysisRun {
  const data = snap.data()
  if (!data) throw new Error('Stored document is empty.')
  return parseInput(storedAnalysisRunSchema, {
    ...data,
    id: snap.id,
    createdAt: iso(data.createdAt),
    updatedAt: iso(data.updatedAt),
    startedAt: data.startedAt ? iso(data.startedAt) : undefined,
    completedAt: data.completedAt ? iso(data.completedAt) : undefined,
  })
}

function readQueueItem(snap: DocumentSnapshot): AnalysisQueueItem {
  const data = snap.data()
  if (!data) throw new Error('Stored document is empty.')
  return parseInput(analysisQueueItemSchema, {
    ...data,
    knowledgeId: snap.id,
    enqueuedAt: iso(data.enqueuedAt),
  })
}

function analysisToDoc(run: AnalysisRun): Record<string, unknown> {
  const stripped = stripUndefined({
    ...run,
    createdAt: stamp(run.createdAt),
    updatedAt: stamp(run.updatedAt),
    startedAt: run.startedAt ? stamp(run.startedAt) : undefined,
    completedAt: run.completedAt ? stamp(run.completedAt) : undefined,
  })
  return stripped as Record<string, unknown>
}

function queueToDoc(item: AnalysisQueueItem): Record<string, unknown> {
  return {
    knowledgeId: item.knowledgeId,
    topicIds: item.topicIds,
    enqueuedAt: stamp(item.enqueuedAt),
    attempts: item.attempts,
  }
}

function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUndefined)
  if (value instanceof Timestamp) return value
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, stripUndefined(item)]),
    )
  }
  return value
}

function indexToDoc(entry: SearchIndexEntry): Record<string, unknown> {
  return {
    id: entry.id,
    entityType: entry.entityType,
    entityId: entry.entityId,
    title: entry.title,
    summary: entry.summary,
    tokens: entry.tokens,
    knowledgeType: entry.knowledgeType,
    topicIds: entry.topicIds,
    sourceIds: entry.sourceIds,
    updatedAt: stamp(entry.updatedAt),
  }
}
