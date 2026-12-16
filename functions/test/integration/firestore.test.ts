import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

import { Timestamp } from 'firebase-admin/firestore'

import { createServices } from '../../lib/domain/services.js'
import { FirestoreMindbaseRepository } from '../../lib/firestore/repository.js'
import { DomainError } from '../../lib/shared/errors.js'
import { tickingClock } from '../memoryRepository.ts'
import { emulatorFirestore } from './emulator.ts'

function userServices() {
  const uid = `it-${randomUUID()}`
  const api = createServices(
    new FirestoreMindbaseRepository(emulatorFirestore(), uid),
    tickingClock(),
  )
  return { uid, api, db: emulatorFirestore() }
}

test('firestore stores a source and a finding, then reads them back', async () => {
  const { uid, api, db } = userServices()
  const source = await api.sources.create({
    type: 'article',
    title: 'Emulator article',
    url: 'https://example.com/emulator-article',
  })
  assert.equal(source.status, 'created')

  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Emulator review' },
    knowledge: [
      {
        type: 'finding',
        title: 'Cold water recovery',
        content: 'Cold water after hard work speeds recovery.',
        summary: 'Cold water speeds recovery.',
      },
    ],
  })
  const id = saved.knowledge[0]?.id
  assert.ok(id)
  assert.equal(saved.knowledge[0]?.status, 'created')

  const detail = await api.knowledge.get({ knowledgeId: id })
  assert.equal(detail.knowledge.title, 'Cold water recovery')
  assert.equal(detail.sources[0]?.title, 'Emulator review')
  assert.equal(detail.knowledge.provenance.origin, 'discussion')

  const stored = await db.collection('users').doc(uid).collection('knowledge').doc(id).get()
  assert.equal(stored.exists, true)
  const index = await db.collection('users').doc(uid).collection('search_index').doc(id).get()
  assert.equal(index.exists, true)
  assert.ok((index.get('tokens') as string[]).includes('cold'))
})

test('firestore search matches every term and pages with a cursor', async () => {
  const { api } = userServices()
  for (let index = 0; index < 6; index += 1) {
    await api.saveDiscussion({
      source: { type: 'discussion', title: `Page source ${index}` },
      knowledge: [
        {
          type: 'observation',
          title: `Cascade note ${index}`,
          content: `Cascade note ${index} records one page of work.`,
          summary: `Cascade note ${index} stays short.`,
        },
      ],
    })
  }

  const both = await api.search.search({ query: 'cascade note' })
  assert.equal(both.results.length, 5)
  assert.ok(both.nextCursor)
  assert.equal('content' in (both.results[0] ?? {}), false)

  const rest = await api.search.search({ query: 'cascade note', cursor: both.nextCursor })
  assert.equal(rest.results.length, 1)
  assert.equal(rest.nextCursor, undefined)

  const miss = await api.search.search({ query: 'cascade volcano' })
  assert.deepEqual(miss.results, [])
})

test('a repeated write reuses the finding and an update rewrites the index', async () => {
  const { uid, api, db } = userServices()
  const input = {
    source: { type: 'discussion' as const, title: 'Repeat review' },
    knowledge: [
      {
        type: 'finding' as const,
        title: 'Old glacier term',
        content: 'The glacier term is the original claim.',
        summary: 'Glacier term in short.',
      },
    ],
  }
  const first = await api.saveDiscussion(input)
  const second = await api.saveDiscussion(input)
  assert.equal(second.source.status, 'reused')
  assert.equal(second.knowledge[0]?.status, 'reused')
  const knowledge = await db.collection('users').doc(uid).collection('knowledge').get()
  assert.equal(knowledge.size, 1)

  const id = first.knowledge[0]?.id
  assert.ok(id)
  await api.knowledge.update({
    knowledgeId: id,
    title: 'New volcano term',
    content: 'The volcano term is the claim to keep.',
    summary: 'Volcano term in short.',
  })
  const oldHits = await api.search.search({ query: 'glacier' })
  const newHits = await api.search.search({ query: 'volcano' })
  assert.deepEqual(oldHits.results, [])
  assert.equal(newHits.results[0]?.id, id)
})

test('a relationship links two entries and another user cannot read them', async () => {
  const alice = userServices()
  const bob = userServices()
  const saved = await alice.api.saveDiscussion({
    source: { type: 'discussion', title: 'Link review' },
    knowledge: [
      {
        type: 'finding',
        title: 'First private claim',
        content: 'The first private claim stands alone.',
        summary: 'First private claim.',
      },
      {
        type: 'finding',
        title: 'Second private claim',
        content: 'The second private claim extends the first.',
        summary: 'Second private claim.',
      },
    ],
  })
  const fromId = saved.knowledge[0]?.id
  const toId = saved.knowledge[1]?.id
  assert.ok(fromId && toId)

  const link = await alice.api.relationships.create({
    fromKnowledgeId: fromId,
    toKnowledgeId: toId,
    type: 'extends',
  })
  assert.equal(link.status, 'created')
  const again = await alice.api.relationships.create({
    fromKnowledgeId: fromId,
    toKnowledgeId: toId,
    type: 'extends',
    description: 'Do not replace the stored link.',
  })
  assert.equal(again.status, 'reused')
  assert.equal(again.relationship.description, undefined)

  const detail = await alice.api.knowledge.get({ knowledgeId: fromId })
  assert.equal(detail.relationships.length, 1)

  const hidden = await bob.api.search.search({ query: 'private claim' })
  assert.deepEqual(hidden.results, [])
  await assert.rejects(
    () => bob.api.knowledge.get({ knowledgeId: fromId }),
    (error: unknown) => error instanceof DomainError && error.code === 'not_found',
  )
  const foreign = await bob.db
    .collection('users')
    .doc(bob.uid)
    .collection('knowledge')
    .doc(fromId)
    .get()
  assert.equal(foreign.exists, false)
})

test('firestore reads a legacy document and round-trips topics, sources, and claimKind', async () => {
  const { uid, api, db } = userServices()
  const when = Timestamp.fromDate(new Date('2026-01-01T00:00:00.000Z'))
  await db
    .collection('users')
    .doc(uid)
    .collection('sources')
    .doc('legacy-source')
    .set({
      id: 'legacy-source',
      type: 'discussion',
      title: 'Legacy discussion',
      dedupeKey: 'a'.repeat(64),
      createdAt: when,
      updatedAt: when,
    })
  await db
    .collection('users')
    .doc(uid)
    .collection('knowledge')
    .doc('legacy-knowledge')
    .set({
      id: 'legacy-knowledge',
      type: 'finding',
      title: 'Legacy finding',
      content: 'Legacy content stays readable.',
      summary: 'Legacy summary.',
      sourceIds: ['legacy-source'],
      topicIds: [],
      provenance: { origin: 'discussion' },
      dedupeKey: 'b'.repeat(64),
      contentHash: 'c'.repeat(64),
      createdAt: when,
      updatedAt: when,
    })
  await db
    .collection('users')
    .doc(uid)
    .collection('search_index')
    .doc('legacy-knowledge')
    .set({
      id: 'legacy-knowledge',
      entityType: 'knowledge',
      entityId: 'legacy-knowledge',
      title: 'Legacy finding',
      summary: 'Legacy summary.',
      tokens: ['legacy', 'finding'],
      knowledgeType: 'finding',
      topicIds: [],
      sourceIds: ['legacy-source'],
      updatedAt: when,
    })

  const repo = new FirestoreMindbaseRepository(db, uid)
  const legacy = await repo.getKnowledge('legacy-knowledge')
  assert.equal(legacy?.provenance.claimKind, undefined)
  const legacySource = await repo.getSources(['legacy-source'])
  assert.equal(legacySource[0]?.originalSourceIds, undefined)

  const topic = await api.topics.create({
    name: 'Forecasting',
    aliases: ['Prognosen'],
    description: 'Forecasts and uncertainty.',
  })
  const book = await api.sources.create({
    type: 'book',
    title: 'Superforecasting',
    authors: ['Philip Tetlock', 'Dan Gardner'],
  })
  const saved = await api.saveDiscussion({
    source: {
      type: 'discussion',
      title: 'Tetlock notes',
      originalSourceIds: [book.source.id],
    },
    knowledge: [
      {
        type: 'principle',
        title: 'Questions are not forecasts',
        content: 'A causal question still needs a probability.',
        summary: 'A question is not a forecast.',
        topicIds: [topic.topic.id],
        provenance: { claimKind: 'derived' },
      },
    ],
  })
  const id = saved.knowledge[0]?.id
  assert.ok(id)

  const byAlias = await api.search.search({ query: 'Prognosen' })
  assert.equal(byAlias.results[0]?.id, id)
  const byTopic = await api.search.search({ topicIds: [topic.topic.id] })
  assert.equal(byTopic.results[0]?.id, id)

  const detail = await api.knowledge.get({ knowledgeId: id })
  assert.equal(detail.knowledge.provenance.claimKind, 'derived')
  assert.equal(detail.topics[0]?.aliases?.[0], 'Prognosen')
  assert.ok(detail.sources.some((source) => source.originalSourceIds?.[0] === book.source.id))

  const storedTopic = await db
    .collection('users')
    .doc(uid)
    .collection('topics')
    .doc(topic.topic.id)
    .get()
  assert.equal(storedTopic.get('dedupeKey')?.length, 64)
  assert.ok((storedTopic.get('aliasKeys') as string[]).length > 0)
})
