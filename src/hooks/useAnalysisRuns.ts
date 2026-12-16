import { useQuery } from '@tanstack/react-query'

import { listAnalysisRuns } from '../data/analysis'
import { queryKeyOf } from './queryKeys'

export function useAnalysisRuns(uid: string | null) {
  return useQuery({
    queryKey: queryKeyOf('analysisRuns', uid),
    enabled: uid !== null,
    queryFn: () => {
      if (uid === null) throw new Error('Sign in required.')
      return listAnalysisRuns(uid)
    },
  })
}
