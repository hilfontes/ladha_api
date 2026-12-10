import {
  DomainError,
  FieldErrorCollector,
} from '@/shared/domain/errors/domain.error';
import { cleanText } from '@/shared/domain/text';
import { Email } from '@/shared/domain/value-objects/email.vo';
import { PhoneNumber } from '@/shared/domain/value-objects/phone-number.vo';

export enum AdminRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
}

export enum AdminStatus {
  ACTIVE = 'ACTIVE',
  BLOCKED = 'BLOCKED',
  DISABLED = 'DISABLED',
}

export class AdminUserRuleError extends DomainError {
  constructor(message: string, code = 'ADMIN_USER_RULE') {
    super(message, code, 409);
  }
}

export interface AdminUserProps {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: AdminRole;
  status: AdminStatus;
  memberId: string | null;
  invitation: { tokenHash: string; expiresAt: Date } | null;
  invitedAt: Date;
  activatedAt: Date | null;
  lastLoginAt: Date | null;
  twoFactorEnabled: boolean;
  sessionsRevokedAt: Date | null;
  createdAt: Date;
}

export interface AdminUserInput {
  fullName: string;
  email: string;
  phone: string | null | undefined;
  role: AdminRole;
  memberId: string | null | undefined;
}

/** Conta da administração (UC-19). Nunca é eliminada, só desactivada (regra 3). */
export class AdminUser {
  private constructor(private props: AdminUserProps) {}

  static restore(props: AdminUserProps): AdminUser {
    return new AdminUser({ ...props });
  }

  /** Passo 3–4: novo administrador com convite de activação (mecanismo do UC-04). */
  static invite(
    id: string,
    input: AdminUserInput,
    invitation: { tokenHash: string; expiresAt: Date },
    now: Date,
  ): AdminUser {
    const fields = validate(input);
    return new AdminUser({
      id,
      ...fields,
      role: input.role,
      status: AdminStatus.ACTIVE,
      invitation,
      invitedAt: now,
      activatedAt: null,
      lastLoginAt: null,
      twoFactorEnabled: false,
      sessionsRevokedAt: null,
      createdAt: now,
    });
  }

  get id(): string {
    return this.props.id;
  }
  get snapshot(): Readonly<AdminUserProps> {
    return this.props;
  }
  get role(): AdminRole {
    return this.props.role;
  }
  get status(): AdminStatus {
    return this.props.status;
  }
  get email(): string {
    return this.props.email;
  }

  /** Ainda não activou a conta (o convite está pendente ou expirou). */
  isPendingActivation(): boolean {
    return this.props.activatedAt === null;
  }

  isActiveSuperAdmin(): boolean {
    return (
      this.props.role === AdminRole.SUPER_ADMIN &&
      this.props.status === AdminStatus.ACTIVE
    );
  }

  /** Dados da conta (nome, telefone, ficha de associado). */
  update(
    input: Omit<AdminUserInput, 'role' | 'email'> & { email?: string },
  ): string[] {
    const fields = validate({
      ...input,
      email: input.email ?? this.props.email,
      role: this.props.role,
    });
    const changes = (Object.keys(fields) as (keyof typeof fields)[]).filter(
      (k) => fields[k] !== this.props[k],
    );
    this.props = { ...this.props, ...fields };
    return changes;
  }

  /** Regra 2: um Super Admin não altera o seu próprio perfil. */
  changeRole(role: AdminRole, actorId: string | null): void {
    this.assertNotSelf(actorId, 'Não pode alterar o seu próprio perfil.');
    if (role === this.props.role) return;
    this.props.role = role;
  }

  /** Regra 2: não desactiva a própria conta. Desactivar termina as sessões. */
  deactivate(actorId: string | null, now: Date): void {
    this.assertNotSelf(actorId, 'Não pode desactivar a sua própria conta.');
    if (this.props.status === AdminStatus.DISABLED) {
      throw new AdminUserRuleError('Esta conta já está desactivada.');
    }
    this.props.status = AdminStatus.DISABLED;
    this.props.sessionsRevokedAt = now;
  }

  reactivate(): void {
    if (this.props.status !== AdminStatus.DISABLED) {
      throw new AdminUserRuleError('Só se reactivam contas desactivadas.');
    }
    this.props.status = AdminStatus.ACTIVE;
  }

  /** UC-A04 — desbloquear (após tentativas falhadas). 2.4: nunca a própria conta. */
  unlock(actorId: string | null): void {
    this.assertNotSelf(
      actorId,
      'Não pode desbloquear a sua própria conta: peça a outro administrador.',
    );
    if (this.props.status !== AdminStatus.BLOCKED) {
      throw new AdminUserRuleError('Esta conta não está bloqueada.');
    }
    this.props.status = AdminStatus.ACTIVE;
  }

  /** UC-A03 — forçar o logout: as sessões anteriores deixam de valer. */
  forceLogout(now: Date): void {
    this.props.sessionsRevokedAt = now;
  }

  /** Novo convite (o anterior deixa de valer). */
  reinvite(
    invitation: { tokenHash: string; expiresAt: Date },
    now: Date,
  ): void {
    if (!this.isPendingActivation()) {
      throw new AdminUserRuleError('Esta conta já foi activada.');
    }
    if (this.props.status === AdminStatus.DISABLED) {
      throw new AdminUserRuleError(
        'Reactive a conta antes de reenviar o convite.',
      );
    }
    this.props.invitation = invitation;
    this.props.invitedAt = now;
  }

  /** UC-A02 — ligação para definir nova password (conta já activada). */
  issuePasswordReset(invitation: { tokenHash: string; expiresAt: Date }): void {
    if (this.isPendingActivation()) {
      throw new AdminUserRuleError(
        'A conta ainda não foi activada: reenvie o convite.',
      );
    }
    if (this.props.status === AdminStatus.DISABLED) {
      throw new AdminUserRuleError(
        'Reactive a conta antes de repor a password.',
      );
    }
    this.props.invitation = invitation;
  }

  /** Repor o 2FA (ex.: telemóvel perdido): novo onboarding no próximo login. */
  resetTwoFactor(actorId: string | null): void {
    this.assertNotSelf(
      actorId,
      'Não pode repor o seu próprio 2FA: peça a outro administrador.',
    );
    this.props.twoFactorEnabled = false;
  }

  private assertNotSelf(actorId: string | null, message: string): void {
    // TODO(UC-A01): sem sessão o actor é desconhecido e a regra não se aplica.
    if (actorId !== null && actorId === this.props.id) {
      throw new AdminUserRuleError(message, 'ADMIN_SELF_ACTION');
    }
  }
}

function validate(input: AdminUserInput) {
  const errors = new FieldErrorCollector();
  const fullName = cleanText(input.fullName) ?? '';
  errors.check(
    fullName.length >= 3 && fullName.length <= 150,
    'fullName',
    'Indique o nome (3 a 150 caracteres).',
  );
  const email = errors.capture('email', () => Email.create(input.email ?? ''));
  const phone = input.phone?.trim()
    ? (errors.capture('phone', () => PhoneNumber.create(input.phone!))?.value ??
      null)
    : null;
  errors.check(
    Object.values(AdminRole).includes(input.role),
    'role',
    'Escolha o perfil.',
  );
  errors.throwIfAny();
  return {
    fullName,
    email: email!.value,
    phone,
    memberId: input.memberId ?? null,
  };
}
