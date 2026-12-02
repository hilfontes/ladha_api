import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Request } from 'express';

/**
 * Identidade PROVISÓRIA do associado no portal, enquanto não existe sessão:
 * o frontend envia o id da ficha neste cabeçalho (modo de demonstração).
 * Desligado em produção.
 * TODO(UC-A01/UC-04): obter o associado da sessão (JWT) e remover o cabeçalho.
 */
export const PORTAL_MEMBER_HEADER = 'x-ladha-member-id';

export const PortalMemberId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    if (process.env.NODE_ENV === 'production') {
      throw new UnauthorizedException(
        'O portal do associado precisa de autenticação (UC-A01).',
      );
    }
    const request = ctx.switchToHttp().getRequest<Request>();
    const id = request.get(PORTAL_MEMBER_HEADER);
    if (!id || !isUUID(id, '4')) {
      throw new UnauthorizedException('Sessão do associado em falta.');
    }
    return id;
  },
);
