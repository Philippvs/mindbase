import assert from 'node:assert/strict'
import test from 'node:test'

import { decodeCursor, encodeCursor, queryFingerprint } from '../lib/domain/search/cursor.js'
import { DomainError } from '../lib/shared/errors.js'

test('a cursor round-trips and rejects a different query', () => {
  const fingerprint = queryFingerprint({
    tokens: ['composite', 'index'],
    topicIds: [],
    types: [],
  })
  const encoded = encodeCursor({
    fingerprint,
    updatedAt: '2026-01-01T00:00:00.000Z',
    id: 'know-1',
  })
  assert.deepEqual(decodeCursor(encoded, fingerprint), {
    fingerprint,
    updatedAt: '2026-01-01T00:00:00.000Z',
    id: 'know-1',
  })

  const other = queryFingerprint({ tokens: ['other'], topicIds: [], types: [] })
  assert.throws(
    () => decodeCursor(encoded, other),
    (error: unknown) => error instanceof DomainError && /does not match/.test(error.message),
  )
})

test('a damaged cursor is rejected', () => {
  assert.throws(
    () => decodeCursor('not-a-cursor', 'a'.repeat(64)),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
})
