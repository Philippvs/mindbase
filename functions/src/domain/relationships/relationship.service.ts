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
          classification: parsed.classification,
          confidence: parsed.confidence,
          limitations: parsed.limitations,
          claims: parsed.claims,
          recordedBy: parsed.recordedBy,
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

  /**
   * Review acceptance writes the link. A reused link keeps its endpoints and
   * receives the accepted rationale, because the user confirmed the correction.
   */
  async applyAccepted(input: unknown): Promise<Relationship> {
    const created = await this.create(input)
    if (created.status === 'created') return created.relationship
    const parsed = parseInput(createRelationshipSchema, input)
    return this.repo.transact(async (tx) => {
      const current = await tx.getRelationship(created.relationship.id)
      if (!current) throw new DomainError('not_found', 'Relationship was not found.')
      const next: Relationship = {
        ...current,
        ...definedFields({
          description: parsed.description,
          classification: parsed.classification,
          confidence: parsed.confidence,
          limitations: parsed.limitations,
          claims: parsed.claims,
          recordedBy: parsed.recordedBy,
        }),
      }
      tx.stageRelationship(next)
      return next
    })
  }
}
