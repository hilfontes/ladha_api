import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

/**
 * Cabeçalho do modo de DEMONSTRAÇÃO do portal (só fora de produção): o
 * frontend envia o id da ficha escolhida. Ver PortalMemberGuard.
 */
export const PORTAL_MEMBER_HEADER = 'x-ladha-member-id';

/** Onde o PortalMemberGuard deixa o id do associado autenticado. */
export const PORTAL_MEMBER_REQUEST_KEY = 'portalMemberId';

/**
 * Id da ficha do associado com sessão no portal (UC-04/UC-A01).
 * Exige o PortalMemberGuard no controlador.
 */
export const PortalMemberId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx
      .switchToHttp()
      .getRequest<Request & Record<string, unknown>>();
    const id = request[PORTAL_MEMBER_REQUEST_KEY];
    if (typeof id !== 'string') {
      throw new UnauthorizedException('Sessão do associado em falta.');
    }
    return id;
  },
);
