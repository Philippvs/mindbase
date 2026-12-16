import { DomainError } from '../../shared/errors'
import { newId } from '../../shared/hash'
import { definedFields, parseInput } from '../../shared/validation'
import { LIMITS } from '../limits'
import { normalizeTitle, topicDedupeKey } from '../identity'
import type { MindbaseRepository, MindbaseTransaction } from '../repository'
import { topicInputSchema } from '../schemas'
import type { RecordStatus, StoredTopic, Topic } from '../types'

export class TopicService {
  constructor(
    private readonly repo: MindbaseRepository,
    private readonly now: () => Date,
  ) {}

  /**
   * Create a topic or reuse the topic whose name or alias matches.
   * A second call with the same name adds missing aliases and fills a missing
   * description. It does not replace a description that is already stored.
   */
  async create(input: unknown): Promise<{ topic: Topic; status: RecordStatus }> {
    const parsed = parseInput(topicInputSchema, input)
    const aliases = mergeAliases(parsed.aliases)
    if (aliases.length > LIMITS.maxAliases) {
      throw new DomainError('validation', `Use at most ${LIMITS.maxAliases} aliases.`)
    }

    return this.repo.transact(async (tx) => {
      const matches = await findMatches(tx, lookupKeys(parsed.name, aliases))
      if (matches.length > 1) {
        throw new DomainError('conflict', 'This name or alias matches more than one topic.')
      }

      const existing = matches.length === 1 ? matches[0] : undefined
      if (existing) {
        const nextAliases = mergeAliases([...(existing.aliases ?? []), ...aliases])
        if (nextAliases.length > LIMITS.maxAliases) {
          throw new DomainError('validation', `Use at most ${LIMITS.maxAliases} aliases.`)
        }
        const description = existing.description ?? parsed.description
        const aliasKeys = keysFor(nextAliases)
        const unchanged =
          sameList(existing.aliases ?? [], nextAliases) && description === existing.description
        if (unchanged) return { topic: toTopic(existing), status: 'reused' }

        const next: StoredTopic = definedFields({
          ...existing,
          description,
          aliases: nextAliases.length > 0 ? nextAliases : undefined,
          aliasKeys: aliasKeys.length > 0 ? aliasKeys : undefined,
          updatedAt: this.now().toISOString(),
        })
        tx.stageTopic(next)
        return { topic: toTopic(next), status: 'reused' }
      }

      const timestamp = this.now().toISOString()
      const aliasKeys = keysFor(aliases)
      const topic: StoredTopic = definedFields({
        ...definedFields(parsed),
        aliases: aliases.length > 0 ? aliases : undefined,
        aliasKeys: aliasKeys.length > 0 ? aliasKeys : undefined,
        id: newId(),
        dedupeKey: topicDedupeKey(parsed.name),
        createdAt: timestamp,
        updatedAt: timestamp,
      })
      tx.stageTopic(topic)
      return { topic: toTopic(topic), status: 'created' }
    })
  }
}

export function toTopic(topic: StoredTopic): Topic {
  return definedFields({
    id: topic.id,
    name: topic.name,
    description: topic.description,
    aliases: topic.aliases,
    createdAt: topic.createdAt,
    updatedAt: topic.updatedAt,
  })
}

async function findMatches(
  tx: MindbaseTransaction,
  keys: readonly string[],
): Promise<StoredTopic[]> {
  const found = new Map<string, StoredTopic>()
  for (const key of keys) {
    const byName = await tx.findTopicByDedupeKey(key)
    if (byName) found.set(byName.id, byName)
    const byAlias = await tx.findTopicsByAliasKey(key)
    if (byAlias.length > 1) {
      throw new DomainError('conflict', 'More than one topic uses this alias.')
    }
    const aliasHit = byAlias[0]
    if (aliasHit) found.set(aliasHit.id, aliasHit)
  }
  return [...found.values()]
}

function lookupKeys(name: string, aliases: readonly string[]): string[] {
  return keysFor([name, ...aliases])
}

function keysFor(values: readonly string[]): string[] {
  const keys: string[] = []
  for (const value of values) {
    const key = topicDedupeKey(value)
    if (!keys.includes(key)) keys.push(key)
  }
  return keys
}

function mergeAliases(values: readonly string[] | undefined): string[] {
  const merged: string[] = []
  const seen = new Set<string>()
  for (const value of values ?? []) {
    const cleaned = value.normalize('NFKC').trim().replace(/\s+/g, ' ')
    if (cleaned.length === 0) continue
    const key = normalizeTitle(cleaned)
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(cleaned)
  }
  return merged
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}
