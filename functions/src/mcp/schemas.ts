import { z } from 'zod'

import {
  ID_PATTERN,
  KNOWLEDGE_TYPES,
  LIMITS,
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

const provenanceSchema = z.object({
  origin: z.string(),
  sourceReference: z.string().optional(),
  page: z.string().optional(),
  chapter: z.string().optional(),
  location: z.string().optional(),
})

const provenanceInputSchema = z
  .object({
    origin: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    sourceReference: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    page: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    chapter: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
    location: z.string().trim().min(1).max(LIMITS.provenanceMax).optional(),
  })
  .optional()

const knowledgeDraftSchema = z.object({
  type: knowledgeTypeSchema,
  title: z.string().trim().min(1).max(LIMITS.titleMax),
  content: z.string().trim().min(1).max(LIMITS.contentMax),
  summary: z.string().trim().min(1).max(LIMITS.summaryMax),
  provenance: provenanceInputSchema,
  topicIds: z.array(idSchema).max(LIMITS.maxTopicIds).optional(),
})

export const searchInput = z.object({
  query: z.string().trim().min(1).max(LIMITS.queryMax).describe('All terms must match.'),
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

export const knowledgeIdInput = z.object({
  knowledgeId: idSchema,
})

export const contextInput = z.object({
  query: z.string().trim().min(1).max(LIMITS.queryMax),
  topicIds: z.array(idSchema).max(LIMITS.maxTopicIds).optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(LIMITS.searchMax)
    .optional()
    .describe('Default 5. Maximum 20.'),
})

export const saveDiscussionInput = z.object({
  source: z.object({
    type: z.literal('discussion'),
    title: z.string().trim().min(1).max(LIMITS.titleMax),
    description: z.string().trim().min(1).max(LIMITS.descriptionMax).optional(),
  }),
  knowledge: z.array(knowledgeDraftSchema).min(1).max(LIMITS.maxKnowledgePerSave),
})

export const updateKnowledgeInput = z
  .object({
    knowledgeId: idSchema,
    title: z.string().trim().min(1).max(LIMITS.titleMax).optional(),
    content: z.string().trim().min(1).max(LIMITS.contentMax).optional(),
    summary: z.string().trim().min(1).max(LIMITS.summaryMax).optional(),
    topicIds: z.array(idSchema).max(LIMITS.maxTopicIds).optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.content !== undefined ||
      value.summary !== undefined ||
      value.topicIds !== undefined,
    { message: 'Provide at least one field to update.' },
  )

export const createRelationshipInput = z
  .object({
    fromKnowledgeId: idSchema,
    toKnowledgeId: idSchema,
    type: relationshipTypeSchema,
    description: z.string().trim().min(1).max(LIMITS.relationshipDescriptionMax).optional(),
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
  createdAt: z.string(),
  updatedAt: z.string(),
})

const topicOutput = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const relationshipOutput = z.object({
  id: z.string(),
  fromKnowledgeId: z.string(),
  toKnowledgeId: z.string(),
  type: relationshipTypeSchema,
  description: z.string().optional(),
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

const contextSource = z.object({
  id: z.string(),
  type: sourceTypeSchema,
  title: z.string(),
  url: z.string().optional(),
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
    }),
  ),
  relationships: z.array(relationshipOutput),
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
