export interface StoredAuthRequest {
  id: string
  clientId: string
  clientName: string
  redirectUri: string
  codeChallenge: string
  state: string
  resource: string
  scope: string
  expiresAt: string
}

export interface StoredCode {
  clientId: string
  redirectUri: string
  codeChallenge: string
  uid: string
  resource: string
  scope: string
  expiresAt: string
}

export interface StoredRefresh {
  clientId: string
  uid: string
  resource: string
  scope: string
  expiresAt: string
}

export interface OauthStore {
  saveRequest(request: StoredAuthRequest): Promise<void>
  getRequest(id: string): Promise<StoredAuthRequest | null>
  deleteRequest(id: string): Promise<void>
  saveCode(hash: string, code: StoredCode): Promise<void>
  takeCode(hash: string): Promise<StoredCode | null>
  saveRefresh(hash: string, token: StoredRefresh): Promise<void>
  takeRefresh(hash: string): Promise<StoredRefresh | null>
}
