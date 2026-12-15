import type * as React from 'react'
import { Alert, Button, Paper, Stack, Typography } from '@mui/material'

import { useAuth } from '../auth/AuthProvider'
import { useOauthDecision } from '../hooks/useOauthDecision'
import { useSignInWithGoogle } from '../hooks/useSignInWithGoogle'

export type OauthConsentPageProps = {
  requestId: string | undefined
  onCompleted: (redirectTo: string) => void
}

export const OauthConsentPage: React.FunctionComponent<OauthConsentPageProps> = ({
  requestId,
  onCompleted,
}) => {
  const { user, isLoading } = useAuth()
  const google = useSignInWithGoogle()
  const decision = useOauthDecision()
  const error = google.error ?? decision.error

  const choose = (next: 'approve' | 'deny'): void => {
    if (!requestId) return
    decision.mutate(
      { requestId, decision: next },
      {
        onSuccess: (result) => {
          onCompleted(result.redirectTo)
        },
      },
    )
  }

  return (
    <Paper sx={{ p: 3, maxWidth: 480, mx: 'auto' }}>
      <Stack spacing={2}>
        <Typography variant="h1" sx={{ fontSize: '1.5rem' }}>
          Connect ChatGPT
        </Typography>
        <Typography color="text.secondary">
          ChatGPT can search, read, and store curated knowledge in your Mindbase. Sign in with
          Google, then allow the connection.
        </Typography>
        {!requestId ? (
          <Alert severity="error">
            This connection link is incomplete. Start again from ChatGPT.
          </Alert>
        ) : null}
        {isLoading ? <Typography>Checking your sign-in.</Typography> : null}
        {!isLoading && !user ? (
          <Button
            variant="contained"
            disabled={!requestId || google.isPending}
            onClick={() => {
              google.mutate()
            }}
          >
            {google.isPending ? 'Opening Google…' : 'Sign in with Google'}
          </Button>
        ) : null}
        {!isLoading && user ? (
          <>
            <Typography>Signed in as {user.email ?? user.uid}.</Typography>
            <Button
              variant="contained"
              disabled={!requestId || decision.isPending}
              onClick={() => {
                choose('approve')
              }}
            >
              {decision.isPending ? 'Connecting…' : 'Allow ChatGPT'}
            </Button>
            <Button
              variant="text"
              disabled={!requestId || decision.isPending}
              onClick={() => {
                choose('deny')
              }}
            >
              Deny
            </Button>
          </>
        ) : null}
        {error ? (
          <Alert severity="error">
            {error instanceof Error ? error.message : 'Sign-in failed'}
          </Alert>
        ) : null}
      </Stack>
    </Paper>
  )
}
