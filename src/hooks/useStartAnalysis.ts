import { useMutation, useQueryClient } from '@tanstack/react-query'

import { startAnalysis } from '../data/analysis'
import { queryKeyOf } from './queryKeys'

export function useStartAnalysis(uid: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (knowledgeIds: readonly string[]) => startAnalysis(knowledgeIds),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeyOf('analysisRuns', uid) })
    },
  })
}
