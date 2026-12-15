import type * as React from 'react'
import { createRoute } from '@tanstack/react-router'
import * as v from 'valibot'

import { optionalSearchParam } from '../data/schemas'
import { OauthConsentPage } from '../pages/OauthConsentPage'
import { rootRoute } from './root'

const consentSearchSchema = v.object({
  request: optionalSearchParam(
    v.pipe(v.string(), v.minLength(1), v.maxLength(128), v.regex(/^[A-Za-z0-9_-]+$/)),
  ),
})

function safeRedirect(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  } catch {
    return false
  }
}

const OauthConsentRoute: React.FunctionComponent = () => {
  const { request } = oauthConsentRoute.useSearch()

  return (
    <OauthConsentPage
      requestId={request}
      onCompleted={(redirectTo) => {
        if (safeRedirect(redirectTo)) window.location.assign(redirectTo)
      }}
    />
  )
}

export const oauthConsentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/oauth/consent',
  validateSearch: (search: Record<string, unknown>) => v.parse(consentSearchSchema, search),
  component: OauthConsentRoute,
})
