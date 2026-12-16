import { useMutation, useQueryClient } from '@tanstack/react-query'

import { reviewProposal } from '../data/analysis'
import { queryKeyOf } from './queryKeys'

type ReviewInput = {
  runId: string
  proposalId: string
  decision: 'accept' | 'reject' | 'revise'
  title?: string
  summary?: string
  content?: string
}

export function useReviewProposal(uid: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: ReviewInput) => reviewProposal(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeyOf('analysisRuns', uid) })
      await queryClient.invalidateQueries({ queryKey: queryKeyOf('knowledgeTitles', uid) })
    },
  })
}
