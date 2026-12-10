import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { RequestMeta } from '@/shared/application/request-meta';
import { authenticatedAdmin } from './auth.decorators';

/** Actor dos pedidos sem sessão (só fora de produção ou rotas públicas). */
export const UNAUTHENTICATED_ACTOR = 'Administrador (sem sessão)';

/**
 * IP e browser do utilizador final, reenviados pelo servidor do frontend
 * (a API só vê o servidor da Vercel). Confiáveis porque a API só aceita
 * pedidos com a chave partilhada (nginx).
 */
export const CLIENT_IP_HEADER = 'x-ladha-client-ip';
export const CLIENT_UA_HEADER = 'x-ladha-client-ua';

export function requestMeta(request: Request): RequestMeta {
  const admin = authenticatedAdmin(request);
  return {
    actorId: admin?.id ?? null,
    actorName: admin?.fullName ?? UNAUTHENTICATED_ACTOR,
    ipAddress:
      request.get(CLIENT_IP_HEADER)?.slice(0, 45) ?? request.ip ?? null,
    userAgent:
      request.get(CLIENT_UA_HEADER)?.slice(0, 400) ??
      request.get('user-agent') ??
      null,
  };
}

/** Quem fez o pedido e de onde — injectado nos use cases para a auditoria. */
export const ReqMeta = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestMeta =>
    requestMeta(ctx.switchToHttp().getRequest<Request>()),
);
