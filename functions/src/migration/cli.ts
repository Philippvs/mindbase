import { writeFileSync } from 'node:fs'

import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

import { applyBackfill } from '../domain/migration/backfill'
import { catalogMemberIds } from '../domain/migration/catalog'
import { createServices } from '../domain/services'
import { FirestoreMindbaseRepository } from '../firestore/repository'

const PROJECT_ID = 'philipps-mind'
const UID = 'NeFNcZkPlkbM4tHtuwerQmgpOCc2'
const MIN_CATALOG_HITS = 30

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run')
  const apply = process.argv.includes('--apply')
  if (dryRun === apply) {
    throw new Error('Pass exactly one of --dry-run or --apply.')
  }

  const projectId = readFlag('--project') ?? PROJECT_ID
  const uid = readFlag('--uid') ?? UID
  if (projectId !== PROJECT_ID || uid !== UID) {
    throw new Error('Refusing to migrate an unexpected project or user.')
  }

  if (getApps().length === 0) {
    initializeApp({ credential: applicationDefault(), projectId })
  }
  const db = getFirestore()
  const repo = new FirestoreMindbaseRepository(db, uid)
  const snapshot = {
    knowledge: await repo.listKnowledge(),
    sources: await repo.listSources(),
    topics: await repo.listTopics(),
    relationships: await repo.listRelationships(),
  }
  const found = snapshot.knowledge.filter((item) => catalogMemberIds().includes(item.id)).length
  if (apply && found < MIN_CATALOG_HITS) {
    throw new Error(`Refusing to write: found ${found} catalog entries.`)
  }

  const report = await applyBackfill(createServices(repo), snapshot, { dryRun })
  const payload = {
    ...report,
    projectId,
    uid,
    catalogEntriesFound: found,
    finishedAt: new Date().toISOString(),
  }
  const json = JSON.stringify(payload, null, 2)
  const out = readFlag('--out')
  if (out) writeFileSync(out, `${json}\n`, 'utf8')
  process.stdout.write(`${json}\n`)

  if (!dryRun) {
    const runId = `knowledge-backfill-v1-${Date.now()}`
    await db
      .collection('users')
      .doc(uid)
      .collection('migration_runs')
      .doc(runId)
      .set(JSON.parse(json) as Record<string, unknown>)
  }
}

function readFlag(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (!value || value.startsWith('--')) throw new Error(`Missing value for ${name}.`)
  return value
}

if (require.main === module) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Migration failed.'
    process.stderr.write(`${message}\n`)
    process.exitCode = 1
  })
}
