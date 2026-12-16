import assert from 'node:assert/strict'
import test from 'node:test'

import { contentHash, knowledgeDedupeKey, sourceDedupeKey } from '../lib/domain/identity.js'
import { PRODUCTION_SPEC, catalogMemberIds } from '../lib/domain/migration/catalog.js'
import { applyBackfill, type BackfillSnapshot } from '../lib/domain/migration/backfill.js'
import type { BackfillSpec } from '../lib/domain/migration/catalog.js'
import { createServices } from '../lib/domain/services.js'
import type { StoredKnowledge, StoredRelationship, StoredSource } from '../lib/domain/types.js'
import { MemoryMindbaseRepository, tickingClock } from './memoryRepository.ts'

const time = '2026-01-01T00:00:00.000Z'

function source(id: string, type: StoredSource['type'], title: string): StoredSource {
  return {
    id,
    type,
    title,
    dedupeKey: sourceDedupeKey({ type, title }),
    createdAt: time,
    updatedAt: time,
  }
}

function knowledge(id: string, sourceId: string, title: string): StoredKnowledge {
  const content = `${title} keeps its original wording.`
  return {
    id,
    type: 'principle',
    title,
    content,
    summary: `${title} in short.`,
    sourceIds: [sourceId],
    topicIds: [],
    provenance: { origin: 'discussion', sourceReference: 'A book title in free text.' },
    dedupeKey: knowledgeDedupeKey('principle', title),
    contentHash: contentHash(content),
    createdAt: time,
    updatedAt: time,
  }
}

const spec: BackfillSpec = {
  topics: [
    {
      name: 'Power and Human Behavior',
      description: 'Macht und Verhalten.',
      aliases: ['Macht'],
      memberIds: ['k-power', 'k-other'],
    },
  ],
  books: [
    {
      type: 'book',
      title: 'The 48 Laws of Power',
      authors: ['Robert Greene'],
      discussionIds: ['d-greene'],
      memberIds: ['k-power', 'k-other'],
    },
  ],
  claimKinds: [
    {
      knowledgeId: 'k-power',
      claimKind: 'derived',
      reason: 'The rule is drawn from the other entry.',
    },
  ],
  relationships: [
    {
      fromId: 'k-power',
      toId: 'k-other',
      type: 'derived_from',
      description: 'Would replace the manual note if it were written again.',
      apply: true,
    },
  ],
  held: [{ kind: 'source', path: 'sources/x-post', reason: 'No URL.' }],
}

function snapshot(): BackfillSnapshot {
  const manual: StoredRelationship = {
    id: 'manual-rel',
    fromKnowledgeId: 'k-power',
    toKnowledgeId: 'k-other',
    type: 'related_to',
    description: 'Manual note.',
    createdAt: time,
  }
  return {
    sources: [source('d-greene', 'discussion', 'Greene talk')],
    knowledge: [
      knowledge('k-power', 'd-greene', 'Loyalty'),
      knowledge('k-other', 'd-greene', 'Narrative'),
      knowledge('k-extra', 'd-greene', 'Unmapped'),
    ],
    topics: [],
    relationships: [manual],
  }
}

test('the production catalog assigns 37 entries once and keeps uncertain sources out', () => {
  const ids = catalogMemberIds()
  assert.equal(ids.length, 37)
  assert.equal(new Set(ids).size, 37)
  assert.equal(PRODUCTION_SPEC.topics.length, 4)
  assert.equal(PRODUCTION_SPEC.books.length, 2)
  assert.equal(PRODUCTION_SPEC.relationships.filter((item) => item.apply).length, 18)
  assert.equal(PRODUCTION_SPEC.books[1]?.authors.length, 2)
  assert.ok(PRODUCTION_SPEC.held.some((item) => item.reason.includes('keine URL')))
})

test('a dry run writes nothing and a second apply does not duplicate', async () => {
  const repo = new MemoryMindbaseRepository()
  const initial = snapshot()
  repo.seed(initial)
  const api = createServices(repo, tickingClock())

  const preview = await applyBackfill(api, initial, { dryRun: true, spec })
  assert.equal(preview.dryRun, true)
  assert.equal(preview.topicsCreated, 1)
  assert.equal(preview.sourcesCreated, 1)
  assert.equal(preview.discussionsLinked, 1)
  assert.equal(preview.knowledgeUpdated, 2)
  assert.equal(preview.claimKindsSet, 1)
  assert.equal(preview.relationshipsCreated, 0)
  assert.equal(preview.relationshipsPreserved, 1)
  assert.equal(repo.dump().topics.length, 0)
  assert.equal(repo.dump().sources.length, 1)

  const first = await applyBackfill(api, initial, { dryRun: false, spec })
  assert.equal(first.dryRun, false)
  assert.equal(first.topicsCreated, 1)
  assert.equal(first.sourcesCreated, 1)
  assert.equal(first.discussionsLinked, 1)
  assert.equal(first.knowledgeUpdated, 2)
  assert.equal(first.claimKindsSet, 1)
  assert.equal(first.relationshipsCreated, 0)

  const stored = repo.dump()
  const power = stored.knowledge.find((item) => item.id === 'k-power')
  const extra = stored.knowledge.find((item) => item.id === 'k-extra')
  const discussion = stored.sources.find((item) => item.id === 'd-greene')
  const book = stored.sources.find((item) => item.type === 'book')
  assert.ok(power && extra && discussion && book)
  assert.equal(power.content, 'Loyalty keeps its original wording.')
  assert.equal(power.provenance.origin, 'discussion')
  assert.equal(power.provenance.sourceReference, 'A book title in free text.')
  assert.equal(power.provenance.claimKind, 'derived')
  assert.equal(extra.provenance.claimKind, undefined)
  assert.deepEqual(power.topicIds, [stored.topics[0]?.id])
  assert.deepEqual(power.sourceIds, ['d-greene', book.id])
  assert.deepEqual(discussion.originalSourceIds, [book.id])
  assert.equal(stored.relationships[0]?.description, 'Manual note.')
  assert.equal(stored.relationships.length, 1)
  assert.ok(
    first.unresolved.some((item) => item.kind === 'source' && item.path === 'sources/x-post'),
  )
  assert.ok(first.unresolved.some((item) => item.path === 'knowledge/k-extra'))

  const second = await applyBackfill(api, repo.dump(), { dryRun: false, spec })
  assert.equal(second.topicsCreated, 0)
  assert.equal(second.topicsReused, 1)
  assert.equal(second.sourcesCreated, 0)
  assert.equal(second.sourcesReused, 1)
  assert.equal(second.discussionsLinked, 0)
  assert.equal(second.knowledgeUpdated, 0)
  assert.equal(second.claimKindsSet, 0)
  assert.equal(second.relationshipsCreated, 0)
  assert.equal(repo.dump().topics.length, 1)
  assert.equal(repo.dump().sources.length, 2)
  assert.equal(repo.dump().relationships[0]?.description, 'Manual note.')
  assert.equal(
    repo.dump().knowledge.find((item) => item.id === 'k-power')?.provenance.claimKind,
    'derived',
  )
})
