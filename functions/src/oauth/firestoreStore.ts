import type { Firestore } from 'firebase-admin/firestore'

import type { OauthStore, StoredAuthRequest, StoredCode, StoredRefresh } from './store'

export class FirestoreOauthStore implements OauthStore {
  constructor(private readonly db: Firestore) {}

  async saveRequest(request: StoredAuthRequest): Promise<void> {
    await this.db.collection('oauth_requests').doc(request.id).set(request)
  }

  async getRequest(id: string): Promise<StoredAuthRequest | null> {
    const snap = await this.db.collection('oauth_requests').doc(id).get()
    return snap.exists ? (snap.data() as StoredAuthRequest) : null
  }

  async deleteRequest(id: string): Promise<void> {
    await this.db.collection('oauth_requests').doc(id).delete()
  }

  async saveCode(hash: string, code: StoredCode): Promise<void> {
    await this.db.collection('oauth_codes').doc(hash).set(code)
  }

  async takeCode(hash: string): Promise<StoredCode | null> {
    return this.take('oauth_codes', hash)
  }

  async saveRefresh(hash: string, token: StoredRefresh): Promise<void> {
    await this.db.collection('oauth_refresh').doc(hash).set(token)
  }

  async takeRefresh(hash: string): Promise<StoredRefresh | null> {
    return this.take('oauth_refresh', hash)
  }

  private async take<T>(collection: string, id: string): Promise<T | null> {
    const ref = this.db.collection(collection).doc(id)
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists) return null
      tx.delete(ref)
      return snap.data() as T
    })
  }
}
