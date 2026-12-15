import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'

import { MindbaseJwtVerifier } from '../lib/oauth/accessTokenVerifier.js'
import { OauthFlowError } from '../lib/oauth/errors.js'
import { createOauthService, type OauthService } from '../lib/oauth/service.js'
import type {
  OauthStore,
  StoredAuthRequest,
  StoredCode,
  StoredRefresh,
} from '../lib/oauth/store.js'

const issuer = 'https://mindbase.test'
const resource = `${issuer}/mcp`
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect'
const clientId = 'https://chatgpt.com/oauth/client.json'
const secret = 'test-oauth-secret-that-is-at-least-32'

function challengeFor(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

class MemoryOauthStore implements OauthStore {
  readonly requests = new Map<string, StoredAuthRequest>()
  readonly codes = new Map<string, StoredCode>()
  readonly refreshes = new Map<string, StoredRefresh>()

  async saveRequest(request: StoredAuthRequest): Promise<void> {
    this.requests.set(request.id, request)
  }
  async getRequest(id: string): Promise<StoredAuthRequest | null> {
    return this.requests.get(id) ?? null
  }
  async deleteRequest(id: string): Promise<void> {
    this.requests.delete(id)
  }
  async saveCode(hash: string, code: StoredCode): Promise<void> {
    this.codes.set(hash, code)
  }
  async takeCode(hash: string): Promise<StoredCode | null> {
    const code = this.codes.get(hash) ?? null
    this.codes.delete(hash)
    return code
  }
  async saveRefresh(hash: string, token: StoredRefresh): Promise<void> {
    this.refreshes.set(hash, token)
  }
  async takeRefresh(hash: string): Promise<StoredRefresh | null> {
    const token = this.refreshes.get(hash) ?? null
    this.refreshes.delete(hash)
    return token
  }
}

function serviceFor(
  store: MemoryOauthStore,
  googleUid: string | null = 'google-user',
): OauthService {
  return createOauthService({
    urls: {
      issuer,
      resource,
      consent: `${issuer}/oauth/consent`,
      authorizationEndpoint: `${issuer}/oauth/authorize`,
      tokenEndpoint: `${issuer}/oauth/token`,
    },
    secret,
    store,
    now: () => new Date(),
    fetch: async (input) => {
      if (String(input) !== clientId) return new Response('missing', { status: 404 })
      return Response.json({
        client_id: clientId,
        client_name: 'ChatGPT',
        redirect_uris: [redirectUri],
      })
    },
    verifyGoogleUser: async () => {
      if (!googleUid) throw new OauthFlowError('invalid_request', 'Sign in with Google first.')
      return { uid: googleUid }
    },
  })
}

function authorizeQuery(verifier: string, overrides: Record<string, string> = {}): URLSearchParams {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challengeFor(verifier),
    code_challenge_method: 'S256',
    state: 'state-1',
    resource,
    scope: 'knowledge offline_access',
    ...overrides,
  })
  return params
}

test('metadata advertises PKCE, refresh, and issuer identification', () => {
  const metadata = serviceFor(new MemoryOauthStore()).metadata()
  assert.equal(metadata.issuer, issuer)
  assert.deepEqual(metadata.code_challenge_methods_supported, ['S256'])
  assert.deepEqual(metadata.token_endpoint_auth_methods_supported, ['none'])
  assert.deepEqual(metadata.scopes_supported, ['knowledge', 'offline_access'])
  assert.equal(metadata.client_id_metadata_document_supported, true)
  assert.equal(metadata.authorization_response_iss_parameter_supported, true)
})

test('an unknown redirect is rejected without a redirect', async () => {
  const store = new MemoryOauthStore()
  await assert.rejects(
    () =>
      serviceFor(store).authorize(
        authorizeQuery('a'.repeat(43), {
          redirect_uri: 'https://evil.example/callback',
        }),
      ),
    (error: unknown) => error instanceof OauthFlowError && error.code === 'invalid_request',
  )
  assert.equal(store.requests.size, 0)
})

test('a private client id is rejected', async () => {
  await assert.rejects(
    () =>
      serviceFor(new MemoryOauthStore()).authorize(
        authorizeQuery('a'.repeat(43), { client_id: 'https://127.0.0.1/client.json' }),
      ),
    (error: unknown) => error instanceof OauthFlowError && error.code === 'invalid_client',
  )
})

test('authorization code exchange issues a resource token and rotates refresh tokens', async () => {
  const store = new MemoryOauthStore()
  const api = serviceFor(store)
  const verifier = 'a'.repeat(50)
  const started = await api.authorize(authorizeQuery(verifier))
  const consent = new URL(started.redirectTo)
  const requestId = consent.searchParams.get('request')
  assert.equal(consent.origin, issuer)
  assert.ok(requestId)

  const approved = await api.decide({
    idToken: 'google-id-token',
    requestId,
    decision: 'approve',
  })
  const callback = new URL(approved.redirectTo)
  assert.equal(callback.origin + callback.pathname, redirectUri)
  assert.equal(callback.searchParams.get('iss'), issuer)
  assert.equal(callback.searchParams.get('state'), 'state-1')
  const code = callback.searchParams.get('code')
  assert.ok(code)
  assert.equal(store.requests.size, 0)

  const token = await api.token(
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: verifier,
      resource,
    }),
  )
  assert.equal(token.token_type, 'Bearer')
  assert.equal(typeof token.access_token, 'string')
  assert.equal(typeof token.refresh_token, 'string')

  const access = new MindbaseJwtVerifier(secret, issuer, new URL(resource))
  const auth = await access.verifyAccessToken(String(token.access_token))
  assert.equal(auth.extra?.uid, 'google-user')
  assert.equal(auth.resource?.href, resource)
  assert.equal(auth.scopes.includes('knowledge'), true)

  await assert.rejects(() =>
    api.token(
      new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: verifier,
        resource,
      }),
    ),
  )

  const refreshed = await api.token(
    new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: String(token.refresh_token),
      client_id: clientId,
      resource,
    }),
  )
  assert.notEqual(refreshed.refresh_token, token.refresh_token)
  await assert.rejects(() =>
    api.token(
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: String(token.refresh_token),
        client_id: clientId,
        resource,
      }),
    ),
  )
})

test('a wrong PKCE verifier does not issue a token', async () => {
  const store = new MemoryOauthStore()
  const api = serviceFor(store)
  const started = await api.authorize(authorizeQuery('b'.repeat(50)))
  const requestId = new URL(started.redirectTo).searchParams.get('request')
  assert.ok(requestId)
  const approved = await api.decide({
    idToken: 'google-id-token',
    requestId,
    decision: 'approve',
  })
  const code = new URL(approved.redirectTo).searchParams.get('code')
  assert.ok(code)
  await assert.rejects(
    () =>
      api.token(
        new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          code_verifier: 'c'.repeat(50),
          resource,
        }),
      ),
    (error: unknown) => error instanceof OauthFlowError && error.code === 'invalid_grant',
  )
})

test('deny returns the client with access_denied and the issuer', async () => {
  const api = serviceFor(new MemoryOauthStore())
  const started = await api.authorize(authorizeQuery('d'.repeat(50)))
  const requestId = new URL(started.redirectTo).searchParams.get('request')
  assert.ok(requestId)
  const denied = await api.decide({ idToken: 'google-id-token', requestId, decision: 'deny' })
  const callback = new URL(denied.redirectTo)
  assert.equal(callback.searchParams.get('error'), 'access_denied')
  assert.equal(callback.searchParams.get('iss'), issuer)
  assert.equal(callback.searchParams.get('state'), 'state-1')
})
