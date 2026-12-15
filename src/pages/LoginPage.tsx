import type * as React from 'react'
import { useState } from 'react'
import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material'

import { useSignIn } from '../hooks/useSignIn'
import { useSignInWithGoogle } from '../hooks/useSignInWithGoogle'

export type LoginPageProps = {
  showEmailSignIn: boolean
  onSuccess: () => void
  onHomeClick: () => void
}

export const LoginPage: React.FunctionComponent<LoginPageProps> = ({
  showEmailSignIn,
  onSuccess,
  onHomeClick,
}) => {
  const signIn = useSignIn()
  const google = useSignInWithGoogle()
  const [email, setEmail] = useState('demo@example.com')
  const [password, setPassword] = useState('password123')

  const onSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    signIn.mutate(
      { email, password },
      {
        onSuccess: () => {
          onSuccess()
        },
      },
    )
  }

  const error = google.error ?? signIn.error

  return (
    <Paper sx={{ p: 3, maxWidth: 420, mx: 'auto' }}>
      <Stack spacing={2}>
        <Typography variant="h1" sx={{ fontSize: '1.5rem' }}>
          Sign in
        </Typography>
        <Typography color="text.secondary">
          Use your Google account. ChatGPT uses the same sign-in when it connects.
        </Typography>
        <Button
          variant="contained"
          disabled={google.isPending}
          onClick={() => {
            google.mutate(undefined, { onSuccess })
          }}
        >
          {google.isPending ? 'Opening Google…' : 'Sign in with Google'}
        </Button>
        {showEmailSignIn ? (
          <Stack component="form" spacing={2} onSubmit={onSubmit}>
            <Typography color="text.secondary">
              Local demo: demo@example.com / password123 (after `pnpm seed` / `pnpm dev:local`)
            </Typography>
            <TextField
              label="Email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              fullWidth
            />
            <Button type="submit" variant="outlined" disabled={signIn.isPending}>
              {signIn.isPending ? 'Signing in…' : 'Sign in with email'}
            </Button>
          </Stack>
        ) : null}
        {error ? (
          <Alert severity="error">
            {error instanceof Error ? error.message : 'Sign-in failed'}
          </Alert>
        ) : null}
        <Button type="button" onClick={onHomeClick}>
          Back home
        </Button>
      </Stack>
    </Paper>
  )
}
