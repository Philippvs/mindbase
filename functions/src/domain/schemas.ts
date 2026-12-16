import * as v from 'valibot'

import {
  ANALYSIS_CLASSIFICATIONS,
  CLAIM_KINDS,
  ID_PATTERN,
  KNOWLEDGE_TYPES,
  LIMITS,
  RELATIONSHIP_TYPES,
  SOURCE_TYPES,
} from './limits'

const text = (max: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(max))

const optionalText = (max: number) => v.optional(text(max))

export const idSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.maxLength(LIMITS.idMax),
  v.regex(ID_PATTERN, 'Use an id made of letters, numbers, hyphens, or underscores.'),
)

const idList = (max: number, min = 0) =>
  v.pipe(
    v.array(idSchema),
    v.minLength(min),
    v.maxLength(max),
    v.check((ids: string[]) => new Set(ids).size === ids.length, 'Ids must be unique.'),
  )

export const knowledgeTypeSchema = v.picklist(KNOWLEDGE_TYPES)
export const sourceTypeSchema = v.picklist(SOURCE_TYPES)
export const relationshipTypeSchema = v.picklist(RELATIONSHIP_TYPES)
export const claimKindSchema = v.picklist(CLAIM_KINDS)

const metadataValueSchema = v.union([
  v.pipe(v.string(), v.maxLength(LIMITS.metadataValueMax)),
  v.pipe(v.number(), v.finite()),
  v.boolean(),
  v.null(),
])

const metadataSchema = v.optional(
  v.pipe(
    v.record(
      v.pipe(
        v.string(),
        v.minLength(1),
        v.maxLength(LIMITS.metadataKeyMax),
        v.regex(
          /^[A-Za-z0-9_-]+$/u,
          'Metadata keys must be letters, numbers, hyphens, or underscores.',
        ),
      ),
      metadataValueSchema,
    ),
    v.check(
      (value) => Object.keys(value).length <= LIMITS.maxMetadataEntries,
      `Use at most ${LIMITS.maxMetadataEntries} metadata entries.`,
    ),
  ),
)

const dateSchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(40),
  v.check((value) => !Number.isNaN(Date.parse(value)), 'Use an ISO date.'),
)

const provenanceSchema = v.object({
  origin: text(LIMITS.provenanceMax),
  sourceReference: optionalText(LIMITS.provenanceMax),
  page: optionalText(LIMITS.provenanceMax),
  chapter: optionalText(LIMITS.provenanceMax),
  location: optionalText(LIMITS.provenanceMax),
  claimKind: v.optional(claimKindSchema),
})

const provenanceInputSchema = v.optional(
  v.object({
    origin: optionalText(LIMITS.provenanceMax),
    sourceReference: optionalText(LIMITS.provenanceMax),
    page: optionalText(LIMITS.provenanceMax),
    chapter: optionalText(LIMITS.provenanceMax),
    location: optionalText(LIMITS.provenanceMax),
    claimKind: v.optional(claimKindSchema),
  }),
)

const provenancePatchSchema = v.pipe(
  v.object({
    origin: optionalText(LIMITS.provenanceMax),
    sourceReference: optionalText(LIMITS.provenanceMax),
    page: optionalText(LIMITS.provenanceMax),
    chapter: optionalText(LIMITS.provenanceMax),
    location: optionalText(LIMITS.provenanceMax),
    claimKind: v.optional(claimKindSchema),
  }),
  v.check(
    (value) =>
      value.origin !== undefined ||
      value.sourceReference !== undefined ||
      value.page !== undefined ||
      value.chapter !== undefined ||
      value.location !== undefined ||
      value.claimKind !== undefined,
    'Provide a provenance field.',
  ),
)

export const sourceInputSchema = v.object({
  type: sourceTypeSchema,
  title: text(LIMITS.titleMax),
  authors: v.optional(v.pipe(v.array(text(120)), v.minLength(1), v.maxLength(LIMITS.maxAuthors))),
  url: v.optional(v.pipe(v.string(), v.trim(), v.url(), v.maxLength(LIMITS.urlMax))),
  publisher: optionalText(200),
  publishedAt: v.optional(dateSchema),
  accessedAt: v.optional(dateSchema),
  description: optionalText(LIMITS.descriptionMax),
  metadata: metadataSchema,
  originalSourceIds: v.optional(idList(LIMITS.maxSourceIds)),
})

const aliasListSchema = v.optional(
  v.pipe(v.array(text(LIMITS.titleMax)), v.maxLength(LIMITS.maxAliases)),
)

export const topicInputSchema = v.object({
  name: text(LIMITS.titleMax),
  description: optionalText(LIMITS.descriptionMax),
  aliases: aliasListSchema,
})

export const knowledgeDraftSchema = v.object({
  type: knowledgeTypeSchema,
  title: text(LIMITS.titleMax),
  content: text(LIMITS.contentMax),
  summary: text(LIMITS.summaryMax),
  provenance: provenanceInputSchema,
  topicIds: v.optional(idList(LIMITS.maxTopicIds)),
})

export const saveDiscussionSchema = v.object({
  source: v.object({
    type: v.literal('discussion'),
    title: text(LIMITS.titleMax),
    description: optionalText(LIMITS.descriptionMax),
    originalSourceIds: v.optional(idList(LIMITS.maxSourceIds)),
  }),
  knowledge: v.pipe(
    v.array(knowledgeDraftSchema),
    v.minLength(1),
    v.maxLength(LIMITS.maxKnowledgePerSave),
  ),
})

export const updateKnowledgeSchema = v.pipe(
  v.object({
    knowledgeId: idSchema,
    title: v.optional(text(LIMITS.titleMax)),
    content: v.optional(text(LIMITS.contentMax)),
    summary: v.optional(text(LIMITS.summaryMax)),
    topicIds: v.optional(idList(LIMITS.maxTopicIds)),
    sourceIds: v.optional(idList(LIMITS.maxSourceIds, 1)),
    provenance: v.optional(provenancePatchSchema),
  }),
  v.check(
    (value) =>
      value.title !== undefined ||
      value.content !== undefined ||
      value.summary !== undefined ||
      value.topicIds !== undefined ||
      value.sourceIds !== undefined ||
      value.provenance !== undefined,
    'Provide at least one field to update.',
  ),
)

export const setOriginalSourcesSchema = v.object({
  sourceId: idSchema,
  originalSourceIds: idList(LIMITS.maxSourceIds),
})

const citedClaimSchema = v.object({
  knowledgeId: idSchema,
  claim: text(LIMITS.summaryMax),
})

const relationshipDetailsSchema = {
  description: optionalText(LIMITS.relationshipDescriptionMax),
  classification: v.optional(v.picklist(ANALYSIS_CLASSIFICATIONS)),
  confidence: v.optional(v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1))),
  limitations: v.optional(v.pipe(v.array(text(300)), v.maxLength(5))),
  claims: v.optional(v.pipe(v.array(citedClaimSchema), v.maxLength(6))),
  recordedBy: v.optional(v.literal('chatgpt')),
}

export const createRelationshipSchema = v.pipe(
  v.object({
    fromKnowledgeId: idSchema,
    toKnowledgeId: idSchema,
    type: relationshipTypeSchema,
    ...relationshipDetailsSchema,
  }),
  v.check(
    (value) => value.fromKnowledgeId !== value.toKnowledgeId,
    'A knowledge entry cannot relate to itself.',
  ),
)

const limitSchema = v.optional(
  v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(LIMITS.searchMax)),
)

export const candidateInputSchema = v.pipe(
  v.object({
    knowledgeId: v.optional(idSchema),
    query: v.optional(text(LIMITS.queryMax)),
    topicIds: v.optional(idList(LIMITS.maxTopicIds)),
    limit: limitSchema,
  }),
  v.check(
    (value) => value.knowledgeId !== undefined || value.query !== undefined,
    'Provide a knowledge id or a query.',
  ),
)

export const searchInputSchema = v.pipe(
  v.object({
    query: v.optional(text(LIMITS.queryMax)),
    topicIds: v.optional(idList(LIMITS.maxTopicIds)),
    types: v.optional(
      v.pipe(v.array(knowledgeTypeSchema), v.minLength(1), v.maxLength(KNOWLEDGE_TYPES.length)),
    ),
    limit: limitSchema,
    cursor: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(LIMITS.cursorMax))),
  }),
  v.check(
    (value) => value.query !== undefined || (value.topicIds?.length ?? 0) > 0,
    'Provide a query or a topic.',
  ),
)

export const contextInputSchema = v.pipe(
  v.object({
    query: v.optional(text(LIMITS.queryMax)),
    topicIds: v.optional(idList(LIMITS.maxTopicIds)),
    limit: limitSchema,
  }),
  v.check(
    (value) => value.query !== undefined || (value.topicIds?.length ?? 0) > 0,
    'Provide a query or a topic.',
  ),
)

export const knowledgeIdSchema = v.object({
  knowledgeId: idSchema,
})

export const storedSourceSchema = v.object({
  ...sourceInputSchema.entries,
  id: idSchema,
  dedupeKey: v.pipe(v.string(), v.minLength(64), v.maxLength(64)),
  createdAt: v.pipe(v.string(), v.minLength(20), v.maxLength(40)),
  updatedAt: v.pipe(v.string(), v.minLength(20), v.maxLength(40)),
})

export const storedKnowledgeSchema = v.object({
  id: idSchema,
  type: knowledgeTypeSchema,
  title: text(LIMITS.titleMax),
  content: text(LIMITS.contentMax),
  summary: text(LIMITS.summaryMax),
  sourceIds: idList(LIMITS.maxSourceIds, 1),
  topicIds: idList(LIMITS.maxTopicIds),
  provenance: provenanceSchema,
  dedupeKey: v.pipe(v.string(), v.minLength(64), v.maxLength(64)),
  contentHash: v.pipe(v.string(), v.minLength(64), v.maxLength(64)),
  createdAt: v.pipe(v.string(), v.minLength(20), v.maxLength(40)),
  updatedAt: v.pipe(v.string(), v.minLength(20), v.maxLength(40)),
})

export const storedTopicSchema = v.object({
  id: idSchema,
  name: text(LIMITS.titleMax),
  description: optionalText(LIMITS.descriptionMax),
  aliases: aliasListSchema,
  aliasKeys: v.optional(
    v.pipe(v.array(v.pipe(v.string(), v.length(64))), v.maxLength(LIMITS.maxAliases)),
  ),
  dedupeKey: v.pipe(v.string(), v.minLength(64), v.maxLength(64)),
  createdAt: v.pipe(v.string(), v.minLength(20), v.maxLength(40)),
  updatedAt: v.pipe(v.string(), v.minLength(20), v.maxLength(40)),
})

export const storedRelationshipSchema = v.object({
  id: idSchema,
  fromKnowledgeId: idSchema,
  toKnowledgeId: idSchema,
  type: relationshipTypeSchema,
  ...relationshipDetailsSchema,
  createdAt: v.pipe(v.string(), v.minLength(20), v.maxLength(40)),
})

export const searchIndexSchema = v.object({
  id: idSchema,
  entityType: v.literal('knowledge'),
  entityId: idSchema,
  title: text(LIMITS.titleMax),
  summary: text(LIMITS.summaryMax),
  tokens: v.pipe(
    v.array(
      v.pipe(v.string(), v.minLength(LIMITS.minTokenLength), v.maxLength(LIMITS.maxTokenLength)),
    ),
    v.minLength(1),
    v.maxLength(LIMITS.maxTokens),
  ),
  knowledgeType: knowledgeTypeSchema,
  topicIds: idList(LIMITS.maxTopicIds),
  sourceIds: idList(LIMITS.maxSourceIds, 1),
  updatedAt: v.pipe(v.string(), v.minLength(20), v.maxLength(40)),
})
