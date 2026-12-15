import type { McpServer } from '@modelcontextprotocol/server'

import type { MindbaseServices } from '../domain/services'
import { DomainError } from '../shared/errors'
import {
  contextInput,
  contextOutput,
  createRelationshipInput,
  knowledgeIdInput,
  knowledgeOutputSchema,
  relationshipResultOutput,
  saveDiscussionInput,
  saveOutput,
  searchInput,
  searchOutput,
  updateKnowledgeInput,
  updateOutput,
} from './schemas'

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const

const write = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const

export function registerMindbaseTools(server: McpServer, services: MindbaseServices): void {
  server.registerTool(
    'search_knowledge',
    {
      title: 'Search knowledge',
      description:
        'Search curated knowledge. Returns id, title, summary, type, source ids, and topic ids. Does not return full content. Default 5 results, maximum 20. Pass cursor to continue.',
      inputSchema: searchInput,
      outputSchema: searchOutput,
      annotations: readOnly,
    },
    (input) => run(() => services.search.search(input)),
  )

  server.registerTool(
    'get_knowledge',
    {
      title: 'Get knowledge',
      description:
        'Read one knowledge entry with its sources, topics, and relationships. Use this after search when the full text is needed.',
      inputSchema: knowledgeIdInput,
      outputSchema: knowledgeOutputSchema,
      annotations: readOnly,
    },
    (input) => run(() => services.knowledge.get(input)),
  )

  server.registerTool(
    'get_context',
    {
      title: 'Get knowledge context',
      description:
        'Build a short context for a question from the best lexical matches, their provenance, compact sources, and relationships between those matches. Does not return full content or export the database.',
      inputSchema: contextInput,
      outputSchema: contextOutput,
      annotations: readOnly,
    },
    (input) => run(() => services.search.getContext(input)),
  )

  server.registerTool(
    'save_discussion',
    {
      title: 'Save curated discussion',
      description:
        'Store one discussion source and a small set of curated findings. Do not store a chat transcript. Reuse is reported when the same source or the same finding text already exists. A same title with different content is a conflict and is not overwritten.',
      inputSchema: saveDiscussionInput,
      outputSchema: saveOutput,
      annotations: write,
    },
    (input) => run(() => services.saveDiscussion(input)),
  )

  server.registerTool(
    'update_knowledge',
    {
      title: 'Update knowledge',
      description:
        'Update only the fields you pass on one knowledge entry. Refreshes updatedAt and the search index. Does not merge a conflicting title.',
      inputSchema: updateKnowledgeInput,
      outputSchema: updateOutput,
      annotations: write,
    },
    (input) => run(() => services.knowledge.update(input)),
  )

  server.registerTool(
    'create_relationship',
    {
      title: 'Create relationship',
      description:
        'Link two existing knowledge entries. Both must belong to the current user. The same link is reused. A knowledge entry cannot link to itself.',
      inputSchema: createRelationshipInput,
      outputSchema: relationshipResultOutput,
      annotations: write,
    },
    (input) => run(() => services.relationships.create(input)),
  )
}

async function run<T>(work: () => Promise<T>): Promise<{
  content: Array<{ type: 'text'; text: string }>
  structuredContent: T
}> {
  try {
    const value = await work()
    return {
      content: [{ type: 'text', text: JSON.stringify(value) }],
      structuredContent: value,
    }
  } catch (error) {
    if (error instanceof DomainError) throw error
    console.error('Mindbase tool failed', error instanceof Error ? error.name : 'unknown')
    throw new Error('The request could not be completed.')
  }
}
