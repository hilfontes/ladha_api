import { Inject, Injectable } from '@nestjs/common';
import {
  type MemberSession,
  PortalAccessUseCases,
} from '@/modules/portal-access/application/portal-access.use-cases';
import { InvalidCredentialsError } from '@/modules/portal-access/domain/portal-access.errors';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { ScryptPasswordHasher } from '@/shared/infrastructure/security/scrypt-password-hasher';
import {
  type AdminLoginResult,
  AdminAuthUseCases,
} from './admin-auth.use-cases';

export type SignInResult =
  | ({ profile: 'admin' } & AdminLoginResult)
  | { profile: 'member'; session: MemberSession };

/**
 * Login único (UC-A01): um só formulário; o perfil vem das credenciais.
 * 1. Email de administrador activado + password certa → administrador (2FA).
 * 2. Conta de associado (email ou Nº) + password certa → portal.
 * 3. Senão → mensagem genérica; a falha conta para cada conta encontrada.
 */
@Injectable()
export class SignInUseCases {
  constructor(
    private readonly admins: AdminAuthUseCases,
    private readonly members: PortalAccessUseCases,
    private readonly hasher: ScryptPasswordHasher,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
  ) {}

  async signIn(
    identifier: string,
    password: string,
    meta: RequestMeta,
  ): Promise<SignInResult> {
    const value = identifier.trim();

    const admin = value.includes('@')
      ? await this.admins.attempt(value, password, meta)
      : ({ kind: 'nomatch', candidate: null } as const);
    if (admin.kind === 'match') return { profile: 'admin', ...admin.result };

    const member = await this.members.attempt(value, password, meta);
    if (member.kind === 'match') {
      return { profile: 'member', session: member.session };
    }

    if (!admin.candidate && !member.candidate) {
      // Mesmo custo que uma verificação real (não revela se a conta existe).
      await this.hasher.burnTime(password);
      await this.audit.record({
        action: 'LOGIN_FAILED',
        entityType: 'AUTH',
        meta,
        result: 'FAILED',
        details: { identifier: value.toLowerCase(), reason: 'UNKNOWN_ACCOUNT' },
      });
    }
    await this.admins.recordFailure(admin.candidate, meta);
    // Pode lançar AccountLockedError (bloqueio temporário do associado).
    await this.members.recordFailure(member.candidate, meta);
    throw new InvalidCredentialsError();
  }
}
