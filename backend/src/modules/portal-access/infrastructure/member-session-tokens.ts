import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { EnvironmentVariables } from '@/config/env.validation';

/** UC-A01 critério 4.1 — a sessão dura 8 horas. */
export const MEMBER_SESSION_TTL_SECONDS = 8 * 60 * 60;

export interface MemberSessionClaims {
  /** Id da ficha do associado. */
  sub: string;
  role: 'member';
  /** Segundos desde a época (emitido / expira). */
  iat: number;
  exp: number;
}

/**
 * Tokens de sessão do portal do associado: `<payload base64url>.<HMAC-SHA256>`.
 * Assinados com MEMBER_SESSION_SECRET, que só a API conhece.
 */
@Injectable()
export class MemberSessionTokens {
  private readonly secret: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.secret = config.get('MEMBER_SESSION_SECRET', { infer: true });
  }

  issue(memberId: string, now: Date): { token: string; expiresAt: Date } {
    const iat = Math.floor(now.getTime() / 1000);
    const claims: MemberSessionClaims = {
      sub: memberId,
      role: 'member',
      iat,
      exp: iat + MEMBER_SESSION_TTL_SECONDS,
    };
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return {
      token: `${payload}.${this.sign(payload)}`,
      expiresAt: new Date(claims.exp * 1000),
    };
  }

  /** Claims se o token for autêntico e não tiver expirado; senão null. */
  verify(token: string, now: Date): MemberSessionClaims | null {
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra !== undefined) return null;

    const expected = Buffer.from(this.sign(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given))
      return null;

    try {
      const claims = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as MemberSessionClaims;
      if (claims.role !== 'member' || typeof claims.sub !== 'string')
        return null;
      if (!Number.isFinite(claims.exp) || claims.exp * 1000 <= now.getTime())
        return null;
      return claims;
    } catch {
      return null;
    }
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.secret)
      .update(payload)
      .digest('base64url');
  }
}
