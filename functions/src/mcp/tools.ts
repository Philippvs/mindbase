import type { McpServer } from '@modelcontextprotocol/server'

import type { MindbaseServices } from '../domain/services'
import { DomainError } from '../shared/errors'
import {
  analysisRunIdInput,
  analysisRunOutput,
  analysisSettingsInput,
  analysisSettingsOutput,
  candidateInput,
  candidateOutput,
  contextInput,
  contextOutput,
  createRelationshipInput,
  knowledgeIdInput,
  knowledgeOutputSchema,
  listAnalysisInput,
  listAnalysisOutput,
  recordAnalysisInput,
  relationshipResultOutput,
  reviewProposalInput,
  saveDiscussionInput,
  saveOutput,
  searchInput,
  searchOutput,
  startAnalysisInput,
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

  server.registerTool(
    'find_candidates',
    {
      title: 'Find related knowledge',
      description:
        'Find entries that share distinctive terms with one entry or a query. Unlike search_knowledge, not every term must match. A shared topic or similar wording alone is not a hit. Returns id, title, summary, shared terms, and a score. Does not return full content and does not create a relationship.',
      inputSchema: candidateInput,
      outputSchema: candidateOutput,
      annotations: readOnly,
    },
    (input) => run(() => services.search.findCandidates(input)),
  )

  server.registerTool(
    'start_analysis',
    {
      title: 'Start knowledge analysis',
      description:
        'Prepare context for ChatGPT to analyze. Loads the chosen entries, candidate entries from the search index, existing links, sources, and authors. Does not judge meaning and does not create a relationship or a synthesis. Shared words only select candidates. The returned id is the run id. Record judgments with record_analysis.',
      inputSchema: startAnalysisInput,
      outputSchema: analysisRunOutput,
      annotations: write,
    },
    (input) => run(() => services.analysis.start(input)),
  )

  server.registerTool(
    'record_analysis',
    {
      title: 'Record analysis judgments',
      description:
        'Store ChatGPT judgments on a completed analysis run. Classifications are aligned, complementary, contradictory, or different_scope. Each judgment needs a rationale, one claim per entry, limitations, and a confidence from 0 to 1. A synthesis title states the new conclusion. Nothing is accepted. review_proposal accepts or rejects. Shared words are not a reason to call this tool. Resubmitting the same open judgment updates it and does not duplicate it.',
      inputSchema: recordAnalysisInput,
      outputSchema: analysisRunOutput,
      annotations: write,
    },
    (input) => run(() => services.analysis.record(input)),
  )

  server.registerTool(
    'get_analysis',
    {
      title: 'Get analysis run',
      description:
        'Read one analysis run, including proposed relationships and syntheses. Pass the run id from list_analyses or start_analysis. A proposal id from that run also resolves to the same run. A knowledge id does not. Proposals are not knowledge until they are accepted.',
      inputSchema: analysisRunIdInput,
      outputSchema: analysisRunOutput,
      annotations: readOnly,
    },
    (input) => run(() => services.analysis.get(input)),
  )

  server.registerTool(
    'list_analyses',
    {
      title: 'List analysis runs',
      description:
        'List recent analysis runs for the signed-in user. Newest first. Default 20. Each run id is runs[].id. Nested proposal ids are not run ids. get_analysis accepts either the run id or a proposal id from that run.',
      inputSchema: listAnalysisInput,
      outputSchema: listAnalysisOutput,
      annotations: readOnly,
    },
    (input) => run(() => services.analysis.list(input)),
  )

  server.registerTool(
    'review_proposal',
    {
      title: 'Review analysis proposal',
      description:
        'Accept, reject, or revise one proposal on a completed analysis run. Accept stores a relationship, or a derived synthesis with save_discussion. An existing link of the same type is updated with the accepted rationale and is not duplicated. Reject stores nothing. Revise edits a synthesis before acceptance. An existing entry with the same title is not overwritten.',
      inputSchema: reviewProposalInput,
      outputSchema: analysisRunOutput,
      annotations: write,
    },
    (input) => run(() => services.analysis.review(input)),
  )

  server.registerTool(
    'set_analysis_automation',
    {
      title: 'Set analysis automation',
      description:
        'Turn context preparation on or off for this user, and set how many new entries one scheduled pass loads. Off is the default. The schedule does not judge meaning and does not store relationships or syntheses. ChatGPT records those with record_analysis. A manual start_analysis still works while this is off.',
      inputSchema: analysisSettingsInput,
      outputSchema: analysisSettingsOutput,
      annotations: write,
    },
    (input) => run(() => services.analysis.setSettings(input)),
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
