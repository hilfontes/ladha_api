/**
 * Base de todos os erros de negócio. A camada de apresentação traduz
 * `statusHint` para o código HTTP e acrescenta `details` à resposta
 * RFC 7807 como membros de extensão (ver GlobalExceptionFilter).
 */
export abstract class DomainError extends Error {
  protected constructor(
    message: string,
    public readonly code: string,
    public readonly statusHint: number = 422,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidDomainValueError extends DomainError {
  constructor(message: string) {
    super(message, 'INVALID_DOMAIN_VALUE', 422);
  }
}

export class EntityNotFoundError extends DomainError {
  constructor(entity: string, id: string) {
    super(
      `${entity} ${id} not found`,
      `${entity.toUpperCase()}_NOT_FOUND`,
      404,
    );
  }
}

/** Erros de validação por campo: `{ campo: ["mensagem", …] }`. */
export type FieldErrors = Record<string, string[]>;

export class DomainValidationError extends DomainError {
  constructor(
    public readonly fieldErrors: FieldErrors,
    code = 'VALIDATION_FAILED',
  ) {
    super('Os dados indicados não são válidos.', code, 422, {
      errors: fieldErrors,
    });
  }
}

/** Acumula erros por campo e lança DomainValidationError no fim. */
export class FieldErrorCollector {
  private readonly errors: FieldErrors = {};

  add(field: string, message: string): void {
    (this.errors[field] ??= []).push(message);
  }

  check(condition: boolean, field: string, message: string): void {
    if (!condition) this.add(field, message);
  }

  /** Executa `fn` e regista o erro de domínio que lançar no campo indicado. */
  capture<T>(field: string, fn: () => T): T | undefined {
    try {
      return fn();
    } catch (error) {
      if (error instanceof DomainError) {
        this.add(field, error.message);
        return undefined;
      }
      throw error;
    }
  }

  /** Junta os erros de outro colector (validações em várias fases). */
  merge(other: FieldErrorCollector): void {
    for (const [field, messages] of Object.entries(other.errors)) {
      for (const message of messages) this.add(field, message);
    }
  }

  get hasErrors(): boolean {
    return Object.keys(this.errors).length > 0;
  }

  throwIfAny(): void {
    if (this.hasErrors) throw new DomainValidationError({ ...this.errors });
  }
}
