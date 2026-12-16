import assert from 'node:assert/strict'
import test from 'node:test'

import {
  saveDiscussionSchema,
  searchInputSchema,
  storedKnowledgeSchema,
  storedSourceSchema,
  storedTopicSchema,
  updateKnowledgeSchema,
} from '../lib/domain/schemas.js'
import { DomainError } from '../lib/shared/errors.js'
import { parseInput } from '../lib/shared/validation.js'

const finding = {
  type: 'finding',
  title: 'Small batches reduce risk',
  content: 'Shipping a small change makes the failure easy to see.',
  summary: 'Small changes make failures visible.',
}

test('search rejects a limit above 20', () => {
  assert.throws(
    () => parseInput(searchInputSchema, { query: 'batches', limit: 21 }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
})

test('knowledge content has a maximum length', () => {
  assert.throws(
    () =>
      parseInput(saveDiscussionSchema, {
        source: { type: 'discussion', title: 'Notes' },
        knowledge: [{ ...finding, content: 'x'.repeat(8001) }],
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
})

test('an update with no fields is rejected', () => {
  assert.throws(
    () => parseInput(updateKnowledgeSchema, { knowledgeId: 'k1' }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
})

const legacyTime = '2026-01-01T00:00:00.000Z'

test('a stored document without the new fields still parses', () => {
  const source = parseInput(storedSourceSchema, {
    id: 'source-1',
    type: 'discussion',
    title: 'Legacy discussion',
    dedupeKey: 'a'.repeat(64),
    createdAt: legacyTime,
    updatedAt: legacyTime,
  })
  assert.equal(source.originalSourceIds, undefined)

  const topic = parseInput(storedTopicSchema, {
    id: 'topic-1',
    name: 'Legacy topic',
    dedupeKey: 'b'.repeat(64),
    createdAt: legacyTime,
    updatedAt: legacyTime,
  })
  assert.equal(topic.aliases, undefined)

  const knowledge = parseInput(storedKnowledgeSchema, {
    id: 'knowledge-1',
    type: 'finding',
    title: 'Legacy finding',
    content: 'Legacy content stays readable.',
    summary: 'Legacy summary.',
    sourceIds: ['source-1'],
    topicIds: [],
    provenance: { origin: 'discussion' },
    dedupeKey: 'c'.repeat(64),
    contentHash: 'd'.repeat(64),
    createdAt: legacyTime,
    updatedAt: legacyTime,
  })
  assert.equal(knowledge.provenance.claimKind, undefined)
})

test('claimKind accepts only the four values', () => {
  const parsed = parseInput(updateKnowledgeSchema, {
    knowledgeId: 'knowledge-1',
    provenance: { claimKind: 'derived' },
  })
  assert.equal(parsed.provenance?.claimKind, 'derived')
  assert.throws(
    () =>
      parseInput(updateKnowledgeSchema, {
        knowledgeId: 'knowledge-1',
        provenance: { claimKind: 'guess' },
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
})

test('a search needs a query or a topic', () => {
  assert.throws(
    () => parseInput(searchInputSchema, {}),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  const parsed = parseInput(searchInputSchema, { topicIds: ['topic-1'] })
  assert.equal(parsed.query, undefined)
})

test('a discussion save accepts a curated finding', () => {
  const parsed = parseInput(saveDiscussionSchema, {
    source: { type: 'discussion', title: 'Notes' },
    knowledge: [finding],
  })
  assert.equal(parsed.knowledge[0]?.title, finding.title)
})
