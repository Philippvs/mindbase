import { McpServer, type AuthInfo } from '@modelcontextprotocol/server'

import type { MindbaseServices } from '../domain/services'
import { registerMindbaseTools } from './tools'
import { requireUid } from './uid'

const INSTRUCTIONS = [
  'Mindbase stores curated personal knowledge for later reuse.',
  'Search before saving.',
  'Store findings, principles, hypotheses, interpretations, questions, and observations.',
  'Do not store chat transcripts or invent sources.',
  'A discussion is the working context. A book, article, study, or podcast is an original source. Link them. Do not store the book as a discussion.',
  'Reuse topics with upsert_topic. save_discussion does not create topics.',
  'claimKind says how a statement sits against its source. It is not the knowledge type.',
  'Full text comes from get_knowledge. Search and context return summaries.',
  'Create a relationship only when one entry uses another, and only when the user asks for that link. Do not link entries only because they share a topic or similar words.',
  'You judge meaning. Mindbase does not. start_analysis returns context. record_analysis stores your classifications and syntheses as proposals. review_proposal is how the user accepts them.',
  'Classifications are aligned, complementary, contradictory, and different_scope. A shared word is not a classification. A contradiction needs the same subject and comparable conditions.',
  'Analysis proposals are not knowledge. Do not invent sources, authors, or links.',
  'A reused record was not changed. A conflict was not overwritten.',
].join(' ')

export function createMindbaseServer(
  auth: AuthInfo | undefined,
  servicesFor: (uid: string) => MindbaseServices,
): McpServer {
  const server = new McpServer(
    { name: 'mindbase', version: '1.0.0', title: 'Mindbase' },
    { instructions: INSTRUCTIONS },
  )
  registerMindbaseTools(server, servicesFor(requireUid(auth)))
  return server
}
