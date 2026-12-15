import assert from 'node:assert/strict'
import test from 'node:test'

import {
  saveDiscussionSchema,
  searchInputSchema,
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

test('a discussion save accepts a curated finding', () => {
  const parsed = parseInput(saveDiscussionSchema, {
    source: { type: 'discussion', title: 'Notes' },
    knowledge: [finding],
  })
  assert.equal(parsed.knowledge[0]?.title, finding.title)
})
