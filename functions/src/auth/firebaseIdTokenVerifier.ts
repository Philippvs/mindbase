import type { Auth, DecodedIdToken } from 'firebase-admin/auth'
import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server'

/**
 * Resource-server check for Firebase ID tokens.
 * The verifier does not issue tokens and does not implement an authorization server.
 */
export class FirebaseIdTokenVerifier implements OAuthTokenVerifier {
  constructor(
    private readonly auth: Auth,
    private readonly projectId: string,
    private readonly resource: URL,
  ) {}

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    let decoded: DecodedIdToken
    try {
      decoded = await this.auth.verifyIdToken(token, true)
    } catch {
      throw new OAuthError(OAuthErrorCode.InvalidToken, 'The access token is invalid.')
    }

    const provider = decoded.firebase?.sign_in_provider
    if (decoded.aud !== this.projectId || !decoded.uid || provider === 'anonymous') {
      throw new OAuthError(OAuthErrorCode.InvalidToken, 'The access token is not accepted.')
    }
    if (typeof decoded.exp !== 'number') {
      throw new OAuthError(OAuthErrorCode.InvalidToken, 'The access token has no expiry.')
    }

    return {
      token,
      clientId: decoded.uid,
      scopes: ['knowledge'],
      expiresAt: decoded.exp,
      resource: this.resource,
      extra: { uid: decoded.uid },
    }
  }
}
