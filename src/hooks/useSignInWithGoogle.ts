import { useMutation, type UseMutationResult } from '@tanstack/react-query'
import { GoogleAuthProvider, signInWithPopup, type User } from 'firebase/auth'

import { firebaseAuth } from '../firebase'

export function useSignInWithGoogle(): UseMutationResult<User, Error, void> {
  return useMutation({
    mutationFn: async () => {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      const credential = await signInWithPopup(firebaseAuth, provider)
      const google = credential.user.providerData.some((item) => item.providerId === 'google.com')
      if (!google) throw new Error('Google did not return an account.')
      return credential.user
    },
  })
}
