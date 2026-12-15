export type DomainErrorCode = 'validation' | 'not_found' | 'conflict'

/** A failure the caller can correct. The message is safe to return. */
export class DomainError extends Error {
  readonly code: DomainErrorCode

  constructor(code: DomainErrorCode, message: string) {
    super(message)
    this.name = 'DomainError'
    this.code = code
  }
}
