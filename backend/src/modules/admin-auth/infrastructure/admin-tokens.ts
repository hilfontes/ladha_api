import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { EnvironmentVariables } from '@/config/env.validation';

/** UC-A01 critério 4.1 — o token de acesso dura 8 horas. */
export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;
/** Tempo para introduzir o código 2FA depois da password. */
export const CHALLENGE_TTL_SECONDS = 5 * 60;

/** Claims mínimas do UC-A01 (4.3): user_id, role, session_id, iat, exp. */
export interface AdminSessionClaims {
  kind: 'session';
  sub: string;
  role: string;
  sid: string;
  iat: number;
  exp: number;
}

/** Passo intermédio entre a password e o 2FA. */
export interface AdminChallengeClaims {
  kind: 'challenge';
  sub: string;
  /** totp: já tem 2FA; totp-setup: onboarding (o segredo vai cifrado). */
  purpose: 'totp' | 'totp-setup';
  secret?: string;
  iat: number;
  exp: number;
}

type Claims = AdminSessionClaims | AdminChallengeClaims;
type ClaimsInput =
  | Omit<AdminSessionClaims, 'iat' | 'exp'>
  | Omit<AdminChallengeClaims, 'iat' | 'exp'>;

/** Tokens dos administradores: `<payload base64url>.<HMAC-SHA256>`. */
@Injectable()
export class AdminTokens {
  private readonly secret: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.secret = config.get('ADMIN_SESSION_SECRET', { infer: true });
  }

  sign(claims: ClaimsInput, now: Date, ttlSeconds: number): string {
    const iat = Math.floor(now.getTime() / 1000);
    const payload = Buffer.from(
      JSON.stringify({ ...claims, iat, exp: iat + ttlSeconds }),
    ).toString('base64url');
    return `${payload}.${this.hmac(payload)}`;
  }

  verifySession(token: string, now: Date): AdminSessionClaims | null {
    const claims = this.verify(token, now);
    return claims?.kind === 'session' ? claims : null;
  }

  verifyChallenge(token: string, now: Date): AdminChallengeClaims | null {
    const claims = this.verify(token, now);
    return claims?.kind === 'challenge' ? claims : null;
  }

  private verify(token: string, now: Date): Claims | null {
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra !== undefined) return null;
    const expected = Buffer.from(this.hmac(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      return null;
    }
    try {
      const claims = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as Claims;
      if (typeof claims.sub !== 'string') return null;
      if (!Number.isFinite(claims.exp) || claims.exp * 1000 <= now.getTime()) {
        return null;
      }
      return claims;
    } catch {
      return null;
    }
  }

  private hmac(payload: string): string {
    return createHmac('sha256', this.secret)
      .update(payload)
      .digest('base64url');
  }
}
