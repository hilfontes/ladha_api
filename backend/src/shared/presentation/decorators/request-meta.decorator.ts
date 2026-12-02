import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { RequestMeta } from '@/shared/application/request-meta';

/**
 * Utilizador mostrado na auditoria enquanto não existe autenticação.
 * TODO(UC-A01): obter `actorId`/`actorName` do JWT da sessão.
 */
export const UNAUTHENTICATED_ACTOR = 'Administrador (sem sessão)';

/** Quem fez o pedido e de onde — injectado nos use cases para a auditoria. */
export const ReqMeta = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestMeta => {
    const request = ctx.switchToHttp().getRequest<Request>();
    return {
      actorId: null,
      actorName: UNAUTHENTICATED_ACTOR,
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    };
  },
);
