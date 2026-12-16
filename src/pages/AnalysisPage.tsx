import type * as React from 'react'
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  Typography,
} from '@mui/material'

import { AnalysisReview } from '../components/AnalysisReview'
import type { AnalysisRunView, AnalysisSettingsView, KnowledgeTitle } from '../data/analysis'

export type AnalysisPageProps = {
  signedIn: boolean
  runs: AnalysisRunView[]
  runsStatus: 'loading' | 'error' | 'ready'
  knowledge: KnowledgeTitle[]
  selectedIds: readonly string[]
  selectedRun: AnalysisRunView | null
  settings: AnalysisSettingsView | null
  actionError: string | null
  pending: boolean
  onToggleKnowledge: (knowledgeId: string) => void
  onStart: () => void
  onSelectRun: (runId: string) => void
  onToggleAutomation: (enabled: boolean) => void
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
  onLoginClick: () => void
}

export const AnalysisPage: React.FunctionComponent<AnalysisPageProps> = ({
  signedIn,
  runs,
  runsStatus,
  knowledge,
  selectedIds,
  selectedRun,
  settings,
  actionError,
  pending,
  onToggleKnowledge,
  onStart,
  onSelectRun,
  onToggleAutomation,
  onAcceptRelationship,
  onReject,
  onAcceptSynthesis,
  onReviseSynthesis,
  onLoginClick,
}) => {
  if (!signedIn) {
    return (
      <Paper sx={{ p: 3 }}>
        <Typography variant="h1" gutterBottom>
          Review analysis
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Sign in to review proposed connections and syntheses.
        </Typography>
        <Button variant="contained" onClick={onLoginClick}>
          Go to sign in
        </Button>
      </Paper>
    )
  }

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 3 }}>
        <Typography variant="h1" gutterBottom>
          Review analysis
        </Typography>
        <Typography color="text.secondary">
          Proposals stay here until you accept them. Accepted relationships and derived syntheses
          are stored with their sources. Existing entries are not overwritten.
        </Typography>
        <FormControlLabel
          sx={{ mt: 2 }}
          control={
            <Switch
              checked={settings?.enabled ?? false}
              disabled={pending || settings === null}
              onChange={(event) => {
                onToggleAutomation(event.target.checked)
              }}
            />
          }
          label="Automatic analysis"
        />
        <Typography variant="body2" color="text.secondary">
          Off by default. When on, new entries are queued and compared in small batches.
        </Typography>
      </Paper>

      {actionError ? <Alert severity="error">{actionError}</Alert> : null}
      {runsStatus === 'error' ? (
        <Alert severity="error">Analysis runs could not be loaded.</Alert>
      ) : null}

      <Paper sx={{ p: 3 }}>
        <Typography variant="h2" sx={{ fontSize: '1.25rem', mb: 1 }}>
          Start from entries
        </Typography>
        {knowledge.length === 0 ? (
          <Typography color="text.secondary">No knowledge entries yet.</Typography>
        ) : (
          knowledge.map((item) => (
            <FormControlLabel
              key={item.id}
              control={
                <Checkbox
                  checked={selectedIds.includes(item.id)}
                  onChange={() => {
                    onToggleKnowledge(item.id)
                  }}
                />
              }
              label={item.title}
            />
          ))
        )}
        <Button
          sx={{ mt: 2 }}
          variant="contained"
          disabled={pending || selectedIds.length === 0}
          onClick={onStart}
        >
          Analyze selected
        </Button>
      </Paper>

      <Paper sx={{ p: 3 }}>
        <Typography variant="h2" sx={{ fontSize: '1.25rem', mb: 1 }}>
          Runs
        </Typography>
        {runsStatus === 'loading' ? <Typography>Loading…</Typography> : null}
        {runsStatus === 'ready' && runs.length === 0 ? (
          <Typography color="text.secondary">No analysis runs yet.</Typography>
        ) : null}
        <Stack spacing={1}>
          {runs.map((run) => (
            <Button
              key={run.id}
              variant={selectedRun?.id === run.id ? 'contained' : 'outlined'}
              onClick={() => {
                onSelectRun(run.id)
              }}
              sx={{ justifyContent: 'space-between' }}
            >
              {run.status} · {run.model} · {run.createdAt.slice(0, 16)}
            </Button>
          ))}
        </Stack>
      </Paper>

      {selectedRun ? (
        <AnalysisReview
          run={selectedRun}
          pending={pending}
          onAcceptRelationship={onAcceptRelationship}
          onReject={onReject}
          onAcceptSynthesis={onAcceptSynthesis}
          onReviseSynthesis={onReviseSynthesis}
        />
      ) : null}
    </Stack>
  )
}
