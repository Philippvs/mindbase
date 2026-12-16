import assert from 'node:assert/strict'
import test from 'node:test'

import {
  contextOutput,
  saveDiscussionInput,
  searchInput,
  updateKnowledgeInput,
  upsertSourceInput,
  upsertTopicInput,
} from '../lib/mcp/schemas.js'

test('existing MCP inputs stay valid without the new fields', () => {
  assert.equal(
    saveDiscussionInput.safeParse({
      source: { type: 'discussion', title: 'Notes' },
      knowledge: [
        {
          type: 'finding',
          title: 'One claim',
          content: 'One claim with enough text.',
          summary: 'One claim.',
        },
      ],
    }).success,
    true,
  )
  assert.equal(searchInput.safeParse({ query: 'claim' }).success, true)
  assert.equal(
    updateKnowledgeInput.safeParse({ knowledgeId: 'knowledge-1', title: 'Renamed' }).success,
    true,
  )
})

test('MCP schemas accept topic, source, claimKind, and context output', () => {
  assert.equal(
    upsertTopicInput.safeParse({
      name: 'Forecasting',
      description: 'Forecasts.',
      aliases: ['Prognosen'],
    }).success,
    true,
  )
  assert.equal(
    upsertSourceInput.safeParse({
      type: 'book',
      title: 'Superforecasting',
      authors: ['Philip Tetlock'],
    }).success,
    true,
  )
  assert.equal(
    updateKnowledgeInput.safeParse({
      knowledgeId: 'knowledge-1',
      sourceIds: ['source-1'],
      provenance: { claimKind: 'derived' },
    }).success,
    true,
  )
  assert.equal(
    updateKnowledgeInput.safeParse({
      knowledgeId: 'knowledge-1',
      provenance: { claimKind: 'guess' },
    }).success,
    false,
  )
  assert.equal(
    contextOutput.safeParse({
      items: [
        {
          id: 'knowledge-1',
          type: 'principle',
          title: 'One claim',
          summary: 'One claim.',
          sourceIds: ['source-1'],
          topicIds: ['topic-1'],
          provenance: { origin: 'discussion', claimKind: 'derived' },
          sources: [
            {
              id: 'source-1',
              type: 'discussion',
              title: 'Notes',
              originalSources: [
                { id: 'book-1', type: 'book', title: 'Superforecasting', authors: ['Tetlock'] },
              ],
            },
          ],
          topics: [{ id: 'topic-1', name: 'Forecasting', aliases: ['Prognosen'] }],
        },
      ],
      relationships: [],
      related: [],
    }).success,
    true,
  )
})
