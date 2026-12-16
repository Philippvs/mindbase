import type * as React from 'react'
import { useState } from 'react'
import { Button, Chip, Paper, Stack, TextField, Typography } from '@mui/material'

import type { AnalysisRunView, RelationshipProposalView, SynthesisView } from '../data/analysis'

export type AnalysisReviewProps = {
  run: AnalysisRunView
  pending: boolean
  onAcceptRelationship: (proposalId: string) => void
  onReject: (proposalId: string) => void
  onAcceptSynthesis: (
    proposalId: string,
    text: { title: string; summary: string; content: string },
  ) => void
  onReviseSynthesis: (
    proposalId: string,
    text: { title: string; summary: string; content: string },
  ) => void
}

export const AnalysisReview: React.FunctionComponent<AnalysisReviewProps> = ({
  run,
  pending,
  onAcceptRelationship,
  onReject,
  onAcceptSynthesis,
  onReviseSynthesis,
}) => {
  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 3 }}>
        <Stack direction="row" spacing={1} sx={{ mb: 1, alignItems: 'center' }}>
          <Typography variant="h2" sx={{ fontSize: '1.25rem', flexGrow: 1 }}>
            Run {run.id.slice(0, 8)}
          </Typography>
          <Chip size="small" label={run.status} />
          <Chip size="small" variant="outlined" label={run.model} />
        </Stack>
        <Typography color="text.secondary" sx={{ fontFamily: 'monospace' }}>
          Run id {run.id}
        </Typography>
        <Typography color="text.secondary">
          {run.scope.knowledgeIds.length} entries
          {run.scope.topicIds.length > 0 ? ` · topics ${run.scope.topicIds.join(', ')}` : ''}
        </Typography>
        {run.error ? (
          <Typography color="error" sx={{ mt: 1 }}>
            {run.error}
          </Typography>
        ) : null}
      </Paper>

      <Section title="Connections">
        {run.connections.length === 0 ? <Empty label="No connections." /> : null}
        {run.connections.map((item) => (
          <Paper key={item.id} sx={{ p: 2 }}>
            <Typography>{item.rationale}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {item.crossTopic ? 'Cross-topic. ' : ''}
              {item.alreadyLinked ? 'Existing relationship kept. ' : ''}
              Terms: {item.sharedTokens.join(', ') || 'none'}
            </Typography>
            <SourceList sources={item.sources} />
          </Paper>
        ))}
      </Section>

      <Section title="Author comparisons">
        {run.authorComparisons.length === 0 ? <Empty label="No author comparison." /> : null}
        {run.authorComparisons.map((item) => (
          <Paper key={item.id} sx={{ p: 2 }}>
            <Chip size="small" label={item.stance} sx={{ mb: 1 }} />
            <Typography>{item.rationale}</Typography>
            {item.statements.map((statement) => (
              <Typography key={statement.knowledgeId} variant="body2" sx={{ mt: 1 }}>
                {statement.author} ({statement.claimKind ?? 'unspecified'}): {statement.summary}
              </Typography>
            ))}
            <SourceList sources={item.sources} />
          </Paper>
        ))}
      </Section>

      <Section title="Contradictions">
        {run.contradictions.length === 0 ? <Empty label="No contradictions." /> : null}
        {run.contradictions.map((item) => (
          <Paper key={item.id} sx={{ p: 2 }}>
            <Chip size="small" label={item.category} sx={{ mb: 1 }} />
            <Typography>{item.rationale}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Evidence: {item.evidence}
            </Typography>
            <SourceList sources={item.sources} />
          </Paper>
        ))}
      </Section>

      <Section title="Proposed relationships">
        {run.relationshipProposals.length === 0 ? (
          <Empty label="No proposed relationships." />
        ) : null}
        {run.relationshipProposals.map((item) => (
          <RelationshipCard
            key={item.id}
            proposal={item}
            pending={pending}
            onAccept={onAcceptRelationship}
            onReject={onReject}
          />
        ))}
      </Section>

      <Section title="Proposed syntheses">
        {run.syntheses.length === 0 ? <Empty label="No proposed syntheses." /> : null}
        {run.syntheses.map((item) => (
          <SynthesisCard
            key={`${item.id}:${item.status}:${item.content}`}
            proposal={item}
            pending={pending}
            onAccept={onAcceptSynthesis}
            onRevise={onReviseSynthesis}
            onReject={onReject}
          />
        ))}
      </Section>
    </Stack>
  )
}

const RelationshipCard: React.FunctionComponent<{
  proposal: RelationshipProposalView
  pending: boolean
  onAccept: (proposalId: string) => void
  onReject: (proposalId: string) => void
}> = ({ proposal, pending, onAccept, onReject }) => {
  return (
    <Paper sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
        <Chip size="small" label={proposal.classification ?? proposal.type} />
        <Chip size="small" variant="outlined" label={proposal.status} />
      </Stack>
      <Typography>{proposal.description}</Typography>
      {proposal.description !== proposal.rationale ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          {proposal.rationale}
        </Typography>
      ) : null}
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1, fontFamily: 'monospace' }}>
        Proposal {proposal.id}
      </Typography>
      <SourceList sources={proposal.sources} />
      {proposal.status === 'proposed' ? (
        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button
            variant="contained"
            disabled={pending}
            onClick={() => {
              onAccept(proposal.id)
            }}
          >
            Accept
          </Button>
          <Button
            variant="outlined"
            disabled={pending}
            onClick={() => {
              onReject(proposal.id)
            }}
          >
            Reject
          </Button>
        </Stack>
      ) : null}
    </Paper>
  )
}

const SynthesisCard: React.FunctionComponent<{
  proposal: SynthesisView
  pending: boolean
  onAccept: AnalysisReviewProps['onAcceptSynthesis']
  onRevise: AnalysisReviewProps['onReviseSynthesis']
  onReject: (proposalId: string) => void
}> = ({ proposal, pending, onAccept, onRevise, onReject }) => {
  const [title, setTitle] = useState(proposal.title)
  const [summary, setSummary] = useState(proposal.summary)
  const [content, setContent] = useState(proposal.content)
  const text = { title, summary, content }
  const editable = proposal.status === 'proposed'

  return (
    <Paper sx={{ p: 2 }}>
      <Chip size="small" label={`${proposal.claimKind} · ${proposal.status}`} sx={{ mb: 1 }} />
      <Stack spacing={1.5}>
        <TextField
          label="Title"
          value={title}
          disabled={!editable}
          onChange={(event) => {
            setTitle(event.target.value)
          }}
        />
        <TextField
          label="Summary"
          value={summary}
          disabled={!editable}
          onChange={(event) => {
            setSummary(event.target.value)
          }}
        />
        <TextField
          label="Derived text"
          value={content}
          disabled={!editable}
          multiline
          minRows={4}
          onChange={(event) => {
            setContent(event.target.value)
          }}
        />
        <Typography variant="body2" color="text.secondary">
          {proposal.rationale}
        </Typography>
        <SourceList sources={proposal.sources} />
        {editable ? (
          <Stack direction="row" spacing={1}>
            <Button
              variant="contained"
              disabled={
                pending || title.trim() === '' || summary.trim() === '' || content.trim() === ''
              }
              onClick={() => {
                onAccept(proposal.id, text)
              }}
            >
              Accept
            </Button>
            <Button
              variant="outlined"
              disabled={pending}
              onClick={() => {
                onRevise(proposal.id, text)
              }}
            >
              Save edits
            </Button>
            <Button
              variant="outlined"
              disabled={pending}
              onClick={() => {
                onReject(proposal.id)
              }}
            >
              Reject
            </Button>
          </Stack>
        ) : null}
      </Stack>
    </Paper>
  )
}

const Section: React.FunctionComponent<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => {
  return (
    <Stack spacing={1.5}>
      <Typography variant="h2" sx={{ fontSize: '1.1rem' }}>
        {title}
      </Typography>
      {children}
    </Stack>
  )
}

const Empty: React.FunctionComponent<{ label: string }> = ({ label }) => {
  return <Typography color="text.secondary">{label}</Typography>
}

const SourceList: React.FunctionComponent<{
  sources: Array<{ id: string; title: string; authors?: string[] }>
}> = ({ sources }) => {
  if (sources.length === 0) return null
  return (
    <Stack spacing={0.5} sx={{ mt: 1 }}>
      {sources.map((source) => (
        <Typography key={source.id} variant="body2" color="text.secondary">
          Source: {source.title}
          {source.authors && source.authors.length > 0 ? ` · ${source.authors.join(', ')}` : ''}
        </Typography>
      ))}
    </Stack>
  )
}
