import { createRouter } from '@tanstack/react-router'

import { analysisRoute } from './routes/analysis'
import { homeRoute } from './routes/home'
import { loginRoute } from './routes/login'
import { oauthConsentRoute } from './routes/oauthConsent'
import { rootRoute } from './routes/root'
import { RouteError } from './routes/routeError'

export const router = createRouter({
  scrollRestoration: true,
  defaultErrorComponent: RouteError,
  routeTree: rootRoute.addChildren([homeRoute, loginRoute, oauthConsentRoute, analysisRoute]),
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
