import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'

const LOCAL_HOST = /^(127\.0\.0\.1|localhost):\d+$/

export function requireLocalEmulators(): { projectId: string } {
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? ''
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? ''
  if (!LOCAL_HOST.test(firestoreHost) || !LOCAL_HOST.test(authHost)) {
    throw new Error(
      `Refusing to run outside the local emulators. Firestore=${firestoreHost} Auth=${authHost}`,
    )
  }
  return { projectId: process.env.GCLOUD_PROJECT ?? 'demo-react-firebase-template' }
}

export function emulatorFirestore(): Firestore {
  const { projectId } = requireLocalEmulators()
  if (getApps().length === 0) initializeApp({ projectId })
  return getFirestore()
}
