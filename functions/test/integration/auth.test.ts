import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

import { getAuth } from 'firebase-admin/auth'
import { OAuthError } from '@modelcontextprotocol/server'

import { FirebaseIdTokenVerifier } from '../../lib/auth/firebaseIdTokenVerifier.js'
import { emulatorFirestore, requireLocalEmulators } from './emulator.ts'

async function signUp(
  body: Record<string, unknown>,
): Promise<{ idToken: string; localId: string }> {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST
  const response = await fetch(
    `http://${host}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, returnSecureToken: true }),
    },
  )
  const payload = (await response.json()) as { idToken?: string; localId?: string; error?: unknown }
  if (!response.ok || !payload.idToken || !payload.localId) {
    throw new Error(`Auth emulator sign-up failed with status ${response.status}.`)
  }
  return { idToken: payload.idToken, localId: payload.localId }
}

test('a Firebase ID token maps to its uid and an anonymous token is rejected', async () => {
  const { projectId } = requireLocalEmulators()
  emulatorFirestore()
  const resource = new URL(`https://europe-west8-${projectId}.cloudfunctions.net/mcp`)
  const verifier = new FirebaseIdTokenVerifier(getAuth(), projectId, resource)

  const user = await signUp({
    email: `mindbase-${randomUUID()}@example.com`,
    password: 'password123',
  })
  const accepted = await verifier.verifyAccessToken(user.idToken)
  assert.equal(accepted.extra?.uid, user.localId)
  assert.equal(accepted.clientId, user.localId)
  assert.equal(accepted.scopes.includes('knowledge'), true)
  assert.equal(accepted.resource?.href, resource.href)
  assert.equal(typeof accepted.expiresAt, 'number')

  const anonymous = await signUp({})
  await assert.rejects(
    () => verifier.verifyAccessToken(anonymous.idToken),
    (error: unknown) => error instanceof OAuthError,
  )
  await assert.rejects(
    () => verifier.verifyAccessToken('not-a-token'),
    (error: unknown) => error instanceof OAuthError,
  )
})
