import { toNodeHandler, type NodeMcpRequestHandler } from '@modelcontextprotocol/node'
import {
  bearerAuthChallengeResponse,
  createMcpHandler,
  verifyBearerToken,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server'

import type { MindbaseServices } from '../domain/services'
import { createMindbaseServer } from './server'

export interface MindbaseHttpOptions {
  verifier: OAuthTokenVerifier
  resourceServerUrl: URL
  authorizationServerIssuer: string
  servicesFor: (uid: string) => MindbaseServices
}

/**
 * Stateless Streamable HTTP entry.
 * Each request builds its own server. Authentication is checked before the MCP handler runs.
 */
export function createMindbaseNodeHandler(options: MindbaseHttpOptions): NodeMcpRequestHandler {
  const resourceMetadataUrl = metadataUrl(options.resourceServerUrl)
  const mcp = createMcpHandler((ctx) => createMindbaseServer(ctx.authInfo, options.servicesFor), {
    onerror: (error) => {
      console.error('Mindbase MCP error', error.name)
    },
  })

  return toNodeHandler({
    fetch: async (request) => {
      const metadata = protectedResourceResponse(
        request,
        options.resourceServerUrl,
        options.authorizationServerIssuer,
      )
      if (metadata) return metadata
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 })

      try {
        const authInfo = await verifyBearerToken(request.headers.get('authorization'), {
          verifier: options.verifier,
          expectedResource: options.resourceServerUrl,
          resourceMetadataUrl,
        })
        return mcp.fetch(request, { authInfo })
      } catch (error) {
        return bearerAuthChallengeResponse(error, { resourceMetadataUrl })
      }
    },
  })
}

export function metadataUrl(resource: URL): string {
  const url = new URL(resource.href)
  url.pathname = `${resource.pathname.replace(/\/$/, '')}/oauth-protected-resource`
  return url.href
}

function protectedResourceResponse(
  request: Request,
  resource: URL,
  authorizationServerIssuer: string,
): Response | undefined {
  const path = new URL(request.url).pathname
  const isMetadata =
    path.endsWith('/oauth-protected-resource') ||
    path.includes('/.well-known/oauth-protected-resource')
  if (!isMetadata) return undefined
  if (request.method !== 'GET') {
    return new Response(null, { status: 405, headers: { allow: 'GET' } })
  }

  return Response.json({
    resource: resource.href,
    authorization_servers: [authorizationServerIssuer],
    bearer_methods_supported: ['header'],
    scopes_supported: ['knowledge', 'offline_access'],
    resource_name: 'Mindbase',
  })
}
