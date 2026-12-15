import { DomainError } from '../../shared/errors'
import type { SearchIndexEntry, StoredKnowledge } from '../types'
import { tokenize } from './tokenizer'

export function indexEntryFor(knowledge: StoredKnowledge): SearchIndexEntry {
  const tokens = tokenize(`${knowledge.title}\n${knowledge.summary}\n${knowledge.content}`)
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
