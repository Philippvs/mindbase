import { ID_PATTERN } from '../domain/limits'
import { newId, randomToken, sha256 } from '../shared/hash'
import { resolveClient } from './clientMetadata'
import type { OauthUrls } from './config'
import { OauthFlowError } from './errors'
import { signAccessToken } from './jwt'
import { isPkceChallenge, pkceMatches } from './pkce'
import type { OauthStore } from './store'

const ACCESS_SECONDS = 60 * 60
const CODE_SECONDS = 60
const REQUEST_SECONDS = 10 * 60
const REFRESH_SECONDS = 30 * 24 * 60 * 60
const SUPPORTED_SCOPES = ['knowledge', 'offline_access'] as const

export interface OauthService {
  metadata(): Record<string, unknown>
  authorize(query: URLSearchParams): Promise<{ redirectTo: string }>
  decide(input: {
    idToken: string
    requestId: string
    decision: 'approve' | 'deny'
  }): Promise<{ redirectTo: string }>
  token(form: URLSearchParams): Promise<Record<string, unknown>>
}

export interface OauthServiceOptions {
  urls: OauthUrls
  secret: string
  store: OauthStore
  now: () => Date
  fetch: typeof fetch
  verifyGoogleUser: (idToken: string) => Promise<{ uid: string }>
}

export function createOauthService(options: OauthServiceOptions): OauthService {
  const { urls, secret, store, now, fetch: fetchImpl, verifyGoogleUser } = options

  return {
    metadata(): Record<string, unknown> {
      return {
        issuer: urls.issuer,
        authorization_endpoint: urls.authorizationEndpoint,
        token_endpoint: urls.tokenEndpoint,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        scopes_supported: [...SUPPORTED_SCOPES],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
      }
    },

    async authorize(query: URLSearchParams): Promise<{ redirectTo: string }> {
      const clientId = required(query, 'client_id', 512)
      const redirectUri = required(query, 'redirect_uri', 2000)
      const client = await resolveClient(clientId, fetchImpl)
      if (!client.redirectUris.includes(redirectUri)) {
        throw new OauthFlowError('invalid_request', 'The redirect URI is not registered.')
      }

      try {
        assertAuthorizeQuery(query, urls.resource)
      } catch (error) {
        if (!(error instanceof OauthFlowError)) throw error
        return {
          redirectTo: callback(redirectUri, urls.issuer, errorFields(error, query.get('state'))),
        }
      }

      const request = {
        id: newId(),
        clientId,
        clientName: client.clientName,
        redirectUri,
        codeChallenge: query.get('code_challenge') ?? '',
        state: query.get('state') ?? '',
        resource: canonical(query.get('resource') ?? ''),
        scope: grantedScope(query.get('scope')),
        expiresAt: new Date(now().getTime() + REQUEST_SECONDS * 1000).toISOString(),
      }
      await store.saveRequest(request)
      const consent = new URL(urls.consent)
      consent.searchParams.set('request', request.id)
      return { redirectTo: consent.toString() }
    },

    async decide(input): Promise<{ redirectTo: string }> {
      if (!ID_PATTERN.test(input.requestId)) {
        throw new OauthFlowError('invalid_request', 'The connection request is invalid.')
      }
      const request = await store.getRequest(input.requestId)
      if (!request || Date.parse(request.expiresAt) <= now().getTime()) {
        throw new OauthFlowError('invalid_request', 'The connection request has expired.')
      }
      if (input.decision === 'deny') {
        await store.deleteRequest(request.id)
        return {
          redirectTo: callback(request.redirectUri, urls.issuer, {
            error: 'access_denied',
            error_description: 'The connection was denied.',
            state: request.state,
          }),
        }
      }

      const user = await verifyGoogleUser(input.idToken)
      await store.deleteRequest(request.id)
      const code = randomToken()
      await store.saveCode(sha256(code), {
        clientId: request.clientId,
        redirectUri: request.redirectUri,
        codeChallenge: request.codeChallenge,
        uid: user.uid,
        resource: request.resource,
        scope: request.scope,
        expiresAt: new Date(now().getTime() + CODE_SECONDS * 1000).toISOString(),
      })
      return {
        redirectTo: callback(request.redirectUri, urls.issuer, { code, state: request.state }),
      }
    },

    async token(form: URLSearchParams): Promise<Record<string, unknown>> {
      if (form.get('client_assertion') || form.get('client_secret')) {
        throw new OauthFlowError('invalid_client', 'This server accepts PKCE public clients.')
      }
      const grant = form.get('grant_type')
      if (grant === 'authorization_code') return exchangeCode(form)
      if (grant === 'refresh_token') return exchangeRefresh(form)
      throw new OauthFlowError('invalid_request', 'The grant type is not supported.')
    },
  }

  async function exchangeCode(form: URLSearchParams): Promise<Record<string, unknown>> {
    const code = required(form, 'code', 256)
    const redirectUri = required(form, 'redirect_uri', 2000)
    const clientId = required(form, 'client_id', 512)
    const verifier = required(form, 'code_verifier', 128)
    const resource = canonical(required(form, 'resource', 2000))
    const stored = await store.takeCode(sha256(code))
    if (!stored || Date.parse(stored.expiresAt) <= now().getTime()) {
      throw new OauthFlowError('invalid_grant', 'The authorization code is invalid.')
    }
    if (
      stored.clientId !== clientId ||
      stored.redirectUri !== redirectUri ||
      stored.resource !== resource ||
      !pkceMatches(verifier, stored.codeChallenge)
    ) {
      throw new OauthFlowError('invalid_grant', 'The authorization code is invalid.')
    }
    return issue(stored.uid, stored.clientId, stored.resource, stored.scope)
  }

  async function exchangeRefresh(form: URLSearchParams): Promise<Record<string, unknown>> {
    const refresh = required(form, 'refresh_token', 256)
    const clientId = required(form, 'client_id', 512)
    const resource = canonical(required(form, 'resource', 2000))
    const stored = await store.takeRefresh(sha256(refresh))
    if (!stored || Date.parse(stored.expiresAt) <= now().getTime()) {
      throw new OauthFlowError('invalid_grant', 'The refresh token is invalid.')
    }
    if (stored.clientId !== clientId || stored.resource !== resource) {
      throw new OauthFlowError('invalid_grant', 'The refresh token is invalid.')
    }
    return issue(stored.uid, stored.clientId, stored.resource, stored.scope)
  }

  async function issue(
    uid: string,
    clientId: string,
    resource: string,
    scope: string,
  ): Promise<Record<string, unknown>> {
    const issued = Math.floor(now().getTime() / 1000)
    const accessToken = signAccessToken(
      {
        iss: urls.issuer,
        aud: resource,
        sub: uid,
        scope,
        client_id: clientId,
        iat: issued,
        exp: issued + ACCESS_SECONDS,
      },
      secret,
    )
    const refresh = randomToken()
    await store.saveRefresh(sha256(refresh), {
      clientId,
      uid,
      resource,
      scope,
      expiresAt: new Date(now().getTime() + REFRESH_SECONDS * 1000).toISOString(),
    })
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_SECONDS,
      refresh_token: refresh,
      scope,
    }
  }
}

function assertAuthorizeQuery(query: URLSearchParams, resource: string): void {
  if (query.get('response_type') !== 'code') {
    throw new OauthFlowError('unsupported_response_type', 'Only authorization code is supported.')
  }
  const responseMode = query.get('response_mode')
  if (responseMode && responseMode !== 'query') {
    throw new OauthFlowError('invalid_request', 'Only the query response mode is supported.')
  }
  if (query.get('code_challenge_method') !== 'S256') {
    throw new OauthFlowError('invalid_request', 'PKCE S256 is required.')
  }
  const challenge = query.get('code_challenge') ?? ''
  if (!isPkceChallenge(challenge)) {
    throw new OauthFlowError('invalid_request', 'The PKCE challenge is invalid.')
  }
  const state = query.get('state') ?? ''
  if (state.length < 1 || state.length > 512) {
    throw new OauthFlowError('invalid_request', 'The state parameter is required.')
  }
  const requestedResource = query.get('resource')
  if (!requestedResource || canonical(requestedResource) !== resource) {
    throw new OauthFlowError('invalid_target', 'The resource does not match this server.')
  }
  grantedScope(query.get('scope'))
}

function grantedScope(scope: string | null): string {
  const requested = scope?.split(/\s+/).filter(Boolean) ?? [...SUPPORTED_SCOPES]
  const granted = SUPPORTED_SCOPES.filter((item) => requested.includes(item))
  if (!granted.includes('knowledge')) {
    throw new OauthFlowError('invalid_scope', 'The knowledge scope is required.')
  }
  return granted.join(' ')
}

function required(params: URLSearchParams, name: string, max: number): string {
  const value = params.get(name)?.trim() ?? ''
  if (!value || value.length > max) {
    throw new OauthFlowError('invalid_request', `The ${name} parameter is required.`)
  }
  return value
}

function canonical(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new OauthFlowError('invalid_target', 'The resource is invalid.')
  }
  url.hash = ''
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.slice(0, -1)
  }
  return url.toString()
}

function callback(
  redirectUri: string,
  issuer: string,
  fields: Record<string, string | undefined>,
): string {
  const url = new URL(redirectUri)
  url.searchParams.set('iss', issuer)
  for (const [key, value] of Object.entries(fields)) {
    if (value) url.searchParams.set(key, value)
  }
  return url.toString()
}

function errorFields(error: OauthFlowError, state: string | null): Record<string, string> {
  return {
    error: error.code,
    error_description: error.message,
    ...(state ? { state } : {}),
  }
}
