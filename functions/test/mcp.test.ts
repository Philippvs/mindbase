import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, describe, test } from 'node:test'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server'

import { createServices, type MindbaseServices } from '../lib/domain/services.js'
import { createMindbaseNodeHandler } from '../lib/mcp/http.js'
import { MemoryMindbaseRepository, tickingClock } from './memoryRepository.ts'

const resource = new URL('https://mindbase.test/mcp')
const tokens = new Map<string, string>([
  ['alice-token', 'alice'],
  ['bob-token', 'bob'],
  ['cara-token', 'cara'],
])

class MapTokenVerifier implements OAuthTokenVerifier {
  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const uid = tokens.get(token)
    if (!uid) throw new OAuthError(OAuthErrorCode.InvalidToken, 'The access token is invalid.')
    return {
      token,
      clientId: uid,
      scopes: ['knowledge'],
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      resource,
      extra: { uid },
    }
  }
}

const repos = new Map<string, MemoryMindbaseRepository>()
const clocks = new Map<string, () => Date>()

function servicesFor(uid: string): MindbaseServices {
  let repo = repos.get(uid)
  if (!repo) {
    repo = new MemoryMindbaseRepository()
    repos.set(uid, repo)
  }
  let clock = clocks.get(uid)
  if (!clock) {
    clock = tickingClock()
    clocks.set(uid, clock)
  }
  return createServices(repo, clock)
}

let server: http.Server
let baseUrl: URL

function payload(result: { structuredContent?: unknown; content?: unknown[] }): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent
  const block = result.content?.find(
    (item) => typeof item === 'object' && item !== null && 'text' in item,
  ) as { text?: string } | undefined
  if (!block?.text) throw new Error('Tool result has no payload.')
  return JSON.parse(block.text) as unknown
}

async function connect(
  token: string,
  mode: 'legacy' | 'auto',
): Promise<{ client: Client; contentType: string }> {
  let contentType = ''
  const client = new Client(
    { name: 'mindbase-test', version: '1.0.0' },
    { versionNegotiation: { mode } },
  )
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', baseUrl), {
    authProvider: { token: async () => token },
    fetch: async (input, init) => {
      const response = await fetch(input, init)
      contentType = response.headers.get('content-type') ?? contentType
      return response
    },
  })
  await client.connect(transport)
  return { client, contentType }
}

describe('mcp http', { concurrency: 1 }, () => {
  before(async () => {
    const handler = createMindbaseNodeHandler({
      verifier: new MapTokenVerifier(),
      resourceServerUrl: resource,
      authorizationServerIssuer: 'https://mindbase.test',
      servicesFor,
    })
    server = http.createServer((req, res) => {
      void handler(req, res).catch((error: unknown) => {
        res.statusCode = 500
        res.end(error instanceof Error ? error.name : 'error')
      })
    })
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Test server has no port.')
    baseUrl = new URL(`http://127.0.0.1:${address.port}`)
  })

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  })

  test('metadata is public and MCP requests require a bearer token', async () => {
    const metadata = await fetch(new URL('/mcp/oauth-protected-resource', baseUrl))
    assert.equal(metadata.status, 200)
    const body = (await metadata.json()) as { resource?: string; authorization_servers?: unknown }
    assert.equal(body.resource, resource.href)
    assert.deepEqual(body.authorization_servers, ['https://mindbase.test'])

    const wellKnown = await fetch(new URL('/.well-known/oauth-protected-resource', baseUrl))
    assert.equal(wellKnown.status, 200)

    const denied = await fetch(new URL('/mcp', baseUrl), { method: 'POST', body: '{}' })
    assert.equal(denied.status, 401)
    assert.match(denied.headers.get('www-authenticate') ?? '', /Bearer/i)

    const options = await fetch(new URL('/mcp', baseUrl), { method: 'OPTIONS' })
    assert.equal(options.status, 204)
  })

  test('legacy initialize lists the tools and can save then search', async () => {
    const { client, contentType } = await connect('alice-token', 'legacy')
    try {
      const listed = await client.listTools()
      assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), [
        'create_relationship',
        'find_candidates',
        'get_analysis',
        'get_context',
        'get_knowledge',
        'list_analyses',
        'record_analysis',
        'review_proposal',
        'save_discussion',
        'search_knowledge',
        'set_analysis_automation',
        'start_analysis',
        'update_knowledge',
        'upsert_source',
        'upsert_topic',
      ])
      assert.match(contentType, /text\/event-stream|application\/json/)

      const saved = payload(
        await client.callTool({
          name: 'save_discussion',
          arguments: {
            source: { type: 'discussion', title: 'MCP review' },
            knowledge: [
              {
                type: 'finding',
                title: 'Cursor pages stay small',
                content: 'A search page returns at most twenty compact hits.',
                summary: 'Search pages stay small.',
              },
            ],
          },
        }),
      ) as { source: { status: string }; knowledge: Array<{ id: string; status: string }> }
      assert.equal(saved.source.status, 'created')
      assert.equal(saved.knowledge[0]?.status, 'created')

      const found = payload(
        await client.callTool({
          name: 'search_knowledge',
          arguments: { query: 'cursor pages' },
        }),
      ) as { results: Array<{ id: string; title: string; content?: string }> }
      assert.equal(found.results[0]?.title, 'Cursor pages stay small')
      assert.equal(found.results[0]?.content, undefined)
      assert.equal(found.results[0]?.id, saved.knowledge[0]?.id)
    } finally {
      await client.close()
    }
  })

  test('a modern discover handshake connects', async () => {
    const { client, contentType } = await connect('alice-token', 'auto')
    try {
      const listed = await client.listTools()
      assert.equal(listed.tools.length, 15)
      assert.match(contentType, /text\/event-stream|application\/json/)
    } finally {
      await client.close()
    }
  })

  test('invalid tool input and a missing entry are errors', async () => {
    const { client } = await connect('alice-token', 'legacy')
    try {
      const missing = await client.callTool({
        name: 'get_knowledge',
        arguments: { knowledgeId: 'missing-id' },
      })
      assert.equal(missing.isError, true)

      const empty = await client.callTool({
        name: 'search_knowledge',
        arguments: { query: '' },
      })
      assert.equal(empty.isError, true)

      const overLimit = await client.callTool({
        name: 'search_knowledge',
        arguments: { query: 'cursor', limit: 21 },
      })
      assert.equal(overLimit.isError, true)
    } finally {
      await client.close()
    }
  })

  test('a second user cannot read the first user data', async () => {
    const alice = (await connect('alice-token', 'legacy')).client
    const bob = (await connect('bob-token', 'legacy')).client
    try {
      const saved = payload(
        await alice.callTool({
          name: 'save_discussion',
          arguments: {
            source: { type: 'discussion', title: 'Alice notes' },
            knowledge: [
              {
                type: 'observation',
                title: 'Alice private marker',
                content: 'Only Alice can read this marker later.',
                summary: 'Alice private marker stays private.',
              },
            ],
          },
        }),
      ) as { knowledge: Array<{ id: string }> }
      const id = saved.knowledge[0]?.id
      assert.ok(id)

      const bobSearch = payload(
        await bob.callTool({
          name: 'search_knowledge',
          arguments: { query: 'private marker' },
        }),
      ) as { results: unknown[] }
      assert.deepEqual(bobSearch.results, [])

      const bobGet = await bob.callTool({
        name: 'get_knowledge',
        arguments: { knowledgeId: id },
      })
      assert.equal(bobGet.isError, true)
    } finally {
      await alice.close()
      await bob.close()
    }
  })

  test('upsert tools reuse records and update_knowledge accepts claimKind', async () => {
    const { client } = await connect('cara-token', 'legacy')
    try {
      const topic = payload(
        await client.callTool({
          name: 'upsert_topic',
          arguments: {
            name: 'Forecasting',
            description: 'Forecasts and uncertainty.',
            aliases: ['Prognosen'],
          },
        }),
      ) as { topic: { id: string; aliases?: string[] }; status: string }
      const again = payload(
        await client.callTool({
          name: 'upsert_topic',
          arguments: { name: 'Prognosen' },
        }),
      ) as { topic: { id: string }; status: string }
      assert.equal(topic.status, 'created')
      assert.equal(again.status, 'reused')
      assert.equal(again.topic.id, topic.topic.id)
      assert.ok(topic.topic.aliases?.includes('Prognosen'))

      const book = payload(
        await client.callTool({
          name: 'upsert_source',
          arguments: {
            type: 'book',
            title: 'Superforecasting',
            authors: ['Philip Tetlock', 'Dan Gardner'],
          },
        }),
      ) as { source: { id: string }; status: string }
      const sameBook = payload(
        await client.callTool({
          name: 'upsert_source',
          arguments: { type: 'book', title: 'superforecasting' },
        }),
      ) as { source: { id: string }; status: string }
      assert.equal(book.status, 'created')
      assert.equal(sameBook.status, 'reused')
      assert.equal(sameBook.source.id, book.source.id)

      const saved = payload(
        await client.callTool({
          name: 'save_discussion',
          arguments: {
            source: {
              type: 'discussion',
              title: 'Tetlock notes',
              originalSourceIds: [book.source.id],
            },
            knowledge: [
              {
                type: 'principle',
                title: 'A good question is not yet a forecast',
                content: 'A causal question still needs a probability and a date.',
                summary: 'A question is not a forecast.',
                topicIds: [topic.topic.id],
                provenance: { claimKind: 'derived' },
              },
            ],
          },
        }),
      ) as { knowledge: Array<{ id: string }> }
      const id = saved.knowledge[0]?.id
      assert.ok(id)

      const updated = payload(
        await client.callTool({
          name: 'update_knowledge',
          arguments: {
            knowledgeId: id,
            sourceIds: [book.source.id],
            provenance: { claimKind: 'derived' },
          },
        }),
      ) as { provenance: { claimKind?: string }; sourceIds: string[]; content: string }
      assert.equal(updated.provenance.claimKind, 'derived')
      assert.deepEqual(updated.sourceIds, [book.source.id])

      const found = payload(
        await client.callTool({
          name: 'search_knowledge',
          arguments: { query: 'Prognosen' },
        }),
      ) as { results: Array<{ id: string }> }
      assert.equal(found.results[0]?.id, id)

      const rejected = await client.callTool({
        name: 'update_knowledge',
        arguments: { knowledgeId: id, sourceIds: ['missing-source'] },
      })
      assert.equal(rejected.isError, true)
    } finally {
      await client.close()
    }
  })

  test('analysis proposes a link and does not store it until review', async () => {
    const { client } = await connect('cara-token', 'legacy')
    try {
      const saved = payload(
        await client.callTool({
          name: 'save_discussion',
          arguments: {
            source: { type: 'discussion', title: 'Analysis notes' },
            knowledge: [
              {
                type: 'finding',
                title: 'Calibration teams',
                content: 'Forecast calibration raises accuracy in superforecasting teams.',
                summary: 'Forecast calibration raises accuracy in teams.',
              },
              {
                type: 'finding',
                title: 'Calibration practice',
                content: 'Forecast calibration raises accuracy in superforecasting practice.',
                summary: 'Forecast calibration raises accuracy in practice.',
              },
            ],
          },
        }),
      ) as { knowledge: Array<{ id: string }> }
      const ids = saved.knowledge.map((item) => item.id)
      const left = ids[0]
      const right = ids[1]
      assert.ok(left && right)
      const prepared = payload(
        await client.callTool({
          name: 'start_analysis',
          arguments: { knowledgeIds: ids },
        }),
      ) as {
        status: string
        model: string
        id: string
        relationshipProposals: unknown[]
      }
      assert.equal(prepared.status, 'completed')
      assert.equal(prepared.model, 'chatgpt-mcp')
      assert.equal(prepared.relationshipProposals.length, 0)
      const run = payload(
        await client.callTool({
          name: 'record_analysis',
          arguments: {
            runId: prepared.id,
            judgments: [
              {
                knowledgeIds: [left, right],
                classification: 'complementary',
                rationale:
                  'The team claim and the practice claim describe the same calibration result in two settings. They do not deny each other.',
                claims: [
                  { knowledgeId: left, claim: 'Calibration raises accuracy in teams.' },
                  { knowledgeId: right, claim: 'Calibration raises accuracy in practice.' },
                ],
                limitations: [],
                confidence: 0.8,
              },
            ],
          },
        }),
      ) as { relationshipProposals: Array<{ id: string; status: string }> }
      const proposal = run.relationshipProposals[0]
      assert.ok(proposal)
      const reviewed = payload(
        await client.callTool({
          name: 'review_proposal',
          arguments: { runId: run.id, proposalId: proposal.id, decision: 'reject' },
        }),
      ) as { relationshipProposals: Array<{ id: string; status: string }> }
      assert.equal(
        reviewed.relationshipProposals.find((item) => item.id === proposal.id)?.status,
        'rejected',
      )

      const listed = payload(await client.callTool({ name: 'list_analyses', arguments: {} })) as {
        runs: Array<{ id: string; status: string }>
      }
      assert.equal(
        listed.runs.some((item) => item.id === run.id && item.status === 'completed'),
        true,
      )
      const fetched = payload(
        await client.callTool({
          name: 'get_analysis',
          arguments: { runId: proposal.id },
        }),
      ) as { id: string }
      assert.equal(fetched.id, run.id)

      const settings = payload(
        await client.callTool({
          name: 'set_analysis_automation',
          arguments: { enabled: false },
        }),
      ) as { enabled: boolean }
      assert.equal(settings.enabled, false)
    } finally {
      await client.close()
    }
  })
})
