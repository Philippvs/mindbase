import assert from 'node:assert/strict'
import test from 'node:test'

import { parseStoredAnalysisRun } from '../lib/domain/analysis/recordSchema.js'
import {
  processAnalysisQueue,
  type AnalysisQueueDirectory,
} from '../lib/domain/analysis/processQueue.js'
import type { AnalysisClassification } from '../lib/domain/analysis/types.js'
import { createServices, type MindbaseServices } from '../lib/domain/services.js'
import { DomainError } from '../lib/shared/errors.js'
import { MemoryMindbaseRepository, tickingClock } from './memoryRepository.ts'

function services(): { repo: MemoryMindbaseRepository; api: MindbaseServices } {
  const repo = new MemoryMindbaseRepository()
  return { repo, api: createServices(repo, tickingClock()) }
}

const COMPLEMENTARY =
  'Fielding keeps several hypotheses in play. Productive doubt updates those hypotheses when evidence changes. The two claims cover different parts of good judgment.'

const CONTRADICTION =
  'Both claims use the same tournament rules and the same subject. One says calibration raises accuracy and the other says it does not.'

const DIFFERENT_SCOPE =
  'The first claim is about tournament rules. The second is about daily weather briefings. The conditions differ, so this is not a contradiction.'

const SYNTHESIS_REASON =
  'The combination is new. A hypothesis field without doubt hardens too early, and doubt without a field has nothing to update.'

function judgment(
  left: string,
  right: string,
  classification: AnalysisClassification,
  rationale: string,
) {
  return {
    knowledgeIds: [left, right] as [string, string],
    classification,
    rationale,
    claims: [
      { knowledgeId: left, claim: 'First stored claim.' },
      { knowledgeId: right, claim: 'Second stored claim.' },
    ],
    limitations: [] as string[],
    confidence: 0.9,
  }
}

async function twoEntries(
  api: MindbaseServices,
  left: { title: string; content: string; summary: string; book: string; authors: string[] },
  right: { title: string; content: string; summary: string; book: string; authors: string[] },
) {
  const leftBook = await api.sources.create({
    type: 'book',
    title: left.book,
    authors: left.authors,
  })
  const rightBook = await api.sources.create({
    type: 'book',
    title: right.book,
    authors: right.authors,
  })
  const leftSaved = await api.saveDiscussion({
    source: {
      type: 'discussion',
      title: `${left.title} notes`,
      originalSourceIds: [leftBook.source.id],
    },
    knowledge: [
      {
        type: 'interpretation',
        title: left.title,
        content: left.content,
        summary: left.summary,
        provenance: { claimKind: 'interpretation', origin: 'notes' },
      },
    ],
  })
  const rightSaved = await api.saveDiscussion({
    source: {
      type: 'discussion',
      title: `${right.title} notes`,
      originalSourceIds: [rightBook.source.id],
    },
    knowledge: [
      {
        type: 'interpretation',
        title: right.title,
        content: right.content,
        summary: right.summary,
        provenance: { claimKind: 'interpretation', origin: 'notes' },
      },
    ],
  })
  const leftId = leftSaved.knowledge[0]?.id
  const rightId = rightSaved.knowledge[0]?.id
  if (!leftId || !rightId) throw new Error('Missing knowledge id.')
  return { leftId, rightId, leftBookId: leftBook.source.id, rightBookId: rightBook.source.id }
}

test('shared words do not create a semantic relationship', async () => {
  const { api } = services()
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Surface notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Oil market',
        content: 'The market for oil stays open through the winter.',
        summary: 'The oil market stays open.',
      },
      {
        type: 'finding',
        title: 'Idea market',
        content: 'The market for ideas stays loud through the winter.',
        summary: 'The idea market stays loud.',
      },
    ],
  })
  const run = await api.analysis.start({
    knowledgeIds: saved.knowledge.map((item) => item.id),
  })
  assert.equal(run.model, 'chatgpt-mcp')
  assert.equal(run.relationshipProposals.length, 0)
  assert.equal(run.contradictions.length, 0)
  assert.equal(run.syntheses.length, 0)
  assert.equal(run.authorComparisons.length, 0)
  assert.ok((run.entries?.length ?? 0) >= 2)
})

test('fielding and productive doubt stay complementary when ChatGPT says so', async () => {
  const { repo, api } = services()
  const pair = await twoEntries(
    api,
    {
      title: 'Fielding',
      content:
        'Fielding means holding several plausible hypotheses and weighing each one with the evidence.',
      summary: 'Hold several plausible hypotheses and weigh them with the evidence.',
      book: 'Thinking in Bets',
      authors: ['Annie Duke'],
    },
    {
      title: 'Productive doubt',
      content:
        'Productive doubt means updating a belief when new evidence arrives, instead of treating the belief as final.',
      summary: 'Update a belief when new evidence arrives.',
      book: 'Superforecasting',
      authors: ['Philip E. Tetlock', 'Dan Gardner'],
    },
  )
  const prepared = await api.analysis.start({ knowledgeIds: [pair.leftId, pair.rightId] })
  assert.equal(prepared.relationshipProposals.length, 0)
  assert.equal(
    prepared.contradictions.some((item) => item.category === 'direct'),
    false,
  )
  const duke = prepared.entries?.find((item) => item.id === pair.leftId)
  assert.deepEqual(duke?.authors, ['Annie Duke'])
  assert.equal(duke?.claimKind, 'interpretation')

  const recorded = await api.analysis.record({
    runId: prepared.id,
    judgments: [judgment(pair.leftId, pair.rightId, 'complementary', COMPLEMENTARY)],
    authorComparisons: [
      {
        knowledgeIds: [pair.leftId, pair.rightId],
        stance: 'complementary',
        rationale: COMPLEMENTARY,
      },
    ],
  })
  const proposal = recorded.relationshipProposals[0]
  assert.equal(proposal?.classification, 'complementary')
  assert.equal(proposal?.type, 'related_to')
  assert.notEqual(proposal?.type, 'contradicts')
  assert.equal(proposal?.recordedBy, 'chatgpt')
  assert.equal(proposal?.status, 'proposed')
  assert.ok(proposal?.sources.some((source) => source.title === 'Thinking in Bets'))
  assert.ok(proposal?.sources.some((source) => source.title === 'Superforecasting'))
  const dukeStatement = recorded.authorComparisons[0]?.statements.find(
    (item) => item.knowledgeId === pair.leftId,
  )
  assert.equal(dukeStatement?.author, 'Annie Duke')
  assert.equal(dukeStatement?.claimKind, 'interpretation')
  assert.equal(repo.dump().relationships.length, 0)

  const again = await api.analysis.record({
    runId: prepared.id,
    judgments: [judgment(pair.leftId, pair.rightId, 'complementary', COMPLEMENTARY)],
  })
  assert.equal(again.relationshipProposals.length, 1)
})

test('a real contradiction is stored only when ChatGPT records it', async () => {
  const { api } = services()
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Conflict notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Calibration helps',
        content: 'Calibration raises accuracy when the same tournament rules apply.',
        summary: 'Calibration raises accuracy under the same tournament rules.',
      },
      {
        type: 'finding',
        title: 'Calibration does not help',
        content: 'Calibration does not raise accuracy when the same tournament rules apply.',
        summary: 'Calibration does not raise accuracy under the same tournament rules.',
      },
    ],
  })
  const ids = saved.knowledge.map((item) => item.id)
  const left = ids[0]
  const right = ids[1]
  assert.ok(left && right)
  const prepared = await api.analysis.start({ knowledgeIds: ids })
  assert.equal(prepared.relationshipProposals.length, 0)
  const recorded = await api.analysis.record({
    runId: prepared.id,
    judgments: [judgment(left, right, 'contradictory', CONTRADICTION)],
  })
  assert.equal(recorded.relationshipProposals[0]?.classification, 'contradictory')
  assert.equal(recorded.relationshipProposals[0]?.type, 'contradicts')
  assert.match(recorded.relationshipProposals[0]?.rationale ?? '', /same tournament rules/)
})

test('different conditions are different_scope and not a contradiction', async () => {
  const { api } = services()
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Scope notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Tournament calibration',
        content: 'Calibration raises accuracy when the same tournament rules apply.',
        summary: 'Calibration raises accuracy under tournament rules.',
      },
      {
        type: 'finding',
        title: 'Weather calibration',
        content: 'Calibration does not raise accuracy in daily weather briefings.',
        summary: 'Calibration does not raise accuracy for daily weather.',
      },
    ],
  })
  const ids = saved.knowledge.map((item) => item.id)
  const left = ids[0]
  const right = ids[1]
  assert.ok(left && right)
  const prepared = await api.analysis.start({ knowledgeIds: ids })
  const recorded = await api.analysis.record({
    runId: prepared.id,
    judgments: [judgment(left, right, 'different_scope', DIFFERENT_SCOPE)],
  })
  assert.equal(recorded.relationshipProposals[0]?.classification, 'different_scope')
  assert.equal(recorded.relationshipProposals[0]?.type, 'applies_to')
  assert.equal(
    recorded.relationshipProposals.some((item) => item.type === 'contradicts'),
    false,
  )
})

test('a synthesis keeps every source and does not overwrite the originals', async () => {
  const { repo, api } = services()
  const pair = await twoEntries(
    api,
    {
      title: 'Fielding synthesis',
      content: 'Fielding holds several plausible hypotheses and weighs them with evidence.',
      summary: 'Hold several plausible hypotheses.',
      book: 'Thinking in Bets',
      authors: ['Annie Duke'],
    },
    {
      title: 'Doubt synthesis',
      content: 'Productive doubt updates a belief when new evidence arrives.',
      summary: 'Update a belief when new evidence arrives.',
      book: 'Superforecasting',
      authors: ['Philip E. Tetlock', 'Dan Gardner'],
    },
  )
  const before = repo.dump()
  const prepared = await api.analysis.start({ knowledgeIds: [pair.leftId, pair.rightId] })
  const recorded = await api.analysis.record({
    runId: prepared.id,
    syntheses: [
      {
        title: 'Good judgment needs a hypothesis field and productive doubt',
        summary: 'Fielding supplies the hypotheses. Productive doubt keeps them open.',
        content:
          'Good judgment needs both a structured set of hypotheses and the willingness to update them. Neither book states that combination alone.',
        knowledgeIds: [pair.leftId, pair.rightId],
        rationale: SYNTHESIS_REASON,
      },
    ],
  })
  const synthesis = recorded.syntheses[0]
  assert.ok(synthesis)
  assert.equal(synthesis.claimKind, 'derived')
  assert.equal(synthesis.recordedBy, 'chatgpt')
  assert.match(synthesis.content, new RegExp(pair.leftId))
  assert.match(synthesis.content, new RegExp(pair.rightId))
  assert.ok(synthesis.sourceIds.includes(pair.leftBookId))
  assert.ok(synthesis.sourceIds.includes(pair.rightBookId))
  assert.equal(synthesis.title.startsWith('Synthesis:'), false)
  parseStoredAnalysisRun({ ...recorded, entries: undefined })

  const accepted = await api.analysis.review({
    runId: prepared.id,
    proposalId: synthesis.id,
    decision: 'accept',
  })
  const createdId = accepted.syntheses[0]?.createdKnowledgeId
  assert.ok(createdId)
  const detail = await api.knowledge.get({ knowledgeId: createdId })
  assert.equal(detail.knowledge.provenance.claimKind, 'derived')
  assert.equal(detail.knowledge.provenance.origin, 'analysis')
  assert.match(detail.knowledge.content, new RegExp(pair.leftId))
  for (const original of before.knowledge) {
    const current = repo.dump().knowledge.find((item) => item.id === original.id)
    assert.equal(current?.content, original.content)
    assert.equal(current?.title, original.title)
  }
})

test('a generic synthesis title and a foreign entry are rejected', async () => {
  const { api } = services()
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Reject notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'One claim',
        content: 'A prepared entry stays available for a later judgment.',
        summary: 'A prepared entry stays available.',
      },
      {
        type: 'finding',
        title: 'Other claim',
        content: 'A second prepared entry stays available for a later judgment.',
        summary: 'A second prepared entry stays available.',
      },
    ],
  })
  const ids = saved.knowledge.map((item) => item.id)
  const left = ids[0]
  const right = ids[1]
  assert.ok(left && right)
  const run = await api.analysis.start({ knowledgeIds: ids })
  await assert.rejects(
    () =>
      api.analysis.record({
        runId: run.id,
        syntheses: [
          {
            title: 'Synthesis: werden hypothesen',
            summary: 'This title does not state a conclusion.',
            content: 'This text only repeats the two entries.',
            knowledgeIds: [left, right],
            rationale: SYNTHESIS_REASON,
          },
        ],
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  await assert.rejects(
    () =>
      api.analysis.record({
        runId: run.id,
        judgments: [judgment(left, 'not-in-this-run', 'aligned', COMPLEMENTARY)],
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'validation',
  )
  await assert.rejects(
    () =>
      api.analysis.record({
        runId: 'missing-run',
        judgments: [judgment(left, right, 'aligned', COMPLEMENTARY)],
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'not_found',
  )
})

test('candidate search keeps a partial overlap that AND search drops', async () => {
  const { api } = services()
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Overlap notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Tournament calibration',
        content: 'Forecast calibration raises accuracy in tournaments.',
        summary: 'Forecast calibration raises accuracy.',
      },
      {
        type: 'finding',
        title: 'Horseshoe calibration',
        content: 'Forecast calibration raises accuracy and horseshoe luck.',
        summary: 'Forecast calibration raises accuracy and horseshoe luck.',
      },
    ],
  })
  const tournament = saved.knowledge[0]?.id
  const horseshoe = saved.knowledge[1]?.id
  assert.ok(tournament && horseshoe)

  const searched = await api.search.search({ query: 'forecast calibration horseshoe' })
  assert.equal(
    searched.results.some((item) => item.id === tournament),
    false,
  )

  const candidates = await api.search.findCandidates({ knowledgeId: horseshoe, limit: 10 })
  assert.equal(
    candidates.results.some((item) => item.id === tournament),
    true,
  )
  assert.ok((candidates.results[0]?.sharedTokens.length ?? 0) >= 2)
})

test('review accepts a relationship, rejects another, and does not overwrite knowledge', async () => {
  const { repo, api } = services()
  const forecasting = await api.topics.create({ name: 'Forecasting' })
  const psychology = await api.topics.create({ name: 'Psychology' })
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Cross topic notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Forecast claim',
        content: 'Forecast calibration raises accuracy in superforecasting teams.',
        summary: 'Forecast calibration raises accuracy in teams.',
        topicIds: [forecasting.topic.id],
        provenance: { claimKind: 'direct', origin: 'notes' },
      },
      {
        type: 'finding',
        title: 'Practice claim',
        content: 'Forecast calibration raises accuracy in superforecasting practice.',
        summary: 'Forecast calibration raises accuracy in practice.',
        topicIds: [psychology.topic.id],
        provenance: { claimKind: 'direct', origin: 'notes' },
      },
    ],
  })
  const before = repo.dump()
  const ids = saved.knowledge.map((item) => item.id)
  const left = ids[0]
  const right = ids[1]
  assert.ok(left && right)
  const prepared = await api.analysis.start({ knowledgeIds: ids })
  assert.equal(prepared.status, 'completed')
  assert.equal(prepared.model, 'chatgpt-mcp')
  const run = await api.analysis.record({
    runId: prepared.id,
    judgments: [judgment(left, right, 'complementary', COMPLEMENTARY)],
    syntheses: [
      {
        title: 'Team practice and a written check both belong in calibration',
        summary: 'Use the team claim and the practice claim together.',
        content: 'The authors did not state it. The combination uses both claims.',
        knowledgeIds: [left, right],
        rationale: SYNTHESIS_REASON,
      },
    ],
  })
  parseStoredAnalysisRun({ ...run, entries: undefined })

  const proposal = run.relationshipProposals[0]
  const synthesis = run.syntheses[0]
  assert.ok(proposal && synthesis)

  const rejected = await api.analysis.review({
    runId: run.id,
    proposalId: proposal.id,
    decision: 'reject',
  })
  assert.equal(
    rejected.relationshipProposals.find((item) => item.id === proposal.id)?.status,
    'rejected',
  )
  assert.equal(repo.dump().relationships.length, 0)

  const accepted = await api.analysis.review({
    runId: run.id,
    proposalId: synthesis.id,
    decision: 'accept',
  })
  const storedId = accepted.syntheses.find((item) => item.id === synthesis.id)?.createdKnowledgeId
  assert.ok(storedId)
  const detail = await api.knowledge.get({ knowledgeId: storedId })
  assert.equal(detail.knowledge.provenance.claimKind, 'derived')
  assert.equal(detail.knowledge.type, 'interpretation')
  assert.match(detail.knowledge.content, new RegExp(saved.knowledge[0]?.id ?? 'missing'))
  assert.match(detail.knowledge.content, /authors did not state it/)

  for (const original of before.knowledge) {
    const current = repo.dump().knowledge.find((item) => item.id === original.id)
    assert.equal(current?.contentHash, original.contentHash)
    assert.equal(current?.content, original.content)
  }
})

test('accepting a synthesis does not overwrite an entry that already uses the title', async () => {
  const { repo, api } = services()
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Base notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Base forecast',
        content: 'Forecast calibration raises accuracy in superforecasting teams.',
        summary: 'Forecast calibration raises accuracy in teams.',
      },
      {
        type: 'finding',
        title: 'Base practice',
        content: 'Forecast calibration raises accuracy in superforecasting practice.',
        summary: 'Forecast calibration raises accuracy in practice.',
      },
    ],
  })
  const ids = saved.knowledge.map((item) => item.id)
  const left = ids[0]
  const right = ids[1]
  assert.ok(left && right)
  const prepared = await api.analysis.start({ knowledgeIds: ids })
  const run = await api.analysis.record({
    runId: prepared.id,
    syntheses: [
      {
        title: 'Calibration needs both team practice and a written check',
        summary: 'Use both the team claim and the practice claim.',
        content: 'Derived from the two calibration claims. The authors did not state it.',
        knowledgeIds: [left, right],
        rationale: SYNTHESIS_REASON,
      },
    ],
  })
  const synthesis = run.syntheses[0]
  assert.ok(synthesis)
  const blocker = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Existing synthesis title' },
    knowledge: [
      {
        type: 'interpretation',
        title: synthesis.title,
        content: 'This existing interpretation must stay.',
        summary: 'Existing interpretation.',
      },
    ],
  })
  await assert.rejects(
    () =>
      api.analysis.review({
        runId: run.id,
        proposalId: synthesis.id,
        decision: 'accept',
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'conflict',
  )
  const kept = repo.dump().knowledge.find((item) => item.id === blocker.knowledge[0]?.id)
  assert.equal(kept?.content, 'This existing interpretation must stay.')
  const reread = await api.analysis.get({ runId: run.id })
  assert.equal(reread.syntheses[0]?.status, 'proposed')
})

test('get resolves the run id or a proposal id, and another user cannot read it', async () => {
  const { api } = services()
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Lookup notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Lookup left',
        content: 'Forecast calibration raises accuracy in superforecasting teams.',
        summary: 'Forecast calibration raises accuracy in teams.',
      },
      {
        type: 'finding',
        title: 'Lookup right',
        content: 'Forecast calibration raises accuracy in superforecasting practice.',
        summary: 'Forecast calibration raises accuracy in practice.',
      },
    ],
  })
  const ids = saved.knowledge.map((item) => item.id)
  const left = ids[0]
  const right = ids[1]
  assert.ok(left && right)
  const prepared = await api.analysis.start({ knowledgeIds: ids })
  const run = await api.analysis.record({
    runId: prepared.id,
    judgments: [judgment(left, right, 'aligned', COMPLEMENTARY)],
    syntheses: [
      {
        title: 'Lookup calibration agrees across team and practice',
        summary: 'The two calibration claims agree.',
        content: 'The authors did not state this comparison.',
        knowledgeIds: [left, right],
        rationale: SYNTHESIS_REASON,
      },
    ],
  })
  const proposal = run.relationshipProposals[0]
  const synthesis = run.syntheses[0]
  assert.ok(proposal && synthesis)
  const listed = await api.analysis.list({})
  assert.equal(
    listed.runs.some((item) => item.id === run.id),
    true,
  )

  assert.equal((await api.analysis.get({ runId: run.id })).id, run.id)
  assert.equal((await api.analysis.get({ id: run.id })).id, run.id)
  assert.equal((await api.analysis.get({ runId: proposal.id })).id, run.id)
  assert.equal((await api.analysis.get({ runId: synthesis.id })).id, run.id)

  const other = services()
  await assert.rejects(
    () => other.api.analysis.get({ runId: run.id }),
    (error: unknown) => error instanceof DomainError && error.code === 'not_found',
  )
  await assert.rejects(
    () => other.api.analysis.get({ runId: proposal.id }),
    (error: unknown) => error instanceof DomainError && error.code === 'not_found',
  )
  await assert.rejects(
    () => api.analysis.get({ runId: 'missing-run' }),
    (error: unknown) => error instanceof DomainError && error.code === 'not_found',
  )
  await assert.rejects(
    () =>
      api.analysis.review({
        runId: run.id,
        proposalId: 'missing-proposal',
        decision: 'reject',
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'not_found',
  )
  const knowledgeId = saved.knowledge[0]?.id
  assert.ok(knowledgeId)
  await assert.rejects(
    () => api.analysis.get({ runId: knowledgeId }),
    (error: unknown) => error instanceof DomainError && error.code === 'not_found',
  )
})

test('review accepts, revises, and rejects without duplicates or overwrites', async () => {
  const { repo, api } = services()
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Review notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Review left',
        content: 'Forecast calibration raises accuracy in superforecasting teams.',
        summary: 'Forecast calibration raises accuracy in teams.',
        provenance: { claimKind: 'direct', origin: 'notes' },
      },
      {
        type: 'finding',
        title: 'Review right',
        content: 'Forecast calibration raises accuracy in superforecasting practice.',
        summary: 'Forecast calibration raises accuracy in practice.',
        provenance: { claimKind: 'direct', origin: 'notes' },
      },
    ],
  })
  const before = repo.dump()
  const ids = saved.knowledge.map((item) => item.id)
  const left = ids[0]
  const right = ids[1]
  assert.ok(left && right)
  const prepared = await api.analysis.start({ knowledgeIds: ids })
  const run = await api.analysis.record({
    runId: prepared.id,
    judgments: [judgment(left, right, 'aligned', COMPLEMENTARY)],
    syntheses: [
      {
        title: 'Calibration needs both team practice and a written check',
        summary: 'Use both the team claim and the practice claim.',
        content: 'Derived from the two calibration claims. The authors did not state it.',
        knowledgeIds: [left, right],
        rationale: SYNTHESIS_REASON,
      },
    ],
  })
  const proposal = run.relationshipProposals[0]
  const synthesis = run.syntheses[0]
  assert.ok(proposal && synthesis)

  const accepted = await api.analysis.review({
    runId: proposal.id,
    proposalId: proposal.id,
    decision: 'accept',
  })
  const again = await api.analysis.review({
    runId: run.id,
    proposalId: proposal.id,
    decision: 'accept',
  })
  assert.equal(repo.dump().relationships.length, 1)
  assert.equal(
    again.relationshipProposals.find((item) => item.id === proposal.id)?.createdRelationshipId,
    accepted.relationshipProposals.find((item) => item.id === proposal.id)?.createdRelationshipId,
  )

  const revised = await api.analysis.review({
    runId: run.id,
    proposalId: synthesis.id,
    decision: 'revise',
    title: 'Calibration needs both team practice and a written check',
    summary: 'Use both the team claim and the practice claim.',
    content: 'Derived from the two calibration claims. The authors did not state this combination.',
  })
  assert.equal(
    revised.syntheses.find((item) => item.id === synthesis.id)?.title,
    'Calibration needs both team practice and a written check',
  )
  assert.equal(revised.syntheses.find((item) => item.id === synthesis.id)?.status, 'proposed')

  const stored = await api.analysis.review({
    runId: run.id,
    proposalId: synthesis.id,
    decision: 'accept',
  })
  const createdId = stored.syntheses.find((item) => item.id === synthesis.id)?.createdKnowledgeId
  assert.ok(createdId)
  const detail = await api.knowledge.get({ knowledgeId: createdId })
  assert.equal(detail.knowledge.title, 'Calibration needs both team practice and a written check')
  assert.equal(detail.knowledge.provenance.claimKind, 'derived')
  const repeated = await api.analysis.review({
    runId: run.id,
    proposalId: synthesis.id,
    decision: 'accept',
  })
  assert.equal(
    repeated.syntheses.find((item) => item.id === synthesis.id)?.createdKnowledgeId,
    createdId,
  )
  assert.equal(
    repo.dump().knowledge.filter((item) => item.title.includes('Calibration needs both')).length,
    1,
  )

  for (const original of before.knowledge) {
    const current = repo.dump().knowledge.find((item) => item.id === original.id)
    assert.equal(current?.content, original.content)
    assert.equal(current?.title, original.title)
  }

  const conflicting = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Reject notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Reject left',
        content: 'Forecast calibration does raise accuracy in superforecasting work.',
        summary: 'Forecast calibration does raise accuracy.',
      },
      {
        type: 'finding',
        title: 'Reject right',
        content: 'Forecast calibration does not raise accuracy in superforecasting work.',
        summary: 'Forecast calibration does not raise accuracy.',
      },
    ],
  })
  const conflictIds = conflicting.knowledge.map((item) => item.id)
  const conflictLeft = conflictIds[0]
  const conflictRight = conflictIds[1]
  assert.ok(conflictLeft && conflictRight)
  const secondPrepared = await api.analysis.start({ knowledgeIds: conflictIds })
  const second = await api.analysis.record({
    runId: secondPrepared.id,
    judgments: [judgment(conflictLeft, conflictRight, 'contradictory', CONTRADICTION)],
  })
  const extra = second.relationshipProposals.find((item) => item.type === 'contradicts')
  assert.ok(extra)
  const rejected = await api.analysis.review({
    runId: second.id,
    proposalId: extra.id,
    decision: 'reject',
  })
  assert.equal(
    rejected.relationshipProposals.find((item) => item.id === extra.id)?.status,
    'rejected',
  )
  assert.equal(repo.dump().relationships.filter((item) => item.type === 'contradicts').length, 0)
  await assert.rejects(
    () =>
      api.analysis.review({
        runId: second.id,
        proposalId: extra.id,
        decision: 'accept',
      }),
    (error: unknown) => error instanceof DomainError && error.code === 'conflict',
  )
  assert.equal(
    (await api.analysis.get({ runId: second.id })).relationshipProposals.find(
      (item) => item.id === extra.id,
    )?.status,
    'rejected',
  )
})

test('a failed analysis can be repeated and does not write knowledge', async () => {
  const repo = new FlakyRepository()
  const api = createServices(repo, tickingClock())
  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Failure notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Only claim',
        content: 'Forecast calibration raises accuracy in tournaments.',
        summary: 'Forecast calibration raises accuracy.',
      },
    ],
  })
  const before = repo.knowledgeCount()
  repo.failures = 1
  const failed = await api.analysis.start({ knowledgeIds: [saved.knowledge[0]?.id] })
  assert.equal(failed.status, 'failed')
  assert.equal(failed.error, 'The analysis could not be completed.')
  assert.equal(repo.knowledgeCount(), before)

  const repeated = await api.analysis.start({ knowledgeIds: [saved.knowledge[0]?.id] })
  assert.equal(repeated.status, 'completed')
  assert.equal(repo.knowledgeCount(), before)
})

test('automation enqueues only new entries and the queue respects the batch and the off switch', async () => {
  const { repo, api } = services()
  await api.analysis.setSettings({ enabled: true, batchSize: 1 })
  const first = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Queue notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Queue one',
        content: 'Forecast calibration raises accuracy in tournaments.',
        summary: 'Forecast calibration raises accuracy.',
        topicIds: [],
      },
      {
        type: 'finding',
        title: 'Queue two',
        content: 'Separate observation about library shelves.',
        summary: 'Library shelves hold the notes.',
      },
    ],
  })
  assert.equal((await repo.listAnalysisQueue(10)).length, 2)
  await api.saveDiscussion({
    source: { type: 'discussion', title: 'Queue notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Queue one',
        content: 'Forecast calibration raises accuracy in tournaments.',
        summary: 'Forecast calibration raises accuracy.',
      },
    ],
  })
  assert.equal((await repo.listAnalysisQueue(10)).length, 2)

  const directory = directoryFor(repo)
  const processed = await processAnalysisQueue({
    directory,
    servicesFor: () => api,
  })
  assert.equal(processed.completed, 1)
  assert.equal((await repo.listAnalysisQueue(10)).length, 1)
  assert.equal(repo.dump().relationships.length, 0)

  await api.analysis.setSettings({ enabled: false })
  const third = await api.saveDiscussion({
    source: { type: 'discussion', title: 'While off' },
    knowledge: [
      {
        type: 'finding',
        title: 'Not queued',
        content: 'A later finding stays out of the queue.',
        summary: 'This finding is not queued.',
      },
    ],
  })
  assert.equal(
    (await repo.listAnalysisQueue(10)).some((item) => item.knowledgeId === third.knowledge[0]?.id),
    false,
  )
  const dropped = await processAnalysisQueue({ directory, servicesFor: () => api })
  assert.equal(dropped.dropped, 1)
  assert.equal((await repo.listAnalysisQueue(10)).length, 0)
  assert.ok(first.knowledge[0]?.id)
})

test('a failing queued analysis is retried and then dropped', async () => {
  const repo = new FlakyRepository()
  const api = createServices(repo, tickingClock())
  await api.analysis.setSettings({ enabled: true, batchSize: 1 })
  await repo.enqueueAnalysis([
    {
      knowledgeId: 'missing-knowledge',
      topicIds: [],
      enqueuedAt: '2026-01-01T00:00:00.000Z',
      attempts: 0,
    },
  ])
  const missing = await processAnalysisQueue({
    directory: directoryFor(repo),
    servicesFor: () => api,
  })
  assert.equal(missing.dropped, 1)
  assert.equal((await repo.listAnalysisQueue(10)).length, 0)

  const saved = await api.saveDiscussion({
    source: { type: 'discussion', title: 'Retry notes' },
    knowledge: [
      {
        type: 'finding',
        title: 'Retry claim',
        content: 'Forecast calibration raises accuracy in tournaments.',
        summary: 'Forecast calibration raises accuracy.',
      },
    ],
  })
  repo.failures = 3
  const directory = directoryFor(repo)
  const first = await processAnalysisQueue({ directory, servicesFor: () => api })
  assert.equal(first.retried, 1)
  assert.equal((await repo.listAnalysisQueue(10))[0]?.attempts, 1)
  const second = await processAnalysisQueue({ directory, servicesFor: () => api })
  assert.equal(second.retried, 1)
  const third = await processAnalysisQueue({ directory, servicesFor: () => api })
  assert.equal(third.dropped, 1)
  assert.equal((await repo.listAnalysisQueue(10)).length, 0)
  assert.ok(saved.knowledge[0]?.id)
})

class FlakyRepository extends MemoryMindbaseRepository {
  failures = 0

  override async scanIndex(
    scan: Parameters<MemoryMindbaseRepository['scanIndex']>[0],
  ): Promise<Awaited<ReturnType<MemoryMindbaseRepository['scanIndex']>>> {
    if (this.failures > 0) {
      this.failures -= 1
      throw new Error('index unavailable')
    }
    return super.scanIndex(scan)
  }
}

function directoryFor(repo: MemoryMindbaseRepository): AnalysisQueueDirectory {
  return {
    async claim(limit) {
      const items = await repo.listAnalysisQueue(limit)
      return items.map((item) => ({ ...item, uid: 'tester' }))
    },
    async complete(_uid, knowledgeIds) {
      await repo.removeAnalysisQueue(knowledgeIds)
    },
    async retry(_uid, knowledgeIds) {
      await repo.retryAnalysisQueue(knowledgeIds)
    },
  }
}
