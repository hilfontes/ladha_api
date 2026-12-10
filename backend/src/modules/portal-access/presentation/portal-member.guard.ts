import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import {
  PORTAL_MEMBER_HEADER,
  PORTAL_MEMBER_REQUEST_KEY,
} from '@/shared/presentation/decorators/portal-member.decorator';
import { MemberSessionTokens } from '../infrastructure/member-session-tokens';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Sessão do associado no portal (UC-04/UC-A01): exige `Authorization: Bearer`
 * com um token emitido em /portal-auth/login e confirma, a cada pedido, que a
 * conta continua activa e que as sessões não foram terminadas.
 * Fora de produção aceita também o cabeçalho do modo de demonstração.
 */
@Injectable()
export class PortalMemberGuard implements CanActivate {
  constructor(
    private readonly tokens: MemberSessionTokens,
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & Record<string, unknown>>();
    const bearer = /^Bearer\s+(.+)$/i.exec(
      request.get('authorization') ?? '',
    )?.[1];

    if (!bearer) {
      const demoId = request.get(PORTAL_MEMBER_HEADER);
      if (
        process.env.NODE_ENV !== 'production' &&
        demoId &&
        isUUID(demoId, '4')
      ) {
        request[PORTAL_MEMBER_REQUEST_KEY] = demoId;
        return true;
      }
      throw new UnauthorizedException('Sessão do associado em falta.');
    }

    const now = this.clock.now();
    const claims = this.tokens.verify(bearer, now);
    if (!claims)
      throw new UnauthorizedException('A sessão expirou. Entre novamente.');

    const account = await this.prisma.memberAccount.findUnique({
      where: { memberId: claims.sub },
      select: {
        status: true,
        sessionsRevokedAt: true,
        member: { select: { status: true } },
      },
    });
    // `iat` tem precisão de segundos: compara-se ao segundo, senão um login
    // feito no mesmo segundo da activação parecia anterior à revogação.
    const revoked =
      account?.sessionsRevokedAt &&
      Math.floor(account.sessionsRevokedAt.getTime() / 1000) > claims.iat;
    if (
      !account ||
      account.status !== 'ACTIVE' ||
      revoked ||
      account.member.status === 'INACTIVE'
    ) {
      throw new UnauthorizedException('A sessão terminou. Entre novamente.');
    }
    // UC-04 critério 3 — associado Suspenso: só consulta.
    if (
      account.member.status === 'SUSPENDED' &&
      !READ_METHODS.has(request.method)
    ) {
      throw new ForbiddenException(
        'A sua inscrição está suspensa: pode consultar, mas não fazer pedidos.',
      );
    }

    request[PORTAL_MEMBER_REQUEST_KEY] = claims.sub;
    return true;
  }
}
