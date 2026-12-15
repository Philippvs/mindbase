import { createHmac } from 'node:crypto'

import { timingSafeStringEqual } from '../shared/hash'
import { ID_PATTERN } from '../domain/limits'

export interface AccessClaims {
  iss: string
  aud: string
  sub: string
  scope: string
  client_id: string
  exp: number
  iat: number
}

export function signAccessToken(claims: AccessClaims, secret: string): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = base64url(JSON.stringify(claims))
  const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url')
  return `${header}.${body}.${signature}`
}

export function readJwtAlg(token: string): string | undefined {
  const header = token.split('.')[0]
  if (!header) return undefined
  try {
    const parsed = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as {
      alg?: unknown
    }
    return typeof parsed.alg === 'string' ? parsed.alg : undefined
  } catch {
    return undefined
  }
}

export function verifyAccessToken(
  token: string,
  secret: string,
  expected: { issuer: string; resource: string },
  nowSeconds: number,
): AccessClaims {
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('The access token is invalid.')
  const [header, body, signature] = parts
  if (!header || !body || !signature) throw new Error('The access token is invalid.')
  const expectedSignature = createHmac('sha256', secret)
    .update(`${header}.${body}`)
    .digest('base64url')
  if (!timingSafeStringEqual(signature, expectedSignature)) {
    throw new Error('The access token is invalid.')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    throw new Error('The access token is invalid.')
  }
  if (!isClaims(parsed)) throw new Error('The access token is invalid.')
  if (parsed.iss !== expected.issuer || parsed.aud !== expected.resource) {
    throw new Error('The access token is not accepted.')
  }
  if (!parsed.scope.split(' ').includes('knowledge')) {
    throw new Error('The access token is not accepted.')
  }
  if (parsed.exp <= nowSeconds || parsed.iat > nowSeconds + 60) {
    throw new Error('The access token is expired.')
  }
  return parsed
}

function isClaims(value: unknown): value is AccessClaims {
  if (!value || typeof value !== 'object') return false
  const claims = value as Record<string, unknown>
  return (
    typeof claims.iss === 'string' &&
    typeof claims.aud === 'string' &&
    typeof claims.sub === 'string' &&
    ID_PATTERN.test(claims.sub) &&
    typeof claims.scope === 'string' &&
    typeof claims.client_id === 'string' &&
    typeof claims.exp === 'number' &&
    typeof claims.iat === 'number'
  )
}

function base64url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url')
}
