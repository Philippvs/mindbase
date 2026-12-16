import * as v from 'valibot'

import { parseInput } from '../../shared/validation'
import type { AnalysisRun } from './types'

import {
  ANALYSIS_CLASSIFICATIONS,
  ANALYSIS_STATUSES,
  COMPARISON_STANCES,
  CONTRADICTION_CATEGORIES,
  LIMITS,
  PROPOSAL_STATUSES,
  RELATIONSHIP_TYPES,
} from '../limits'
import { idSchema } from '../schemas'

const text = (max: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(max))

const optionalText = (max: number) => v.optional(text(max))

const stamp = v.pipe(v.string(), v.minLength(20), v.maxLength(40))

const idList = (max: number) =>
  v.pipe(
    v.array(idSchema),
    v.maxLength(max),
    v.check((ids: string[]) => new Set(ids).size === ids.length, 'Ids must be unique.'),
  )

const pair = v.tuple([idSchema, idSchema])

const citedSourceSchema = v.object({
  id: idSchema,
  title: text(LIMITS.titleMax),
  authors: v.optional(v.pipe(v.array(text(120)), v.maxLength(LIMITS.maxAuthors))),
})

const connectionSchema = v.object({
  id: idSchema,
  knowledgeIds: pair,
  sharedTokens: v.pipe(v.array(text(LIMITS.maxTokenLength)), v.maxLength(8)),
  topicIds: idList(LIMITS.maxTopicIds),
  crossTopic: v.boolean(),
  alreadyLinked: v.boolean(),
  existingRelationshipId: v.optional(idSchema),
  rationale: text(LIMITS.rationaleMax),
  sources: v.pipe(v.array(citedSourceSchema), v.maxLength(LIMITS.maxCitedSources)),
})

const citedClaimSchema = v.object({
  knowledgeId: idSchema,
  claim: text(LIMITS.summaryMax),
})

const confidenceSchema = v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1))

const limitationList = v.pipe(v.array(text(300)), v.maxLength(5))

const relationshipProposalSchema = v.object({
  id: idSchema,
  status: v.picklist(PROPOSAL_STATUSES),
  fromKnowledgeId: idSchema,
  toKnowledgeId: idSchema,
  type: v.picklist(RELATIONSHIP_TYPES),
  description: text(LIMITS.relationshipDescriptionMax),
  rationale: text(LIMITS.rationaleMax),
  knowledgeIds: pair,
  sourceIds: idList(LIMITS.maxSourceIds),
  sources: v.pipe(v.array(citedSourceSchema), v.maxLength(LIMITS.maxCitedSources)),
  classification: v.optional(v.picklist(ANALYSIS_CLASSIFICATIONS)),
  claims: v.optional(v.pipe(v.array(citedClaimSchema), v.maxLength(6))),
  limitations: v.optional(limitationList),
  confidence: v.optional(confidenceSchema),
  recordedBy: v.optional(v.literal('chatgpt')),
  createdRelationshipId: v.optional(idSchema),
})

const contradictionSchema = v.object({
  id: idSchema,
  category: v.picklist(CONTRADICTION_CATEGORIES),
  knowledgeIds: pair,
  evidence: text(LIMITS.rationaleMax),
  rationale: text(LIMITS.rationaleMax),
  sourceIds: idList(LIMITS.maxSourceIds),
  sources: v.pipe(v.array(citedSourceSchema), v.maxLength(LIMITS.maxCitedSources)),
})

const authorStatementSchema = v.object({
  author: text(400),
  knowledgeId: idSchema,
  sourceIds: idList(LIMITS.maxSourceIds),
  originalSourceIds: idList(LIMITS.maxSourceIds),
  claimKind: v.optional(v.picklist(['direct', 'interpretation', 'derived', 'unverified'] as const)),
  summary: text(LIMITS.summaryMax),
})

const authorComparisonSchema = v.object({
  id: idSchema,
  knowledgeIds: pair,
  stance: v.picklist(COMPARISON_STANCES),
  sharedAssumptions: v.pipe(v.array(text(LIMITS.maxTokenLength)), v.maxLength(5)),
  statements: v.pipe(v.array(authorStatementSchema), v.minLength(2), v.maxLength(2)),
  rationale: text(LIMITS.rationaleMax),
  sources: v.pipe(v.array(citedSourceSchema), v.maxLength(LIMITS.maxCitedSources)),
})

const knowledgeSet = (max: number) =>
  v.pipe(
    v.array(idSchema),
    v.minLength(2),
    v.maxLength(max),
    v.check((ids: string[]) => new Set(ids).size === ids.length, 'Ids must be unique.'),
  )

const synthesisSchema = v.object({
  id: idSchema,
  status: v.picklist(PROPOSAL_STATUSES),
  title: text(LIMITS.titleMax),
  summary: text(LIMITS.summaryMax),
  content: text(LIMITS.contentMax),
  topicIds: idList(LIMITS.maxTopicIds),
  knowledgeIds: knowledgeSet(6),
  sourceIds: idList(LIMITS.maxSourceIds),
  sources: v.pipe(v.array(citedSourceSchema), v.maxLength(LIMITS.maxCitedSources)),
  claimKind: v.literal('derived'),
  rationale: text(LIMITS.rationaleMax),
  limitations: v.optional(limitationList),
  confidence: v.optional(confidenceSchema),
  recordedBy: v.optional(v.literal('chatgpt')),
  createdKnowledgeId: v.optional(idSchema),
})

export const storedAnalysisRunSchema = v.object({
  id: idSchema,
  status: v.picklist(ANALYSIS_STATUSES),
  scope: v.object({
    topicIds: idList(LIMITS.maxTopicIds),
    knowledgeIds: idList(LIMITS.maxAnalysisEntries),
  }),
  connections: v.pipe(v.array(connectionSchema), v.maxLength(LIMITS.maxAnalysisConnections)),
  relationshipProposals: v.pipe(
    v.array(relationshipProposalSchema),
    v.maxLength(LIMITS.maxAnalysisProposals),
  ),
  contradictions: v.pipe(
    v.array(contradictionSchema),
    v.maxLength(LIMITS.maxAnalysisContradictions),
  ),
  authorComparisons: v.pipe(
    v.array(authorComparisonSchema),
    v.maxLength(LIMITS.maxAnalysisComparisons),
  ),
  syntheses: v.pipe(v.array(synthesisSchema), v.maxLength(LIMITS.maxAnalysisSyntheses)),
  links: v.optional(
    v.pipe(
      v.array(
        v.object({
          id: idSchema,
          fromKnowledgeId: idSchema,
          toKnowledgeId: idSchema,
          type: v.picklist(RELATIONSHIP_TYPES),
        }),
      ),
      v.maxLength(40),
    ),
  ),
  model: text(40),
  error: optionalText(LIMITS.rationaleMax),
  createdAt: stamp,
  updatedAt: stamp,
  startedAt: v.optional(stamp),
  completedAt: v.optional(stamp),
})

export const analysisSettingsSchema = v.object({
  enabled: v.boolean(),
  batchSize: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(LIMITS.analysisBatchMax)),
  updatedAt: stamp,
})

export const analysisQueueItemSchema = v.object({
  knowledgeId: idSchema,
  topicIds: idList(LIMITS.maxTopicIds),
  enqueuedAt: stamp,
  attempts: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(LIMITS.analysisAttempts)),
})

export const startAnalysisSchema = v.pipe(
  v.object({
    knowledgeIds: v.optional(idList(LIMITS.maxAnalysisSeeds)),
    topicIds: v.optional(idList(3)),
  }),
  v.check(
    (value) => (value.knowledgeIds?.length ?? 0) > 0 || (value.topicIds?.length ?? 0) > 0,
    'Provide knowledge ids or a topic.',
  ),
)

const runRefSchema = v.pipe(
  v.object({
    runId: v.optional(idSchema),
    id: v.optional(idSchema),
  }),
  v.check((value) => value.runId !== undefined || value.id !== undefined, 'Provide a run id.'),
  v.transform((value) => ({ runId: value.runId ?? value.id ?? '' })),
)

export const reviewProposalSchema = v.pipe(
  v.object({
    runId: v.optional(idSchema),
    id: v.optional(idSchema),
    proposalId: idSchema,
    decision: v.picklist(['accept', 'reject', 'revise'] as const),
    title: optionalText(LIMITS.titleMax),
    summary: optionalText(LIMITS.summaryMax),
    content: optionalText(LIMITS.contentMax),
  }),
  v.check((value) => value.runId !== undefined || value.id !== undefined, 'Provide a run id.'),
  v.check(
    (value) =>
      value.decision !== 'revise' ||
      value.title !== undefined ||
      value.summary !== undefined ||
      value.content !== undefined,
    'Provide a field to revise.',
  ),
  v.transform((value) => ({
    ...value,
    runId: value.runId ?? value.id ?? '',
  })),
)

export const analysisSettingsInputSchema = v.object({
  enabled: v.boolean(),
  batchSize: v.optional(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(LIMITS.analysisBatchMax)),
  ),
})

export const listAnalysisSchema = v.object({
  limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(LIMITS.searchMax))),
})

export const analysisRunIdSchema = runRefSchema

const judgmentRationale = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(40),
  v.maxLength(LIMITS.rationaleMax),
)

const judgmentSchema = v.object({
  knowledgeIds: pair,
  classification: v.picklist(ANALYSIS_CLASSIFICATIONS),
  rationale: judgmentRationale,
  claims: v.pipe(v.array(citedClaimSchema), v.minLength(2), v.maxLength(6)),
  limitations: limitationList,
  confidence: confidenceSchema,
})

const recordedSynthesisSchema = v.pipe(
  v.object({
    title: text(LIMITS.titleMax),
    summary: text(LIMITS.summaryMax),
    content: text(LIMITS.contentMax),
    knowledgeIds: knowledgeSet(6),
    rationale: judgmentRationale,
    limitations: v.optional(limitationList),
    confidence: v.optional(confidenceSchema),
  }),
  v.check(
    (value) => !/^synthesis\s*:/i.test(value.title),
    'Use a title that states the conclusion.',
  ),
)

const recordedComparisonSchema = v.object({
  knowledgeIds: pair,
  stance: v.picklist(COMPARISON_STANCES),
  rationale: judgmentRationale,
})

export const recordAnalysisSchema = v.pipe(
  v.object({
    runId: v.optional(idSchema),
    id: v.optional(idSchema),
    judgments: v.optional(
      v.pipe(v.array(judgmentSchema), v.maxLength(LIMITS.maxAnalysisProposals)),
    ),
    syntheses: v.optional(
      v.pipe(v.array(recordedSynthesisSchema), v.maxLength(LIMITS.maxAnalysisSyntheses)),
    ),
    authorComparisons: v.optional(
      v.pipe(v.array(recordedComparisonSchema), v.maxLength(LIMITS.maxAnalysisComparisons)),
    ),
  }),
  v.check((value) => value.runId !== undefined || value.id !== undefined, 'Provide a run id.'),
  v.check(
    (value) =>
      (value.judgments?.length ?? 0) > 0 ||
      (value.syntheses?.length ?? 0) > 0 ||
      (value.authorComparisons?.length ?? 0) > 0,
    'Provide a judgment or a synthesis.',
  ),
  v.transform((value) => ({
    ...value,
    runId: value.runId ?? value.id ?? '',
    judgments: value.judgments ?? [],
    syntheses: value.syntheses ?? [],
    authorComparisons: value.authorComparisons ?? [],
  })),
)

export function parseStoredAnalysisRun(value: unknown): AnalysisRun {
  return parseInput(storedAnalysisRunSchema, value)
}
