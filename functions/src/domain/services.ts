import { saveDiscussion, type SaveDiscussionResult } from './discussion/saveDiscussion'
import { KnowledgeService } from './knowledge/knowledge.service'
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
  saveDiscussion(input: unknown): Promise<SaveDiscussionResult>
}

export function createServices(
  repo: MindbaseRepository,
  now: () => Date = () => new Date(),
): MindbaseServices {
  return {
    knowledge: new KnowledgeService(repo, now),
    sources: new SourceService(repo, now),
    topics: new TopicService(repo, now),
    relationships: new RelationshipService(repo, now),
    search: new SearchService(repo),
    saveDiscussion: (input) => saveDiscussion(repo, now, input),
  }
}
