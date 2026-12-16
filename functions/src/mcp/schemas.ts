import { z } from 'zod'

import {
  ANALYSIS_CLASSIFICATIONS,
  ANALYSIS_STATUSES,
  CLAIM_KINDS,
  COMPARISON_STANCES,
  CONTRADICTION_CATEGORIES,
  ID_PATTERN,
  KNOWLEDGE_TYPES,
  LIMITS,
  PROPOSAL_STATUSES,
  RELATIONSHIP_TYPES,
  SOURCE_TYPES,
} from '../domain/limits'

const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(LIMITS.idMax)
  .regex(ID_PATTERN, 'Use an id made of letters, numbers, hyphens, or underscores.')

const knowledgeTypeSchema = z.enum(KNOWLEDGE_TYPES)
const sourceTypeSchema = z.enum(SOURCE_TYPES)
const relationshipTypeSchema = z.enum(RELATIONSHIP_TYPES)
const claimKindSchema = z.enum(CLAIM_KINDS)

const provenanceSchema = z.object({
  origin: z.string(),
  sourceReference: z.string().optional(),
  page: z.string().optional(),
  chapter: z.string().optional(),
  location: z.string().optional(),
  claimKind: claimKindSchema.optional(),
})

const provenanceInputSchema = z
  .object({
    origin: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    sourceReference: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    page: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    chapter: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    location: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    claimKind: claimKindSchema.optional(),
  })
  .optional()

const provenancePatchSchema = z
  .object({
    origin: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    sourceReference: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    page: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    chapter: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    location: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    claimKind: claimKindSchema.optional(),
  })
  .refine(
    (value) =>
      value.origin !== undefined ||
      value.sourceReference !== undefined ||
      value.page !== undefined ||
      value.chapter !== undefined ||
      value.location !== undefined ||
      value.claimKind !== undefined,
    { message: 'Provide a provenance field.' },
  )

const knowledgeDraftSchema = z.object({
  type: knowledgeTypeSchema,
  title: z.string().trim().min(1).max(LIMITS.titleMax),
  content: z.string().trim().min(1).max(LIMITS.contentMax),
  summary: z.string().trim().min(1).max(LIMITS.summaryMax),
  provenance: provenanceInputSchema,
  topicIds: z.array(idSchema).max(LIMITS.maxTopicIds).optional(),
})

export const searchInput = z
  .object({
    query: z
      .string()
      .trim()
      .min(1)
      .max(LIMITS.queryMax)
      .optional()
      .describe('All terms must match. Omit this only when topicIds is set.'),
    topicIds: z.array(idSchema).max(LIMITS.maxTopicIds).optional(),
    types: z.array(knowledgeTypeSchema).min(1).max(KNOWLEDGE_TYPES.length).optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(LIMITS.searchMax)
      .optional()
      .describe('Default 5. Maximum 20.'),
    cursor: z.string().min(1).max(LIMITS.cursorMax).optional(),
  })
  .refine((value) => value.query !== undefined || (value.topicIds?.length ?? 0) > 0, {
    message: 'Provide a query or a topic.',
  })

export const knowledgeIdInput = z.object({
  knowledgeId: idSchema,
})

export const contextInput = z
  .object({
    query: z.string().trim().min(1).max(LIMITS.queryMax).optional(),
    topicIds: z.array(idSchema).max(LIMITS.maxTopicIds).optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(LIMITS.searchMax)
      .optional()
      .describe('Default 5. Maximum 20.'),
  })
  .refine((value) => value.query !== undefined || (value.topicIds?.length ?? 0) > 0, {
    message: 'Provide a query or a topic.',
  })

export const saveDiscussionInput = z.object({
  source: z.object({
    type: z.literal('discussion'),
    title: z.string().trim().min(1).max(LIMITS.titleMax),
    description: z.string().trim().min(1).max(LIMITS.descriptionMax).optional(),
    originalSourceIds: z.array(idSchema).max(LIMITS.maxSourceIds).optional(),
  }),
  knowledge: z.array(knowledgeDraftSchema).min(1).max(LIMITS.maxKnowledgePerSave),
})

const metadataInput = z
  .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
  .optional()

export const upsertSourceInput = z.object({
  type: sourceTypeSchema,
  title: z.string().trim().min(1).max(LIMITS.titleMax),
  authors: z.array(z.string().trim().min(1).max(120)).min(1).max(LIMITS.maxAuthors).optional(),
  url: z.string().trim().url().max(LIMITS.urlMax).optional(),
  publisher: z.string().trim().min(1).max(200).optional(),
  publishedAt: z.string().trim().min(1).max(40).optional(),
  accessedAt: z.string().trim().min(1).max(40).optional(),
  description: z.string().trim().min(1).max(LIMITS.descriptionMax).optional(),
  metadata: metadataInput,
  originalSourceIds: z.array(idSchema).max(LIMITS.maxSourceIds).optional(),
})

export const upsertTopicInput = z.object({
  name: z.string().trim().min(1).max(LIMITS.titleMax),
  description: z.string().trim().min(1).max(LIMITS.descriptionMax).optional(),
  aliases: z.array(z.string().trim().min(1).max(LIMITS.titleMax)).max(LIMITS.maxAliases).optional(),
})

export const updateKnowledgeInput = z
  .object({
    knowledgeId: idSchema,
    title: z.string().trim().min(1).max(LIMITS.titleMax).optional(),
    content: z.string().trim().min(1).max(LIMITS.contentMax).optional(),
    summary: z.string().trim().min(1).max(LIMITS.summaryMax).optional(),
    topicIds: z.array(idSchema).max(LIMITS.maxTopicIds).optional(),
    sourceIds: z.array(idSchema).min(1).max(LIMITS.maxSourceIds).optional(),
    provenance: provenancePatchSchema.optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.content !== undefined ||
      value.summary !== undefined ||
      value.topicIds !== undefined ||
      value.sourceIds !== undefined ||
      value.provenance !== undefined,
    { message: 'Provide at least one field to update.' },
  )

export const createRelationshipInput = z
  .object({
    fromKnowledgeId: idSchema,
    toKnowledgeId: idSchema,
    type: relationshipTypeSchema,
    description: z.string().trim().min(1).max(LIMITS.relationshipDescriptionMax).optional(),
    classification: z.enum(ANALYSIS_CLASSIFICATIONS).optional(),
    confidence: z.number().min(0).max(1).optional(),
    limitations: z.array(z.string().trim().min(1).max(300)).max(5).optional(),
    claims: z
      .array(
        z.object({
          knowledgeId: idSchema,
          claim: z.string().trim().min(1).max(LIMITS.summaryMax),
        }),
      )
      .max(6)
      .optional(),
  })
  .refine((value) => value.fromKnowledgeId !== value.toKnowledgeId, {
    message: 'A knowledge entry cannot relate to itself.',
  })

const hitSchema = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  type: knowledgeTypeSchema,
  sourceIds: z.array(z.string()),
  topicIds: z.array(z.string()),
})

export const searchOutput = z.object({
  results: z.array(hitSchema),
  nextCursor: z.string().optional(),
})

const sourceOutput = z.object({
  id: z.string(),
  type: sourceTypeSchema,
  title: z.string(),
  authors: z.array(z.string()).optional(),
  url: z.string().optional(),
  publisher: z.string().optional(),
  publishedAt: z.string().optional(),
  accessedAt: z.string().optional(),
  description: z.string().optional(),
  metadata: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional(),
  originalSourceIds: z.array(z.string()).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const topicOutput = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  aliases: z.array(z.string()).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const citedClaim = z.object({
  knowledgeId: z.string(),
  claim: z.string(),
})

const relationshipOutput = z.object({
  id: z.string(),
  fromKnowledgeId: z.string(),
  toKnowledgeId: z.string(),
  type: relationshipTypeSchema,
  description: z.string().optional(),
  classification: z.enum(ANALYSIS_CLASSIFICATIONS).optional(),
  confidence: z.number().optional(),
  limitations: z.array(z.string()).optional(),
  claims: z.array(citedClaim).optional(),
  recordedBy: z.literal('chatgpt').optional(),
  createdAt: z.string(),
})

const knowledgeOutput = z.object({
  id: z.string(),
  type: knowledgeTypeSchema,
  title: z.string(),
  content: z.string(),
  summary: z.string(),
  sourceIds: z.array(z.string()),
  topicIds: z.array(z.string()),
  provenance: provenanceSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const knowledgeOutputSchema = z.object({
  knowledge: knowledgeOutput,
  sources: z.array(sourceOutput),
  topics: z.array(topicOutput),
  relationships: z.array(relationshipOutput),
})

const contextOriginalSource = z.object({
  id: z.string(),
  type: sourceTypeSchema,
  title: z.string(),
  authors: z.array(z.string()).optional(),
  url: z.string().optional(),
})

const contextSource = z.object({
  id: z.string(),
  type: sourceTypeSchema,
  title: z.string(),
  url: z.string().optional(),
  originalSources: z.array(contextOriginalSource).optional(),
})

const contextTopic = z.object({
  id: z.string(),
  name: z.string(),
  aliases: z.array(z.string()).optional(),
})

export const contextOutput = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      type: knowledgeTypeSchema,
      title: z.string(),
      summary: z.string(),
      sourceIds: z.array(z.string()),
      topicIds: z.array(z.string()),
      provenance: provenanceSchema,
      sources: z.array(contextSource),
      topics: z.array(contextTopic),
    }),
  ),
  relationships: z.array(relationshipOutput),
  related: z.array(
    z.object({
      relationship: relationshipOutput,
      knowledge: z.object({
        id: z.string(),
        type: knowledgeTypeSchema,
        title: z.string(),
        summary: z.string(),
      }),
    }),
  ),
})

const recordStatus = z.enum(['created', 'reused', 'conflict'])

export const saveOutput = z.object({
  source: z.object({
    id: z.string(),
    title: z.string(),
    status: z.enum(['created', 'reused']),
  }),
  knowledge: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      status: recordStatus,
    }),
  ),
})

export const updateOutput = knowledgeOutput

export const relationshipResultOutput = z.object({
  relationship: relationshipOutput,
  status: z.enum(['created', 'reused']),
})

export const upsertSourceOutput = z.object({
  source: sourceOutput,
  status: z.enum(['created', 'reused']),
})

export const upsertTopicOutput = z.object({
  topic: topicOutput,
  status: z.enum(['created', 'reused']),
})

export const candidateInput = z
  .object({
    knowledgeId: idSchema.optional().describe('The entry whose related entries you want.'),
    query: z.string().trim().min(1).max(LIMITS.queryMax).optional(),
    topicIds: z
      .array(idSchema)
      .max(LIMITS.maxTopicIds)
      .optional()
      .describe('Also scan these topics. A shared topic alone is not a hit.'),
    limit: z.number().int().min(1).max(LIMITS.searchMax).optional(),
  })
  .refine((value) => value.knowledgeId !== undefined || value.query !== undefined, {
    message: 'Provide a knowledge id or a query.',
  })

const citedSource = z.object({
  id: z.string(),
  title: z.string(),
  authors: z.array(z.string()).optional(),
})

const proposalStatus = z.enum(PROPOSAL_STATUSES)

const relationshipProposal = z.object({
  id: z.string(),
  status: proposalStatus,
  fromKnowledgeId: z.string(),
  toKnowledgeId: z.string(),
  type: relationshipTypeSchema,
  description: z.string(),
  rationale: z.string(),
  knowledgeIds: z.tuple([z.string(), z.string()]),
  sourceIds: z.array(z.string()),
  sources: z.array(citedSource),
  classification: z.enum(ANALYSIS_CLASSIFICATIONS).optional(),
  claims: z.array(citedClaim).optional(),
  limitations: z.array(z.string()).optional(),
  confidence: z.number().optional(),
  recordedBy: z.literal('chatgpt').optional(),
  createdRelationshipId: z.string().optional(),
})

const synthesisProposal = z.object({
  id: z.string(),
  status: proposalStatus,
  title: z.string(),
  summary: z.string(),
  content: z.string(),
  topicIds: z.array(z.string()),
  knowledgeIds: z.array(z.string()).min(2).max(6),
  sourceIds: z.array(z.string()),
  sources: z.array(citedSource),
  claimKind: z.literal('derived'),
  rationale: z.string(),
  limitations: z.array(z.string()).optional(),
  confidence: z.number().optional(),
  recordedBy: z.literal('chatgpt').optional(),
  createdKnowledgeId: z.string().optional(),
})

export const analysisRunOutput = z.object({
  id: z.string(),
  status: z.enum(ANALYSIS_STATUSES),
  scope: z.object({
    topicIds: z.array(z.string()),
    knowledgeIds: z.array(z.string()),
  }),
  connections: z.array(
    z.object({
      id: z.string(),
      knowledgeIds: z.tuple([z.string(), z.string()]),
      sharedTokens: z.array(z.string()),
      topicIds: z.array(z.string()),
      crossTopic: z.boolean(),
      alreadyLinked: z.boolean(),
      existingRelationshipId: z.string().optional(),
      rationale: z.string(),
      sources: z.array(citedSource),
    }),
  ),
  relationshipProposals: z.array(relationshipProposal),
  contradictions: z.array(
    z.object({
      id: z.string(),
      category: z.enum(CONTRADICTION_CATEGORIES),
      knowledgeIds: z.tuple([z.string(), z.string()]),
      evidence: z.string(),
      rationale: z.string(),
      sourceIds: z.array(z.string()),
      sources: z.array(citedSource),
    }),
  ),
  authorComparisons: z.array(
    z.object({
      id: z.string(),
      knowledgeIds: z.tuple([z.string(), z.string()]),
      stance: z.enum(COMPARISON_STANCES),
      sharedAssumptions: z.array(z.string()),
      statements: z.array(
        z.object({
          author: z.string(),
          knowledgeId: z.string(),
          sourceIds: z.array(z.string()),
          originalSourceIds: z.array(z.string()),
          claimKind: claimKindSchema.optional(),
          summary: z.string(),
        }),
      ),
      rationale: z.string(),
      sources: z.array(citedSource),
    }),
  ),
  syntheses: z.array(synthesisProposal),
  entries: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        content: z.string(),
        summary: z.string(),
        topicIds: z.array(z.string()),
        topics: z.array(z.object({ id: z.string(), name: z.string() })),
        sourceIds: z.array(z.string()),
        originalSourceIds: z.array(z.string()),
        authors: z.array(z.string()),
        claimKind: claimKindSchema.optional(),
        publishedAt: z.string().optional(),
        sources: z.array(citedSource),
      }),
    )
    .optional(),
  links: z
    .array(
      z.object({
        id: z.string(),
        fromKnowledgeId: z.string(),
        toKnowledgeId: z.string(),
        type: relationshipTypeSchema,
      }),
    )
    .optional(),
  model: z.string(),
  error: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  startedAt: z.string().optional(),
  completedAt: z.string().optional(),
})

export const candidateOutput = z.object({
  results: z.array(
    hitSchema.extend({
      sharedTokens: z.array(z.string()),
      score: z.number(),
    }),
  ),
})

export const startAnalysisInput = z
  .object({
    knowledgeIds: z.array(idSchema).max(LIMITS.maxAnalysisSeeds).optional(),
    topicIds: z.array(idSchema).max(3).optional(),
  })
  .refine((value) => (value.knowledgeIds?.length ?? 0) > 0 || (value.topicIds?.length ?? 0) > 0, {
    message: 'Provide knowledge ids or a topic.',
  })

const runIdField = idSchema
  .optional()
  .describe(
    'Analysis run id from list_analyses or start_analysis. A proposal id from that run also resolves to the run. A knowledge id does not.',
  )

const runIdAlias = idSchema.optional().describe('Alias of runId.')

export const analysisRunIdInput = z
  .object({
    runId: runIdField,
    id: runIdAlias,
  })
  .refine((value) => value.runId !== undefined || value.id !== undefined, {
    message: 'Provide a run id.',
  })

export const listAnalysisInput = z.object({
  limit: z.number().int().min(1).max(LIMITS.searchMax).optional(),
})

export const listAnalysisOutput = z.object({
  runs: z.array(analysisRunOutput),
})

export const reviewProposalInput = z
  .object({
    runId: runIdField,
    id: runIdAlias,
    proposalId: idSchema.describe('The proposal id on the run. Not the run id.'),
    decision: z.enum(['accept', 'reject', 'revise']),
    title: z.string().trim().min(1).max(LIMITS.titleMax).optional(),
    summary: z.string().trim().min(1).max(LIMITS.summaryMax).optional(),
    content: z.string().trim().min(1).max(LIMITS.contentMax).optional(),
  })
  .refine((value) => value.runId !== undefined || value.id !== undefined, {
    message: 'Provide a run id.',
  })
  .refine(
    (value) =>
      value.decision !== 'revise' ||
      value.title !== undefined ||
      value.summary !== undefined ||
      value.content !== undefined,
    { message: 'Provide a field to revise.' },
  )

const judgmentInput = z.object({
  knowledgeIds: z.tuple([idSchema, idSchema]),
  classification: z.enum(ANALYSIS_CLASSIFICATIONS),
  rationale: z.string().trim().min(40).max(LIMITS.rationaleMax),
  claims: z
    .array(
      z.object({
        knowledgeId: idSchema,
        claim: z.string().trim().min(1).max(LIMITS.summaryMax),
      }),
    )
    .min(2)
    .max(6),
  limitations: z.array(z.string().trim().min(1).max(300)).max(5),
  confidence: z.number().min(0).max(1),
})

const recordedSynthesisInput = z
  .object({
    title: z.string().trim().min(1).max(LIMITS.titleMax),
    summary: z.string().trim().min(1).max(LIMITS.summaryMax),
    content: z.string().trim().min(1).max(LIMITS.contentMax),
    knowledgeIds: z.array(idSchema).min(2).max(6),
    rationale: z.string().trim().min(40).max(LIMITS.rationaleMax),
    limitations: z.array(z.string().trim().min(1).max(300)).max(5).optional(),
    confidence: z.number().min(0).max(1).optional(),
  })
  .refine((value) => !/^synthesis\s*:/i.test(value.title), {
    message: 'Use a title that states the conclusion.',
  })

export const recordAnalysisInput = z
  .object({
    runId: runIdField,
    id: runIdAlias,
    judgments: z.array(judgmentInput).max(LIMITS.maxAnalysisProposals).optional(),
    syntheses: z.array(recordedSynthesisInput).max(LIMITS.maxAnalysisSyntheses).optional(),
    authorComparisons: z
      .array(
        z.object({
          knowledgeIds: z.tuple([idSchema, idSchema]),
          stance: z.enum(COMPARISON_STANCES),
          rationale: z.string().trim().min(40).max(LIMITS.rationaleMax),
        }),
      )
      .max(LIMITS.maxAnalysisComparisons)
      .optional(),
  })
  .refine((value) => value.runId !== undefined || value.id !== undefined, {
    message: 'Provide a run id.',
  })
  .refine(
    (value) =>
      (value.judgments?.length ?? 0) > 0 ||
      (value.syntheses?.length ?? 0) > 0 ||
      (value.authorComparisons?.length ?? 0) > 0,
    { message: 'Provide a judgment or a synthesis.' },
  )

export const analysisSettingsInput = z.object({
  enabled: z.boolean(),
  batchSize: z.number().int().min(1).max(LIMITS.analysisBatchMax).optional(),
})

export const analysisSettingsOutput = z.object({
  enabled: z.boolean(),
  batchSize: z.number(),
  updatedAt: z.string(),
})
