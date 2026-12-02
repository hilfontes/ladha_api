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
import { EntityNotFoundError } from '@/shared/domain/errors/domain.error';
import { AdminRole, AdminStatus, AdminUser } from '../domain/admin-user.entity';
import { AdminUserRepository } from '../infrastructure/admin-user.prisma-repository';
import { AdminUserDto, ChangeRoleDto } from './dtos/admin-user.dto';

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
}

export type AdminAction =
  'deactivate' | 'reactivate' | 'unlock' | 'force-logout' | 'resend-invite';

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
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.appUrl = config
      .get('PUBLIC_APP_URL', { infer: true })
      .replace(/\/+$/, '');
  }

  async list(): Promise<{ users: AdminUserView[]; activeSuperAdmins: number }> {
    const records = await this.users.findAll();
    return {
      users: records.map(({ user, member }) => this.view(user, member)),
      activeSuperAdmins: records.filter((r) => r.user.isActiveSuperAdmin())
        .length,
    };
  }

  /** Passos 3–4: cria a conta e envia o convite de activação. */
  async create(dto: AdminUserDto, meta: RequestMeta): Promise<AdminUserView> {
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
    await this.sendInvitation(user, token);
    return this.get(user.id);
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

  /** Passo 5: desactivar/reactivar, desbloquear, forçar logout, reenviar convite. */
  async act(
    id: string,
    action: AdminAction,
    meta: RequestMeta,
  ): Promise<AdminUserView> {
    const user = await this.load(id);
    const now = this.clock.now();
    let token: string | null = null;
    switch (action) {
      case 'deactivate':
        user.deactivate(meta.actorId, now);
        break;
      case 'reactivate':
        user.reactivate();
        break;
      case 'unlock':
        user.unlock();
        break;
      case 'force-logout':
        user.forceLogout(now);
        break;
      case 'resend-invite': {
        const next = this.newInvitation(now);
        user.reinvite(next.invitation, now);
        token = next.token;
        break;
      }
    }
    await this.users.save(user);
    const actions: Record<AdminAction, string> = {
      deactivate: 'ADMIN_USER_DEACTIVATED',
      reactivate: 'ADMIN_USER_REACTIVATED',
      unlock: 'ADMIN_USER_UNLOCKED',
      'force-logout': 'ADMIN_USER_SESSIONS_REVOKED',
      'resend-invite': 'ADMIN_USER_INVITE_RESENT',
    };
    await this.audit.record({
      action: actions[action],
      entityType: ENTITY,
      entityId: id,
      meta,
      details: {
        email: user.email,
        criticality: action === 'resend-invite' ? undefined : 'HIGH',
      },
    });
    if (token) await this.sendInvitation(user, token);
    return this.get(id);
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
    return this.view(record.user, record.member);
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

  private async sendInvitation(user: AdminUser, token: string): Promise<void> {
    await this.notifier
      .notify({
        type: 'ADMIN_INVITED',
        adminUserId: user.id,
        email: user.email,
        activationUrl: `${this.appUrl}/activar-conta?token=${token}`,
        expiresAt: user.snapshot.invitation!.expiresAt.toISOString(),
      })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );
  }

  private view(
    user: AdminUser,
    member: { memberNumber: number; fullName: string } | null,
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
    };
  }
}
