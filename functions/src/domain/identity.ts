import { sha256 } from '../shared/hash'
import type { RelationshipType } from './types'

export function normalizeTitle(title: string): string {
  return title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function normalizeUrl(url: string): string {
  const parsed = new URL(url.trim())
  parsed.hash = ''
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1)
  }
  return parsed.toString()
}

export function sourceDedupeKey(source: { type: string; title: string; url?: string }): string {
  if (source.url) return sha256(`url\n${normalizeUrl(source.url)}`)
  return sha256(`source\n${source.type}\n${normalizeTitle(source.title)}`)
}

export function knowledgeDedupeKey(type: string, title: string): string {
  return sha256(`knowledge\n${type}\n${normalizeTitle(title)}`)
}

export function contentHash(content: string): string {
  return sha256(content.normalize('NFKC').trim().replace(/\s+/g, ' '))
}

export function topicDedupeKey(name: string): string {
  return sha256(`topic\n${normalizeTitle(name)}`)
}

export function relationshipId(fromId: string, toId: string, type: RelationshipType): string {
  return sha256(`${fromId}\n${toId}\n${type}`).slice(0, 32)
}
