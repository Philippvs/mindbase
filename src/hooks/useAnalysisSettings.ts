import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { readAnalysisSettings, setAnalysisAutomation } from '../data/analysis'
import { queryKeyOf } from './queryKeys'

export function useAnalysisSettings(uid: string | null) {
  return useQuery({
    queryKey: queryKeyOf('analysisSettings', uid),
    enabled: uid !== null,
    queryFn: () => {
      if (uid === null) throw new Error('Sign in required.')
      return readAnalysisSettings(uid)
    },
  })
}

export function useSetAnalysisAutomation(uid: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (enabled: boolean) => {
      const current = queryClient.getQueryData<{ batchSize: number }>(
        queryKeyOf('analysisSettings', uid),
      )
      return setAnalysisAutomation(enabled, current?.batchSize ?? 5)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeyOf('analysisSettings', uid) })
    },
  })
}
