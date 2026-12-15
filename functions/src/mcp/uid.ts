import type { AuthInfo } from '@modelcontextprotocol/server'

import { ID_PATTERN, LIMITS } from '../domain/limits'

export function requireUid(auth: AuthInfo | undefined): string {
  const uid = auth?.extra?.uid
  if (typeof uid !== 'string' || uid.length > LIMITS.idMax || !ID_PATTERN.test(uid)) {
    throw new Error('Missing authentication.')
  }
  return uid
}
