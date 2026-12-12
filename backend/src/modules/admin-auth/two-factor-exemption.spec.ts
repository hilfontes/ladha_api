import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '@/config/env.validation';
import { IAuditTrail } from '@/shared/application/ports/audit-trail.port';
import { IClock } from '@/shared/application/ports/clock.port';
import { INotifier } from '@/shared/application/ports/notifier.port';
import { ISettingsStore } from '@/shared/application/ports/settings-store.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { defaultSettings } from '@/shared/domain/settings';
import { ScryptPasswordHasher } from '@/shared/infrastructure/security/scrypt-password-hasher';
import {
  activeTwoFactorExemption,
  AdminAuthUseCases,
  twoFactorExemptionView,
} from './application/admin-auth.use-cases';
import { AdminTokens } from './infrastructure/admin-tokens';
import {
  AdminAuthRepository,
  AuthAdminRecord,
} from './infrastructure/admin-auth.prisma-repository';
import { TotpService } from './infrastructure/totp';

const NOW = new Date('2026-12-12T10:00:00Z');
const config = {
  get: () => 'segredo-de-teste-com-mais-de-32-caracteres!!',
} as unknown as ConfigService<EnvironmentVariables, true>;
const meta: RequestMeta = {
  actorId: null,
  actorName: 'teste',
  ipAddress: null,
  userAgent: null,
};

describe('Isenção temporária do 2FA', () => {
  const totp = new TotpService(config);
  const secret = totp.generateSecret();

  function admin(exemptUntil: Date | null): AuthAdminRecord {
    return {
      id: '11111111-1111-4111-8111-111111111111',
      fullName: 'Super Admin',
      email: 'super@ladha.example',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      twoFactorEnabled: true,
      totpSecret: totp.encrypt(secret),
      passwordHash: 'hash',
      activatedAt: NOW,
      invitationTokenHash: null,
      failedLoginAttempts: 0,
      twoFactorFailedAttempts: 0,
      twoFactorLockedUntil: null,
      twoFactorExemptUntil: exemptUntil,
      twoFactorExemptReason: exemptUntil ? 'Telemóvel em reparação' : null,
      twoFactorExemptByName: exemptUntil ? 'Super Admin' : null,
    } as unknown as AuthAdminRecord;
  }

  function useCases(record: AuthAdminRecord) {
    const repo = {
      findByEmail: jest.fn().mockResolvedValue(record),
      findById: jest.fn().mockResolvedValue(record),
      update: jest.fn().mockResolvedValue(record),
      endActiveSessions: jest.fn().mockResolvedValue(0),
      createSession: jest.fn().mockResolvedValue({ id: 'sessao-1' }),
    } as unknown as AdminAuthRepository;
    const hasher = {
      verify: jest.fn().mockResolvedValue(true),
      burnTime: jest.fn(),
    } as unknown as ScryptPasswordHasher;
    const settings = {
      system: () =>
        defaultSettings({
          dueDay: 10,
          segregationOfDuties: false,
          ticketReservationHours: 48,
          autoConfirmFreeTickets: true,
        }).system,
    } as unknown as ISettingsStore;
    const audit = { record: jest.fn() } as unknown as jest.Mocked<IAuditTrail>;
    const notifier = { notify: jest.fn() } as unknown as INotifier;
    const clock: IClock = { now: () => NOW };
    return {
      audit,
      cases: new AdminAuthUseCases(
        repo,
        hasher,
        new AdminTokens(config),
        totp,
        settings,
        audit,
        notifier,
        clock,
      ),
    };
  }

  it('com a isenção em vigor, entra só com a password e regista o uso', async () => {
    const until = new Date(NOW.getTime() + 3 * 86_400_000);
    const { cases, audit } = useCases(admin(until));
    const result = await cases.login('super@ladha.example', 'Ladha#1234', meta);
    expect(result.step).toBe('SESSION');
    if (result.step !== 'SESSION') return;
    expect(result.session.twoFactorExemptUntil).toBe(until.toISOString());
    const login = (audit.record as jest.Mock).mock.calls
      .map(
        ([entry]: [{ action: string; details: Record<string, unknown> }]) =>
          entry,
      )
      .find((entry) => entry.action === 'ADMIN_LOGIN');
    expect(login?.details).toMatchObject({
      twoFactor: 'EXEMPT',
      twoFactorExemptReason: 'Telemóvel em reparação',
    });
  });

  it('com a isenção caducada, volta a pedir o código', async () => {
    const { cases } = useCases(admin(new Date(NOW.getTime() - 1000)));
    const result = await cases.login('super@ladha.example', 'Ladha#1234', meta);
    expect(result.step).toBe('TOTP');
  });

  it('sem isenção, pede o código', async () => {
    const { cases } = useCases(admin(null));
    const result = await cases.login('super@ladha.example', 'Ladha#1234', meta);
    expect(result.step).toBe('TOTP');
  });

  it('só conta como em vigor antes da data de fim', () => {
    const later = new Date(NOW.getTime() + 60_000);
    expect(activeTwoFactorExemption(admin(later), NOW)).toEqual(later);
    expect(activeTwoFactorExemption(admin(NOW), NOW)).toBeNull();
    expect(twoFactorExemptionView(admin(later), NOW)).toEqual({
      until: later.toISOString(),
      reason: 'Telemóvel em reparação',
      grantedBy: 'Super Admin',
    });
  });
});
