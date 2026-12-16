import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { after } from 'node:test'

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore'

import { requireLocalEmulators } from './emulator.ts'

const profile = {
  email: 'alice@example.com',
  displayName: 'Alice',
  role: 'user',
  createdAt: '2026-01-01T00:00:00.000Z',
}

let env: RulesTestEnvironment

test('security rules isolate the owner and keep profile constraints', async () => {
  const { projectId } = requireLocalEmulators()
  const emulator = process.env.FIRESTORE_EMULATOR_HOST ?? ''
  const [host, portText] = emulator.split(':')
  const port = Number(portText)
  env = await initializeTestEnvironment({
    projectId,
    firestore: {
      rules: readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8'),
      host,
      port,
    },
  })

  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users/rules-alice/knowledge/k1'), {
      title: 'Alice secret',
    })
  })

  const alice = env.authenticatedContext('rules-alice').firestore()
  const bob = env.authenticatedContext('rules-bob').firestore()
  const guest = env.unauthenticatedContext().firestore()

  await assertSucceeds(getDoc(doc(alice, 'users/rules-alice/knowledge/k1')))
  await assertFails(getDoc(doc(bob, 'users/rules-alice/knowledge/k1')))
  await assertFails(getDoc(doc(guest, 'users/rules-alice/knowledge/k1')))
  await assertFails(setDoc(doc(alice, 'users/rules-alice/knowledge/k2'), { title: 'client write' }))
  await assertFails(setDoc(doc(alice, 'users/rules-alice/search_index/k1'), { tokens: ['tamper'] }))
  await assertSucceeds(getDoc(doc(alice, 'users/rules-alice/migration_runs/run1')))
  await assertFails(
    setDoc(doc(alice, 'users/rules-alice/migration_runs/run1'), { name: 'client write' }),
  )
  await assertSucceeds(getDoc(doc(alice, 'users/rules-alice/analysis_runs/run1')))
  await assertFails(
    setDoc(doc(alice, 'users/rules-alice/analysis_runs/run1'), { status: 'client write' }),
  )
  await assertFails(setDoc(doc(alice, 'users/rules-alice/analysis_queue/k1'), { attempts: 0 }))
  await assertFails(
    setDoc(doc(alice, 'users/rules-alice/analysis_settings/config'), { enabled: true }),
  )
  await assertFails(getDoc(doc(alice, 'oauth_codes/secret')))

  await assertSucceeds(setDoc(doc(alice, 'users/rules-alice'), profile))
  await assertFails(setDoc(doc(alice, 'users/rules-bob'), profile))
  const adminTry = env.authenticatedContext('rules-admin').firestore()
  await assertFails(setDoc(doc(adminTry, 'users/rules-admin'), { ...profile, role: 'admin' }))
  await assertFails(updateDoc(doc(alice, 'users/rules-alice'), { displayName: 'Changed' }))

  const stored = await getDoc(doc(alice, 'users/rules-alice/knowledge/k1'))
  assert.equal(stored.get('title'), 'Alice secret')
})

after(async () => {
  if (env) await env.cleanup()
})
