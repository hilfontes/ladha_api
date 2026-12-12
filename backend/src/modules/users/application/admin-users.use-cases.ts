import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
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
import { twoFactorExemptionView } from '@/modules/admin-auth/application/admin-auth.use-cases';
import {
  AdminAuthRepository,
  type AuthAdminRecord,
} from '@/modules/admin-auth/infrastructure/admin-auth.prisma-repository';
import { TotpService } from '@/modules/admin-auth/infrastructure/totp';
import { ScryptPasswordHasher } from '@/shared/infrastructure/security/scrypt-password-hasher';
import {
  DomainValidationError,
  EntityNotFoundError,
} from '@/shared/domain/errors/domain.error';
import { AdminRole, AdminStatus, AdminUser } from '../domain/admin-user.entity';
import { AdminUserRepository } from '../infrastructure/admin-user.prisma-repository';
import {
  AdminUserDto,
  ChangeRoleDto,
  TwoFactorExemptionDto,
} from './dtos/admin-user.dto';

const ENTITY = 'ADMIN_USER';
const HOUR_MS = 60 * 60 * 1000;

export interface AdminUserView {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: AdminRole;
  status: AdminStatus;
  /** Activo | Bloqueado | Desactivado | Convite pendente | Convite expirado */
  pendingActivation: boolean;
  invitationExpiresAt: string | null;
  invitedAt: string;
  activatedAt: string | null;
  lastLoginAt: string | null;
  twoFactorEnabled: boolean;
  member: { id: string; memberNumber: number; fullName: string } | null;
  sessionsRevokedAt: string | null;
  /** Isenção temporária do 2FA em vigor, ou null. */
  twoFactorExempt: {
    until: string;
    reason: string | null;
    grantedBy: string | null;
  } | null;
}

export type AdminAction =
  | 'deactivate'
  | 'reactivate'
  | 'unlock'
  | 'force-logout'
  | 'resend-invite'
  | 'reset-password'
  | 'reset-2fa';

/** Sem servidor de email (UC-18), a ligação é mostrada ao Super Admin. */
export type AdminUserWithLink = AdminUserView & {
  activationUrl?: string;
  activationExpiresAt?: string;
};

/** UC-A02 4.2 — ligação de nova password válida 15 minutos. */
const PASSWORD_RESET_MINUTES = 15;
/** UC-A04 2.2 — motivo obrigatório para desbloquear. */
const MIN_UNLOCK_REASON = 5;
/** Isenção temporária do 2FA: duração escolhida pelo Super Admin (por omissão 7 dias). */
export const MAX_TWO_FACTOR_EXEMPTION_DAYS = 90;
const MIN_EXEMPTION_REASON = 5;
const DAY_MS = 24 * HOUR_MS;

/** UC-19 — gestão das contas da administração (ECR-32). */
@Injectable()
export class AdminUsersUseCases {
  private readonly logger = new Logger(AdminUsersUseCases.name);
  private readonly appUrl: string;

  constructor(
    private readonly users: AdminUserRepository,
    @Inject(SETTINGS_STORE) private readonly settings: ISettingsStore,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly auth: AdminAuthRepository,
    private readonly hasher: ScryptPasswordHasher,
    private readonly totp: TotpService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.appUrl = config
      .get('PUBLIC_APP_URL', { infer: true })
      .replace(/\/+$/, '');
  }

  async list(): Promise<{ users: AdminUserView[]; activeSuperAdmins: number }> {
    const [records, exemptions] = await Promise.all([
      this.users.findAll(),
      this.exemptions(),
    ]);
    return {
      users: records.map(({ user, member }) =>
        this.view(user, member, exemptions.get(user.id) ?? null),
      ),
      activeSuperAdmins: records.filter((r) => r.user.isActiveSuperAdmin())
        .length,
    };
  }

  /** Passos 3–4: cria a conta e envia o convite de activação. */
  async create(
    dto: AdminUserDto,
    meta: RequestMeta,
  ): Promise<AdminUserWithLink> {
    const now = this.clock.now();
    const { token, invitation } = this.newInvitation(now);
    const user = AdminUser.invite(
      randomUUID(),
      { ...dto, phone: dto.phone ?? null, memberId: dto.memberId ?? null },
      invitation,
      now,
    );
    await this.users.create(user);
    await this.audit.record({
      action: 'ADMIN_USER_CREATED',
      entityType: ENTITY,
      entityId: user.id,
      meta,
      details: {
        email: user.email,
        role: user.role,
        memberId: dto.memberId ?? null,
      },
    });
    const activationUrl = await this.sendInvitation(user, token);
    return {
      ...(await this.get(user.id)),
      activationUrl,
      activationExpiresAt: invitation.expiresAt.toISOString(),
    };
  }

  async update(
    id: string,
    dto: AdminUserDto,
    meta: RequestMeta,
  ): Promise<AdminUserView> {
    const user = await this.load(id);
    const before = { ...user.snapshot };
    const changes = user.update({
      fullName: dto.fullName,
      email: dto.email,
      phone: dto.phone,
      memberId: dto.memberId,
    });
    if (dto.role !== user.role) {
      user.changeRole(dto.role, meta.actorId);
      changes.push('role');
    }
    if (changes.length === 0) return this.get(id);
    await this.users.save(user);
    await this.audit.record({
      action: changes.includes('role')
        ? 'ADMIN_USER_ROLE_CHANGED'
        : 'ADMIN_USER_UPDATED',
      entityType: ENTITY,
      entityId: id,
      meta,
      details: {
        changes: changes.map((field) => ({
          field,
          before: (before as unknown as Record<string, unknown>)[field] ?? null,
          after:
            (user.snapshot as unknown as Record<string, unknown>)[field] ??
            null,
        })),
      },
    });
    return this.get(id);
  }

  async changeRole(id: string, dto: ChangeRoleDto, meta: RequestMeta) {
    const user = await this.load(id);
    const before = user.role;
    user.changeRole(dto.role, meta.actorId);
    if (before === user.role) return this.get(id);
    await this.users.save(user);
    await this.audit.record({
      action: 'ADMIN_USER_ROLE_CHANGED',
      entityType: ENTITY,
      entityId: id,
      meta,
      details: { before, after: user.role },
    });
    return this.get(id);
  }

  /**
   * Isenção temporária do 2FA (só o Super Admin): durante `days` dias o
   * administrador entra só com a password. Para se isentar a si próprio, o
   * Super Admin confirma com a password e com um código actual do autenticador.
   */
  async grantTwoFactorExemption(
    id: string,
    dto: TwoFactorExemptionDto,
    meta: RequestMeta,
  ): Promise<AdminUserView> {
    const user = await this.load(id);
    const reason = dto.reason?.trim() ?? '';
    const errors: Record<string, string[]> = {};
    if (
      !Number.isInteger(dto.days) ||
      dto.days < 1 ||
      dto.days > MAX_TWO_FACTOR_EXEMPTION_DAYS
    ) {
      errors.days = [
        `Indique entre 1 e ${MAX_TWO_FACTOR_EXEMPTION_DAYS} dias.`,
      ];
    }
    if (reason.length < MIN_EXEMPTION_REASON) {
      errors.reason = [
        `Indique o motivo (pelo menos ${MIN_EXEMPTION_REASON} caracteres).`,
      ];
    }
    if (Object.keys(errors).length) throw new DomainValidationError(errors);
    if (user.status !== AdminStatus.ACTIVE || user.isPendingActivation()) {
      throw new DomainValidationError({
        days: [
          'Só se isentam contas activas (convite aceite e não bloqueadas).',
        ],
      });
    }

    const self = id === meta.actorId;
    const record = await this.auth.findById(id);
    if (!record) throw new EntityNotFoundError('AdminUser', id);
    if (self) await this.confirmIdentity(record, dto);

    const now = this.clock.now();
    const until = new Date(now.getTime() + dto.days * DAY_MS);
    await this.auth.update(id, {
      twoFactorExemptUntil: until,
      twoFactorExemptReason: reason,
      twoFactorExemptByName: meta.actorName,
    });
    await this.audit.record({
      action: 'ADMIN_2FA_EXEMPTION_GRANTED',
      entityType: ENTITY,
      entityId: id,
      meta,
      details: {
        until: until.toISOString(),
        days: dto.days,
        reason,
        self,
        criticality: 'HIGH',
      },
    });
    return this.get(id);
  }

  /** Termina já a isenção do 2FA (o próximo login volta a pedir o código). */
  async revokeTwoFactorExemption(
    id: string,
    meta: RequestMeta,
  ): Promise<AdminUserView> {
    const record = await this.auth.findById(id);
    if (!record) throw new EntityNotFoundError('AdminUser', id);
    if (record.twoFactorExemptUntil) {
      await this.auth.update(id, {
        twoFactorExemptUntil: null,
        twoFactorExemptReason: null,
        twoFactorExemptByName: null,
      });
      await this.audit.record({
        action: 'ADMIN_2FA_EXEMPTION_REVOKED',
        entityType: ENTITY,
        entityId: id,
        meta,
        details: { until: record.twoFactorExemptUntil.toISOString() },
      });
    }
    return this.get(id);
  }

  /** O Super Admin que se isenta a si próprio prova a password e o autenticador. */
  private async confirmIdentity(
    record: AuthAdminRecord,
    dto: TwoFactorExemptionDto,
  ): Promise<void> {
    const passwordOk =
      Boolean(dto.password) &&
      Boolean(record.passwordHash) &&
      (await this.hasher.verify(dto.password!, record.passwordHash!));
    if (!passwordOk) {
      throw new DomainValidationError({
        password: ['Password incorrecta.'],
      });
    }
    const secret =
      record.twoFactorEnabled && record.totpSecret
        ? this.totp.decrypt(record.totpSecret)
        : null;
    if (
      secret &&
      !this.totp.verify(
        secret,
        (dto.code ?? '').replace(/\s/g, ''),
        this.clock.now(),
      )
    ) {
      throw new DomainValidationError({
        code: ['Código do autenticador inválido ou expirado.'],
      });
    }
  }

  /** Passo 5: desactivar/reactivar, desbloquear, forçar logout, reenviar convite. */
  async act(
    id: string,
    action: AdminAction,
    meta: RequestMeta,
    reason?: string,
  ): Promise<AdminUserWithLink> {
    const user = await this.load(id);
    const now = this.clock.now();
    let token: string | null = null;
    let linkExpiresAt: Date | null = null;
    switch (action) {
      case 'deactivate':
        user.deactivate(meta.actorId, now);
        break;
      case 'reactivate':
        user.reactivate();
        break;
      case 'unlock':
        if ((reason?.trim().length ?? 0) < MIN_UNLOCK_REASON) {
          throw new DomainValidationError({
            reason: [
              `Indique o motivo do desbloqueio (pelo menos ${MIN_UNLOCK_REASON} caracteres).`,
            ],
          });
        }
        user.unlock(meta.actorId);
        break;
      case 'force-logout':
        user.forceLogout(now);
        break;
      case 'resend-invite': {
        const next = this.newInvitation(now);
        user.reinvite(next.invitation, now);
        token = next.token;
        linkExpiresAt = next.invitation.expiresAt;
        break;
      }
      case 'reset-password': {
        token = randomBytes(32).toString('base64url');
        linkExpiresAt = new Date(
          now.getTime() + PASSWORD_RESET_MINUTES * 60_000,
        );
        user.issuePasswordReset({
          tokenHash: createHash('sha256').update(token).digest('hex'),
          expiresAt: linkExpiresAt,
        });
        break;
      }
      case 'reset-2fa':
        user.resetTwoFactor(meta.actorId);
        user.forceLogout(now);
        break;
    }
    await this.users.save(user);
    // Dados de autenticação (fora da entidade) e sessões registadas (UC-A03).
    if (action === 'unlock') {
      await this.auth.update(id, {
        failedLoginAttempts: 0,
        lastFailedLoginAt: null,
      });
    }
    if (action === 'reset-2fa') {
      await this.auth.update(id, {
        totpSecret: null,
        twoFactorFailedAttempts: 0,
        twoFactorLockedUntil: null,
      });
    }
    if (action === 'deactivate') {
      await this.auth.update(id, {
        twoFactorExemptUntil: null,
        twoFactorExemptReason: null,
        twoFactorExemptByName: null,
      });
    }
    if (
      action === 'deactivate' ||
      action === 'force-logout' ||
      action === 'reset-2fa'
    ) {
      await this.auth.endActiveSessions(id, 'FORCED', now);
    }
    const actions: Record<AdminAction, string> = {
      deactivate: 'ADMIN_USER_DEACTIVATED',
      reactivate: 'ADMIN_USER_REACTIVATED',
      unlock: 'ADMIN_USER_UNLOCKED',
      'force-logout': 'ADMIN_USER_SESSIONS_REVOKED',
      'resend-invite': 'ADMIN_USER_INVITE_RESENT',
      'reset-password': 'ADMIN_PASSWORD_RESET_REQUESTED',
      'reset-2fa': 'ADMIN_2FA_RESET',
    };
    await this.audit.record({
      action: actions[action],
      entityType: ENTITY,
      entityId: id,
      meta,
      details: {
        email: user.email,
        criticality: action === 'resend-invite' ? undefined : 'HIGH',
        reason: reason?.trim() || undefined,
      },
    });
    if (action === 'unlock') {
      await this.notifier
        .notify({
          type: 'ADMIN_ACCOUNT_UNLOCKED',
          adminUserId: id,
          email: user.email,
          unlockedBy: meta.actorName,
          reason: reason!.trim(),
        })
        .catch((error: unknown) =>
          this.logger.warn(`Notification failed: ${String(error)}`),
        );
    }
    const view = await this.get(id);
    if (!token) return view;
    const activationUrl = await this.sendInvitation(user, token);
    return {
      ...view,
      activationUrl,
      activationExpiresAt: linkExpiresAt!.toISOString(),
    };
  }

  async history(id: string) {
    await this.load(id);
    const entries = await this.audit.findByEntity(ENTITY, id, {
      page: 1,
      limit: 50,
    });
    return entries.items.map((e) => ({
      id: e.id,
      occurredAt: e.occurredAt.toISOString(),
      action: e.action,
      actorName: e.actorName,
      details: e.details,
    }));
  }

  private async get(id: string): Promise<AdminUserView> {
    const record = (await this.users.findAll()).find((r) => r.user.id === id);
    if (!record) throw new EntityNotFoundError('AdminUser', id);
    const exemptions = await this.exemptions();
    return this.view(record.user, record.member, exemptions.get(id) ?? null);
  }

  /** Isenções do 2FA em vigor, por administrador. */
  private async exemptions(): Promise<
    Map<string, NonNullable<AdminUserView['twoFactorExempt']>>
  > {
    const now = this.clock.now();
    const records = await this.auth.findActiveTwoFactorExemptions(now);
    const map = new Map<
      string,
      NonNullable<AdminUserView['twoFactorExempt']>
    >();
    for (const record of records) {
      const view = twoFactorExemptionView(record, now);
      if (view) map.set(record.id, view);
    }
    return map;
  }

  private async load(id: string): Promise<AdminUser> {
    const user = await this.users.findById(id);
    if (!user) throw new EntityNotFoundError('AdminUser', id);
    return user;
  }

  /** O token só existe no email; na BD fica o SHA-256 (como no UC-04). */
  private newInvitation(now: Date) {
    const token = randomBytes(32).toString('base64url');
    const hours = this.settings.system().inviteValidityHours;
    return {
      token,
      invitation: {
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(now.getTime() + hours * HOUR_MS),
      },
    };
  }

  private async sendInvitation(
    user: AdminUser,
    token: string,
  ): Promise<string> {
    const activationUrl = `${this.appUrl}/activar-conta?token=${token}`;
    await this.notifier
      .notify({
        type: 'ADMIN_INVITED',
        adminUserId: user.id,
        email: user.email,
        activationUrl,
        expiresAt: user.snapshot.invitation!.expiresAt.toISOString(),
      })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );
    return activationUrl;
  }

  private view(
    user: AdminUser,
    member: { memberNumber: number; fullName: string } | null,
    twoFactorExempt: AdminUserView['twoFactorExempt'] = null,
  ): AdminUserView {
    const p = user.snapshot;
    return {
      id: p.id,
      fullName: p.fullName,
      email: p.email,
      phone: p.phone,
      role: p.role,
      status: p.status,
      pendingActivation: user.isPendingActivation(),
      invitationExpiresAt: p.invitation?.expiresAt.toISOString() ?? null,
      invitedAt: p.invitedAt.toISOString(),
      activatedAt: p.activatedAt?.toISOString() ?? null,
      lastLoginAt: p.lastLoginAt?.toISOString() ?? null,
      twoFactorEnabled: p.twoFactorEnabled,
      member: p.memberId && member ? { id: p.memberId, ...member } : null,
      sessionsRevokedAt: p.sessionsRevokedAt?.toISOString() ?? null,
      twoFactorExempt,
    };
  }
}
