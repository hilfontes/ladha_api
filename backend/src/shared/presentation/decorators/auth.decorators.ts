import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

/** Rota sem sessão de administrador (site público, portal, login…). */
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Perfis autorizados (matriz de permissões do UC-19). Sem @Roles: qualquer administrador. */
export const ROLES_KEY = 'adminRoles';
export const Roles = (...roles: ('SUPER_ADMIN' | 'ADMIN')[]) =>
  SetMetadata(ROLES_KEY, roles);

/** Onde o AdminAuthGuard deixa o administrador autenticado. */
export const AUTH_ADMIN_KEY = 'authAdmin';

export interface AuthenticatedAdmin {
  id: string;
  fullName: string;
  email: string;
  role: 'SUPER_ADMIN' | 'ADMIN';
  sessionId: string;
}

export function authenticatedAdmin(
  request: Request,
): AuthenticatedAdmin | null {
  const admin = (request as Request & Record<string, unknown>)[AUTH_ADMIN_KEY];
  return admin ? (admin as AuthenticatedAdmin) : null;
}

/** Administrador com sessão (obrigatório: 401 sem sessão). */
export const CurrentAdmin = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedAdmin => {
    const admin = authenticatedAdmin(ctx.switchToHttp().getRequest<Request>());
    if (!admin) throw new UnauthorizedException('Sessão em falta.');
    return admin;
  },
);
