import type * as React from 'react'
import { useState } from 'react'
import { createRoute, useNavigate } from '@tanstack/react-router'
import * as v from 'valibot'

import { useAuth } from '../auth/AuthProvider'
import { optionalSearchParam } from '../data/schemas'
import { useAnalysisRuns } from '../hooks/useAnalysisRuns'
import { useAnalysisSettings, useSetAnalysisAutomation } from '../hooks/useAnalysisSettings'
import { useKnowledgeTitles } from '../hooks/useKnowledgeTitles'
import { useReviewProposal } from '../hooks/useReviewProposal'
import { useStartAnalysis } from '../hooks/useStartAnalysis'
import { AnalysisPage } from '../pages/AnalysisPage'
import { rootRoute } from './root'

const analysisSearchSchema = v.object({
  run: optionalSearchParam(v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]+$/u))),
})

const AnalysisRoute: React.FunctionComponent = () => {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { run } = analysisRoute.useSearch()
  const uid = user?.uid ?? null
  const runs = useAnalysisRuns(uid)
  const knowledge = useKnowledgeTitles(uid)
  const settings = useAnalysisSettings(uid)
  const start = useStartAnalysis(uid)
  const review = useReviewProposal(uid)
  const automation = useSetAnalysisAutomation(uid)
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const selectedRun = runs.data?.find((item) => item.id === run) ?? null
  const actionError = start.error ?? review.error ?? automation.error
  const pending = start.isPending || review.isPending || automation.isPending

  return (
    <AnalysisPage
      signedIn={user !== null}
      runs={runs.data ?? []}
      runsStatus={runs.isLoading ? 'loading' : runs.isError ? 'error' : 'ready'}
      knowledge={knowledge.data ?? []}
      selectedIds={selectedIds}
      selectedRun={selectedRun}
      settings={settings.data ?? null}
      actionError={actionError instanceof Error ? actionError.message : null}
      pending={pending}
      onToggleKnowledge={(knowledgeId) => {
        setSelectedIds((current) =>
          current.includes(knowledgeId)
            ? current.filter((id) => id !== knowledgeId)
            : [...current, knowledgeId].slice(0, 10),
        )
      }}
      onStart={() => {
        start.mutate(selectedIds, {
          onSuccess: (runId) => {
            setSelectedIds([])
            void navigate({ to: '/analysis', search: { run: runId } })
          },
        })
      }}
      onSelectRun={(runId) => {
        void navigate({ to: '/analysis', search: { run: runId } })
      }}
      onToggleAutomation={(enabled) => {
        automation.mutate(enabled)
      }}
      onAcceptRelationship={(proposalId) => {
        if (!selectedRun) return
        review.mutate({ runId: selectedRun.id, proposalId, decision: 'accept' })
      }}
      onReject={(proposalId) => {
        if (!selectedRun) return
        review.mutate({ runId: selectedRun.id, proposalId, decision: 'reject' })
      }}
      onAcceptSynthesis={(proposalId, text) => {
        if (!selectedRun) return
        review.mutate({ runId: selectedRun.id, proposalId, decision: 'accept', ...text })
      }}
      onReviseSynthesis={(proposalId, text) => {
        if (!selectedRun) return
        review.mutate({ runId: selectedRun.id, proposalId, decision: 'revise', ...text })
      }}
      onLoginClick={() => {
        void navigate({ to: '/login', search: { redirect: '/analysis' } })
      }}
    />
  )
}

export const analysisRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/analysis',
  validateSearch: (search: Record<string, unknown>) => v.parse(analysisSearchSchema, search),
  component: AnalysisRoute,
})
