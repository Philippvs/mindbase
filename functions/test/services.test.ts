import assert from 'node:assert/strict'
import test from 'node:test'

import { LIMITS } from '../lib/domain/limits.js'
import { createServices, type MindbaseServices } from '../lib/domain/services.js'
import { DomainError } from '../lib/shared/errors.js'
import { MemoryMindbaseRepository, tickingClock } from './memoryRepository.ts'

function services(): { repo: MemoryMindbaseRepository; api: MindbaseServices } {
  const repo = new MemoryMindbaseRepository()
  return { repo, api: createServices(repo, tickingClock()) }
}

function finding(title: string, overrides: Record<string, unknown> = {}) {
  return {
    type: 'finding' as const,
    title,
    content: `${title} states one reusable claim.`,
    summary: `${title} in one sentence.`,
    ...overrides,
  }
}

function discussion(title: string, knowledge: unknown[]) {
  return {
    source: { type: 'discussion' as const, title },
    knowledge,
  }
}

test('a source is reused by title and by normalized URL', async () => {
  const { repo, api } = services()
  const first = await api.sources.create({ type: 'book', title: 'Antifragile' })
  const again = await api.sources.create({ type: 'book', title: '  antifragile  ' })
  assert.equal(again.status, 'reused')
  assert.equal(again.source.id, first.source.id)

  const article = await api.sources.create({
    type: 'article',
    title: 'First title',
    url: 'https://example.com/notes/',
  })
  const sameUrl = await api.sources.create({
    type: 'article',
    title: 'Different title',
    url: 'https://example.com/notes',
  })
  assert.equal(sameUrl.status, 'reused')
  assert.equal(sameUrl.source.id, article.source.id)
  assert.equal(repo.sourceCount(), 2)
  assert.equal('dedupeKey' in again.source, false)
})

test('a topic is reused by normalized name', async () => {
  const { api } = services()
  const created = await api.topics.create({ name: 'Decision Making' })
  const reused = await api.topics.create({ name: 'decision making' })
  assert.equal(created.status, 'created')
  assert.equal(reused.status, 'reused')
  assert.equal(reused.topic.id, created.topic.id)
})

test('an unknown topic writes nothing', async () => {
  const { repo, api } = services()
  await assert.rejects(
    () =>
      api.saveDiscussion(
        discussion('Review', [finding('Local claim', { topicIds: ['missing-topic'] })]),
      ),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  assert.equal(repo.knowledgeCount(), 0)
  assert.equal(repo.sourceCount(), 0)
})

test('a repeated save reuses the source and the finding', async () => {
  const { repo, api } = services()
  const input = discussion('Design review', [finding('Small batches reduce risk')])
  const first = await api.saveDiscussion(input)
  const second = await api.saveDiscussion(input)
  assert.equal(first.source.status, 'created')
  assert.equal(second.source.status, 'reused')
  assert.equal(second.source.id, first.source.id)
  assert.equal(second.knowledge[0]?.status, 'reused')
  assert.equal(second.knowledge[0]?.id, first.knowledge[0]?.id)
  assert.equal(repo.knowledgeCount(), 1)
  assert.equal(repo.sourceCount(), 1)
})

test('the same title with different content is a conflict and is not overwritten', async () => {
  const { repo, api } = services()
  const first = await api.saveDiscussion(
    discussion('Review', [finding('Small batches reduce risk', { content: 'Original claim.' })]),
  )
  const second = await api.saveDiscussion(
    discussion('Review', [finding('Small batches reduce risk', { content: 'A different claim.' })]),
  )
  assert.equal(second.knowledge[0]?.status, 'conflict')
  assert.equal(second.knowledge[0]?.id, first.knowledge[0]?.id)
  const detail = await api.knowledge.get({ knowledgeId: first.knowledge[0]?.id })
  assert.equal(detail.knowledge.content, 'Original claim.')
  assert.equal(repo.knowledgeCount(), 1)
})

test('one request cannot repeat a finding title', async () => {
  const { repo, api } = services()
  await assert.rejects(
    () =>
      api.saveDiscussion(
        discussion('Review', [finding('Same title'), finding('Same title', { content: 'Other.' })]),
      ),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  assert.equal(repo.knowledgeCount(), 0)
})

test('search returns compact hits and requires every term', async () => {
  const { api } = services()
  await api.saveDiscussion(
    discussion('Training notes', [
      finding('Cold water', {
        content: 'Cold water after hard work speeds recovery.',
        summary: 'Cold water speeds recovery.',
      }),
    ]),
  )
  const page = await api.search.search({ query: 'cold water' })
  assert.equal(page.results.length, 1)
  const hit = page.results[0]
  assert.ok(hit)
  assert.equal(hit.title, 'Cold water')
  assert.equal('content' in hit, false)
  assert.equal('tokens' in hit, false)
  assert.equal(hit.sourceIds.length, 1)

  const miss = await api.search.search({ query: 'cold volcano' })
  assert.deepEqual(miss.results, [])
})

test('a folded German query matches the stored form', async () => {
  const { api } = services()
  await api.saveDiscussion(discussion('Book club', [finding('Antifragilität')]))
  const page = await api.search.search({ query: 'antifragilitaet' })
  assert.equal(page.results.length, 1)
  assert.equal(page.results[0]?.title, 'Antifragilität')
})

test('a stopword-only query is rejected', async () => {
  const { api } = services()
  await assert.rejects(
    () => api.search.search({ query: 'the and' }),
    (error: unknown) =>
      error instanceof DomainError &&
      error.code === 'validation' &&
      error.message === 'The query has no searchable terms.',
  )
})

test('search pages by cursor and keeps the default limit', async () => {
  const { api } = services()
  for (let index = 0; index < 6; index += 1) {
    await api.saveDiscussion(discussion(`Notes ${index}`, [finding(`Cascade claim ${index}`)]))
  }

  const first = await api.search.search({ query: 'cascade' })
  assert.equal(first.results.length, LIMITS.searchDefault)
  assert.ok(first.nextCursor)

  const second = await api.search.search({ query: 'cascade', cursor: first.nextCursor })
  assert.equal(second.results.length, 1)
  assert.equal(second.nextCursor, undefined)
  assert.notEqual(second.results[0]?.id, first.results[0]?.id)

  await assert.rejects(
    () => api.search.search({ query: 'other term', cursor: first.nextCursor }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
})

test('search stops after the candidate budget and continues from the cursor', async () => {
  const { api } = services()
  await api.saveDiscussion(
    discussion('Oldest', [
      finding('Plankton hold', {
        content: 'zephyrindex plankton survives cold seas.',
        summary: 'Plankton hold under zephyrindex.',
      }),
    ]),
  )
  for (let index = 0; index < LIMITS.maxCandidates; index += 1) {
    await api.saveDiscussion(
      discussion(`Noise source ${index}`, [
        finding(`Noise ${index}`, {
          content: `zephyrindex filler ${index} stays unrelated.`,
          summary: `zephyrindex filler ${index}.`,
        }),
      ]),
    )
  }

  const first = await api.search.search({ query: 'zephyrindex plankton', limit: 5 })
  assert.deepEqual(first.results, [])
  assert.ok(first.nextCursor)

  const second = await api.search.search({
    query: 'zephyrindex plankton',
    limit: 5,
    cursor: first.nextCursor,
  })
  assert.equal(second.results.length, 1)
  assert.equal(second.results[0]?.title, 'Plankton hold')
})

test('topic and type filters exclude other entries', async () => {
  const { api } = services()
  const topic = await api.topics.create({ name: 'Decision Making' })
  await api.saveDiscussion(
    discussion('Filters', [
      finding('Bias under pressure', { topicIds: [topic.topic.id] }),
      finding('Bias without a topic'),
      {
        type: 'principle',
        title: 'Bias as a principle',
        content: 'Bias under pressure needs an explicit check.',
        summary: 'Name the bias before the choice.',
      },
    ]),
  )

  const byTopic = await api.search.search({ query: 'bias', topicIds: [topic.topic.id] })
  assert.deepEqual(
    byTopic.results.map((hit) => hit.title),
    ['Bias under pressure'],
  )

  const byType = await api.search.search({ query: 'bias', types: ['principle'] })
  assert.deepEqual(
    byType.results.map((hit) => hit.title),
    ['Bias as a principle'],
  )
})

test('an update changes only the given fields and the index', async () => {
  const { api } = services()
  const saved = await api.saveDiscussion(discussion('Review', [finding('Old glacier term')]))
  const id = saved.knowledge[0]?.id
  assert.ok(id)

  const updated = await api.knowledge.update({
    knowledgeId: id,
    title: 'New volcano term',
    summary: 'Volcano term replaces the old wording.',
    content: 'The volcano term is the claim to keep.',
  })
  assert.equal(updated.title, 'New volcano term')
  assert.equal(updated.id, id)
  assert.notEqual(updated.updatedAt, updated.createdAt)

  const oldHits = await api.search.search({ query: 'glacier' })
  const newHits = await api.search.search({ query: 'volcano' })
  assert.deepEqual(oldHits.results, [])
  assert.equal(newHits.results[0]?.id, id)
})

test('relationships require two distinct existing entries and do not duplicate', async () => {
  const { api } = services()
  const saved = await api.saveDiscussion(
    discussion('Links', [finding('First claim'), finding('Second claim')]),
  )
  const fromId = saved.knowledge[0]?.id
  const toId = saved.knowledge[1]?.id
  assert.ok(fromId && toId)

  await assert.rejects(
    () =>
      api.relationships.create({
        fromKnowledgeId: fromId,
        toKnowledgeId: fromId,
        type: 'supports',
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  await assert.rejects(
    () =>
      api.relationships.create({
        fromKnowledgeId: fromId,
        toKnowledgeId: 'missing-target',
        type: 'supports',
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'not_found',
  )

  const created = await api.relationships.create({
    fromKnowledgeId: fromId,
    toKnowledgeId: toId,
    type: 'supports',
    description: 'The first claim supports the second.',
  })
  const reused = await api.relationships.create({
    fromKnowledgeId: fromId,
    toKnowledgeId: toId,
    type: 'supports',
    description: 'A later note must not replace the first.',
  })
  assert.equal(created.status, 'created')
  assert.equal(reused.status, 'reused')
  assert.equal(reused.relationship.id, created.relationship.id)
  assert.equal(reused.relationship.description, 'The first claim supports the second.')
})

test('context returns provenance, sources, and links between hits', async () => {
  const { api } = services()
  const saved = await api.saveDiscussion(
    discussion('Context talk', [finding('Sharedtoken alpha'), finding('Sharedtoken beta')]),
  )
  const fromId = saved.knowledge[0]?.id
  const toId = saved.knowledge[1]?.id
  assert.ok(fromId && toId)
  await api.relationships.create({
    fromKnowledgeId: fromId,
    toKnowledgeId: toId,
    type: 'extends',
  })

  const context = await api.search.getContext({ query: 'sharedtoken' })
  assert.equal(context.items.length, 2)
  assert.equal('content' in context.items[0]!, false)
  assert.equal(context.items[0]?.provenance.origin, 'discussion')
  assert.equal(context.items[0]?.sources.length, 1)
  assert.equal(context.items[0]?.sources[0]?.title, 'Context talk')
  assert.equal(context.relationships.length, 1)
  assert.equal(context.relationships[0]?.type, 'extends')
})

test('two repositories do not see each other', async () => {
  const alice = services()
  const bob = services()
  const saved = await alice.api.saveDiscussion(discussion('Private', [finding('Private glacier')]))
  const id = saved.knowledge[0]?.id
  assert.ok(id)

  const page = await bob.api.search.search({ query: 'glacier' })
  assert.deepEqual(page.results, [])
  await assert.rejects(
    () => bob.api.knowledge.get({ knowledgeId: id }),
    (error: unknown) => error instanceof DomainError && error.code === 'not_found',
  )
})

test('a topic is reused by alias and a second topic cannot take that alias', async () => {
  const { api } = services()
  const created = await api.topics.create({
    name: 'Forecasting',
    description: 'Forecasts and uncertainty.',
    aliases: ['Prognosen', 'Forecasting'],
  })
  const byAlias = await api.topics.create({ name: 'prognosen' })
  assert.equal(byAlias.status, 'reused')
  assert.equal(byAlias.topic.id, created.topic.id)
  assert.equal(byAlias.topic.updatedAt, created.topic.updatedAt)

  await api.topics.create({ name: 'Other area' })
  await assert.rejects(
    () => api.topics.create({ name: 'Other area', aliases: ['Prognosen'] }),
    (error: unknown) => error instanceof DomainError && error.code === 'conflict',
  )
})

test('a book is reused and a discussion can link it once', async () => {
  const { repo, api } = services()
  const book = await api.sources.create({
    type: 'book',
    title: 'The 48 Laws of Power',
    authors: ['Robert Greene'],
  })
  const again = await api.sources.create({ type: 'book', title: 'the 48 laws of power' })
  assert.equal(again.status, 'reused')
  assert.equal(again.source.id, book.source.id)
  assert.equal(repo.sourceCount(), 1)

  await assert.rejects(
    () =>
      api.sources.create({
        type: 'book',
        title: 'Another book',
        originalSourceIds: [book.source.id],
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  assert.equal(repo.sourceCount(), 1)

  const saved = await api.saveDiscussion({
    source: {
      type: 'discussion',
      title: 'Greene talk',
      originalSourceIds: [book.source.id],
    },
    knowledge: [finding('Loyalty is not closeness')],
  })
  const detail = await api.knowledge.get({ knowledgeId: saved.knowledge[0]?.id })
  const discussion = detail.sources.find((source) => source.type === 'discussion')
  assert.deepEqual(discussion?.originalSourceIds, [book.source.id])
  assert.ok(detail.sources.some((source) => source.id === book.source.id))

  const relinked = await api.sources.setOriginalSources({
    sourceId: saved.source.id,
    originalSourceIds: [book.source.id],
  })
  assert.equal(relinked.updatedAt, discussion?.updatedAt)
})

test('an unknown or unsuitable original source writes nothing', async () => {
  const { repo, api } = services()
  const notes = await api.sources.create({ type: 'discussion', title: 'Notes only' })
  await assert.rejects(
    () =>
      api.saveDiscussion({
        source: { type: 'discussion', title: 'Fresh', originalSourceIds: ['missing-book'] },
        knowledge: [finding('Nothing saved')],
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  await assert.rejects(
    () =>
      api.sources.setOriginalSources({
        sourceId: notes.source.id,
        originalSourceIds: [notes.source.id],
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  assert.equal(repo.knowledgeCount(), 0)
  assert.equal(repo.sourceCount(), 1)
})

test('update accepts sources and claimKind and rejects an unknown source', async () => {
  const { api } = services()
  const book = await api.sources.create({ type: 'book', title: 'Superforecasting' })
  const saved = await api.saveDiscussion(discussion('Review', [finding('Old glacier term')]))
  const id = saved.knowledge[0]?.id
  assert.ok(id)

  const updated = await api.knowledge.update({
    knowledgeId: id,
    sourceIds: [saved.source.id, book.source.id],
    provenance: { claimKind: 'derived' },
  })
  assert.equal(updated.content, 'Old glacier term states one reusable claim.')
  assert.equal(updated.provenance.origin, 'discussion')
  assert.equal(updated.provenance.claimKind, 'derived')
  assert.deepEqual(updated.sourceIds, [saved.source.id, book.source.id])

  await assert.rejects(
    () => api.knowledge.update({ knowledgeId: id, sourceIds: ['missing-source'] }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  await assert.rejects(
    () => api.knowledge.update({ knowledgeId: id, topicIds: ['missing-topic'] }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  const after = await api.knowledge.get({ knowledgeId: id })
  assert.deepEqual(after.knowledge.sourceIds, [saved.source.id, book.source.id])
})

test('search matches a topic alias and a topic page has its own cursor', async () => {
  const { api } = services()
  const topic = await api.topics.create({
    name: 'Forecasting',
    aliases: ['Prognosen'],
  })
  await api.saveDiscussion(
    discussion('Review', [
      finding('Cold water speeds recovery', {
        content: 'Cold water after hard work speeds recovery.',
        summary: 'Cold water speeds recovery.',
        topicIds: [topic.topic.id],
      }),
      finding('Warm water is a different note', {
        content: 'Warm water is not the same claim.',
        summary: 'Warm water is separate.',
        topicIds: [topic.topic.id],
      }),
    ]),
  )

  const byAlias = await api.search.search({ query: 'Prognosen' })
  assert.equal(byAlias.results.length, 2)

  const page = await api.search.search({ topicIds: [topic.topic.id], limit: 1 })
  assert.equal(page.results.length, 1)
  assert.ok(page.nextCursor)
  await assert.rejects(
    () => api.search.search({ query: 'water', cursor: page.nextCursor }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  const rest = await api.search.search({
    topicIds: [topic.topic.id],
    limit: 1,
    cursor: page.nextCursor,
  })
  assert.equal(rest.results.length, 1)
  assert.notEqual(rest.results[0]?.id, page.results[0]?.id)
})

test('context shows topics, original sources, and one neighbor', async () => {
  const { api } = services()
  const book = await api.sources.create({
    type: 'book',
    title: 'The 48 Laws of Power',
    authors: ['Robert Greene'],
  })
  const topic = await api.topics.create({ name: 'Power and Human Behavior', aliases: ['Macht'] })
  const saved = await api.saveDiscussion({
    source: {
      type: 'discussion',
      title: 'Greene talk',
      originalSourceIds: [book.source.id],
    },
    knowledge: [
      finding('Sharedtoken alpha', {
        topicIds: [topic.topic.id],
        provenance: { claimKind: 'direct' },
      }),
      finding('Neighbor outside the query', {
        content: 'This neighbor has no shared token in the text.',
        summary: 'Neighbor summary stays short.',
      }),
    ],
  })
  const fromId = saved.knowledge[0]?.id
  const toId = saved.knowledge[1]?.id
  assert.ok(fromId && toId)
  await api.relationships.create({
    fromKnowledgeId: fromId,
    toKnowledgeId: toId,
    type: 'derived_from',
    description: 'The rule is drawn from the neighbor.',
  })

  const context = await api.search.getContext({ query: 'sharedtoken' })
  assert.equal(context.items.length, 1)
  assert.equal(context.items[0]?.provenance.claimKind, 'direct')
  assert.equal(context.items[0]?.topics[0]?.name, 'Power and Human Behavior')
  assert.equal(context.items[0]?.sources[0]?.originalSources?.[0]?.title, 'The 48 Laws of Power')
  assert.equal(context.relationships.length, 0)
  assert.equal(context.related.length, 1)
  assert.equal(context.related[0]?.knowledge.summary, 'Neighbor summary stays short.')
  assert.equal('content' in context.related[0]!.knowledge, false)
})
