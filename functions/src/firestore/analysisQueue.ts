import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'

import type { AnalysisQueueDirectory, ClaimedAnalysis } from '../domain/analysis/processQueue'
import { ID_PATTERN, LIMITS } from '../domain/limits'

export function firestoreAnalysisQueue(db: Firestore): AnalysisQueueDirectory {
  return {
    async claim(limit: number): Promise<ClaimedAnalysis[]> {
      const snap = await db
        .collectionGroup('analysis_queue')
        .orderBy('enqueuedAt', 'asc')
        .limit(Math.min(Math.max(limit, 1), LIMITS.analysisQueueClaim))
        .get()
      return snap.docs.flatMap((doc) => {
        const uid = doc.ref.parent.parent?.id
        if (!uid || !ID_PATTERN.test(uid)) return []
        const data = doc.data()
        const enqueuedAt =
          data.enqueuedAt instanceof Timestamp ? data.enqueuedAt.toDate().toISOString() : ''
        const topicIds = Array.isArray(data.topicIds)
          ? data.topicIds.filter((id): id is string => typeof id === 'string')
          : []
        const attempts = typeof data.attempts === 'number' ? data.attempts : 0
        if (!enqueuedAt || !ID_PATTERN.test(doc.id)) return []
        return [
          {
            uid,
            knowledgeId: doc.id,
            topicIds: topicIds.slice(0, LIMITS.maxTopicIds),
            enqueuedAt,
            attempts,
          },
        ]
      })
    },
    async complete(uid: string, knowledgeIds: readonly string[]): Promise<void> {
      await Promise.all(
        knowledgeIds.map((id) =>
          db.collection('users').doc(uid).collection('analysis_queue').doc(id).delete(),
        ),
      )
    },
    async retry(uid: string, knowledgeIds: readonly string[]): Promise<void> {
      await Promise.all(
        knowledgeIds.map((id) =>
          db
            .collection('users')
            .doc(uid)
            .collection('analysis_queue')
            .doc(id)
            .update({ attempts: FieldValue.increment(1) }),
        ),
      )
    },
  }
}
