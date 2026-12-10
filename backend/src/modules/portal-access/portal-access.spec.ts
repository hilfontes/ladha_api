import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '@/config/env.validation';
import { parseIdentifier } from './application/portal-access.use-cases';
import { passwordPolicyErrors } from '@/shared/domain/password-policy';
import { MemberSessionTokens } from './infrastructure/member-session-tokens';
import { ScryptPasswordHasher } from '@/shared/infrastructure/security/scrypt-password-hasher';

const NOW = new Date('2026-12-10T10:00:00Z');
const MEMBER_ID = '6f1c2b8e-3d4a-4f5b-8c9d-0e1f2a3b4c5d';

function tokensWith(secret: string): MemberSessionTokens {
  const config = { get: () => secret } as unknown as ConfigService<
    EnvironmentVariables,
    true
  >;
  return new MemberSessionTokens(config);
}

describe('passwordPolicyErrors (UC-A02)', () => {
  it('aceita uma password que cumpre todas as regras', () => {
    expect(passwordPolicyErrors('Ladha#2026')).toEqual([]);
  });

  it.each([
    ['curta', 'Ab1!'],
    ['sem maiúscula', 'ladha#2026'],
    ['sem número', 'Ladha#ladha'],
    ['sem caractere especial', 'Ladha2026x'],
  ])('rejeita password %s', (_case, password) => {
    expect(passwordPolicyErrors(password)).toHaveLength(1);
  });
});

describe('parseIdentifier', () => {
  it('trata emails sem distinguir maiúsculas', () => {
    expect(parseIdentifier('  Ana@Ladha.AO ')).toEqual({
      email: 'ana@ladha.ao',
    });
  });

  it('aceita o Nº de associado com zeros ou texto à volta', () => {
    expect(parseIdentifier('000123')).toEqual({ memberNumber: 123 });
    expect(parseIdentifier('Nº 45')).toEqual({ memberNumber: 45 });
  });

  it('rejeita identificadores vazios ou inválidos', () => {
    expect(parseIdentifier('abc')).toBeNull();
    expect(parseIdentifier('0')).toBeNull();
  });
});

describe('MemberSessionTokens', () => {
  const tokens = tokensWith('x'.repeat(40));

  it('emite um token de 8 horas que é aceite antes de expirar', () => {
    const { token, expiresAt } = tokens.issue(MEMBER_ID, NOW);
    expect(expiresAt.getTime() - NOW.getTime()).toBe(8 * 60 * 60 * 1000);
    expect(tokens.verify(token, NOW)?.sub).toBe(MEMBER_ID);
  });

  it('rejeita tokens expirados', () => {
    const { token, expiresAt } = tokens.issue(MEMBER_ID, NOW);
    expect(tokens.verify(token, expiresAt)).toBeNull();
  });

  it('rejeita tokens adulterados ou assinados com outro segredo', () => {
    const { token } = tokens.issue(MEMBER_ID, NOW);
    const [payload, signature] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ sub: 'outro', role: 'member', iat: 0, exp: 9e9 }),
    ).toString('base64url');
    expect(tokens.verify(`${forgedPayload}.${signature}`, NOW)).toBeNull();
    expect(tokensWith('y'.repeat(40)).verify(token, NOW)).toBeNull();
    expect(tokens.verify(`${payload}.`, NOW)).toBeNull();
  });
});

describe('ScryptPasswordHasher', () => {
  const hasher = new ScryptPasswordHasher();

  it('verifica a password certa e rejeita a errada', async () => {
    const stored = await hasher.hash('Ladha#2026');
    expect(stored.startsWith('scrypt$')).toBe(true);
    await expect(hasher.verify('Ladha#2026', stored)).resolves.toBe(true);
    await expect(hasher.verify('Ladha#2027', stored)).resolves.toBe(false);
  });

  it('usa um sal diferente em cada hash', async () => {
    expect(await hasher.hash('Ladha#2026')).not.toBe(
      await hasher.hash('Ladha#2026'),
    );
  });
});
