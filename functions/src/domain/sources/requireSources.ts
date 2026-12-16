import { DomainError } from '../../shared/errors'
import { ORIGINAL_SOURCE_TYPES } from '../limits'
import type { MindbaseTransaction } from '../repository'
import type { SourceType, StoredSource } from '../types'

const ORIGINAL = new Set<string>(ORIGINAL_SOURCE_TYPES)

export async function requireSources(
  tx: MindbaseTransaction,
  ids: readonly string[],
): Promise<StoredSource[]> {
  return loadSources(tx, ids, 'Unknown source')
}

/**
 * Original sources are books, articles, studies, podcasts, projects, or other
 * works. A discussion cannot point at itself or at another discussion.
 */
export async function requireOriginalSources(
  tx: MindbaseTransaction,
  ids: readonly string[],
  ownerId?: string,
): Promise<StoredSource[]> {
  const sources = await loadSources(tx, ids, 'Unknown source')
  for (const source of sources) {
    if (ownerId && source.id === ownerId) {
      throw new DomainError('validation', 'A source cannot list itself as an original source.')
    }
    if (!ORIGINAL.has(source.type)) {
      throw new DomainError(
        'validation',
        `Source ${source.id} is not an original source. Use a book, article, study, podcast, project, or other source.`,
      )
    }
  }
  return sources
}

export function canLinkOriginalSources(type: SourceType): boolean {
  return type === 'discussion' || type === 'note'
}

async function loadSources(
  tx: MindbaseTransaction,
  ids: readonly string[],
  label: string,
): Promise<StoredSource[]> {
  if (ids.length === 0) return []
  const found = await tx.getSources(ids)
  if (found.length !== ids.length) {
    const foundIds = new Set(found.map((source) => source.id))
    const missing = ids.filter((id) => !foundIds.has(id))
    throw new DomainError('validation', `${label}: ${missing.join(', ')}.`)
  }
  const byId = new Map(found.map((source) => [source.id, source]))
  return ids.flatMap((id) => {
    const source = byId.get(id)
    return source ? [source] : []
  })
}
