import { DomainError } from '../../shared/errors'
import { definedFields, parseInput } from '../../shared/validation'
import { LIMITS } from '../limits'
import type { MindbaseRepository } from '../repository'
import { candidateInputSchema, contextInputSchema, searchInputSchema } from '../schemas'
import type {
  Knowledge,
  KnowledgeHit,
  Provenance,
  Relationship,
  SearchIndexEntry,
  SearchPage,
  Source,
  StoredTopic,
} from '../types'
import { decodeCursor, encodeCursor, queryFingerprint } from './cursor'
import { tokenize } from './tokenizer'

export interface ContextSource {
  id: string
  type: Source['type']
  title: string
  url?: string
  originalSources?: Array<Pick<Source, 'id' | 'type' | 'title' | 'authors' | 'url'>>
}

export interface ContextTopic {
  id: string
  name: string
  aliases?: string[]
}

export interface ContextItem {
  id: string
  type: Knowledge['type']
  title: string
  summary: string
  sourceIds: string[]
  topicIds: string[]
  provenance: Provenance
  sources: ContextSource[]
  topics: ContextTopic[]
}

export interface ContextNeighbor {
  relationship: Relationship
  knowledge: Pick<Knowledge, 'id' | 'type' | 'title' | 'summary'>
}

export interface ContextResult {
  items: ContextItem[]
  relationships: Relationship[]
  related: ContextNeighbor[]
}

export interface CandidateHit extends KnowledgeHit {
  sharedTokens: string[]
  score: number
}

export interface CandidatePage {
  results: CandidateHit[]
}

/**
 * Lexical AND search over the per-user index.
 *
 * One Firestore query uses array-contains on the longest query token, ordered
 * by updatedAt then id, both descending. Remaining tokens, topics, and types
 * are filtered in memory. A request reads at most {@link LIMITS.maxCandidates}
 * index documents. This is not semantic search. Words past the token cap, and
 * different word forms, do not match.
 */
export class SearchService {
  constructor(private readonly repo: MindbaseRepository) {}

  async search(input: unknown): Promise<SearchPage> {
    const parsed = parseInput(searchInputSchema, input)
    const tokens = parsed.query ? tokenize(parsed.query) : []
    if (parsed.query && tokens.length === 0) {
      throw new DomainError('validation', 'The query has no searchable terms.')
    }
    if (tokens.length > LIMITS.maxQueryTokens) {
      throw new DomainError('validation', `Use at most ${LIMITS.maxQueryTokens} search terms.`)
    }

    const topicIds = parsed.topicIds ?? []
    const types = parsed.types ?? []
    const limit = parsed.limit ?? LIMITS.searchDefault
    const fingerprint = queryFingerprint({ tokens, topicIds, types })
    const cursor = parsed.cursor ? decodeCursor(parsed.cursor, fingerprint) : undefined
    const topicId = topicIds[0]
    if (tokens.length === 0 && !topicId) {
      throw new DomainError('validation', 'Provide a query or a topic.')
    }

    return this.collect({
      tokens,
      topicIds,
      types,
      limit,
      fingerprint,
      cursor,
      scan: (after, pageSize) =>
        tokens.length > 0
          ? this.repo.scanIndex({ token: selectiveToken(tokens), after, limit: pageSize })
          : this.repo.scanIndexByTopic({ topicId: topicId ?? '', after, limit: pageSize }),
    })
  }

  /**
   * Partial-overlap candidates. `search` keeps a hit only when every query term
   * matches, so it misses a related entry that shares only the distinctive terms.
   * This reads the same index, scores shared terms, and still requires overlap.
   * A shared topic alone is not a hit.
   */
  async findCandidates(input: unknown): Promise<CandidatePage> {
    const parsed = parseInput(candidateInputSchema, input)
    const exclude = parsed.knowledgeId
    const topicIds = parsed.topicIds ?? []
    let seedTokens: string[] = parsed.query ? tokenize(parsed.query) : []
    if (parsed.query && seedTokens.length === 0) {
      throw new DomainError('validation', 'The query has no searchable terms.')
    }
    if (parsed.knowledgeId) {
      const knowledge = await this.repo.getKnowledge(parsed.knowledgeId)
      if (!knowledge) throw new DomainError('not_found', 'Knowledge was not found.')
      seedTokens = unique([
        ...seedTokens,
        ...tokenize(`${knowledge.title}\n${knowledge.summary}\n${knowledge.content}`),
      ])
      for (const topicId of knowledge.topicIds) {
        if (!topicIds.includes(topicId)) topicIds.push(topicId)
      }
    }

    const probes = distinctive(seedTokens).slice(0, LIMITS.candidateProbes)
    const found = new Map<string, SearchIndexEntry>()
    let scanned = 0
    for (const token of probes) {
      if (scanned >= LIMITS.maxCandidates) break
      const page = await this.repo.scanIndex({ token, limit: LIMITS.scanPageSize })
      scanned += page.entries.length
      for (const entry of page.entries) {
        if (entry.entityId !== exclude) found.set(entry.entityId, entry)
      }
    }
    for (const topicId of topicIds.slice(0, LIMITS.maxTopicIds)) {
      if (scanned >= LIMITS.maxCandidates) break
      const page = await this.repo.scanIndexByTopic({ topicId, limit: LIMITS.scanPageSize })
      scanned += page.entries.length
      for (const entry of page.entries) {
        if (entry.entityId !== exclude) found.set(entry.entityId, entry)
      }
    }

    const ranked = [...found.values()].flatMap((entry) => {
      const shared = seedTokens.filter(
        (token) => token.length >= LIMITS.minSharedTokenLength && entry.tokens.includes(token),
      )
      if (shared.length < 2) return []
      return [{ ...toHit(entry), sharedTokens: shared.slice(0, 8), score: shared.length }]
    })
    ranked.sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    const limit = parsed.limit ?? LIMITS.searchDefault
    return { results: ranked.slice(0, limit) }
  }

  async getContext(input: unknown): Promise<ContextResult> {
    const parsed = parseInput(contextInputSchema, input)
    const page = await this.search({
      query: parsed.query,
      topicIds: parsed.topicIds,
      limit: parsed.limit,
    })
    const ids = page.results.map((hit) => hit.id)
    const knowledge = await this.repo.getKnowledgeMany(ids)
    const byId = new Map(knowledge.map((item) => [item.id, item]))
    const ordered = ids.flatMap((id) => {
      const item = byId.get(id)
      return item ? [item] : []
    })
    const sourceIds = [...new Set(ordered.flatMap((item) => item.sourceIds))].slice(
      0,
      LIMITS.maxContextSources,
    )
    const topicIds = [...new Set(ordered.flatMap((item) => item.topicIds))]
    const [sources, topics, relationships] = await Promise.all([
      this.repo.getSources(sourceIds),
      loadTopics(this.repo, topicIds),
      this.repo.listRelationshipsTouching(ids),
    ])
    const originalIds = [
      ...new Set(sources.flatMap((source) => source.originalSourceIds ?? [])),
    ].filter((id) => !sourceIds.includes(id))
    const originals = await this.repo.getSources(originalIds.slice(0, LIMITS.maxContextSources))
    const sourceById = new Map([...sources, ...originals].map((source) => [source.id, source]))
    const topicById = new Map(topics.map((topic) => [topic.id, topic]))
    const idSet = new Set(ids)
    const linked = relationships
      .filter((item) => idSet.has(item.fromKnowledgeId) && idSet.has(item.toKnowledgeId))
      .slice(0, LIMITS.maxRelationshipsReturned)
    const outside = relationships
      .filter((item) => {
        const fromIn = idSet.has(item.fromKnowledgeId)
        const toIn = idSet.has(item.toKnowledgeId)
        return fromIn !== toIn
      })
      .slice(0, LIMITS.maxRelationshipsReturned)
    const neighborIds = [
      ...new Set(
        outside.map((item) =>
          idSet.has(item.fromKnowledgeId) ? item.toKnowledgeId : item.fromKnowledgeId,
        ),
      ),
    ].slice(0, LIMITS.searchMax)
    const neighbors = await this.repo.getKnowledgeMany(neighborIds)
    const neighborById = new Map(neighbors.map((item) => [item.id, item]))

    return {
      items: ordered.map((item) => ({
        id: item.id,
        type: item.type,
        title: item.title,
        summary: item.summary,
        sourceIds: item.sourceIds,
        topicIds: item.topicIds,
        provenance: definedFields(item.provenance),
        sources: item.sourceIds.flatMap((sourceId) => {
          const source = sourceById.get(sourceId)
          if (!source) return []
          const originalSources = (source.originalSourceIds ?? []).flatMap((originalId) => {
            const original = sourceById.get(originalId)
            return original
              ? [
                  definedFields({
                    id: original.id,
                    type: original.type,
                    title: original.title,
                    authors: original.authors,
                    url: original.url,
                  }),
                ]
              : []
          })
          return [
            definedFields({
              id: source.id,
              type: source.type,
              title: source.title,
              url: source.url,
              originalSources: originalSources.length > 0 ? originalSources : undefined,
            }),
          ]
        }),
        topics: item.topicIds.flatMap((topicId) => {
          const topic = topicById.get(topicId)
          return topic ? [toContextTopic(topic)] : []
        }),
      })),
      relationships: linked,
      related: outside.flatMap((relationship) => {
        const neighborId = idSet.has(relationship.fromKnowledgeId)
          ? relationship.toKnowledgeId
          : relationship.fromKnowledgeId
        const neighbor = neighborById.get(neighborId)
        if (!neighbor) return []
        return [
          {
            relationship,
            knowledge: {
              id: neighbor.id,
              type: neighbor.type,
              title: neighbor.title,
              summary: neighbor.summary,
            },
          },
        ]
      }),
    }
  }

  private async collect(input: {
    tokens: readonly string[]
    topicIds: readonly string[]
    types: readonly string[]
    limit: number
    fingerprint: string
    cursor: { updatedAt: string; id: string } | undefined
    scan: (
      after: { updatedAt: string; id: string } | undefined,
      limit: number,
    ) => Promise<{ entries: SearchIndexEntry[]; exhausted: boolean }>
  }): Promise<SearchPage> {
    const results: KnowledgeHit[] = []
    let position = input.cursor
      ? { updatedAt: input.cursor.updatedAt, id: input.cursor.id }
      : undefined
    let scanned = 0
    let reachedEnd = false

    while (results.length < input.limit && scanned < LIMITS.maxCandidates) {
      const page = await input.scan(position, LIMITS.scanPageSize)
      if (page.entries.length === 0) {
        reachedEnd = true
        break
      }

      let stop = false
      for (let index = 0; index < page.entries.length; index += 1) {
        const entry = page.entries[index]
        if (!entry) continue
        scanned += 1
        position = { updatedAt: entry.updatedAt, id: entry.id }
        if (matches(entry, input.tokens, input.topicIds, input.types)) results.push(toHit(entry))
        const full = results.length >= input.limit || scanned >= LIMITS.maxCandidates
        if (full) {
          if (page.exhausted && index === page.entries.length - 1) reachedEnd = true
          stop = true
          break
        }
      }

      if (!stop && page.exhausted) reachedEnd = true
      if (stop || page.exhausted) break
    }

    const nextCursor =
      !reachedEnd && position
        ? encodeCursor({ fingerprint: input.fingerprint, ...position })
        : undefined
    return nextCursor ? { results, nextCursor } : { results }
  }
}

async function loadTopics(
  repo: { getTopics(ids: readonly string[]): Promise<StoredTopic[]> },
  ids: readonly string[],
): Promise<StoredTopic[]> {
  const topics: StoredTopic[] = []
  for (let index = 0; index < ids.length; index += LIMITS.maxTopicIds) {
    topics.push(...(await repo.getTopics(ids.slice(index, index + LIMITS.maxTopicIds))))
  }
  return topics
}

function toContextTopic(topic: StoredTopic): ContextTopic {
  return definedFields({
    id: topic.id,
    name: topic.name,
    aliases: topic.aliases,
  })
}

function distinctive(tokens: readonly string[]): string[] {
  return [...tokens]
    .filter((token) => token.length >= LIMITS.minSharedTokenLength)
    .sort((left, right) => right.length - left.length || left.localeCompare(right))
}

function unique(tokens: readonly string[]): string[] {
  return [...new Set(tokens)]
}

function selectiveToken(tokens: readonly string[]): string {
  return (
    [...tokens].sort((left, right) => right.length - left.length || left.localeCompare(right))[0] ??
    tokens[0] ??
    ''
  )
}

function matches(
  entry: SearchIndexEntry,
  tokens: readonly string[],
  topicIds: readonly string[],
  types: readonly string[],
): boolean {
  if (!tokens.every((token) => entry.tokens.includes(token))) return false
  if (types.length > 0 && !types.includes(entry.knowledgeType)) return false
  return topicIds.every((topicId) => entry.topicIds.includes(topicId))
}

function toHit(entry: SearchIndexEntry): KnowledgeHit {
  return {
    id: entry.entityId,
    title: entry.title,
    summary: entry.summary,
    type: entry.knowledgeType,
    sourceIds: entry.sourceIds,
    topicIds: entry.topicIds,
  }
}
