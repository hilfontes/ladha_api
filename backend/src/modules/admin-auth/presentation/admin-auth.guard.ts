import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import {
  type ISettingsStore,
  SETTINGS_STORE,
} from '@/shared/application/ports/settings-store.port';
import {
  AUTH_ADMIN_KEY,
  type AuthenticatedAdmin,
  IS_PUBLIC_KEY,
  ROLES_KEY,
} from '@/shared/presentation/decorators/auth.decorators';
import { requestMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import { AdminAuthRepository } from '../infrastructure/admin-auth.prisma-repository';
import { AdminTokens } from '../infrastructure/admin-tokens';

/** Só se grava `lastSeenAt` de 30 em 30 segundos (evita uma escrita por pedido). */
const TOUCH_INTERVAL_MS = 30_000;

/**
 * Autenticação dos administradores (UC-A01) em todas as rotas que não sejam
 * @Public(): `Authorization: Bearer` com sessão activa no servidor (UC-A03),
 * timeout de inactividade e perfil exigido por @Roles (UC-19).
 * Fora de produção, um pedido sem token passa como "Administrador (sem sessão)"
 * (desenvolvimento local e testes e2e).
 */
@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AdminTokens,
    private readonly admins: AdminAuthRepository,
    @Inject(SETTINGS_STORE) private readonly settings: ISettingsStore,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets))
      return true;

    const request = context
      .switchToHttp()
      .getRequest<Request & Record<string, unknown>>();
    const bearer = /^Bearer\s+(.+)$/i.exec(
      request.get('authorization') ?? '',
    )?.[1];
    if (!bearer) {
      if (process.env.NODE_ENV !== 'production') return true;
      throw new UnauthorizedException('Sessão em falta. Entre novamente.');
    }

    const now = this.clock.now();
    const claims = this.tokens.verifySession(bearer, now);
    if (!claims)
      throw new UnauthorizedException('A sessão expirou. Entre novamente.');

    const session = await this.admins.findSession(claims.sid);
    if (!session || session.adminUserId !== claims.sub || session.endedAt) {
      throw new UnauthorizedException(
        session?.endReason === 'SUPERSEDED'
          ? 'A sua sessão terminou porque iniciou sessão noutro dispositivo.'
          : 'A sessão terminou. Entre novamente.',
      );
    }

    const admin = session.adminUser;
    const revoked =
      admin.sessionsRevokedAt !== null &&
      admin.sessionsRevokedAt > session.createdAt;
    if (admin.status !== 'ACTIVE' || revoked) {
      await this.admins.endSession(session.id, 'FORCED', now);
      throw new UnauthorizedException('A sessão terminou. Entre novamente.');
    }

    // UC-A03 1.1–1.3 — timeout por inactividade (configurável no UC-19).
    const idleMs = this.settings.system().sessionTimeoutMinutes * 60_000;
    if (now.getTime() - session.lastSeenAt.getTime() > idleMs) {
      await this.admins.endSession(session.id, 'TIMEOUT', now);
      await this.audit.record({
        action: 'ADMIN_LOGOUT',
        entityType: 'ADMIN_USER',
        entityId: admin.id,
        meta: {
          ...requestMeta(request),
          actorId: admin.id,
          actorName: admin.fullName,
        },
        details: { sessionId: session.id, reason: 'TIMEOUT' },
      });
      throw new UnauthorizedException(
        'A sessão terminou por inactividade. Entre novamente.',
      );
    }
    if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.admins.touchSession(session.id, now);
    }

    const role = admin.role;
    const roles = this.reflector.getAllAndOverride<
      AuthenticatedAdmin['role'][]
    >(ROLES_KEY, targets);
    if (roles?.length && !roles.includes(role)) {
      throw new ForbiddenException('Não tem permissão para esta operação.');
    }

    request[AUTH_ADMIN_KEY] = {
      id: admin.id,
      fullName: admin.fullName,
      email: admin.email,
      role,
      sessionId: session.id,
    } satisfies AuthenticatedAdmin;
    return true;
  }
}
