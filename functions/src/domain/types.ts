import type {
  ANALYSIS_CLASSIFICATIONS,
  CLAIM_KINDS,
  KNOWLEDGE_TYPES,
  RELATIONSHIP_TYPES,
  SOURCE_TYPES,
} from './limits'

export type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number]
export type SourceType = (typeof SOURCE_TYPES)[number]
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number]
export type ClaimKind = (typeof CLAIM_KINDS)[number]
export type AnalysisClassification = (typeof ANALYSIS_CLASSIFICATIONS)[number]
export type RecordStatus = 'created' | 'reused' | 'conflict'

export interface CitedClaim {
  knowledgeId: string
  claim: string
}

export interface Provenance {
  origin: string
  sourceReference?: string
  page?: string
  chapter?: string
  location?: string
  claimKind?: ClaimKind
}

export interface Source {
  id: string
  type: SourceType
  title: string
  authors?: string[]
  url?: string
  publisher?: string
  publishedAt?: string
  accessedAt?: string
  description?: string
  metadata?: Record<string, string | number | boolean | null>
  /** Set on a discussion or a note. Ids of original sources, not other discussions. */
  originalSourceIds?: string[]
  createdAt: string
  updatedAt: string
}

export interface StoredSource extends Source {
  dedupeKey: string
}

export interface Knowledge {
  id: string
  type: KnowledgeType
  title: string
  content: string
  summary: string
  sourceIds: string[]
  topicIds: string[]
  provenance: Provenance
  createdAt: string
  updatedAt: string
}

export interface StoredKnowledge extends Knowledge {
  dedupeKey: string
  contentHash: string
}

export interface Topic {
  id: string
  name: string
  description?: string
  aliases?: string[]
  createdAt: string
  updatedAt: string
}

export interface StoredTopic extends Topic {
  dedupeKey: string
  aliasKeys?: string[]
}

export interface Relationship {
  id: string
  fromKnowledgeId: string
  toKnowledgeId: string
  type: RelationshipType
  description?: string
  classification?: AnalysisClassification
  confidence?: number
  limitations?: string[]
  claims?: CitedClaim[]
  /** Set when ChatGPT recorded the judgment. A direct link can omit it. */
  recordedBy?: 'chatgpt'
  createdAt: string
}

export type StoredRelationship = Relationship

export interface SearchIndexEntry {
  id: string
  entityType: 'knowledge'
  entityId: string
  title: string
  summary: string
  tokens: string[]
  knowledgeType: KnowledgeType
  topicIds: string[]
  sourceIds: string[]
  updatedAt: string
}

export interface KnowledgeHit {
  id: string
  title: string
  summary: string
  type: KnowledgeType
  sourceIds: string[]
  topicIds: string[]
}

export interface SearchPage {
  results: KnowledgeHit[]
  nextCursor?: string
}
