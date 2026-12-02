import { DomainError } from '@/shared/domain/errors/domain.error';

export class InvalidActivityTransitionError extends DomainError {
  constructor(message: string) {
    super(message, 'INVALID_ACTIVITY_TRANSITION', 409);
  }
}

/** UC-13 — realizada ou cancelada: só leitura. */
export class ActivityNotEditableError extends DomainError {
  constructor(message = 'Esta actividade já não pode ser alterada.') {
    super(message, 'ACTIVITY_NOT_EDITABLE', 409);
  }
}

/** Outro administrador alterou a actividade (ou houve vendas) entretanto. */
export class ActivityConcurrentChangeError extends DomainError {
  constructor() {
    super(
      'A actividade foi alterada entretanto (por exemplo, houve novas vendas). Recarregue a página e tente de novo.',
      'ACTIVITY_CHANGED_CONCURRENTLY',
      409,
    );
  }
}

export class ActivityNotFoundError extends DomainError {
  constructor(id: string) {
    super(`Actividade ${id} não encontrada.`, 'ACTIVITY_NOT_FOUND', 404);
  }
}
