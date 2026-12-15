export interface OauthUrls {
  issuer: string
  resource: string
  consent: string
  authorizationEndpoint: string
  tokenEndpoint: string
}

const EMULATOR_SECRET = 'mindbase-emulator-oauth-secret-32b!'

export function oauthUrls(): OauthUrls {
  const issuer = publicOrigin()
  return {
    issuer,
    resource: `${issuer}/mcp`,
    consent: `${issuer}/oauth/consent`,
    authorizationEndpoint: `${issuer}/oauth/authorize`,
    tokenEndpoint: `${issuer}/oauth/token`,
  }
}

export function oauthSecretValue(): string {
  const configured = process.env.MINDBASE_OAUTH_SECRET
  if (configured && configured.length >= 32) return configured
  if (process.env.FUNCTIONS_EMULATOR === 'true') return EMULATOR_SECRET
  throw new Error('MINDBASE_OAUTH_SECRET is not set.')
}

function publicOrigin(): string {
  const configured = process.env.MINDBASE_PUBLIC_ORIGIN?.replace(/\/$/, '')
  if (configured) return configured
  if (process.env.FUNCTIONS_EMULATOR === 'true') return 'http://127.0.0.1:3100'
  const project = process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT
  if (!project) throw new Error('GCLOUD_PROJECT is not set.')
  return `https://${project}.web.app`
}
