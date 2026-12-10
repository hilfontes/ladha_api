import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '@/config/env.validation';
import { AdminTokens } from './infrastructure/admin-tokens';
import {
  base32Decode,
  base32Encode,
  totpAt,
  TotpService,
  verifyTotp,
} from './infrastructure/totp';

const config = (secret: string) =>
  ({ get: () => secret }) as unknown as ConfigService<
    EnvironmentVariables,
    true
  >;

// RFC 6238, anexo B: segredo ASCII "12345678901234567890" (SHA-1).
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP (RFC 6238)', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('T=%i → %s (últimos 6 dígitos dos vectores da RFC)', (seconds, code) => {
    expect(totpAt(RFC_SECRET, Math.floor(seconds / 30))).toBe(code);
  });

  it('aceita o código anterior e o seguinte, mas não mais longe', () => {
    const now = new Date(1111111111 * 1000);
    const counter = Math.floor(1111111111 / 30);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, counter - 1), now)).toBe(
      true,
    );
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, counter + 1), now)).toBe(
      true,
    );
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, counter + 3), now)).toBe(
      false,
    );
    expect(verifyTotp(RFC_SECRET, 'abc123', now)).toBe(false);
  });

  it('base32 ida e volta', () => {
    const bytes = Buffer.from('LADHA-2026-segredo');
    expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true);
  });
});

describe('TotpService', () => {
  const service = new TotpService(config('a'.repeat(40)));

  it('cifra e decifra o segredo; outra chave não decifra', () => {
    const secret = service.generateSecret();
    const encrypted = service.encrypt(secret);
    expect(encrypted).not.toContain(secret);
    expect(service.decrypt(encrypted)).toBe(secret);
    expect(new TotpService(config('b'.repeat(40))).decrypt(encrypted)).toBe(
      null,
    );
  });

  it('gera a ligação otpauth e o QR code', async () => {
    const { otpauthUrl, qrDataUrl } = await service.enrolment(
      service.generateSecret(),
      'admin@ladha.ao',
    );
    expect(otpauthUrl).toMatch(
      /^otpauth:\/\/totp\/LADHA%3Aadmin%40ladha\.ao\?secret=/,
    );
    expect(qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
  });
});

describe('AdminTokens', () => {
  const tokens = new AdminTokens(config('s'.repeat(40)));
  const now = new Date('2026-12-10T10:00:00Z');

  it('distingue tokens de sessão e de desafio 2FA', () => {
    const session = tokens.sign(
      { kind: 'session', sub: 'u1', role: 'ADMIN', sid: 's1' },
      now,
      60,
    );
    const challenge = tokens.sign(
      { kind: 'challenge', sub: 'u1', purpose: 'totp' },
      now,
      60,
    );
    expect(tokens.verifySession(session, now)?.sid).toBe('s1');
    expect(tokens.verifySession(challenge, now)).toBeNull();
    expect(tokens.verifyChallenge(challenge, now)?.purpose).toBe('totp');
    expect(tokens.verifyChallenge(session, now)).toBeNull();
  });

  it('rejeita tokens expirados ou de outro segredo', () => {
    const token = tokens.sign(
      { kind: 'session', sub: 'u1', role: 'ADMIN', sid: 's1' },
      now,
      60,
    );
    expect(
      tokens.verifySession(token, new Date(now.getTime() + 61_000)),
    ).toBeNull();
    expect(
      new AdminTokens(config('x'.repeat(40))).verifySession(token, now),
    ).toBeNull();
  });
});
