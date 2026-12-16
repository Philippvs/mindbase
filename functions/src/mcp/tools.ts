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
  upsertSourceInput,
  upsertSourceOutput,
  upsertTopicInput,
  upsertTopicOutput,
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
        'Search curated knowledge. Every term must match, including topic names and aliases stored on an entry. Omit query only when topicIds is set; that lists the topic. Returns id, title, summary, type, source ids, and topic ids. Does not return full content. Default 5 results, maximum 20. Pass cursor to continue.',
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
        'Build a short context for a question from the best lexical matches. Each item includes provenance, topics, and compact sources. A discussion includes its original sources when those links exist. relationships are links inside the match list. related is one hop outside that list and has no full text. Does not export the database.',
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
        'Store one discussion source and a small set of curated findings. Do not store a chat transcript. Optional originalSourceIds must already exist and must be original sources, not discussions. Optional provenance.claimKind is direct, interpretation, derived, or unverified. This tool does not create topics. Reuse is reported when the same source or the same finding text already exists. A same title with different content is a conflict and is not overwritten.',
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
        'Update only the fields you pass on one knowledge entry. sourceIds and topicIds must already exist. provenance.claimKind is direct, interpretation, derived, or unverified and is not the knowledge type. Refreshes updatedAt and the search index. Does not merge a conflicting title. Omitting a field leaves it unchanged.',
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
        'Link two existing knowledge entries when one entry uses the other. Do not link entries only because they share a topic or similar words. Both must belong to the current user. The same link is reused and its description is kept. A knowledge entry cannot link to itself.',
      inputSchema: createRelationshipInput,
      outputSchema: relationshipResultOutput,
      annotations: write,
    },
    (input) => run(() => services.relationships.create(input)),
  )

  server.registerTool(
    'upsert_source',
    {
      title: 'Upsert source',
      description:
        'Create a book, article, study, podcast, discussion, note, project, or other source, or reuse the same URL or the same type and title. originalSourceIds is only for a discussion or a note. Each id must be an existing original source. The same source is not created twice.',
      inputSchema: upsertSourceInput,
      outputSchema: upsertSourceOutput,
      annotations: write,
    },
    (input) => run(() => services.sources.create(input)),
  )

  server.registerTool(
    'upsert_topic',
    {
      title: 'Upsert topic',
      description:
        'Create a topic or reuse the topic with the same name or alias. Aliases are added. A missing description is filled. An existing description is kept. The same topic is not created twice.',
      inputSchema: upsertTopicInput,
      outputSchema: upsertTopicOutput,
      annotations: write,
    },
    (input) => run(() => services.topics.create(input)),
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
