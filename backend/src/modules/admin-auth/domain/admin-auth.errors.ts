import { DomainError } from '@/shared/domain/errors/domain.error';

/** Mensagem única para email ou password errados (não revela se a conta existe). */
export class AdminInvalidCredentialsError extends DomainError {
  constructor() {
    super('Email ou password incorrectos.', 'INVALID_CREDENTIALS', 401);
  }
}

/** UC-A04 1.4 — conta bloqueada até um administrador a desbloquear. */
export class AdminAccountBlockedError extends DomainError {
  constructor() {
    super(
      'Esta conta encontra-se bloqueada. Contacte o administrador do sistema.',
      'ACCOUNT_BLOCKED',
      423,
    );
  }
}

export class AdminAccountDisabledError extends DomainError {
  constructor() {
    super(
      'Esta conta está desactivada. Contacte o administrador do sistema.',
      'ACCOUNT_DISABLED',
      403,
    );
  }
}

/** UC-A01 3.2 — 2FA bloqueado 30 minutos após 5 códigos errados. */
export class TwoFactorLockedError extends DomainError {
  constructor(lockedUntil: Date) {
    super(
      'Demasiados códigos errados. A verificação em dois passos está bloqueada temporariamente.',
      'TWO_FACTOR_LOCKED',
      423,
      { lockedUntil: lockedUntil.toISOString() },
    );
  }
}

export class InvalidTwoFactorCodeError extends DomainError {
  constructor(attemptsLeft: number) {
    super(
      'Código incorrecto. Confirme na aplicação autenticadora.',
      'INVALID_2FA_CODE',
      401,
      {
        attemptsLeft,
      },
    );
  }
}

/** O passo do 2FA expirou (5 min) ou é inválido: volta-se à password. */
export class ChallengeExpiredError extends DomainError {
  constructor() {
    super(
      'O pedido de verificação expirou. Introduza novamente o email e a password.',
      'CHALLENGE_EXPIRED',
      401,
    );
  }
}

/** UC-A02 / UC-19 — ligação de activação ou de nova password inválida. */
export class AdminLinkInvalidError extends DomainError {
  constructor() {
    super(
      'Esta ligação expirou ou já foi utilizada. Peça uma nova ao Super Admin.',
      'INVITATION_INVALID',
      410,
    );
  }
}

export class WrongCurrentPasswordError extends DomainError {
  constructor() {
    super(
      'A password actual não está correcta.',
      'WRONG_CURRENT_PASSWORD',
      422,
      {
        errors: { currentPassword: ['A password actual não está correcta.'] },
      },
    );
  }
}
