import { definedFields, parseInput } from '../../shared/validation'
import { DomainError } from '../../shared/errors'
import { relationshipId } from '../identity'
import type { MindbaseRepository } from '../repository'
import { createRelationshipSchema } from '../schemas'
import type { RecordStatus, Relationship } from '../types'

export class RelationshipService {
  constructor(
    private readonly repo: MindbaseRepository,
    private readonly now: () => Date,
  ) {}

  async create(input: unknown): Promise<{ relationship: Relationship; status: RecordStatus }> {
    const parsed = parseInput(createRelationshipSchema, input)
    const id = relationshipId(parsed.fromKnowledgeId, parsed.toKnowledgeId, parsed.type)

    return this.repo.transact(async (tx) => {
      const [fromKnowledge, toKnowledge, existing] = await Promise.all([
        tx.getKnowledge(parsed.fromKnowledgeId),
        tx.getKnowledge(parsed.toKnowledgeId),
        tx.getRelationship(id),
      ])
      if (!fromKnowledge || !toKnowledge) {
        throw new DomainError('not_found', 'Both knowledge entries must exist.')
      }
      if (existing) return { relationship: existing, status: 'reused' }

      const relationship: Relationship = {
        ...definedFields({
          description: parsed.description,
        }),
        id,
        fromKnowledgeId: parsed.fromKnowledgeId,
        toKnowledgeId: parsed.toKnowledgeId,
        type: parsed.type,
        createdAt: this.now().toISOString(),
      }
      tx.stageRelationship(relationship)
      return { relationship, status: 'created' }
    })
  }
}
