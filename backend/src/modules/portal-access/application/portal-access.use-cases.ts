import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { EnvironmentVariables } from '@/config/env.validation';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import {
  type INotifier,
  NOTIFIER,
} from '@/shared/application/ports/notifier.port';
import {
  type ISettingsStore,
  SETTINGS_STORE,
} from '@/shared/application/ports/settings-store.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { ageOn, luandaToday } from '@/shared/domain/calendar';
import {
  DomainValidationError,
  EntityNotFoundError,
} from '@/shared/domain/errors/domain.error';
import { passwordPolicyErrors } from '@/shared/domain/password-policy';
import {
  AccountLockedError,
  InvalidCredentialsError,
  InvitationInvalidError,
  MemberInactiveError,
  PortalAccessRuleError,
} from '../domain/portal-access.errors';
import {
  type AccessMember,
  type AccountWithMember,
  type MemberAccountRecord,
  MemberAccountRepository,
} from '../infrastructure/member-account.prisma-repository';
import { MemberSessionTokens } from '../infrastructure/member-session-tokens';
import { ScryptPasswordHasher } from '@/shared/infrastructure/security/scrypt-password-hasher';

/** As entradas do portal aparecem no Histórico do associado (UC-03). */
const ENTITY = 'MEMBER';
const HOUR_MS = 60 * 60 * 1000;
const ADULT_AGE = 18;
/** UC-04 A2 — limite de convites (criação + reenvios) por dia e associado. */
export const MAX_INVITES_PER_DAY = 5;
/** UC-A01 critério 3. */
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 30;

export type AccessStatus = 'NONE' | 'PENDING' | 'ACTIVE' | 'REVOKED';

export interface PortalAccessView {
  status: AccessStatus;
  /** Email do convite, ou o que seria usado num novo convite. */
  email: string | null;
  /** Porque não se pode convidar (null = pode). */
  inviteBlockedReason: string | null;
  invitedAt: string | null;
  invitationExpiresAt: string | null;
  invitationPending: boolean;
  activatedAt: string | null;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  invitesToday: number;
  maxInvitesPerDay: number;
}

export interface InvitationResult {
  access: PortalAccessView;
  /** Ligação com o token — mostrada só agora ao Administrador (sem email, UC-18). */
  activationUrl: string;
  expiresAt: string;
}

export interface ActivationInfo {
  fullName: string;
  memberNumber: number;
  email: string;
  /** Conta já activa: a ligação serve para definir uma nova password. */
  isPasswordReset: boolean;
  expiresAt: string;
  terms: { version: number; title: string; content: string } | null;
}

export type MemberAttempt =
  | { kind: 'match'; session: MemberSession }
  | { kind: 'nomatch'; candidate: AccountWithMember | null };

export interface MemberSession {
  accessToken: string;
  expiresAt: string;
  member: {
    id: string;
    fullName: string;
    memberNumber: number;
    status: string;
  };
}

@Injectable()
export class PortalAccessUseCases {
  private readonly logger = new Logger(PortalAccessUseCases.name);
  private readonly appUrl: string;

  constructor(
    private readonly accounts: MemberAccountRepository,
    private readonly hasher: ScryptPasswordHasher,
    private readonly tokens: MemberSessionTokens,
    @Inject(SETTINGS_STORE) private readonly settings: ISettingsStore,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    @Inject(CLOCK) private readonly clock: IClock,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.appUrl = config
      .get('PUBLIC_APP_URL', { infer: true })
      .replace(/\/+$/, '');
  }

  // ─── Administrador (ECR-05, separador "Acesso") ─────────────────────────

  async status(memberId: string): Promise<PortalAccessView> {
    const member = await this.loadMember(memberId);
    return this.view(member, await this.accounts.findByMemberId(memberId));
  }

  /** UC-04 passos 1–5 e A2: cria a conta ou gera um novo convite. */
  async invite(memberId: string, meta: RequestMeta): Promise<InvitationResult> {
    const now = this.clock.now();
    const member = await this.loadMember(memberId);
    const existing = await this.accounts.findByMemberId(memberId);

    const blocked = this.inviteBlockedReason(member, existing);
    if (blocked)
      throw new PortalAccessRuleError(
        blocked.message,
        blocked.code,
        blocked.status,
      );

    const email = this.inviteEmail(member)!;
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(
      now.getTime() + this.settings.system().inviteValidityHours * HOUR_MS,
    );
    const today = luandaToday(now);
    const invitesToday =
      existing && sameDay(existing.invitesDay, today)
        ? existing.invitesToday + 1
        : 1;
    const invitation = {
      email,
      invitationTokenHash: sha256(token),
      invitationExpiresAt: expiresAt,
      invitedAt: now,
      invitesDay: today,
      invitesToday,
    };

    const account = existing
      ? await this.accounts.update(existing.id, {
          ...invitation,
          // Revogada → volta a convite pendente; activa → o convite serve para repor a password.
          status: existing.status === 'REVOKED' ? 'PENDING' : existing.status,
          revokedAt: existing.status === 'REVOKED' ? null : existing.revokedAt,
          revokeReason:
            existing.status === 'REVOKED' ? null : existing.revokeReason,
        })
      : await this.accounts.create({
          memberId,
          status: 'PENDING',
          ...invitation,
        });

    await this.audit.record({
      action: existing
        ? 'MEMBER_PORTAL_INVITE_RESENT'
        : 'MEMBER_PORTAL_INVITED',
      entityType: ENTITY,
      entityId: memberId,
      meta,
      details: { email, expiresAt: expiresAt.toISOString() },
    });

    const activationUrl = `${this.appUrl}/activar-acesso?token=${token}`;
    await this.notifier
      .notify({
        type: 'MEMBER_PORTAL_INVITED',
        memberId,
        email,
        activationUrl,
        expiresAt: expiresAt.toISOString(),
      })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );

    return {
      access: this.view(member, account),
      activationUrl,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** UC-04 A3 — revoga o acesso e termina as sessões; a ficha mantém o estado. */
  async revoke(
    memberId: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<PortalAccessView> {
    const now = this.clock.now();
    const member = await this.loadMember(memberId);
    const account = await this.accounts.findByMemberId(memberId);
    if (!account || account.status === 'REVOKED') {
      throw new PortalAccessRuleError(
        'Este associado não tem acesso ao portal para revogar.',
        'NO_PORTAL_ACCESS',
      );
    }
    const updated = await this.accounts.update(account.id, {
      status: 'REVOKED',
      revokedAt: now,
      revokeReason: reason,
      sessionsRevokedAt: now,
      invitationTokenHash: null,
      invitationExpiresAt: null,
    });
    await this.audit.record({
      action: 'MEMBER_PORTAL_REVOKED',
      entityType: ENTITY,
      entityId: memberId,
      meta,
      details: { reason },
    });
    return this.view(member, updated);
  }

  // ─── Público (ECR-06 "Activar conta" e login) ───────────────────────────

  async activationInfo(token: string): Promise<ActivationInfo> {
    const account = await this.validInvitation(token);
    return {
      fullName: account.member.fullName,
      memberNumber: account.member.memberNumber,
      email: account.email,
      isPasswordReset: account.status === 'ACTIVE',
      expiresAt: account.invitationExpiresAt!.toISOString(),
      terms: await this.accounts.latestTerms(),
    };
  }

  /** UC-04 passos 7–10: define a password, aceita os termos e activa a conta. */
  async activate(
    input: { token: string; password: string; acceptTerms: boolean },
    meta: RequestMeta,
  ): Promise<{ memberNumber: number; email: string }> {
    const now = this.clock.now();
    const account = await this.validInvitation(input.token);

    const errors: Record<string, string[]> = {};
    const passwordErrors = passwordPolicyErrors(input.password);
    if (passwordErrors.length > 0) errors.password = passwordErrors;
    if (!input.acceptTerms)
      errors.acceptTerms = [
        'Tem de aceitar os Termos e a Política de Privacidade.',
      ];
    if (Object.keys(errors).length > 0) throw new DomainValidationError(errors);

    const terms = await this.accounts.latestTerms();
    const isReset = account.status === 'ACTIVE';
    await this.accounts.update(account.id, {
      status: 'ACTIVE',
      passwordHash: await this.hasher.hash(input.password),
      activatedAt: account.activatedAt ?? now,
      invitationTokenHash: null,
      invitationExpiresAt: null,
      termsVersion: terms?.version ?? null,
      termsAcceptedAt: now,
      failedLoginAttempts: 0,
      lockedUntil: null,
      // Uma password nova termina as sessões anteriores.
      sessionsRevokedAt: now,
    });
    await this.audit.record({
      action: isReset
        ? 'MEMBER_PORTAL_PASSWORD_RESET'
        : 'MEMBER_PORTAL_ACTIVATED',
      entityType: ENTITY,
      entityId: account.memberId,
      meta: { ...meta, actorName: account.member.fullName },
      details: { termsVersion: terms?.version ?? null },
    });
    return { memberNumber: account.member.memberNumber, email: account.email };
  }

  /** Login do associado (UC-A01): email ou Nº de associado + password. */
  /** Login só de associado (POST /portal-auth/login). */
  async login(
    identifier: string,
    password: string,
    meta: RequestMeta,
  ): Promise<MemberSession> {
    const attempt = await this.attempt(identifier, password, meta);
    if (attempt.kind === 'match') return attempt.session;
    if (!attempt.candidate) {
      await this.hasher.burnTime(password);
      await this.recordLogin('FAILED', null, meta, {
        reason: 'UNKNOWN_OR_INACTIVE_ACCOUNT',
      });
    }
    await this.recordFailure(attempt.candidate, meta);
    throw new InvalidCredentialsError();
  }

  /**
   * Verifica a password SEM registar falhas (ver login unificado). Com a
   * password certa aplica o bloqueio temporário e o estado da ficha.
   */
  async attempt(
    identifier: string,
    password: string,
    meta: RequestMeta,
  ): Promise<MemberAttempt> {
    const now = this.clock.now();
    const parsed = parseIdentifier(identifier);
    const account = parsed ? await this.accounts.findForLogin(parsed) : null;
    if (!account || account.status !== 'ACTIVE' || !account.passwordHash) {
      return { kind: 'nomatch', candidate: null };
    }
    if (!(await this.hasher.verify(password, account.passwordHash))) {
      return { kind: 'nomatch', candidate: account };
    }
    if (account.lockedUntil && account.lockedUntil > now) {
      await this.recordLogin('FAILED', account.memberId, meta, {
        reason: 'LOCKED',
      });
      throw new AccountLockedError(account.lockedUntil);
    }
    return { kind: 'match', session: await this.openSession(account, meta) };
  }

  /** UC-A01 critério 3 — password errada numa conta de associado existente. */
  async recordFailure(
    account: AccountWithMember | null,
    meta: RequestMeta,
  ): Promise<void> {
    if (!account) return;
    const now = this.clock.now();
    if (account.lockedUntil && account.lockedUntil > now) {
      await this.recordLogin('FAILED', account.memberId, meta, {
        reason: 'LOCKED',
      });
      return;
    }
    const attempts = account.failedLoginAttempts + 1;
    const lock = attempts >= MAX_FAILED_ATTEMPTS;
    const lockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000);
    await this.accounts.update(account.id, {
      failedLoginAttempts: lock ? 0 : attempts,
      lockedUntil: lock ? lockedUntil : account.lockedUntil,
    });
    await this.recordLogin('FAILED', account.memberId, meta, {
      reason: 'WRONG_PASSWORD',
      attempts,
      locked: lock,
    });
    if (lock) throw new AccountLockedError(lockedUntil);
  }

  private async openSession(
    account: AccountWithMember,
    meta: RequestMeta,
  ): Promise<MemberSession> {
    const now = this.clock.now();
    if (account.member.status === 'INACTIVE') {
      await this.recordLogin('FAILED', account.memberId, meta, {
        reason: 'MEMBER_INACTIVE',
      });
      throw new MemberInactiveError();
    }

    await this.accounts.update(account.id, {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
    });
    await this.recordLogin('SUCCESS', account.memberId, {
      ...meta,
      actorName: account.member.fullName,
    });

    const { token, expiresAt } = this.tokens.issue(account.memberId, now);
    return {
      accessToken: token,
      expiresAt: expiresAt.toISOString(),
      member: {
        id: account.member.id,
        fullName: account.member.fullName,
        memberNumber: account.member.memberNumber,
        status: account.member.status,
      },
    };
  }

  // ─── Auxiliares ─────────────────────────────────────────────────────────

  private async loadMember(memberId: string): Promise<AccessMember> {
    const member = await this.accounts.findMember(memberId);
    if (!member) throw new EntityNotFoundError('Member', memberId);
    return member;
  }

  private async validInvitation(token: string) {
    const account = token
      ? await this.accounts.findByTokenHash(sha256(token))
      : null;
    if (
      !account ||
      account.status === 'REVOKED' ||
      !account.invitationExpiresAt ||
      account.invitationExpiresAt <= this.clock.now()
    ) {
      throw new InvitationInvalidError();
    }
    return account;
  }

  /** UC-04 passo 2: o email do próprio ou, se for menor, o do encarregado. */
  private inviteEmail(member: AccessMember): string | null {
    const minor =
      ageOn(member.birthDate, luandaToday(this.clock.now())) < ADULT_AGE;
    return (
      (minor ? (member.guardianEmail ?? member.email) : member.email) ?? null
    );
  }

  private inviteBlockedReason(
    member: AccessMember,
    account: MemberAccountRecord | null,
  ): { message: string; code: string; status: number } | null {
    if (member.status !== 'ACTIVE') {
      return {
        message: 'Só é possível dar acesso ao portal a associados Activos.',
        code: 'MEMBER_NOT_ACTIVE',
        status: 422,
      };
    }
    if (!this.inviteEmail(member)) {
      return {
        message: 'Adicione um email na ficha para criar acesso.',
        code: 'MEMBER_EMAIL_REQUIRED',
        status: 422,
      };
    }
    if (
      account &&
      sameDay(account.invitesDay, luandaToday(this.clock.now())) &&
      account.invitesToday >= MAX_INVITES_PER_DAY
    ) {
      return {
        message: `Limite de ${MAX_INVITES_PER_DAY} convites por dia atingido. Tente amanhã.`,
        code: 'INVITE_LIMIT_REACHED',
        status: 429,
      };
    }
    return null;
  }

  private view(
    member: AccessMember,
    account: MemberAccountRecord | null,
  ): PortalAccessView {
    const now = this.clock.now();
    const today = luandaToday(now);
    return {
      status: account?.status ?? 'NONE',
      email: account?.email ?? this.inviteEmail(member),
      inviteBlockedReason:
        this.inviteBlockedReason(member, account)?.message ?? null,
      invitedAt: account?.invitedAt.toISOString() ?? null,
      invitationExpiresAt: account?.invitationExpiresAt?.toISOString() ?? null,
      invitationPending: Boolean(
        account?.invitationTokenHash &&
        account.invitationExpiresAt &&
        account.invitationExpiresAt > now,
      ),
      activatedAt: account?.activatedAt?.toISOString() ?? null,
      lastLoginAt: account?.lastLoginAt?.toISOString() ?? null,
      lockedUntil:
        account?.lockedUntil && account.lockedUntil > now
          ? account.lockedUntil.toISOString()
          : null,
      revokedAt: account?.revokedAt?.toISOString() ?? null,
      revokeReason: account?.revokeReason ?? null,
      invitesToday:
        account && sameDay(account.invitesDay, today)
          ? account.invitesToday
          : 0,
      maxInvitesPerDay: MAX_INVITES_PER_DAY,
    };
  }

  private recordLogin(
    result: 'SUCCESS' | 'FAILED',
    memberId: string | null,
    meta: RequestMeta,
    details?: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.record({
      action:
        result === 'SUCCESS'
          ? 'MEMBER_PORTAL_LOGIN'
          : 'MEMBER_PORTAL_LOGIN_FAILED',
      entityType: ENTITY,
      entityId: memberId,
      meta,
      result,
      details,
    });
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sameDay(a: Date | null, b: Date): boolean {
  return (
    a !== null && a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10)
  );
}

/** "ana@x.ao" → email; "000123", "123" ou "Nº 123" → Nº de associado. */
export function parseIdentifier(
  raw: string,
): { email: string } | { memberNumber: number } | null {
  const value = raw.trim();
  if (value.includes('@')) return { email: value.toLowerCase() };
  const digits = value.replace(/\D/g, '');
  if (!digits || digits.length > 9) return null;
  const memberNumber = Number(digits);
  return memberNumber > 0 ? { memberNumber } : null;
}
