import { DomainError } from '../../shared/errors'
import { LIMITS } from '../limits'
import { sourceDedupeKey, topicDedupeKey } from '../identity'
import type { MindbaseServices } from '../services'
import type {
  ClaimKind,
  RelationshipType,
  StoredKnowledge,
  StoredRelationship,
  StoredSource,
  StoredTopic,
} from '../types'
import {
  BACKFILL_NAME,
  type BackfillSpec,
  type BookSpec,
  type RelationshipSpec,
  type UnresolvedItem,
  PRODUCTION_SPEC,
} from './catalog'

export interface BackfillSnapshot {
  knowledge: StoredKnowledge[]
  sources: StoredSource[]
  topics: StoredTopic[]
  relationships: StoredRelationship[]
}

export interface RelationshipReview {
  dangling: Array<{ id: string; reason: string }>
  contradictory: Array<{ knowledgeIds: string[]; types: string[] }>
  multipleTypes: Array<{ knowledgeIds: string[]; types: string[] }>
}

export interface BackfillCounts {
  topicsCreated: number
  topicsReused: number
  sourcesCreated: number
  sourcesReused: number
  knowledgeUpdated: number
  discussionsLinked: number
  claimKindsSet: number
  relationshipsCreated: number
  relationshipsPreserved: number
}

export interface BackfillReport extends BackfillCounts {
  name: typeof BACKFILL_NAME
  dryRun: boolean
  inventory: {
    knowledge: number
    sources: number
    topics: number
    relationships: number
    discussions: number
  }
  unresolved: UnresolvedItem[]
  errors: Array<{ path: string; reason: string }>
  relationshipReview: RelationshipReview
}

interface KnowledgeUpdate {
  id: string
  topicName?: string
  bookTitle?: string
  claimKind?: ClaimKind
}

interface DiscussionLink {
  discussionId: string
  bookTitle: string
}

interface Assessment {
  report: BackfillReport
  links: DiscussionLink[]
  knowledgeUpdates: KnowledgeUpdate[]
  relationshipsToCreate: RelationshipSpec[]
}

export function assessBackfill(
  snapshot: BackfillSnapshot,
  spec: BackfillSpec = PRODUCTION_SPEC,
): BackfillReport {
  return buildAssessment(snapshot, spec).report
}

export async function applyBackfill(
  services: MindbaseServices,
  snapshot: BackfillSnapshot,
  options: { dryRun: boolean; spec?: BackfillSpec },
): Promise<BackfillReport> {
  const spec = options.spec ?? PRODUCTION_SPEC
  const assessment = buildAssessment(snapshot, spec)
  if (options.dryRun) return assessment.report

  const report = assessment.report
  const topicIds = new Map<string, string>()
  let topicsCreated = 0
  let topicsReused = 0
  for (const topic of spec.topics) {
    const result = await services.topics.create({
      name: topic.name,
      description: topic.description,
      aliases: topic.aliases,
    })
    topicIds.set(topic.name, result.topic.id)
    if (result.status === 'created') topicsCreated += 1
    else topicsReused += 1
  }

  const bookIds = new Map<string, string>()
  let sourcesCreated = 0
  let sourcesReused = 0
  for (const book of spec.books) {
    const result = await services.sources.create({
      type: book.type,
      title: book.title,
      authors: book.authors,
    })
    bookIds.set(book.title, result.source.id)
    if (result.status === 'created') sourcesCreated += 1
    else sourcesReused += 1
  }

  const knowledgeById = new Map(snapshot.knowledge.map((item) => [item.id, item]))
  const sourceById = new Map(snapshot.sources.map((item) => [item.id, item]))
  let discussionsLinked = 0
  for (const link of assessment.links) {
    const bookId = bookIds.get(link.bookTitle)
    const discussion = sourceById.get(link.discussionId)
    if (!bookId || !discussion) {
      report.errors.push({
        path: `sources/${link.discussionId}`,
        reason: 'The discussion or the book was not available.',
      })
      continue
    }
    const next = [...(discussion.originalSourceIds ?? [])]
    if (!next.includes(bookId)) next.push(bookId)
    try {
      await services.sources.setOriginalSources({
        sourceId: discussion.id,
        originalSourceIds: next,
      })
      discussionsLinked += 1
    } catch (error) {
      report.errors.push({ path: `sources/${discussion.id}`, reason: errorReason(error) })
    }
  }

  let knowledgeUpdated = 0
  let claimKindsSet = 0
  for (const update of assessment.knowledgeUpdates) {
    const current = knowledgeById.get(update.id)
    if (!current) continue
    const patch: {
      topicIds?: string[]
      sourceIds?: string[]
      provenance?: { claimKind: ClaimKind }
    } = {}
    const topicId = update.topicName ? topicIds.get(update.topicName) : undefined
    if (update.topicName && topicId && current.topicIds.length === 0) patch.topicIds = [topicId]
    const bookId = update.bookTitle ? bookIds.get(update.bookTitle) : undefined
    if (bookId && !current.sourceIds.includes(bookId)) {
      if (current.sourceIds.length >= LIMITS.maxSourceIds) {
        report.errors.push({
          path: `knowledge/${current.id}`,
          reason: 'The entry already has the maximum number of sources.',
        })
      } else {
        patch.sourceIds = [...current.sourceIds, bookId]
      }
    }
    if (update.claimKind && current.provenance.claimKind === undefined) {
      patch.provenance = { claimKind: update.claimKind }
    }
    if (!patch.topicIds && !patch.sourceIds && !patch.provenance) continue
    try {
      await services.knowledge.update({ knowledgeId: current.id, ...patch })
      knowledgeUpdated += 1
      if (patch.provenance) claimKindsSet += 1
    } catch (error) {
      report.errors.push({ path: `knowledge/${current.id}`, reason: errorReason(error) })
    }
  }

  let relationshipsCreated = 0
  let relationshipsPreserved = report.relationshipsPreserved
  for (const relationship of assessment.relationshipsToCreate) {
    try {
      const result = await services.relationships.create({
        fromKnowledgeId: relationship.fromId,
        toKnowledgeId: relationship.toId,
        type: relationship.type,
        description: relationship.description,
      })
      if (result.status === 'created') relationshipsCreated += 1
      else relationshipsPreserved += 1
    } catch (error) {
      report.errors.push({
        path: `relationships/${relationship.fromId}`,
        reason: errorReason(error),
      })
    }
  }

  return {
    ...report,
    dryRun: false,
    topicsCreated,
    topicsReused,
    sourcesCreated,
    sourcesReused,
    knowledgeUpdated,
    discussionsLinked,
    claimKindsSet,
    relationshipsCreated,
    relationshipsPreserved,
  }
}

function buildAssessment(snapshot: BackfillSnapshot, spec: BackfillSpec): Assessment {
  const knowledgeById = new Map(snapshot.knowledge.map((item) => [item.id, item]))
  const sourceById = new Map(snapshot.sources.map((item) => [item.id, item]))
  const unresolved: UnresolvedItem[] = [...spec.held]
  const links: DiscussionLink[] = []
  const knowledgeUpdates: KnowledgeUpdate[] = []
  const relationshipsToCreate: RelationshipSpec[] = []
  let relationshipsPreserved = 0

  const topicNameByMember = new Map<string, string>()
  const ambiguousMembers = new Set<string>()
  for (const topic of spec.topics) {
    for (const memberId of topic.memberIds) {
      if (topicNameByMember.has(memberId)) ambiguousMembers.add(memberId)
      topicNameByMember.set(memberId, topic.name)
    }
  }
  for (const memberId of ambiguousMembers) {
    unresolved.push({
      kind: 'topic',
      path: `knowledge/${memberId}`,
      reason: 'The catalog lists this entry under more than one topic. It was left unchanged.',
    })
  }

  const bookByMember = new Map<string, BookSpec>()
  for (const book of spec.books) {
    for (const memberId of book.memberIds) bookByMember.set(memberId, book)
    const bookKey = sourceDedupeKey(book)
    for (const discussionId of book.discussionIds) {
      const discussion = sourceById.get(discussionId)
      if (!discussion) {
        unresolved.push({
          kind: 'source',
          path: `sources/${discussionId}`,
          reason: `Discussion for "${book.title}" was not in the database. It was not linked.`,
        })
        continue
      }
      if (discussion.type !== 'discussion' && discussion.type !== 'note') {
        unresolved.push({
          kind: 'source',
          path: `sources/${discussionId}`,
          reason: 'This source is not a discussion or a note. It was not linked.',
        })
        continue
      }
      if (!linksToBook(discussion, bookKey, sourceById)) {
        links.push({ discussionId, bookTitle: book.title })
      }
    }
  }

  const claimById = new Map(spec.claimKinds.map((item) => [item.knowledgeId, item]))
  const memberIds = new Set(topicNameByMember.keys())

  for (const memberId of memberIds) {
    const knowledge = knowledgeById.get(memberId)
    if (!knowledge) {
      unresolved.push({
        kind: 'topic',
        path: `knowledge/${memberId}`,
        reason: 'Catalog entry was not in the database. No topic or source was assigned.',
      })
      continue
    }
    const update: KnowledgeUpdate = { id: knowledge.id }
    const topicName = ambiguousMembers.has(memberId) ? undefined : topicNameByMember.get(memberId)
    const topic = topicName ? findTopic(snapshot.topics, topicName) : undefined
    if (topicName && knowledge.topicIds.length === 0) update.topicName = topicName
    else if (
      topicName &&
      knowledge.topicIds.length > 0 &&
      (!topic || !knowledge.topicIds.includes(topic.id))
    ) {
      unresolved.push({
        kind: 'topic',
        path: `knowledge/${knowledge.id}`,
        reason: 'topicIds is already set to other topics. It was left unchanged.',
      })
    }

    const book = bookByMember.get(memberId)
    if (book && !linksToBookId(knowledge, sourceDedupeKey(book), sourceById)) {
      update.bookTitle = book.title
    }

    const claim = claimById.get(memberId)
    if (claim && knowledge.provenance.claimKind === undefined) update.claimKind = claim.claimKind
    else if (
      claim &&
      knowledge.provenance.claimKind &&
      knowledge.provenance.claimKind !== claim.claimKind
    ) {
      unresolved.push({
        kind: 'claimKind',
        path: `knowledge/${knowledge.id}`,
        reason: `claimKind is already ${knowledge.provenance.claimKind}. It was left unchanged.`,
      })
    } else if (!claim && knowledge.provenance.claimKind === undefined) {
      unresolved.push({
        kind: 'claimKind',
        path: `knowledge/${knowledge.id}`,
        reason:
          'No claimKind was set. The audit does not classify this entry with enough certainty.',
      })
    }

    if (update.topicName || update.bookTitle || update.claimKind) knowledgeUpdates.push(update)
  }

  for (const knowledge of snapshot.knowledge) {
    if (memberIds.has(knowledge.id)) continue
    unresolved.push({
      kind: 'topic',
      path: `knowledge/${knowledge.id}`,
      reason: 'No catalog topic matches this entry. It was left unchanged.',
    })
  }

  for (const relationship of spec.relationships) {
    if (!relationship.apply) {
      if (pairExists(snapshot.relationships, relationship.fromId, relationship.toId)) {
        relationshipsPreserved += 1
      }
      unresolved.push({
        kind: 'relationship',
        path: `knowledge/${relationship.fromId}`,
        reason: relationship.skipReason ?? 'This relationship was not created.',
      })
      continue
    }
    const from = knowledgeById.get(relationship.fromId)
    const to = knowledgeById.get(relationship.toId)
    if (!from || !to) {
      unresolved.push({
        kind: 'relationship',
        path: `knowledge/${relationship.fromId}`,
        reason: 'An endpoint is missing. The relationship was not created.',
      })
      continue
    }
    if (pairExists(snapshot.relationships, relationship.fromId, relationship.toId)) {
      relationshipsPreserved += 1
      continue
    }
    relationshipsToCreate.push(relationship)
  }

  const topicsCreated = spec.topics.filter(
    (topic) => !findTopic(snapshot.topics, topic.name),
  ).length
  const sourcesCreated = spec.books.filter(
    (book) => !snapshot.sources.some((source) => source.dedupeKey === sourceDedupeKey(book)),
  ).length

  const report: BackfillReport = {
    name: BACKFILL_NAME,
    dryRun: true,
    inventory: {
      knowledge: snapshot.knowledge.length,
      sources: snapshot.sources.length,
      topics: snapshot.topics.length,
      relationships: snapshot.relationships.length,
      discussions: snapshot.sources.filter((source) => source.type === 'discussion').length,
    },
    topicsCreated,
    topicsReused: spec.topics.length - topicsCreated,
    sourcesCreated,
    sourcesReused: spec.books.length - sourcesCreated,
    knowledgeUpdated: knowledgeUpdates.length,
    discussionsLinked: links.length,
    claimKindsSet: knowledgeUpdates.filter((update) => update.claimKind).length,
    relationshipsCreated: relationshipsToCreate.length,
    relationshipsPreserved,
    unresolved,
    errors: [],
    relationshipReview: reviewRelationships(snapshot),
  }

  return { report, links, knowledgeUpdates, relationshipsToCreate }
}

function findTopic(topics: readonly StoredTopic[], name: string): StoredTopic | undefined {
  const key = topicDedupeKey(name)
  return topics.find((topic) => topic.dedupeKey === key || (topic.aliasKeys ?? []).includes(key))
}

function linksToBook(
  discussion: StoredSource,
  bookKey: string,
  sourceById: ReadonlyMap<string, StoredSource>,
): boolean {
  return (discussion.originalSourceIds ?? []).some(
    (id) => sourceById.get(id)?.dedupeKey === bookKey,
  )
}

function linksToBookId(
  knowledge: StoredKnowledge,
  bookKey: string,
  sourceById: ReadonlyMap<string, StoredSource>,
): boolean {
  return knowledge.sourceIds.some((id) => sourceById.get(id)?.dedupeKey === bookKey)
}

function pairExists(
  relationships: readonly StoredRelationship[],
  fromId: string,
  toId: string,
): boolean {
  return relationships.some(
    (relationship) =>
      (relationship.fromKnowledgeId === fromId && relationship.toKnowledgeId === toId) ||
      (relationship.fromKnowledgeId === toId && relationship.toKnowledgeId === fromId),
  )
}

function reviewRelationships(snapshot: BackfillSnapshot): RelationshipReview {
  const knowledgeIds = new Set(snapshot.knowledge.map((item) => item.id))
  const dangling = snapshot.relationships
    .filter(
      (relationship) =>
        !knowledgeIds.has(relationship.fromKnowledgeId) ||
        !knowledgeIds.has(relationship.toKnowledgeId),
    )
    .map((relationship) => ({
      id: relationship.id,
      reason: 'A relationship endpoint does not exist.',
    }))

  const groups = new Map<string, { ids: string[]; types: Set<RelationshipType> }>()
  for (const relationship of snapshot.relationships) {
    const ids = [relationship.fromKnowledgeId, relationship.toKnowledgeId].sort()
    const key = ids.join('\n')
    const group = groups.get(key) ?? { ids, types: new Set<RelationshipType>() }
    group.types.add(relationship.type)
    groups.set(key, group)
  }

  const contradictory: RelationshipReview['contradictory'] = []
  const multipleTypes: RelationshipReview['multipleTypes'] = []
  for (const group of groups.values()) {
    const types = [...group.types]
    if (types.includes('supports') && types.includes('contradicts')) {
      contradictory.push({ knowledgeIds: group.ids, types })
      continue
    }
    if (types.length > 1) multipleTypes.push({ knowledgeIds: group.ids, types })
  }

  return { dangling, contradictory, multipleTypes }
}

function errorReason(error: unknown): string {
  if (error instanceof DomainError) return error.message
  return 'The update failed.'
}
