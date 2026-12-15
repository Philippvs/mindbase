import * as v from 'valibot'

import { sha256 } from '../../shared/hash'
import { DomainError } from '../../shared/errors'
import { parseInput } from '../../shared/validation'
import { LIMITS } from '../limits'

const cursorSchema = v.object({
  v: v.literal(1),
  fingerprint: v.pipe(v.string(), v.length(64)),
  updatedAt: v.pipe(v.string(), v.minLength(20), v.maxLength(40)),
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(LIMITS.idMax)),
})

export interface SearchCursor {
  fingerprint: string
  updatedAt: string
  id: string
}

export function queryFingerprint(input: {
  tokens: readonly string[]
  topicIds: readonly string[]
  types: readonly string[]
}): string {
  return sha256(
    JSON.stringify({
      tokens: [...input.tokens].sort(),
      topicIds: [...input.topicIds].sort(),
      types: [...input.types].sort(),
    }),
  )
}

export function encodeCursor(cursor: SearchCursor): string {
  return Buffer.from(JSON.stringify({ v: 1, ...cursor }), 'utf8').toString('base64url')
}

export function decodeCursor(value: string, fingerprint: string): SearchCursor {
  if (value.length > LIMITS.cursorMax) {
    throw new DomainError('validation', 'The cursor is invalid.')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
  } catch {
    throw new DomainError('validation', 'The cursor is invalid.')
  }

  const cursor = parseInput(cursorSchema, parsed)
  if (cursor.fingerprint !== fingerprint) {
    throw new DomainError('validation', 'The cursor does not match this query.')
  }
  if (Number.isNaN(Date.parse(cursor.updatedAt))) {
    throw new DomainError('validation', 'The cursor is invalid.')
  }

  return {
    fingerprint: cursor.fingerprint,
    updatedAt: cursor.updatedAt,
    id: cursor.id,
  }
}
