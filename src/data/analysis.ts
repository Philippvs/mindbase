import { httpsCallable } from 'firebase/functions'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  type DocumentData,
} from 'firebase/firestore'
import * as v from 'valibot'

import { firebaseFunctions, firestore } from '../firebase'

const idSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(128), v.regex(/^[A-Za-z0-9_-]+$/u))

const citedSourceSchema = v.object({
  id: idSchema,
  title: v.pipe(v.string(), v.minLength(1)),
  authors: v.optional(v.array(v.string())),
})

const proposalStatusSchema = v.picklist(['proposed', 'accepted', 'rejected'])

export const analysisRunSchema = v.object({
  id: idSchema,
  status: v.picklist(['pending', 'running', 'completed', 'failed']),
  scope: v.object({
    topicIds: v.array(idSchema),
    knowledgeIds: v.array(idSchema),
  }),
  connections: v.array(
    v.object({
      id: idSchema,
      knowledgeIds: v.tuple([idSchema, idSchema]),
      sharedTokens: v.array(v.string()),
      topicIds: v.array(idSchema),
      crossTopic: v.boolean(),
      alreadyLinked: v.boolean(),
      existingRelationshipId: v.optional(idSchema),
      rationale: v.string(),
      sources: v.array(citedSourceSchema),
    }),
  ),
  relationshipProposals: v.array(
    v.object({
      id: idSchema,
      status: proposalStatusSchema,
      fromKnowledgeId: idSchema,
      toKnowledgeId: idSchema,
      type: v.string(),
      description: v.string(),
      rationale: v.string(),
      knowledgeIds: v.tuple([idSchema, idSchema]),
      sourceIds: v.array(idSchema),
      sources: v.array(citedSourceSchema),
      classification: v.optional(
        v.picklist(['aligned', 'complementary', 'contradictory', 'different_scope']),
      ),
      confidence: v.optional(v.number()),
      limitations: v.optional(v.array(v.string())),
      createdRelationshipId: v.optional(idSchema),
    }),
  ),
  contradictions: v.array(
    v.object({
      id: idSchema,
      category: v.string(),
      knowledgeIds: v.tuple([idSchema, idSchema]),
      evidence: v.string(),
      rationale: v.string(),
      sourceIds: v.array(idSchema),
      sources: v.array(citedSourceSchema),
    }),
  ),
  authorComparisons: v.array(
    v.object({
      id: idSchema,
      knowledgeIds: v.tuple([idSchema, idSchema]),
      stance: v.string(),
      sharedAssumptions: v.array(v.string()),
      statements: v.array(
        v.object({
          author: v.string(),
          knowledgeId: idSchema,
          sourceIds: v.array(idSchema),
          originalSourceIds: v.array(idSchema),
          claimKind: v.optional(v.string()),
          summary: v.string(),
        }),
      ),
      rationale: v.string(),
      sources: v.array(citedSourceSchema),
    }),
  ),
  syntheses: v.array(
    v.object({
      id: idSchema,
      status: proposalStatusSchema,
      title: v.string(),
      summary: v.string(),
      content: v.string(),
      topicIds: v.array(idSchema),
      knowledgeIds: v.tuple([idSchema, idSchema]),
      sourceIds: v.array(idSchema),
      sources: v.array(citedSourceSchema),
      claimKind: v.literal('derived'),
      rationale: v.string(),
      createdKnowledgeId: v.optional(idSchema),
    }),
  ),
  model: v.string(),
  error: v.optional(v.string()),
  createdAt: v.string(),
  updatedAt: v.string(),
  startedAt: v.optional(v.string()),
  completedAt: v.optional(v.string()),
})

export type AnalysisRunView = v.InferOutput<typeof analysisRunSchema>
export type SynthesisView = AnalysisRunView['syntheses'][number]
export type RelationshipProposalView = AnalysisRunView['relationshipProposals'][number]

export type AnalysisSettingsView = {
  enabled: boolean
  batchSize: number
}

export type KnowledgeTitle = {
  id: string
  title: string
}

export async function listAnalysisRuns(uid: string): Promise<AnalysisRunView[]> {
  const snap = await getDocs(
    query(
      collection(firestore, 'users', uid, 'analysis_runs'),
      orderBy('createdAt', 'desc'),
      limit(20),
    ),
  )
  return snap.docs.map((item) => v.parse(analysisRunSchema, withIso(item.data(), item.id)))
}

export async function listKnowledgeTitles(uid: string): Promise<KnowledgeTitle[]> {
  const snap = await getDocs(
    query(
      collection(firestore, 'users', uid, 'knowledge'),
      orderBy('updatedAt', 'desc'),
      limit(30),
    ),
  )
  return snap.docs.flatMap((item) => {
    const title = item.data().title
    return typeof title === 'string' ? [{ id: item.id, title }] : []
  })
}

export async function readAnalysisSettings(uid: string): Promise<AnalysisSettingsView> {
  const snap = await getDoc(doc(firestore, 'users', uid, 'analysis_settings', 'config'))
  if (!snap.exists()) return { enabled: false, batchSize: 5 }
  const data = snap.data()
  const batchSize = typeof data.batchSize === 'number' ? data.batchSize : 5
  return { enabled: data.enabled === true, batchSize }
}

export async function startAnalysis(knowledgeIds: readonly string[]): Promise<string> {
  const call = httpsCallable<{ knowledgeIds: string[] }, { id: string }>(
    firebaseFunctions,
    'startAnalysis',
  )
  const result = await call({ knowledgeIds: [...knowledgeIds] })
  const id = result.data.id
  if (!/^[A-Za-z0-9_-]+$/u.test(id)) throw new Error('Analysis did not return an id.')
  return id
}

export async function setAnalysisAutomation(enabled: boolean, batchSize: number): Promise<void> {
  const call = httpsCallable(firebaseFunctions, 'setAnalysisAutomation')
  await call({ enabled, batchSize })
}

export async function reviewProposal(input: {
  runId: string
  proposalId: string
  decision: 'accept' | 'reject' | 'revise'
  title?: string
  summary?: string
  content?: string
}): Promise<void> {
  const call = httpsCallable(firebaseFunctions, 'reviewAnalysisProposal')
  await call(input)
}

function withIso(data: DocumentData, id: string): Record<string, unknown> {
  return {
    ...data,
    id,
    createdAt: iso(data.createdAt),
    updatedAt: iso(data.updatedAt),
    startedAt: data.startedAt ? iso(data.startedAt) : undefined,
    completedAt: data.completedAt ? iso(data.completedAt) : undefined,
  }
}

function iso(value: unknown): string {
  if (typeof value === 'string') return value
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof value.toDate === 'function'
  ) {
    const date = value.toDate()
    if (date instanceof Date) return date.toISOString()
  }
  return ''
}
