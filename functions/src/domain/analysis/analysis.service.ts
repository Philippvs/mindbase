import { DomainError } from '../../shared/errors'
import { newId, sha256 } from '../../shared/hash'
import { definedFields, parseInput } from '../../shared/validation'
import { ANALYSIS_MODEL, LIMITS, ORIGINAL_SOURCE_TYPES } from '../limits'
import type { KnowledgeDetail } from '../knowledge/knowledge.service'
import type { MindbaseRepository } from '../repository'
import type { RelationshipService } from '../relationships/relationship.service'
import type { SearchService } from '../search/search.service'
import type { SaveDiscussionResult } from '../discussion/saveDiscussion'
import type { CitedClaim, RelationshipType, SourceType } from '../types'
import {
  analysisRunIdSchema,
  analysisSettingsInputSchema,
  listAnalysisSchema,
  recordAnalysisSchema,
  reviewProposalSchema,
  startAnalysisSchema,
} from './recordSchema'
import type {
  AnalysisClassification,
  AnalysisQueueItem,
  AnalysisRun,
  AnalysisScope,
  AnalysisSettings,
  AnalysisStatement,
  AuthorComparison,
  CitedSource,
  ComparisonStance,
  ConnectionFinding,
  KnownLink,
  RelationshipProposal,
  SynthesisProposal,
} from './types'

const FAILED = 'The analysis could not be completed.'

/**
 * Reads and writes knowledge through the same services the MCP tools call.
 * start prepares context. ChatGPT records judgments. A proposal stays on the
 * analysis run until review accepts it. Shared words never become a judgment.
 */
export class AnalysisService {
  constructor(
    private readonly repo: MindbaseRepository,
    private readonly search: SearchService,
    private readonly knowledge: KnowledgeServicePort,
    private readonly relationships: RelationshipService,
    private readonly save: (input: unknown) => Promise<SaveDiscussionResult>,
    private readonly now: () => Date,
  ) {}

  async getSettings(): Promise<AnalysisSettings> {
    return this.repo.getAnalysisSettings()
  }

  async setSettings(input: unknown): Promise<AnalysisSettings> {
    const parsed = parseInput(analysisSettingsInputSchema, input)
    const current = await this.repo.getAnalysisSettings()
    const settings: AnalysisSettings = {
      enabled: parsed.enabled,
      batchSize: parsed.batchSize ?? current.batchSize,
      updatedAt: this.now().toISOString(),
    }
    await this.repo.saveAnalysisSettings(settings)
    return settings
  }

  async list(input: unknown = {}): Promise<{ runs: AnalysisRun[] }> {
    const parsed = parseInput(listAnalysisSchema, input)
    const runs = await this.repo.listAnalysisRuns(parsed.limit ?? LIMITS.searchMax)
    return { runs }
  }

  async get(input: unknown): Promise<AnalysisRun> {
    const parsed = parseInput(analysisRunIdSchema, input)
    return this.withEntries(await this.loadRun(parsed.runId))
  }

  async record(input: unknown): Promise<AnalysisRun> {
    const parsed = parseInput(recordAnalysisSchema, input)
    const run = await this.loadRun(parsed.runId)
    if (run.status !== 'completed') {
      throw new DomainError('validation', 'Record judgments on a completed analysis.')
    }
    const statements = await this.statementsFor(run.scope.knowledgeIds)
    const byId = new Map(statements.map((item) => [item.id, item]))
    let next = run
    for (const judgment of parsed.judgments) {
      next = this.applyJudgment(next, judgment, byId)
    }
    for (const synthesis of parsed.syntheses) {
      next = this.applySynthesis(next, synthesis, byId)
    }
    for (const comparison of parsed.authorComparisons) {
      next = this.applyComparison(next, comparison, byId)
    }
    return this.saveRun({ ...next, updatedAt: this.now().toISOString() })
  }

  async start(input: unknown): Promise<AnalysisRun> {
    const parsed = parseInput(startAnalysisSchema, input)
    const timestamp = this.now().toISOString()
    const run: AnalysisRun = {
      id: newId(),
      status: 'pending',
      scope: {
        topicIds: parsed.topicIds ?? [],
        knowledgeIds: parsed.knowledgeIds ?? [],
      },
      connections: [],
      relationshipProposals: [],
      contradictions: [],
      authorComparisons: [],
      syntheses: [],
      model: ANALYSIS_MODEL,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await this.repo.saveAnalysisRun(run)

    try {
      const startedAt = this.now().toISOString()
      await this.repo.saveAnalysisRun({
        ...run,
        status: 'running',
        startedAt,
        updatedAt: startedAt,
      })
      const collected = await this.collect(parsed)
      const completedAt = this.now().toISOString()
      const completed: AnalysisRun = {
        ...run,
        connections: [],
        relationshipProposals: [],
        contradictions: [],
        authorComparisons: [],
        syntheses: [],
        links: collected.links,
        status: 'completed',
        scope: collected.scope,
        startedAt,
        completedAt,
        updatedAt: completedAt,
      }
      return this.saveRun(completed)
    } catch (error) {
      const failed = this.failedRun(run, error)
      await this.repo.saveAnalysisRun(failed)
      if (error instanceof DomainError && error.code === 'not_found') throw error
      return failed
    }
  }

  async review(input: unknown): Promise<AnalysisRun> {
    const parsed = parseInput(reviewProposalSchema, input)
    const run = await this.get({ runId: parsed.runId })
    if (run.status !== 'completed') {
      throw new DomainError('validation', 'Review a completed analysis.')
    }

    const relationship = run.relationshipProposals.find((item) => item.id === parsed.proposalId)
    const synthesis = run.syntheses.find((item) => item.id === parsed.proposalId)
    if (!relationship && !synthesis) throw new DomainError('not_found', 'Proposal was not found.')

    const decision = parsed.decision
    if (decision === 'revise') {
      if (!synthesis) throw new DomainError('validation', 'Only a synthesis can be edited.')
      return this.saveRun(
        replaceSynthesis(run, reviseSynthesis(synthesis, parsed), this.now().toISOString()),
      )
    }

    if (relationship) return this.reviewRelationship(run, relationship, decision)
    if (!synthesis) throw new DomainError('not_found', 'Proposal was not found.')
    return this.reviewSynthesis(run, synthesis, {
      decision,
      title: parsed.title,
      summary: parsed.summary,
      content: parsed.content,
    })
  }

  private async reviewRelationship(
    run: AnalysisRun,
    proposal: RelationshipProposal,
    decision: 'accept' | 'reject',
  ): Promise<AnalysisRun> {
    if (proposal.status === 'accepted') return run
    if (proposal.status === 'rejected') {
      throw new DomainError('conflict', 'This proposal was rejected.')
    }
    if (decision === 'reject') {
      return this.saveRun(
        replaceRelationship(run, { ...proposal, status: 'rejected' }, this.now().toISOString()),
      )
    }

    const created = await this.relationships.applyAccepted({
      fromKnowledgeId: proposal.fromKnowledgeId,
      toKnowledgeId: proposal.toKnowledgeId,
      type: proposal.type,
      description: proposal.description,
      classification: proposal.classification,
      confidence: proposal.confidence,
      limitations: proposal.limitations,
      claims: proposal.claims,
      recordedBy: proposal.recordedBy,
    })
    return this.saveRun(
      replaceRelationship(
        run,
        { ...proposal, status: 'accepted', createdRelationshipId: created.id },
        this.now().toISOString(),
      ),
    )
  }

  private async reviewSynthesis(
    run: AnalysisRun,
    proposal: SynthesisProposal,
    parsed: { decision: 'accept' | 'reject'; title?: string; summary?: string; content?: string },
  ): Promise<AnalysisRun> {
    if (proposal.status === 'accepted') return run
    if (proposal.status === 'rejected') {
      throw new DomainError('conflict', 'This proposal was rejected.')
    }
    const next = reviseSynthesis(proposal, parsed)
    if (parsed.decision === 'reject') {
      return this.saveRun(
        replaceSynthesis(run, { ...next, status: 'rejected' }, this.now().toISOString()),
      )
    }

    const originalSourceIds = await this.originalSourceIds(next.sourceIds)
    const saved = await this.save({
      source: definedFields({
        type: 'discussion' as const,
        title: `Analysis synthesis ${next.id}`,
        description: 'Accepted analysis synthesis. The finding is derived.',
        originalSourceIds: originalSourceIds.length > 0 ? originalSourceIds : undefined,
      }),
      knowledge: [
        {
          type: 'interpretation' as const,
          title: next.title,
          content: next.content,
          summary: next.summary,
          topicIds: next.topicIds,
          provenance: definedFields({
            origin: 'analysis',
            sourceReference: next.knowledgeIds.join(',').slice(0, LIMITS.provenanceMax),
            location: next.sourceIds.join(',').slice(0, LIMITS.provenanceMax) || undefined,
            claimKind: 'derived' as const,
          }),
        },
      ],
    })
    const stored = saved.knowledge[0]
    if (!stored || stored.status === 'conflict') {
      throw new DomainError(
        'conflict',
        'An entry with this title already exists and was not overwritten.',
      )
    }
    return this.saveRun(
      replaceSynthesis(
        run,
        { ...next, status: 'accepted', createdKnowledgeId: stored.id },
        this.now().toISOString(),
      ),
    )
  }

  private async originalSourceIds(ids: readonly string[]): Promise<string[]> {
    const sources = await this.repo.getSources(ids)
    return sources
      .filter((source) => isOriginal(source.type))
      .map((source) => source.id)
      .slice(0, LIMITS.maxSourceIds)
  }

  private async collect(parsed: {
    knowledgeIds?: string[]
    topicIds?: string[]
  }): Promise<{ scope: AnalysisScope; links: KnownLink[] }> {
    let seedIds = parsed.knowledgeIds ?? []
    if (seedIds.length === 0) {
      const topicId = parsed.topicIds?.[0]
      if (!topicId) throw new DomainError('validation', 'Provide knowledge ids or a topic.')
      const page = await this.repo.scanIndexByTopic({ topicId, limit: LIMITS.maxAnalysisSeeds })
      seedIds = page.entries.map((entry) => entry.entityId)
    } else {
      const found: string[] = []
      for (const id of seedIds) {
        const item = await this.repo.getKnowledge(id)
        if (item) found.push(item.id)
      }
      if (found.length === 0) throw new DomainError('not_found', 'Knowledge was not found.')
      seedIds = found
    }

    const ids = new Set(seedIds.slice(0, LIMITS.maxAnalysisEntries))
    for (const seedId of seedIds) {
      if (ids.size >= LIMITS.maxAnalysisEntries) break
      const page = await this.search.findCandidates({
        knowledgeId: seedId,
        topicIds: parsed.topicIds,
        limit: 8,
      })
      for (const hit of page.results) {
        if (ids.size >= LIMITS.maxAnalysisEntries) break
        ids.add(hit.id)
      }
    }

    const statements = await this.statementsFor([...ids])
    const links = await this.loadLinks(statements.map((item) => item.id))
    return {
      links,
      scope: {
        topicIds: parsed.topicIds ?? [],
        knowledgeIds: statements.map((item) => item.id).slice(0, LIMITS.maxAnalysisEntries),
      },
    }
  }

  private async statementsFor(ids: readonly string[]): Promise<AnalysisStatement[]> {
    const statements: AnalysisStatement[] = []
    for (const id of ids) {
      const statement = await this.loadStatement(id)
      if (statement) statements.push(statement)
    }
    return statements
  }

  private async loadStatement(id: string): Promise<AnalysisStatement | null> {
    try {
      return toStatement(await this.knowledge.get({ knowledgeId: id }))
    } catch (error) {
      if (error instanceof DomainError && error.code === 'not_found') return null
      throw error
    }
  }

  private async loadLinks(ids: readonly string[]): Promise<KnownLink[]> {
    const byId = new Map<string, KnownLink>()
    for (let index = 0; index < ids.length; index += 10) {
      const page = await this.repo.listRelationshipsTouching(ids.slice(index, index + 10))
      for (const link of page) {
        byId.set(link.id, {
          id: link.id,
          fromKnowledgeId: link.fromKnowledgeId,
          toKnowledgeId: link.toKnowledgeId,
          type: link.type,
        })
      }
    }
    return [...byId.values()]
  }

  private failedRun(run: AnalysisRun, error: unknown): AnalysisRun {
    const message = error instanceof DomainError ? error.message : FAILED
    return {
      ...run,
      status: 'failed',
      error: message.slice(0, LIMITS.rationaleMax),
      completedAt: this.now().toISOString(),
      updatedAt: this.now().toISOString(),
    }
  }

  private async saveRun(run: AnalysisRun): Promise<AnalysisRun> {
    const stored: AnalysisRun = { ...run }
    delete stored.entries
    await this.repo.saveAnalysisRun(stored)
    return this.withEntries(stored)
  }

  private async withEntries(run: AnalysisRun): Promise<AnalysisRun> {
    return { ...run, entries: await this.statementsFor(run.scope.knowledgeIds) }
  }

  private applyJudgment(
    run: AnalysisRun,
    judgment: {
      knowledgeIds: [string, string]
      classification: AnalysisClassification
      rationale: string
      claims: CitedClaim[]
      limitations: string[]
      confidence: number
    },
    byId: Map<string, AnalysisStatement>,
  ): AnalysisRun {
    const ids = orderedIds(judgment.knowledgeIds[0], judgment.knowledgeIds[1])
    const left = requireStatement(byId, ids[0], run)
    const right = requireStatement(byId, ids[1], run)
    requireClaims(ids, judgment.claims)
    const type = relationshipTypeFor(judgment.classification)
    const sources = cite(left, right)
    const existingLink = linkBetween(run.links ?? [], left.id, right.id)
    const connection = recordedConnection(
      run.id,
      left,
      right,
      judgment.rationale,
      sources,
      existingLink,
    )
    const withConnection = replaceConnection(run, connection)
    const matches = withConnection.relationshipProposals.filter(
      (item) => pairKey(item.knowledgeIds) === pairKey(ids),
    )
    if (
      matches.some(
        (item) => item.status === 'accepted' && item.classification === judgment.classification,
      )
    ) {
      return withConnection
    }
    if (
      matches.some(
        (item) => item.status === 'rejected' && item.classification === judgment.classification,
      )
    ) {
      throw new DomainError('conflict', 'This proposal was rejected.')
    }
    const proposed = matches.find((item) => item.status === 'proposed')
    const proposal: RelationshipProposal = {
      id: proposed?.id ?? stableId(['judgment', run.id, ids[0], ids[1], judgment.classification]),
      status: 'proposed',
      fromKnowledgeId: ids[0],
      toKnowledgeId: ids[1],
      type,
      description: clip(judgment.rationale, LIMITS.relationshipDescriptionMax),
      rationale: clip(judgment.rationale, LIMITS.rationaleMax),
      knowledgeIds: ids,
      sourceIds: sourceIdsOf(left, right),
      sources,
      classification: judgment.classification,
      claims: judgment.claims,
      limitations: judgment.limitations,
      confidence: judgment.confidence,
      recordedBy: 'chatgpt',
    }
    if (!proposed && withConnection.relationshipProposals.length >= LIMITS.maxAnalysisProposals) {
      throw new DomainError(
        'validation',
        'This analysis already has the maximum number of proposals.',
      )
    }
    const rest = withConnection.relationshipProposals.filter((item) => item.id !== proposal.id)
    return { ...withConnection, relationshipProposals: [...rest, proposal] }
  }

  private applySynthesis(
    run: AnalysisRun,
    synthesis: {
      title: string
      summary: string
      content: string
      knowledgeIds: string[]
      rationale: string
      limitations?: string[]
      confidence?: number
    },
    byId: Map<string, AnalysisStatement>,
  ): AnalysisRun {
    const ids = [...synthesis.knowledgeIds].sort((left, right) => left.localeCompare(right))
    const statements = ids.map((id) => requireStatement(byId, id, run))
    const id = stableId(['synthesis', run.id, ...ids])
    const existing = run.syntheses.find((item) => pairKey(item.knowledgeIds) === pairKey(ids))
    if (existing?.status === 'accepted') return run
    if (existing?.status === 'rejected') {
      throw new DomainError('conflict', 'This proposal was rejected.')
    }
    if (!existing && run.syntheses.length >= LIMITS.maxAnalysisSyntheses) {
      throw new DomainError(
        'validation',
        'This analysis already has the maximum number of syntheses.',
      )
    }
    const sources = citeMany(statements)
    const sourceIds = sourceIdsOfMany(statements)
    const proposal: SynthesisProposal = {
      id: existing?.id ?? id,
      status: 'proposed',
      title: synthesis.title,
      summary: synthesis.summary,
      content: withProvenance(synthesis.content, ids, sourceIds),
      topicIds: [...new Set(statements.flatMap((item) => item.topicIds))].slice(
        0,
        LIMITS.maxTopicIds,
      ),
      knowledgeIds: ids,
      sourceIds,
      sources,
      claimKind: 'derived',
      rationale: clip(synthesis.rationale, LIMITS.rationaleMax),
      ...definedFields({
        limitations: synthesis.limitations,
        confidence: synthesis.confidence,
      }),
      recordedBy: 'chatgpt',
    }
    const rest = run.syntheses.filter((item) => pairKey(item.knowledgeIds) !== pairKey(ids))
    return { ...run, syntheses: [...rest, proposal] }
  }

  private applyComparison(
    run: AnalysisRun,
    comparison: { knowledgeIds: [string, string]; stance: ComparisonStance; rationale: string },
    byId: Map<string, AnalysisStatement>,
  ): AnalysisRun {
    const ids = orderedIds(comparison.knowledgeIds[0], comparison.knowledgeIds[1])
    const left = requireStatement(byId, ids[0], run)
    const right = requireStatement(byId, ids[1], run)
    if (run.authorComparisons.length >= LIMITS.maxAnalysisComparisons) {
      const known = run.authorComparisons.some(
        (item) => pairKey(item.knowledgeIds) === pairKey(ids),
      )
      if (!known) {
        throw new DomainError(
          'validation',
          'This analysis already has the maximum number of author comparisons.',
        )
      }
    }
    const next: AuthorComparison = {
      id: stableId(['authors', run.id, ids[0], ids[1]]),
      knowledgeIds: ids,
      stance: comparison.stance,
      sharedAssumptions: [],
      statements: [authorView(left), authorView(right)],
      rationale: clip(comparison.rationale, LIMITS.rationaleMax),
      sources: cite(left, right),
    }
    const rest = run.authorComparisons.filter((item) => pairKey(item.knowledgeIds) !== pairKey(ids))
    return { ...run, authorComparisons: [...rest, next] }
  }

  /**
   * The run document id is the analysis id. Proposal, connection, contradiction,
   * and comparison ids live on that document and are not document ids.
   * A caller that passes one of those ids still resolves the parent run.
   * Knowledge ids are not analysis ids.
   */
  private async loadRun(id: string): Promise<AnalysisRun> {
    const direct = await this.repo.getAnalysisRun(id)
    if (direct) return direct
    const recent = await this.repo.listAnalysisRuns(LIMITS.searchMax)
    const found = recent.find((run) => runOwnsChild(run, id))
    if (!found) throw new DomainError('not_found', 'Analysis was not found.')
    return found
  }
}

interface KnowledgeServicePort {
  get(input: unknown): Promise<KnowledgeDetail>
}

export async function enqueueNewKnowledge(
  repo: MindbaseRepository,
  created: readonly AnalysisQueueItem[],
): Promise<void> {
  if (created.length === 0) return
  const settings = await repo.getAnalysisSettings()
  if (!settings.enabled) return
  await repo.enqueueAnalysis(created)
}

function toStatement(detail: KnowledgeDetail): AnalysisStatement {
  const originals = detail.sources.filter((source) => isOriginal(source.type))
  const cited = (originals.length > 0 ? originals : detail.sources).slice(0, LIMITS.maxCitedSources)
  const publishedAt = cited.find((source) => source.publishedAt)?.publishedAt
  return {
    id: detail.knowledge.id,
    title: detail.knowledge.title,
    content: detail.knowledge.content,
    summary: detail.knowledge.summary,
    topicIds: detail.knowledge.topicIds,
    topics: detail.topics.map((topic) => ({ id: topic.id, name: topic.name })),
    sourceIds: detail.knowledge.sourceIds,
    originalSourceIds: originals.map((source) => source.id),
    authors: [...new Set(cited.flatMap((source) => source.authors ?? []))],
    ...definedFields({ claimKind: detail.knowledge.provenance.claimKind, publishedAt }),
    sources: cited.map((source) =>
      definedFields({ id: source.id, title: source.title, authors: source.authors }),
    ),
  }
}

function isOriginal(type: SourceType): boolean {
  return (ORIGINAL_SOURCE_TYPES as readonly string[]).includes(type)
}

function reviseSynthesis(
  proposal: SynthesisProposal,
  patch: { title?: string; summary?: string; content?: string },
): SynthesisProposal {
  return {
    ...proposal,
    title: patch.title ?? proposal.title,
    summary: patch.summary ?? proposal.summary,
    content: patch.content ?? proposal.content,
  }
}

function replaceRelationship(
  run: AnalysisRun,
  proposal: RelationshipProposal,
  updatedAt: string,
): AnalysisRun {
  return {
    ...run,
    relationshipProposals: run.relationshipProposals.map((item) =>
      item.id === proposal.id ? proposal : item,
    ),
    updatedAt,
  }
}

function runOwnsChild(run: AnalysisRun, id: string): boolean {
  return (
    run.relationshipProposals.some((item) => item.id === id) ||
    run.syntheses.some((item) => item.id === id) ||
    run.contradictions.some((item) => item.id === id) ||
    run.connections.some((item) => item.id === id) ||
    run.authorComparisons.some((item) => item.id === id)
  )
}

function replaceSynthesis(
  run: AnalysisRun,
  proposal: SynthesisProposal,
  updatedAt: string,
): AnalysisRun {
  return {
    ...run,
    syntheses: run.syntheses.map((item) => (item.id === proposal.id ? proposal : item)),
    updatedAt,
  }
}

function requireStatement(
  byId: Map<string, AnalysisStatement>,
  id: string,
  run: AnalysisRun,
): AnalysisStatement {
  if (!run.scope.knowledgeIds.includes(id)) {
    throw new DomainError('validation', 'Judgments must use entries from this analysis.')
  }
  const statement = byId.get(id)
  if (!statement) throw new DomainError('not_found', 'Knowledge was not found.')
  return statement
}

function requireClaims(ids: readonly string[], claims: readonly CitedClaim[]): void {
  for (const claim of claims) {
    if (!ids.includes(claim.knowledgeId)) {
      throw new DomainError('validation', 'A claim must cite an entry in the judgment.')
    }
  }
  for (const id of ids) {
    if (!claims.some((claim) => claim.knowledgeId === id)) {
      throw new DomainError('validation', 'Cite a claim for each entry.')
    }
  }
}

function relationshipTypeFor(classification: AnalysisClassification): RelationshipType {
  if (classification === 'aligned') return 'supports'
  if (classification === 'complementary') return 'related_to'
  if (classification === 'contradictory') return 'contradicts'
  return 'applies_to'
}

function recordedConnection(
  runId: string,
  left: AnalysisStatement,
  right: AnalysisStatement,
  rationale: string,
  sources: CitedSource[],
  existing?: KnownLink,
): ConnectionFinding {
  const ids = orderedIds(left.id, right.id)
  return {
    id: stableId(['connection', runId, ids[0], ids[1]]),
    knowledgeIds: ids,
    sharedTokens: [],
    topicIds: [...new Set([...left.topicIds, ...right.topicIds])].slice(0, LIMITS.maxTopicIds),
    crossTopic: isCrossTopic(left, right),
    alreadyLinked: existing !== undefined,
    ...definedFields({ existingRelationshipId: existing?.id }),
    rationale: clip(rationale, LIMITS.rationaleMax),
    sources,
  }
}

function replaceConnection(run: AnalysisRun, connection: ConnectionFinding): AnalysisRun {
  const index = run.connections.findIndex(
    (item) => pairKey(item.knowledgeIds) === pairKey(connection.knowledgeIds),
  )
  if (index === -1 && run.connections.length >= LIMITS.maxAnalysisConnections) {
    throw new DomainError(
      'validation',
      'This analysis already has the maximum number of connections.',
    )
  }
  const connections = [...run.connections]
  if (index === -1) connections.push(connection)
  else connections[index] = connection
  return { ...run, connections }
}

function authorView(statement: AnalysisStatement) {
  const author = statement.authors.join(', ').slice(0, 400)
  return {
    author: author.length > 0 ? author : 'Not recorded',
    knowledgeId: statement.id,
    sourceIds: statement.sourceIds,
    originalSourceIds: statement.originalSourceIds,
    summary: statement.summary,
    ...definedFields({ claimKind: statement.claimKind }),
  }
}

function cite(left: AnalysisStatement, right: AnalysisStatement): CitedSource[] {
  return citeMany([left, right])
}

function citeMany(statements: readonly AnalysisStatement[]): CitedSource[] {
  const byId = new Map<string, CitedSource>()
  for (const source of statements.flatMap((item) => item.sources)) {
    if (!byId.has(source.id)) byId.set(source.id, source)
  }
  return [...byId.values()].slice(0, LIMITS.maxCitedSources)
}

function sourceIdsOf(left: AnalysisStatement, right: AnalysisStatement): string[] {
  return sourceIdsOfMany([left, right])
}

function sourceIdsOfMany(statements: readonly AnalysisStatement[]): string[] {
  const originals = statements.flatMap((item) => item.originalSourceIds)
  const ids = originals.length > 0 ? originals : statements.flatMap((item) => item.sourceIds)
  return [...new Set(ids)].slice(0, LIMITS.maxSourceIds)
}

function withProvenance(
  content: string,
  ids: readonly string[],
  sourceIds: readonly string[],
): string {
  const line = `Derived from knowledge ${ids.join(' and ')}. Original sources: ${sourceIds.join(', ') || 'none'}. Claim kind: derived. The authors did not state it.`
  const combined = ids.every((id) => content.includes(id)) ? content : `${content} ${line}`
  return combined.length <= LIMITS.contentMax ? combined : combined.slice(0, LIMITS.contentMax)
}

function orderedIds(left: string, right: string): [string, string] {
  return left <= right ? [left, right] : [right, left]
}

function pairKey(ids: readonly string[]): string {
  return [...ids].sort((left, right) => left.localeCompare(right)).join(':')
}

function stableId(parts: readonly string[]): string {
  return sha256([...parts].sort().join('\n')).slice(0, 32)
}

function clip(value: string, max: number): string {
  const trimmed = value.trim().replace(/\s+/g, ' ')
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max)
}

function linkBetween(
  links: readonly KnownLink[],
  leftId: string,
  rightId: string,
): KnownLink | undefined {
  return links.find(
    (link) =>
      (link.fromKnowledgeId === leftId && link.toKnowledgeId === rightId) ||
      (link.fromKnowledgeId === rightId && link.toKnowledgeId === leftId),
  )
}

function isCrossTopic(left: AnalysisStatement, right: AnalysisStatement): boolean {
  if (left.topicIds.length === 0 || right.topicIds.length === 0) return false
  const rightTopics = new Set(right.topicIds)
  return left.topicIds.every((id) => !rightTopics.has(id))
}
