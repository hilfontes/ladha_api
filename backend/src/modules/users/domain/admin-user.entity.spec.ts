import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import {
  AdminRole,
  AdminStatus,
  AdminUser,
  AdminUserRuleError,
} from './admin-user.entity';

const NOW = new Date('2026-11-24T10:00:00Z');
const invitation = {
  tokenHash: 'a'.repeat(64),
  expiresAt: new Date(NOW.getTime() + 72 * 3600_000),
};

const user = (role = AdminRole.ADMIN) =>
  AdminUser.invite(
    'adm-1',
    {
      fullName: 'Maria Domingos',
      email: ' Maria@LADHA.example ',
      phone: '923 000 999',
      role,
      memberId: null,
    },
    invitation,
    NOW,
  );

describe('AdminUser (UC-19)', () => {
  it('convite: email normalizado, conta activa à espera da activação', () => {
    const u = user();
    expect(u.email).toBe('maria@ladha.example');
    expect(u.snapshot.phone).toBe('+244923000999');
    expect(u.status).toBe(AdminStatus.ACTIVE);
    expect(u.isPendingActivation()).toBe(true);
  });

  it('valida nome e email por campo', () => {
    expect(() =>
      AdminUser.invite(
        'x',
        {
          fullName: 'A',
          email: 'nao-e-email',
          phone: null,
          role: AdminRole.ADMIN,
          memberId: null,
        },
        invitation,
        NOW,
      ),
    ).toThrow(DomainValidationError);
  });

  it('regra 2: não altera o próprio perfil nem desactiva a própria conta', () => {
    const u = user(AdminRole.SUPER_ADMIN);
    expect(() => u.changeRole(AdminRole.ADMIN, 'adm-1')).toThrow(
      AdminUserRuleError,
    );
    expect(() => u.deactivate('adm-1', NOW)).toThrow(/própria conta/);
    u.changeRole(AdminRole.ADMIN, 'outro');
    expect(u.role).toBe(AdminRole.ADMIN);
  });

  it('desactivar termina as sessões; só se reactiva o que está desactivado', () => {
    const u = user();
    expect(() => u.reactivate()).toThrow(AdminUserRuleError);
    u.deactivate(null, NOW);
    expect(u.status).toBe(AdminStatus.DISABLED);
    expect(u.snapshot.sessionsRevokedAt).toEqual(NOW);
    expect(() => u.reinvite(invitation, NOW)).toThrow(/Reactive/);
    u.reactivate();
    expect(u.status).toBe(AdminStatus.ACTIVE);
    expect(() => u.unlock(null)).toThrow(/não está bloqueada/);
  });
});
