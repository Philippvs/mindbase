import { useMutation, type UseMutationResult } from '@tanstack/react-query'

import { oauthDecisionUrl } from '../data/oauth'
import { firebaseAuth } from '../firebase'

export type OauthDecisionInput = {
  requestId: string
  decision: 'approve' | 'deny'
}

export function useOauthDecision(): UseMutationResult<
  { redirectTo: string },
  Error,
  OauthDecisionInput
> {
  return useMutation({
    mutationFn: async (input: OauthDecisionInput) => {
      const user = firebaseAuth.currentUser
      if (!user) throw new Error('Sign in with Google first.')
      const idToken = await user.getIdToken()
      const response = await fetch(oauthDecisionUrl(), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${idToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(input),
      })
      const body = (await response.json()) as { redirectTo?: string; error_description?: string }
      if (!response.ok || !body.redirectTo) {
        throw new Error(body.error_description ?? 'The connection was rejected.')
      }
      return { redirectTo: body.redirectTo }
    },
  })
}
