export const LIMITS = {
  searchDefault: 5,
  searchMax: 20,
  scanPageSize: 20,
  maxCandidates: 100,
  maxQueryTokens: 8,
  maxTokens: 200,
  maxTokenLength: 48,
  minTokenLength: 2,
  maxKnowledgePerSave: 10,
  maxSourceIds: 10,
  maxTopicIds: 10,
  maxAuthors: 10,
  maxAliases: 20,
  maxMetadataEntries: 20,
  titleMax: 200,
  summaryMax: 500,
  contentMax: 8000,
  descriptionMax: 1000,
  provenanceMax: 200,
  relationshipDescriptionMax: 500,
  metadataKeyMax: 40,
  metadataValueMax: 200,
  urlMax: 2000,
  idMax: 128,
  queryMax: 200,
  cursorMax: 500,
  maxRelationshipsReturned: 20,
  maxContextSources: 20,
  maxAnalysisSeeds: 10,
  maxAnalysisEntries: 12,
  maxAnalysisConnections: 15,
  maxAnalysisProposals: 15,
  maxAnalysisContradictions: 10,
  maxAnalysisComparisons: 8,
  maxAnalysisSyntheses: 5,
  maxCitedSources: 4,
  analysisBatchDefault: 5,
  analysisBatchMax: 10,
  analysisQueueClaim: 20,
  analysisAttempts: 3,
  candidateProbes: 4,
  minSharedTokenLength: 5,
  rationaleMax: 500,
} as const

export const ID_PATTERN = /^[A-Za-z0-9_-]+$/

export const KNOWLEDGE_TYPES = [
  'finding',
  'principle',
  'hypothesis',
  'interpretation',
  'question',
  'observation',
] as const

export const SOURCE_TYPES = [
  'book',
  'article',
  'study',
  'podcast',
  'discussion',
  'note',
  'project',
  'other',
] as const

export const RELATIONSHIP_TYPES = [
  'supports',
  'contradicts',
  'extends',
  'applies_to',
  'related_to',
  'derived_from',
] as const

/** How a statement sits against its source. This is not the knowledge type. */
export const CLAIM_KINDS = ['direct', 'interpretation', 'derived', 'unverified'] as const

export const ANALYSIS_STATUSES = ['pending', 'running', 'completed', 'failed'] as const

export const PROPOSAL_STATUSES = ['proposed', 'accepted', 'rejected'] as const

export const CONTRADICTION_CATEGORIES = [
  'direct',
  'perspective',
  'context',
  'temporal',
  'definition',
] as const

export const COMPARISON_STANCES = [
  'aligned',
  'complementary',
  'contradictory',
  'different_scope',
  'distinct',
  'uncertain',
] as const

/** ChatGPT assigns these. Mindbase stores them and does not infer them. */
export const ANALYSIS_CLASSIFICATIONS = [
  'aligned',
  'complementary',
  'contradictory',
  'different_scope',
] as const

export const ANALYSIS_MODEL = 'chatgpt-mcp'

/** A source that can be the original work behind a discussion or a note. */
export const ORIGINAL_SOURCE_TYPES = [
  'book',
  'article',
  'study',
  'podcast',
  'project',
  'other',
] as const
