import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server'

import { verifyAccessToken } from './jwt'

export class MindbaseJwtVerifier implements OAuthTokenVerifier {
  constructor(
    private readonly secret: string,
    private readonly issuer: string,
    private readonly resource: URL,
  ) {}

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    try {
      const claims = verifyAccessToken(
        token,
        this.secret,
        { issuer: this.issuer, resource: this.resource.href },
        Math.floor(Date.now() / 1000),
      )
      return {
        token,
        clientId: claims.client_id,
        scopes: claims.scope.split(' ').filter(Boolean),
        expiresAt: claims.exp,
        resource: this.resource,
        extra: { uid: claims.sub },
      }
    } catch {
      throw new OAuthError(OAuthErrorCode.InvalidToken, 'The access token is invalid.')
    }
  }
}
