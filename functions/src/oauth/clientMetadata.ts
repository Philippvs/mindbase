import * as v from 'valibot'

import { OauthFlowError } from './errors'

const clientSchema = v.object({
  client_id: v.pipe(v.string(), v.url()),
  client_name: v.optional(v.pipe(v.string(), v.maxLength(200))),
  redirect_uris: v.pipe(v.array(v.pipe(v.string(), v.url())), v.minLength(1), v.maxLength(20)),
})

export interface OauthClient {
  clientId: string
  clientName: string
  redirectUris: string[]
}

export async function resolveClient(
  clientId: string,
  fetchImpl: typeof fetch,
): Promise<OauthClient> {
  const url = publicClientUrl(clientId)
  let response: Response
  try {
    response = await fetchImpl(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { accept: 'application/json' },
    })
  } catch {
    throw new OauthFlowError('invalid_client', 'The client metadata could not be read.')
  }
  if (!response.ok) {
    throw new OauthFlowError('invalid_client', 'The client metadata could not be read.')
  }
  const text = await response.text()
  if (text.length > 65536) {
    throw new OauthFlowError('invalid_client', 'The client metadata is too large.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new OauthFlowError('invalid_client', 'The client metadata is not JSON.')
  }
  const result = v.safeParse(clientSchema, parsed)
  if (!result.success || result.output.client_id !== clientId) {
    throw new OauthFlowError('invalid_client', 'The client metadata does not match this client.')
  }
  return {
    clientId,
    clientName: result.output.client_name ?? 'MCP client',
    redirectUris: result.output.redirect_uris,
  }
}

function publicClientUrl(clientId: string): URL {
  let url: URL
  try {
    url = new URL(clientId)
  } catch {
    throw new OauthFlowError('invalid_client', 'The client id must be an https URL.')
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new OauthFlowError('invalid_client', 'The client id must be an https URL.')
  }
  const host = url.hostname.toLowerCase()
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    isBlockedAddress(host)
  ) {
    throw new OauthFlowError('invalid_client', 'The client id host is not allowed.')
  }
  return url
}

function isBlockedAddress(host: string): boolean {
  if (host.includes(':') || host.startsWith('[')) {
    const bare = host.replace(/^\[|\]$/g, '').toLowerCase()
    return (
      bare === '::1' || bare.startsWith('fc') || bare.startsWith('fd') || bare.startsWith('fe80')
    )
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!ipv4) return false
  const parts = ipv4.slice(1).map((part) => Number(part))
  if (parts.some((part) => part > 255)) return true
  const [a, b] = parts
  if (a === undefined || b === undefined) return true
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}
