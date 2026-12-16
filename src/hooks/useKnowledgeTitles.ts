import { useQuery } from '@tanstack/react-query'

import { listKnowledgeTitles } from '../data/analysis'
import { queryKeyOf } from './queryKeys'

export function useKnowledgeTitles(uid: string | null) {
  return useQuery({
    queryKey: queryKeyOf('knowledgeTitles', uid),
    enabled: uid !== null,
    queryFn: () => {
      if (uid === null) throw new Error('Sign in required.')
      return listKnowledgeTitles(uid)
    },
  })
}
