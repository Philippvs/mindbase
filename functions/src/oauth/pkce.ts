import { createHash } from 'node:crypto'

const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/

export function isPkceVerifier(value: string): boolean {
  return VERIFIER.test(value)
}

export function isPkceChallenge(value: string): boolean {
  return /^[A-Za-z0-9._~-]{43,128}$/.test(value)
}

export function pkceMatches(verifier: string, challenge: string): boolean {
  if (!isPkceVerifier(verifier) || !isPkceChallenge(challenge)) return false
  const digest = createHash('sha256').update(verifier).digest('base64url')
  return digest === challenge
}
