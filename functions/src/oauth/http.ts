import type { IncomingHttpHeaders } from 'node:http'

import * as v from 'valibot'

import { ID_PATTERN } from '../domain/limits'
import { OauthFlowError } from './errors'
import type { OauthService } from './service'

interface OauthNodeRequest {
  method: string
  url?: string
  originalUrl?: string
  headers: IncomingHttpHeaders
  body?: unknown
  query?: Record<string, unknown>
}

interface OauthNodeResponse {
  statusCode: number
  setHeader(name: string, value: string): void
  end(body?: string): void
}

export function createOauthNodeHandler(
  service: OauthService,
): (request: OauthNodeRequest, response: OauthNodeResponse) => Promise<void> {
  return async (request, response) => {
    const path = requestPath(request)
    try {
      if (request.method === 'GET' && isMetadataPath(path)) {
        return sendJson(response, 200, service.metadata(), 'public, max-age=300')
      }
      if (request.method === 'GET' && isAuthorizePath(path)) {
        const result = await service.authorize(queryOf(request))
        response.statusCode = 302
        response.setHeader('location', result.redirectTo)
        response.setHeader('cache-control', 'no-store')
        response.end()
        return
      }
      if (request.method === 'POST' && path.endsWith('/oauth/token')) {
        const body = await service.token(formOf(request))
        return sendJson(response, 200, body, 'no-store')
      }
      if (request.method === 'POST' && path.endsWith('/oauth/decision')) {
        const decision = parseDecision(request.body)
        const header = request.headers.authorization
        const idToken = typeof header === 'string' ? header.replace(/^Bearer\s+/i, '') : ''
        if (!idToken || idToken === header) {
          throw new OauthFlowError('invalid_request', 'Sign in with Google first.')
        }
        const result = await service.decide({ idToken, ...decision })
        return sendJson(response, 200, result, 'no-store')
      }
      response.statusCode = 404
      response.setHeader('cache-control', 'no-store')
      response.end()
    } catch (error) {
      const failure =
        error instanceof OauthFlowError
          ? error
          : new OauthFlowError('server_error', 'The request could not be completed.')
      if (!(error instanceof OauthFlowError)) {
        console.error('Mindbase OAuth error', error instanceof Error ? error.name : 'unknown')
      }
      sendJson(
        response,
        failure.code === 'invalid_client' ? 401 : 400,
        { error: failure.code, error_description: failure.message },
        'no-store',
      )
    }
  }
}

const decisionSchema = v.object({
  requestId: v.pipe(v.string(), v.minLength(1), v.maxLength(128), v.regex(ID_PATTERN)),
  decision: v.picklist(['approve', 'deny']),
})

function parseDecision(body: unknown): { requestId: string; decision: 'approve' | 'deny' } {
  const result = v.safeParse(decisionSchema, body)
  if (!result.success) {
    throw new OauthFlowError('invalid_request', 'The connection decision is invalid.')
  }
  return result.output
}

function isMetadataPath(path: string): boolean {
  return (
    path.endsWith('/.well-known/oauth-authorization-server') ||
    path.endsWith('/.well-known/openid-configuration')
  )
}

function isAuthorizePath(path: string): boolean {
  return path === '/oauth/authorize' || path.endsWith('/oauth/authorize')
}

function requestPath(request: OauthNodeRequest): string {
  const raw = request.originalUrl ?? request.url ?? '/'
  const pathname = raw.startsWith('http') ? new URL(raw).pathname : (raw.split('?')[0] ?? '/')
  return pathname.endsWith('/') && pathname.length > 1 ? pathname.slice(0, -1) : pathname
}

function queryOf(request: OauthNodeRequest): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (typeof value === 'string') params.set(key, value)
  }
  if ([...params.keys()].length > 0) return params
  const raw = request.originalUrl ?? request.url ?? ''
  const query = raw.split('?')[1]
  return new URLSearchParams(query ?? '')
}

function formOf(request: OauthNodeRequest): URLSearchParams {
  if (typeof request.body === 'string') return new URLSearchParams(request.body)
  const params = new URLSearchParams()
  if (request.body && typeof request.body === 'object') {
    for (const [key, value] of Object.entries(request.body as Record<string, unknown>)) {
      if (typeof value === 'string') params.set(key, value)
    }
  }
  return params
}

function sendJson(
  response: OauthNodeResponse,
  status: number,
  body: unknown,
  cacheControl: string,
): void {
  response.statusCode = status
  response.setHeader('content-type', 'application/json')
  response.setHeader('cache-control', cacheControl)
  response.end(JSON.stringify(body))
}
