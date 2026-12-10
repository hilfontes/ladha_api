import { DomainError } from '@/shared/domain/errors/domain.error';

/** UC-04 A1 — ligação inexistente, expirada ou já utilizada. */
export class InvitationInvalidError extends DomainError {
  constructor() {
    super(
      'Esta ligação expirou ou já foi utilizada. Contacte a LADHA para receber um novo convite.',
      'INVITATION_INVALID',
      410,
    );
  }
}

/** Mensagem única para email/nº ou password errados (não revela se a conta existe). */
export class InvalidCredentialsError extends DomainError {
  constructor() {
    super(
      'Email/Nº de associado ou password incorrectos.',
      'INVALID_CREDENTIALS',
      401,
    );
  }
}

/** UC-A01 critério 3 — bloqueio temporário após 5 tentativas falhadas. */
export class AccountLockedError extends DomainError {
  constructor(lockedUntil: Date) {
    super(
      'Conta bloqueada temporariamente após várias tentativas falhadas. Tente novamente mais tarde.',
      'ACCOUNT_LOCKED',
      423,
      { lockedUntil: lockedUntil.toISOString() },
    );
  }
}

/** UC-04 critério 3 — associado Inactivo não faz login. */
export class MemberInactiveError extends DomainError {
  constructor() {
    super(
      'A sua inscrição está inactiva. Contacte a LADHA para mais informações.',
      'MEMBER_INACTIVE',
      403,
    );
  }
}

/** Regras do convite (associado não Activo, sem email, limite diário…). */
export class PortalAccessRuleError extends DomainError {
  constructor(message: string, code: string, status = 422) {
    super(message, code, status);
  }
}
