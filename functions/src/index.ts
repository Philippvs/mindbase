import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { defineSecret } from 'firebase-functions/params'
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https'
import { type AuthInfo, type OAuthTokenVerifier } from '@modelcontextprotocol/server'
import type { NodeMcpRequestHandler } from '@modelcontextprotocol/node'

import { FirebaseIdTokenVerifier } from './auth/firebaseIdTokenVerifier'
import { ID_PATTERN } from './domain/limits'
import { createServices } from './domain/services'
import { FirestoreMindbaseRepository } from './firestore/repository'
import { createMindbaseNodeHandler } from './mcp/http'
import { MindbaseJwtVerifier } from './oauth/accessTokenVerifier'
import { oauthSecretValue, oauthUrls } from './oauth/config'
import { OauthFlowError } from './oauth/errors'
import { FirestoreOauthStore } from './oauth/firestoreStore'
import { createOauthNodeHandler } from './oauth/http'
import { readJwtAlg } from './oauth/jwt'
import { createOauthService } from './oauth/service'

initializeApp()

const region = 'europe-west8'
const mindbaseOauthSecret = defineSecret('MINDBASE_OAUTH_SECRET')

class MindbaseAccessVerifier implements OAuthTokenVerifier {
  constructor(
    private readonly jwt: MindbaseJwtVerifier,
    private readonly firebase: FirebaseIdTokenVerifier,
  ) {}

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    if (readJwtAlg(token) === 'HS256') return this.jwt.verifyAccessToken(token)
    return this.firebase.verifyAccessToken(token)
  }
}

let handler: NodeMcpRequestHandler | undefined

function nodeHandler(): NodeMcpRequestHandler {
  if (!handler) {
    const urls = oauthUrls()
    const resource = new URL(urls.resource)
    handler = createMindbaseNodeHandler({
      resourceServerUrl: resource,
      authorizationServerIssuer: urls.issuer,
      verifier: new MindbaseAccessVerifier(
        new MindbaseJwtVerifier(oauthSecretValue(), urls.issuer, resource),
        new FirebaseIdTokenVerifier(getAuth(), projectId(), resource),
      ),
      servicesFor: (uid) => createServices(new FirestoreMindbaseRepository(getFirestore(), uid)),
    })
  }
  return handler
}

function projectId(): string {
  const id = process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT
  if (!id) throw new Error('GCLOUD_PROJECT is not set.')
  return id
}

/**
 * Minimal callable example. Replace with real domain callables.
 * Always re-check authorization inside functions — Admin SDK bypasses security rules.
 */
export const ping = onCall({ region }, (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.')
  }

  return {
    ok: true as const,
    uid: request.auth.uid,
    at: new Date().toISOString(),
  }
})

const endpoint = {
  region,
  cors: true,
  invoker: 'public' as const,
  memory: '512MiB' as const,
  timeoutSeconds: 60,
  secrets: [mindbaseOauthSecret],
}

export const mcp = onRequest(endpoint, (request, response) =>
  nodeHandler()(request, response, request.body),
)

export const oauth = onRequest(endpoint, (request, response) => {
  void liveOauthHandler()(request, response).catch((error: unknown) => {
    console.error('Mindbase OAuth error', error instanceof Error ? error.name : 'unknown')
    response.statusCode = 500
    response.end()
  })
})

function liveOauthHandler(): ReturnType<typeof createOauthNodeHandler> {
  const urls = oauthUrls()
  return createOauthNodeHandler(
    createOauthService({
      urls,
      secret: oauthSecretValue(),
      store: new FirestoreOauthStore(getFirestore()),
      now: () => new Date(),
      fetch,
      verifyGoogleUser,
    }),
  )
}

async function verifyGoogleUser(idToken: string): Promise<{ uid: string }> {
  let uid = ''
  let provider = ''
  try {
    const decoded = await getAuth().verifyIdToken(idToken, true)
    uid = decoded.uid
    provider = decoded.firebase?.sign_in_provider ?? ''
  } catch {
    throw new OauthFlowError('invalid_request', 'Sign in with Google first.')
  }
  if (provider !== 'google.com' || !ID_PATTERN.test(uid)) {
    throw new OauthFlowError('invalid_request', 'Sign in with Google to connect ChatGPT.')
  }
  return { uid }
}
