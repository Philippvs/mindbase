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
  'Create a relationship only when one entry uses another, and only when the user asks for that link. Do not link entries only because they share a topic.',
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
