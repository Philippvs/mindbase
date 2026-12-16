import { AnalysisService, enqueueNewKnowledge } from './analysis/analysis.service'
import { saveDiscussion, type SaveDiscussionResult } from './discussion/saveDiscussion'
import { KnowledgeService } from './knowledge/knowledge.service'
import { LIMITS } from './limits'
import type { MindbaseRepository } from './repository'
import { RelationshipService } from './relationships/relationship.service'
import { SearchService } from './search/search.service'
import { SourceService } from './sources/source.service'
import { TopicService } from './topics/topic.service'

export interface MindbaseServices {
  knowledge: KnowledgeService
  sources: SourceService
  topics: TopicService
  relationships: RelationshipService
  search: SearchService
  analysis: AnalysisService
  saveDiscussion(input: unknown): Promise<SaveDiscussionResult>
}

export function createServices(
  repo: MindbaseRepository,
  now: () => Date = () => new Date(),
): MindbaseServices {
  const knowledge = new KnowledgeService(repo, now)
  const relationships = new RelationshipService(repo, now)
  const search = new SearchService(repo)
  const save = (input: unknown) => saveDiscussion(repo, now, input)
  return {
    knowledge,
    sources: new SourceService(repo, now),
    topics: new TopicService(repo, now),
    relationships,
    search,
    analysis: new AnalysisService(repo, search, knowledge, relationships, save, now),
    saveDiscussion: async (input) => {
      const result = await save(input)
      try {
        await enqueueNewKnowledge(repo, createdItems(input, result, now().toISOString()))
      } catch (error) {
        console.error(
          'Mindbase analysis enqueue failed',
          error instanceof Error ? error.name : 'unknown',
        )
      }
      return result
    },
  }
}

function createdItems(
  input: unknown,
  result: SaveDiscussionResult,
  enqueuedAt: string,
): Array<{ knowledgeId: string; topicIds: string[]; enqueuedAt: string; attempts: number }> {
  const drafts = readDrafts(input)
  return result.knowledge.flatMap((item, index) => {
    if (item.status !== 'created') return []
    const topicIds = drafts[index]?.topicIds?.slice(0, LIMITS.maxTopicIds) ?? []
    return [{ knowledgeId: item.id, topicIds, enqueuedAt, attempts: 0 }]
  })
}

function topicIdsOf(item: object): string[] | undefined {
  if (!('topicIds' in item)) return undefined
  const value: unknown = item.topicIds
  if (!Array.isArray(value)) return undefined
  return value.filter((id: unknown): id is string => typeof id === 'string')
}

function readDrafts(input: unknown): Array<{ topicIds?: string[] }> {
  if (typeof input !== 'object' || input === null || !('knowledge' in input)) return []
  const knowledge = input.knowledge
  if (!Array.isArray(knowledge)) return []
  return knowledge.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return []
    const topicIds = topicIdsOf(item)
    return [{ topicIds }]
  })
}
