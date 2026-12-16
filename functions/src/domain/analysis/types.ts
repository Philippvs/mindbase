import type {
  ANALYSIS_CLASSIFICATIONS,
  COMPARISON_STANCES,
  CONTRADICTION_CATEGORIES,
  ANALYSIS_STATUSES,
  PROPOSAL_STATUSES,
} from '../limits'
import type { CitedClaim, ClaimKind, RelationshipType } from '../types'

export type AnalysisStatus = (typeof ANALYSIS_STATUSES)[number]
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number]
export type ContradictionCategory = (typeof CONTRADICTION_CATEGORIES)[number]
export type ComparisonStance = (typeof COMPARISON_STANCES)[number]
export type AnalysisClassification = (typeof ANALYSIS_CLASSIFICATIONS)[number]

export interface CitedSource {
  id: string
  title: string
  authors?: string[]
}

export interface AnalysisTopic {
  id: string
  name: string
}

/** One knowledge entry prepared for ChatGPT. Sources are copied, never invented. */
export interface AnalysisStatement {
  id: string
  title: string
  content: string
  summary: string
  topicIds: string[]
  topics: AnalysisTopic[]
  sourceIds: string[]
  originalSourceIds: string[]
  authors: string[]
  claimKind?: ClaimKind
  publishedAt?: string
  sources: CitedSource[]
}

export interface KnownLink {
  id: string
  fromKnowledgeId: string
  toKnowledgeId: string
  type: RelationshipType
}

export interface AnalysisScope {
  topicIds: string[]
  knowledgeIds: string[]
}

export interface ConnectionFinding {
  id: string
  knowledgeIds: [string, string]
  sharedTokens: string[]
  topicIds: string[]
  crossTopic: boolean
  alreadyLinked: boolean
  existingRelationshipId?: string
  rationale: string
  sources: CitedSource[]
}

export interface RelationshipProposal {
  id: string
  status: ProposalStatus
  fromKnowledgeId: string
  toKnowledgeId: string
  type: RelationshipType
  description: string
  rationale: string
  knowledgeIds: [string, string]
  sourceIds: string[]
  sources: CitedSource[]
  classification?: AnalysisClassification
  claims?: CitedClaim[]
  limitations?: string[]
  confidence?: number
  recordedBy?: 'chatgpt'
  createdRelationshipId?: string
}

export interface ContradictionFinding {
  id: string
  category: ContradictionCategory
  knowledgeIds: [string, string]
  evidence: string
  rationale: string
  sourceIds: string[]
  sources: CitedSource[]
}

export interface AuthorStatement {
  author: string
  knowledgeId: string
  sourceIds: string[]
  originalSourceIds: string[]
  claimKind?: ClaimKind
  summary: string
}

export interface AuthorComparison {
  id: string
  knowledgeIds: [string, string]
  stance: ComparisonStance
  sharedAssumptions: string[]
  statements: AuthorStatement[]
  rationale: string
  sources: CitedSource[]
}

export interface SynthesisProposal {
  id: string
  status: ProposalStatus
  title: string
  summary: string
  content: string
  topicIds: string[]
  knowledgeIds: string[]
  sourceIds: string[]
  sources: CitedSource[]
  claimKind: 'derived'
  rationale: string
  limitations?: string[]
  confidence?: number
  recordedBy?: 'chatgpt'
  createdKnowledgeId?: string
}

export interface AnalysisRun {
  id: string
  status: AnalysisStatus
  scope: AnalysisScope
  connections: ConnectionFinding[]
  relationshipProposals: RelationshipProposal[]
  contradictions: ContradictionFinding[]
  authorComparisons: AuthorComparison[]
  syntheses: SynthesisProposal[]
  /** Full entries for the model. Loaded on read. Not stored on the run document. */
  entries?: AnalysisStatement[]
  /** Links that already exist between the compared entries. */
  links?: KnownLink[]
  model: string
  error?: string
  createdAt: string
  updatedAt: string
  startedAt?: string
  completedAt?: string
}

export interface AnalysisSettings {
  enabled: boolean
  batchSize: number
  updatedAt: string
}

export interface AnalysisQueueItem {
  knowledgeId: string
  topicIds: string[]
  enqueuedAt: string
  attempts: number
}

export interface AnalysisDraft {
  connections: ConnectionFinding[]
  relationshipProposals: RelationshipProposal[]
  contradictions: ContradictionFinding[]
  authorComparisons: AuthorComparison[]
  syntheses: SynthesisProposal[]
}
