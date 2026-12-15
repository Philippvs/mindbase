import * as v from 'valibot'

import { DomainError } from './errors'

export function parseInput<TSchema extends v.GenericSchema>(
  schema: TSchema,
  value: unknown,
): v.InferOutput<TSchema> {
  const result = v.safeParse(schema, value)
  if (result.success) return result.output

  const issue = result.issues[0]
  const path = issue?.path
    ?.map((item) => ('key' in item ? String(item.key) : ''))
    .filter((item) => item.length > 0)
    .join('.')
  const message = issue?.message ?? 'Invalid input.'
  throw new DomainError('validation', path ? `${path}: ${message}` : message)
}

export function definedFields<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T
}
