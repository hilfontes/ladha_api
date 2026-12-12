import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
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
import { passwordPolicyErrors } from '@/shared/domain/password-policy';
import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { ScryptPasswordHasher } from '@/shared/infrastructure/security/scrypt-password-hasher';
import type { AuthenticatedAdmin } from '@/shared/presentation/decorators/auth.decorators';
import {
  AdminAccountBlockedError,
  AdminAccountDisabledError,
  AdminInvalidCredentialsError,
  AdminLinkInvalidError,
  ChallengeExpiredError,
  InvalidTwoFactorCodeError,
  TwoFactorLockedError,
  WrongCurrentPasswordError,
} from '../domain/admin-auth.errors';
import {
  AdminAuthRepository,
  type AuthAdminRecord,
} from '../infrastructure/admin-auth.prisma-repository';
import {
  ADMIN_SESSION_TTL_SECONDS,
  AdminTokens,
  CHALLENGE_TTL_SECONDS,
} from '../infrastructure/admin-tokens';
import { TotpService } from '../infrastructure/totp';

const ENTITY = 'ADMIN_USER';
/** UC-A04 1.1 — à 5.ª falha seguida a conta fica bloqueada. */
const MAX_FAILED_LOGINS = 5;
/** UC-A04 1.2 — o contador recomeça após 30 minutos sem tentativas. */
const FAILURE_WINDOW_MS = 30 * 60_000;
/** UC-A01 3.1–3.2 — 5 códigos errados bloqueiam o 2FA durante 30 minutos. */
const MAX_TOTP_FAILURES = 5;
const TOTP_LOCK_MS = 30 * 60_000;

export interface AdminSessionResult {
  accessToken: string;
  expiresAt: string;
  /** UC-A03 2.1.2 — havia uma sessão aberta noutro dispositivo e foi terminada. */
  previousSessionEnded: boolean;
  idleTimeoutMinutes: number;
  admin: { id: string; fullName: string; email: string; role: string };
  /** Isenção temporária do 2FA usada neste login (fim da isenção), ou null. */
  twoFactorExemptUntil: string | null;
}

export type AdminLoginResult =
  | { step: 'SESSION'; session: AdminSessionResult }
  | { step: 'TOTP'; challengeToken: string }
  | {
      step: 'TOTP_SETUP';
      challengeToken: string;
      otpauthUrl: string;
      qrDataUrl: string;
      /** Para introdução manual na aplicação. */
      secret: string;
    };

export type AdminAttempt =
  | { kind: 'match'; result: AdminLoginResult }
  | { kind: 'nomatch'; candidate: AuthAdminRecord | null };

/** Fim da isenção do 2FA se ainda estiver em vigor; senão null (caducou ou não existe). */
export function activeTwoFactorExemption(
  admin: Pick<AuthAdminRecord, 'twoFactorExemptUntil'>,
  now: Date,
): Date | null {
  const until = admin.twoFactorExemptUntil;
  return until && until > now ? until : null;
}

/** Isenção do 2FA em vigor (para mostrar), ou null. */
export function twoFactorExemptionView(
  admin: Pick<
    AuthAdminRecord,
    'twoFactorExemptUntil' | 'twoFactorExemptReason' | 'twoFactorExemptByName'
  >,
  now: Date,
): { until: string; reason: string | null; grantedBy: string | null } | null {
  const until = activeTwoFactorExemption(admin, now);
  return until
    ? {
        until: until.toISOString(),
        reason: admin.twoFactorExemptReason,
        grantedBy: admin.twoFactorExemptByName,
      }
    : null;
}

@Injectable()
export class AdminAuthUseCases {
  private readonly logger = new Logger(AdminAuthUseCases.name);

  constructor(
    private readonly admins: AdminAuthRepository,
    private readonly hasher: ScryptPasswordHasher,
    private readonly tokens: AdminTokens,
    private readonly totp: TotpService,
    @Inject(SETTINGS_STORE) private readonly settings: ISettingsStore,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  // ─── Login (UC-A01 passos 1–4, UC-A04) ──────────────────────────────────

  /** Login só de administrador (POST /auth/admin/login). */
  async login(
    email: string,
    password: string,
    meta: RequestMeta,
  ): Promise<AdminLoginResult> {
    const attempt = await this.attempt(email, password, meta);
    if (attempt.kind === 'match') return attempt.result;
    if (!attempt.candidate) {
      await this.hasher.burnTime(password);
      await this.record('ADMIN_LOGIN_FAILED', null, meta, 'FAILED', {
        email: email.trim().toLowerCase(),
        reason: 'UNKNOWN_EMAIL',
      });
    }
    await this.recordFailure(attempt.candidate, meta);
    throw new AdminInvalidCredentialsError();
  }

  /**
   * Verifica email + password SEM registar falhas (o login unificado decide
   * depois se a tentativa era para esta conta ou para a de associado).
   * Com a password certa, aplica o estado da conta e devolve o passo seguinte.
   */
  async attempt(
    email: string,
    password: string,
    meta: RequestMeta,
  ): Promise<AdminAttempt> {
    const admin = await this.admins.findByEmail(email.trim());
    if (!admin || !admin.passwordHash || !admin.activatedAt) {
      return { kind: 'nomatch', candidate: null };
    }
    if (!(await this.hasher.verify(password, admin.passwordHash))) {
      return { kind: 'nomatch', candidate: admin };
    }
    if (admin.status === 'BLOCKED') {
      await this.record('ADMIN_LOGIN_FAILED', admin.id, meta, 'FAILED', {
        reason: 'BLOCKED',
      });
      throw new AdminAccountBlockedError();
    }
    if (admin.status === 'DISABLED') {
      await this.record('ADMIN_LOGIN_FAILED', admin.id, meta, 'FAILED', {
        reason: 'DISABLED',
      });
      throw new AdminAccountDisabledError();
    }
    return { kind: 'match', result: await this.afterPassword(admin, meta) };
  }

  /** UC-A04 — password errada numa conta de administrador existente. */
  async recordFailure(
    candidate: AuthAdminRecord | null,
    meta: RequestMeta,
  ): Promise<void> {
    if (!candidate) return;
    if (candidate.status === 'BLOCKED') {
      // Já bloqueada: regista a tentativa mas não volta a contar.
      await this.record('ADMIN_LOGIN_FAILED', candidate.id, meta, 'FAILED', {
        reason: 'BLOCKED',
      });
      return;
    }
    await this.registerPasswordFailure(candidate, this.clock.now(), meta);
  }

  /** Password certa: 2FA (com onboarding) ou sessão. */
  private async afterPassword(
    admin: AuthAdminRecord,
    meta: RequestMeta,
  ): Promise<AdminLoginResult> {
    const now = this.clock.now();
    await this.admins.update(admin.id, {
      failedLoginAttempts: 0,
      lastFailedLoginAt: null,
    });

    // Isenção temporária do 2FA (concedida por um Super Admin): entra sem código.
    const exemptUntil = activeTwoFactorExemption(admin, now);
    if (exemptUntil) {
      return {
        step: 'SESSION',
        session: await this.openSession(admin, false, meta, exemptUntil),
      };
    }

    const enrolled = admin.twoFactorEnabled && Boolean(admin.totpSecret);
    const required = enrolled || this.settings.system().twoFactorAdmins;
    if (!required) {
      return {
        step: 'SESSION',
        session: await this.openSession(admin, false, meta),
      };
    }
    if (enrolled) {
      const challengeToken = this.tokens.sign(
        { kind: 'challenge', sub: admin.id, purpose: 'totp' },
        now,
        CHALLENGE_TTL_SECONDS,
      );
      return { step: 'TOTP', challengeToken };
    }

    // UC-A01 1.3 — primeiro login com 2FA obrigatório: onboarding do autenticador.
    const secret = this.totp.generateSecret();
    const challengeToken = this.tokens.sign(
      {
        kind: 'challenge',
        sub: admin.id,
        purpose: 'totp-setup',
        secret: this.totp.encrypt(secret),
      },
      now,
      CHALLENGE_TTL_SECONDS,
    );
    const { otpauthUrl, qrDataUrl } = await this.totp.enrolment(
      secret,
      admin.email,
    );
    return {
      step: 'TOTP_SETUP',
      challengeToken,
      otpauthUrl,
      qrDataUrl,
      secret,
    };
  }

  /** UC-A01 passos 4–8: valida o código OTP (e conclui o onboarding). */
  async verifySecondFactor(
    challengeToken: string,
    code: string,
    meta: RequestMeta,
  ): Promise<AdminSessionResult> {
    const now = this.clock.now();
    const claims = this.tokens.verifyChallenge(challengeToken, now);
    if (!claims) throw new ChallengeExpiredError();
    const admin = await this.admins.findById(claims.sub);
    if (!admin || admin.status !== 'ACTIVE') throw new ChallengeExpiredError();

    if (admin.twoFactorLockedUntil && admin.twoFactorLockedUntil > now) {
      throw new TwoFactorLockedError(admin.twoFactorLockedUntil);
    }

    const secret =
      claims.purpose === 'totp-setup'
        ? claims.secret && this.totp.decrypt(claims.secret)
        : admin.totpSecret && this.totp.decrypt(admin.totpSecret);
    if (!secret) throw new ChallengeExpiredError();

    if (!this.totp.verify(secret, code, now)) {
      const attempts = admin.twoFactorFailedAttempts + 1;
      const lock = attempts >= MAX_TOTP_FAILURES;
      const lockedUntil = new Date(now.getTime() + TOTP_LOCK_MS);
      await this.admins.update(admin.id, {
        twoFactorFailedAttempts: lock ? 0 : attempts,
        twoFactorLockedUntil: lock ? lockedUntil : admin.twoFactorLockedUntil,
      });
      await this.record('ADMIN_2FA_FAILED', admin.id, meta, 'FAILED', {
        method: 'TOTP',
        attempts,
        locked: lock,
      });
      if (lock) throw new TwoFactorLockedError(lockedUntil);
      throw new InvalidTwoFactorCodeError(MAX_TOTP_FAILURES - attempts);
    }

    if (claims.purpose === 'totp-setup') {
      await this.admins.update(admin.id, {
        totpSecret: this.totp.encrypt(secret),
        twoFactorEnabled: true,
      });
      await this.record('ADMIN_2FA_ENROLLED', admin.id, meta, 'SUCCESS', {
        method: 'TOTP',
      });
    }
    await this.admins.update(admin.id, {
      twoFactorFailedAttempts: 0,
      twoFactorLockedUntil: null,
    });
    await this.record('ADMIN_2FA_SUCCESS', admin.id, meta, 'SUCCESS', {
      method: 'TOTP',
    });
    return this.openSession(admin, true, meta);
  }

  // ─── Sessão (UC-A03) ────────────────────────────────────────────────────

  async logout(admin: AuthenticatedAdmin, meta: RequestMeta): Promise<void> {
    await this.admins.endSession(admin.sessionId, 'MANUAL', this.clock.now());
    await this.record('ADMIN_LOGOUT', admin.id, meta, 'SUCCESS', {
      sessionId: admin.sessionId,
      reason: 'MANUAL',
    });
  }

  async me(admin: AuthenticatedAdmin) {
    const record = await this.admins.findById(admin.id);
    return {
      id: admin.id,
      fullName: admin.fullName,
      email: admin.email,
      role: admin.role,
      sessionId: admin.sessionId,
      twoFactorEnabled: Boolean(record?.twoFactorEnabled && record.totpSecret),
      passwordChangedAt: record?.passwordChangedAt?.toISOString() ?? null,
      idleTimeoutMinutes: this.settings.system().sessionTimeoutMinutes,
      twoFactorExempt: record
        ? twoFactorExemptionView(record, this.clock.now())
        : null,
    };
  }

  /** UC-A03 3.1 — "As minhas sessões". */
  async mySessions(admin: AuthenticatedAdmin) {
    const sessions = await this.admins.listSessions(admin.id, 50);
    return sessions.map((s) => ({
      id: s.id,
      current: s.id === admin.sessionId,
      startedAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
      endedAt: s.endedAt?.toISOString() ?? null,
      endReason: s.endReason,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      twoFactor: s.twoFactor,
    }));
  }

  /** UC-A03 4.1.1 — sessões activas de todos os administradores (Super Admin). */
  async activeSessions() {
    const sessions = await this.admins.activeSessions();
    return sessions.map((s) => ({
      id: s.id,
      adminUserId: s.adminUserId,
      fullName: s.adminUser.fullName,
      email: s.adminUser.email,
      role: s.adminUser.role,
      startedAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
    }));
  }

  /** UC-A03 4.1.2 — forçar o fim de uma sessão específica. */
  async endSession(sessionId: string, meta: RequestMeta): Promise<void> {
    const session = await this.admins.findSession(sessionId);
    if (!session || session.endedAt) return;
    await this.admins.endSession(sessionId, 'FORCED', this.clock.now());
    await this.record(
      'ADMIN_SESSION_FORCED_LOGOUT',
      session.adminUserId,
      meta,
      'SUCCESS',
      {
        sessionId,
        criticality: 'HIGH',
      },
    );
  }

  // ─── Activação e password (UC-19 convite, UC-A02) ───────────────────────

  async activationInfo(token: string) {
    const admin = await this.validLink(token);
    return {
      fullName: admin.fullName,
      email: admin.email,
      role: admin.role,
      isPasswordReset: admin.activatedAt !== null,
      expiresAt: admin.invitationExpiresAt!.toISOString(),
      twoFactorRequired: this.settings.system().twoFactorAdmins,
    };
  }

  async activate(
    token: string,
    password: string,
    meta: RequestMeta,
  ): Promise<{ email: string }> {
    const now = this.clock.now();
    const admin = await this.validLink(token);
    this.assertPolicy(password);
    const isReset = admin.activatedAt !== null;
    await this.admins.update(admin.id, {
      passwordHash: await this.hasher.hash(password),
      passwordChangedAt: now,
      activatedAt: admin.activatedAt ?? now,
      invitationTokenHash: null,
      invitationExpiresAt: null,
      failedLoginAttempts: 0,
      lastFailedLoginAt: null,
      sessionsRevokedAt: now,
    });
    await this.admins.endActiveSessions(admin.id, 'FORCED', now);
    await this.record(
      isReset ? 'ADMIN_PASSWORD_RESET' : 'ADMIN_ACTIVATED',
      admin.id,
      { ...meta, actorName: admin.fullName },
      'SUCCESS',
      {
        criticality: isReset ? 'HIGH' : undefined,
      },
    );
    return { email: admin.email };
  }

  /** Alteração de password com a sessão aberta (termina as outras sessões). */
  async changePassword(
    admin: AuthenticatedAdmin,
    current: string,
    next: string,
    meta: RequestMeta,
  ): Promise<void> {
    const now = this.clock.now();
    const record = await this.admins.findById(admin.id);
    if (
      !record?.passwordHash ||
      !(await this.hasher.verify(current, record.passwordHash))
    ) {
      await this.record(
        'ADMIN_PASSWORD_CHANGE_FAILED',
        admin.id,
        meta,
        'FAILED',
      );
      throw new WrongCurrentPasswordError();
    }
    this.assertPolicy(next, 'newPassword');
    await this.admins.update(admin.id, {
      passwordHash: await this.hasher.hash(next),
      passwordChangedAt: now,
    });
    const ended = await this.admins.endActiveSessions(
      admin.id,
      'FORCED',
      now,
      admin.sessionId,
    );
    await this.record('ADMIN_PASSWORD_CHANGED', admin.id, meta, 'SUCCESS', {
      otherSessionsEnded: ended,
    });
  }

  // ─── Auxiliares ─────────────────────────────────────────────────────────

  private async openSession(
    admin: AuthAdminRecord,
    twoFactor: boolean,
    meta: RequestMeta,
    exemptUntil: Date | null = null,
  ): Promise<AdminSessionResult> {
    const now = this.clock.now();
    // UC-A03 2.1 — sessão única: termina a anterior.
    const previous = await this.admins.endActiveSessions(
      admin.id,
      'SUPERSEDED',
      now,
    );
    const expiresAt = new Date(
      now.getTime() + ADMIN_SESSION_TTL_SECONDS * 1000,
    );
    const session = await this.admins.createSession({
      adminUserId: admin.id,
      lastSeenAt: now,
      expiresAt,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent?.slice(0, 400) ?? null,
      twoFactor,
    });
    await this.admins.update(admin.id, { lastLoginAt: now });
    await this.record(
      'ADMIN_LOGIN',
      admin.id,
      { ...meta, actorId: admin.id, actorName: admin.fullName },
      'SUCCESS',
      {
        sessionId: session.id,
        twoFactor: twoFactor ? 'TOTP' : exemptUntil ? 'EXEMPT' : null,
        previousSessionEnded: previous > 0,
        ...(exemptUntil && {
          twoFactorExemptUntil: exemptUntil.toISOString(),
          twoFactorExemptReason: admin.twoFactorExemptReason,
          twoFactorExemptBy: admin.twoFactorExemptByName,
        }),
      },
    );
    const accessToken = this.tokens.sign(
      { kind: 'session', sub: admin.id, role: admin.role, sid: session.id },
      now,
      ADMIN_SESSION_TTL_SECONDS,
    );
    return {
      accessToken,
      expiresAt: expiresAt.toISOString(),
      previousSessionEnded: previous > 0,
      idleTimeoutMinutes: this.settings.system().sessionTimeoutMinutes,
      admin: {
        id: admin.id,
        fullName: admin.fullName,
        email: admin.email,
        role: admin.role,
      },
      twoFactorExemptUntil: exemptUntil?.toISOString() ?? null,
    };
  }

  private async registerPasswordFailure(
    admin: AuthAdminRecord,
    now: Date,
    meta: RequestMeta,
  ): Promise<void> {
    const stale =
      !admin.lastFailedLoginAt ||
      now.getTime() - admin.lastFailedLoginAt.getTime() > FAILURE_WINDOW_MS;
    const attempts = (stale ? 0 : admin.failedLoginAttempts) + 1;
    const block = attempts >= MAX_FAILED_LOGINS;
    await this.admins.update(admin.id, {
      failedLoginAttempts: block ? 0 : attempts,
      lastFailedLoginAt: now,
      ...(block ? { status: 'BLOCKED', sessionsRevokedAt: now } : {}),
    });
    await this.record('ADMIN_LOGIN_FAILED', admin.id, meta, 'FAILED', {
      reason: 'WRONG_PASSWORD',
      attempts,
    });
    if (block) {
      await this.admins.endActiveSessions(admin.id, 'FORCED', now);
      await this.record('ADMIN_ACCOUNT_LOCKED', admin.id, meta, 'SUCCESS', {
        criticality: 'HIGH',
        attempts,
      });
      await this.notifier
        .notify({
          type: 'ADMIN_ACCOUNT_LOCKED',
          adminUserId: admin.id,
          email: admin.email,
        })
        .catch((error: unknown) =>
          this.logger.warn(`Notification failed: ${String(error)}`),
        );
    }
  }

  private async validLink(token: string): Promise<AuthAdminRecord> {
    const admin = token
      ? await this.admins.findByInvitationHash(sha256(token))
      : null;
    if (
      !admin ||
      admin.status === 'DISABLED' ||
      !admin.invitationExpiresAt ||
      admin.invitationExpiresAt <= this.clock.now()
    ) {
      throw new AdminLinkInvalidError();
    }
    return admin;
  }

  private assertPolicy(password: string, field = 'password'): void {
    const errors = passwordPolicyErrors(password);
    if (errors.length > 0) throw new DomainValidationError({ [field]: errors });
  }

  private record(
    action: string,
    adminId: string | null,
    meta: RequestMeta,
    result: 'SUCCESS' | 'FAILED',
    details?: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.record({
      action,
      entityType: ENTITY,
      entityId: adminId,
      meta,
      result,
      details,
    });
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
