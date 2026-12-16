import { DomainError } from '../../shared/errors'
import { LIMITS } from '../limits'
import type { SearchIndexEntry, StoredKnowledge } from '../types'
import { tokenize } from './tokenizer'

export function indexEntryFor(
  knowledge: StoredKnowledge,
  topics: readonly { name: string; aliases?: string[] }[] = [],
): SearchIndexEntry {
  const topicText = topics
    .map((topic) => [topic.name, ...(topic.aliases ?? [])].join('\n'))
    .join('\n')
  const tokens = mergeTokens(tokenize(topicText), tokenize(bodyText(knowledge)))
  if (tokens.length === 0) {
    throw new DomainError(
      'validation',
      'The text has no searchable terms. Use a more specific title or summary.',
    )
  }

  return {
    id: knowledge.id,
    entityType: 'knowledge',
    entityId: knowledge.id,
    title: knowledge.title,
    summary: knowledge.summary,
    tokens,
    knowledgeType: knowledge.type,
    topicIds: knowledge.topicIds,
    sourceIds: knowledge.sourceIds,
    updatedAt: knowledge.updatedAt,
  }
}

function bodyText(knowledge: StoredKnowledge): string {
  return `${knowledge.title}\n${knowledge.summary}\n${knowledge.content}`
}

/** Topic names and aliases stay ahead of the body so the token cap cannot drop them. */
function mergeTokens(first: readonly string[], second: readonly string[]): string[] {
  const tokens: string[] = []
  const seen = new Set<string>()
  for (const token of [...first, ...second]) {
    if (seen.has(token)) continue
    seen.add(token)
    tokens.push(token)
    if (tokens.length >= LIMITS.maxTokens) break
  }
  return tokens
}
