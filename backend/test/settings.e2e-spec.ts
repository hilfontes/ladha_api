import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Client } from 'pg';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { isValidAngolanIban } from '../src/modules/settings/domain/settings-rules';
import { testDatabaseUrl } from './setup/test-database';

interface Envelope<T> {
  data: T;
}
interface Problem {
  title: string;
  errors?: Record<string, string[]>;
}
interface BillingView {
  config: Record<string, unknown> & {
    periodicities: {
      periodicity: string;
      active: boolean;
      discountPercent: number;
    }[];
  };
  feeTables: { id: string; validFrom: string; state: string }[];
  bankAccounts: { id: string; iban: string; active: boolean }[];
  currentMonth: string;
}
interface Province {
  id: number;
  name: string;
  municipalities: { id: number }[];
}

describe('Configurações e administradores — UC-06 e UC-19 (e2e)', () => {
  let app: INestApplication<App>;
  let original: BillingView;
  let originalSystem: Record<string, unknown>;
  const api = () => request(app.getHttpServer());

  async function sql<T>(query: string, params: unknown[] = []): Promise<T[]> {
    const client = new Client({ connectionString: testDatabaseUrl() });
    await client.connect();
    try {
      return (await client.query(query, params)).rows as T[];
    } finally {
      await client.end();
    }
  }

  async function billing(): Promise<BillingView> {
    const res = await api().get('/api/v1/settings/billing').expect(200);
    return (res.body as Envelope<BillingView>).data;
  }

  async function newMember(): Promise<string> {
    const provinces = (
      (await api().get('/api/v1/locations/provinces').expect(200))
        .body as Envelope<Province[]>
    ).data;
    const luanda = provinces.find((p) => p.name === 'Luanda')!;
    const res = await api()
      .post('/api/v1/members')
      .send({
        fullName: `Config ${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')}`,
        birthDate: '1985-02-01',
        nationality: 'AO',
        address: 'Rua das Configurações, 3',
        provinceId: luanda.id,
        municipalityId: luanda.municipalities[0].id,
        phone: '923 444 000',
        occupation: 'WORKER',
        familyHemophilia: false,
        familySickleCell: false,
        conditions: [],
        healthDataConsent: false,
      })
      .expect(201);
    return (res.body as Envelope<{ id: string }>).data.id;
  }

  const nextMonth = (current: string) => {
    const [y, m] = current.split('-').map(Number);
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  };

  beforeAll(async () => {
    app = await NestFactory.create<INestApplication<App>>(AppModule, {
      logger: false,
    });
    configureApp(app);
    await app.init();
    original = await billing();
    originalSystem = (
      (await api().get('/api/v1/settings/system').expect(200)).body as Envelope<
        Record<string, unknown>
      >
    ).data;
  });

  afterAll(async () => {
    // Repõe os parâmetros (a BD de testes é partilhada pelos outros ficheiros).
    const { config } = original;
    await api().put('/api/v1/settings/billing').send(config);
    const { updated: _u, ...system } = originalSystem;
    await api().put('/api/v1/settings/system').send(system);
    await app.close();
  });

  describe('UC-06 — Jóia e Quotas', () => {
    it('nova tabela: impacto, vigência futura, quotas desse mês com o novo valor; pagas não mudam', async () => {
      const memberId = await newMember();
      const validFrom = nextMonth(original.currentMonth);
      const body = {
        validFrom,
        joiningFee: 7000,
        monthlyDue: { WORKER: 3500, STUDENT: 1500, OTHER: 3500 },
      };

      await api()
        .post('/api/v1/settings/billing/fee-tables')
        .send({ ...body, validFrom: '2020-01' })
        .expect(422);
      const preview = await api()
        .post('/api/v1/settings/billing/fee-tables/preview')
        .send(body)
        .expect(200);
      expect(
        (preview.body as Envelope<{ affectedMembers: number }>).data
          .affectedMembers,
      ).toBeGreaterThan(0);

      // Antes: quota do mês corrente paga com o valor antigo (fica com esse valor).
      const before = await api()
        .post('/api/v1/payments/quote')
        .send({ memberId, includeJoiningFee: false, periodicity: 'QUARTERLY' })
        .expect(200);
      const created = await api()
        .post('/api/v1/settings/billing/fee-tables')
        .send(body)
        .expect(201);
      const table = (created.body as Envelope<BillingView>).data.feeTables.find(
        (t) => t.validFrom === validFrom,
      )!;
      expect(table.state).toBe('FUTURE');

      const after = await api()
        .post('/api/v1/payments/quote')
        .send({ memberId, includeJoiningFee: false, periodicity: 'QUARTERLY' })
        .expect(200);
      const lines = (
        after.body as Envelope<{ lines: { period: string; amount: number }[] }>
      ).data.lines;
      for (const line of lines) {
        expect(line.amount).toBe(line.period >= validFrom ? 3500 : 2000);
      }
      expect((before.body as Envelope<{ total: number }>).data.total).toBe(
        6000,
      );

      await api()
        .delete(`/api/v1/settings/billing/fee-tables/${table.id}`)
        .expect(200);
      const current = (await billing()).feeTables.find(
        (t) => t.state === 'CURRENT',
      )!;
      await api()
        .delete(`/api/v1/settings/billing/fee-tables/${current.id}`)
        .expect(422);
    });

    it('desconto da periodicidade e métodos aplicam-se logo, com auditoria antes/depois', async () => {
      const memberId = await newMember();
      const config = {
        ...original.config,
        periodicities: original.config.periodicities.map((p) =>
          p.periodicity === 'QUARTERLY' ? { ...p, discountPercent: 10 } : p,
        ),
      };
      await api().put('/api/v1/settings/billing').send(config).expect(200);
      const quote = await api()
        .post('/api/v1/payments/quote')
        .send({ memberId, includeJoiningFee: false, periodicity: 'QUARTERLY' })
        .expect(200);
      expect(
        (quote.body as Envelope<{ discount: number; total: number }>).data,
      ).toMatchObject({
        discount: 600,
        total: 5400,
      });
      const [audit] = await sql<{ details: { changes: { field: string }[] } }>(
        `SELECT details FROM audit_logs WHERE action = 'BILLING_SETTINGS_UPDATED' ORDER BY occurred_at DESC LIMIT 1`,
      );
      expect(audit.details.changes.map((c) => c.field)).toEqual([
        'periodicities',
      ]);

      const bad = await api()
        .put('/api/v1/settings/billing')
        .send({ ...original.config, dueDay: 31, activeMethods: ['CASH'] })
        .expect(422);
      expect(Object.keys((bad.body as Problem).errors ?? {})).toEqual(
        expect.arrayContaining(['dueDay', 'activeMethods']),
      );
    });

    it('contas: IBAN validado (formato e dígito de controlo)', async () => {
      const invalid = await api()
        .post('/api/v1/settings/billing/bank-accounts')
        .send({
          bank: 'Banco Teste',
          holder: 'LADHA',
          iban: 'AO06 0000 0000 0000 0000 0000 0',
          active: true,
        })
        .expect((r) => expect([422]).toContain(r.status));
      expect((invalid.body as Problem).errors).toHaveProperty('iban');

      let iban = '';
      for (let c = 0; c < 100 && !iban; c += 1) {
        const candidate = `AO06${String(Date.now()).slice(-13).padStart(19, '7')}${String(c).padStart(2, '0')}`;
        if (isValidAngolanIban(candidate)) iban = candidate;
      }
      const res = await api()
        .post('/api/v1/settings/billing/bank-accounts')
        .send({
          bank: 'Banco Teste',
          holder: 'LADHA',
          iban: iban.replace(/(.{4})/g, '$1 '),
          accountNumber: null,
          active: true,
        })
        .expect(201);
      expect(
        (res.body as Envelope<BillingView>).data.bankAccounts.some(
          (a) => a.iban === iban,
        ),
      ).toBe(true);
    });
  });

  describe('UC-19 — parâmetros, organização, termos, referência', () => {
    it('segregação de funções (RN-12) liga-se no ecrã e conta como alteração de segurança', async () => {
      const { updated: _u, ...system } = originalSystem;
      await api()
        .put('/api/v1/settings/system')
        .send({ ...system, segregationOfDuties: true })
        .expect(200);
      const memberId = await newMember();
      const res = await api()
        .post('/api/v1/payments')
        .field(
          'data',
          JSON.stringify({
            memberId,
            includeJoiningFee: false,
            periodicity: 'MONTHLY',
            method: 'CASH',
            paidAt: new Date().toISOString().slice(0, 10),
            confirmNow: true,
          }),
        )
        .expect(403);
      expect((res.body as Problem).title).toBe('SEGREGATION_OF_DUTIES');
      const rows = await sql(
        `SELECT 1 FROM audit_logs WHERE action = 'SECURITY_SETTINGS_CHANGED'`,
      );
      expect(rows.length).toBeGreaterThan(0);
      await api()
        .put('/api/v1/settings/system')
        .send({ ...system, maxProofMb: 99 })
        .expect(422);
      await api().put('/api/v1/settings/system').send(system).expect(200);
    });

    it('organização: actualiza os documentos novos, não os recibos emitidos (critério 2)', async () => {
      const [receipt] = await sql<{ name: string }>(
        `SELECT snapshot->'organization'->>'name' AS name FROM receipts LIMIT 1`,
      );
      const org = (
        (await api().get('/api/v1/settings/organization').expect(200))
          .body as Envelope<Record<string, unknown>>
      ).data;
      const { hasLogo: _h, updated: _u, ...profile } = org;
      await api()
        .put('/api/v1/settings/organization')
        .send({ ...profile, nif: '5417000000' })
        .expect(200);
      const [after] = await sql<{ name: string }>(
        `SELECT snapshot->'organization'->>'name' AS name FROM receipts LIMIT 1`,
      );
      expect(after.name).toBe(receipt.name);
      await api()
        .put('/api/v1/settings/organization')
        .send({ ...profile, email: 'nao-email' })
        .expect(422);
      await api()
        .put('/api/v1/settings/organization')
        .send(profile)
        .expect(200);
    });

    it('termos: nova versão numerada; as publicadas não se alteram', async () => {
      const res = await api()
        .post('/api/v1/settings/terms')
        .send({
          title: 'Termos v2',
          content:
            'Novo texto dos termos de utilização e da política de privacidade da LADHA.',
        })
        .expect(201);
      const data = (res.body as Envelope<{ current: { version: number } }>)
        .data;
      expect(data.current.version).toBeGreaterThanOrEqual(2);
      await expect(
        sql(`UPDATE terms_versions SET title = 'x'`),
      ).rejects.toThrow(/immutable/);
    });

    it('tabelas de referência: acrescentar município (nome único na província)', async () => {
      const ref = (await api().get('/api/v1/settings/reference').expect(200))
        .body as Envelope<{
        provinces: Province[];
        activityCategories: unknown[];
      }>;
      expect(ref.data.activityCategories.length).toBe(6);
      const province = ref.data.provinces[0];
      const name = `Município Teste ${Date.now() % 100000}`;
      await api()
        .post('/api/v1/settings/reference/municipalities')
        .send({ provinceId: province.id, name })
        .expect(201);
      await api()
        .post('/api/v1/settings/reference/municipalities')
        .send({ provinceId: province.id, name })
        .expect(422);
    });

    it('site público: grava todas as secções, recusa ligações inseguras e é lido sem sessão', async () => {
      const read = async () =>
        (
          (await api().get('/api/v1/settings/site').expect(200))
            .body as Envelope<Record<string, Record<string, unknown>>>
        ).data;
      const { updated: _u, ...site } = await read();
      expect(Object.keys(site)).toEqual(
        expect.arrayContaining(['figures', 'programme', 'statutes']),
      );

      const edited = structuredClone(site);
      edited.figures.inMenu = true;
      edited.figures.menuLabel = 'Números';
      await api().put('/api/v1/settings/site').send(edited).expect(200);
      expect((await read()).figures).toMatchObject({
        inMenu: true,
        menuLabel: 'Números',
      });

      const unsafe = structuredClone(site);
      unsafe.statutes.documentUrl = 'javascript:alert(1)';
      const problem = (
        await api().put('/api/v1/settings/site').send(unsafe).expect(422)
      ).body as Problem;
      expect(problem.errors).toHaveProperty(['statutes.documentUrl']);

      // Repõe (a BD de testes é partilhada).
      await api().put('/api/v1/settings/site').send(site).expect(200);
    });
  });

  describe('UC-19 — administradores', () => {
    it('cria com convite, recusa email repetido; nunca fica sem Super Admin activo (regra 1)', async () => {
      const email = `admin.${Date.now()}@ladha.example`;
      const created = await api()
        .post('/api/v1/admin-users')
        .send({ fullName: 'Admin de Teste', email, role: 'ADMIN' })
        .expect(201);
      const admin = (
        created.body as Envelope<{ id: string; pendingActivation: boolean }>
      ).data;
      expect(admin.pendingActivation).toBe(true);
      await api()
        .post('/api/v1/admin-users')
        .send({ fullName: 'Outro', email, role: 'ADMIN' })
        .expect(422);

      const [{ token_hash }] = await sql<{ token_hash: string }>(
        'SELECT invitation_token_hash AS token_hash FROM admin_users WHERE id = $1',
        [admin.id],
      );
      expect(token_hash).toMatch(/^[0-9a-f]{64}$/);
      await api()
        .post(`/api/v1/admin-users/${admin.id}/resend-invite`)
        .expect(200);

      const list = (await api().get('/api/v1/admin-users').expect(200))
        .body as Envelope<{
        users: { id: string; role: string; status: string }[];
      }>;
      const supers = list.data.users.filter(
        (u) => u.role === 'SUPER_ADMIN' && u.status === 'ACTIVE',
      );
      // Desactiva todos menos um; o último não sai.
      for (const s of supers.slice(1)) {
        await api().post(`/api/v1/admin-users/${s.id}/deactivate`).expect(200);
      }
      const last = await api()
        .post(`/api/v1/admin-users/${supers[0].id}/deactivate`)
        .expect(409);
      expect((last.body as Problem).title).toBe('LAST_SUPER_ADMIN');
      await api()
        .put(`/api/v1/admin-users/${supers[0].id}/role`)
        .send({ role: 'ADMIN' })
        .expect(409);
      for (const s of supers.slice(1)) {
        await api().post(`/api/v1/admin-users/${s.id}/reactivate`).expect(200);
      }

      await api()
        .post(`/api/v1/admin-users/${admin.id}/deactivate`)
        .expect(200);
      await expect(
        sql('DELETE FROM admin_users WHERE id = $1', [admin.id]),
      ).rejects.toThrow();
      const history = (
        await api().get(`/api/v1/admin-users/${admin.id}/history`).expect(200)
      ).body as Envelope<{ action: string }[]>;
      expect(history.data.map((h) => h.action)).toEqual(
        expect.arrayContaining([
          'ADMIN_USER_CREATED',
          'ADMIN_USER_INVITE_RESENT',
          'ADMIN_USER_DEACTIVATED',
        ]),
      );
    });

    it('isenção temporária do 2FA: valida dias e motivo, só contas activas, e pode ser terminada', async () => {
      type AdminRow = {
        id: string;
        status: string;
        pendingActivation: boolean;
        twoFactorExempt: { until: string; reason: string } | null;
      };
      const list = async () =>
        (
          (await api().get('/api/v1/admin-users').expect(200))
            .body as Envelope<{
            users: AdminRow[];
          }>
        ).data.users;
      const active = (await list()).find(
        (u) => u.status === 'ACTIVE' && !u.pendingActivation,
      )!;
      const url = `/api/v1/admin-users/${active.id}/two-factor-exemption`;

      for (const body of [
        { days: 0, reason: 'Viagem de serviço' },
        { days: 91, reason: 'Viagem de serviço' },
        { days: 7, reason: 'abc' },
      ]) {
        await api().post(url).send(body).expect(422);
      }

      const pending = (
        (
          await api()
            .post('/api/v1/admin-users')
            .send({
              fullName: 'Convite Pendente',
              email: `pendente.${Date.now()}@ladha.example`,
              role: 'ADMIN',
            })
            .expect(201)
        ).body as Envelope<{ id: string }>
      ).data;
      await api()
        .post(`/api/v1/admin-users/${pending.id}/two-factor-exemption`)
        .send({ days: 7, reason: 'Viagem de serviço' })
        .expect(422);

      const before = Date.now();
      const granted = (
        (
          await api()
            .post(url)
            .send({ days: 7, reason: 'Viagem de serviço' })
            .expect(200)
        ).body as Envelope<AdminRow>
      ).data;
      const until = new Date(granted.twoFactorExempt!.until).getTime();
      expect(until - before).toBeGreaterThan(6.9 * 86_400_000);
      expect(until - before).toBeLessThan(7.1 * 86_400_000);
      expect(
        (await list()).find((u) => u.id === active.id)?.twoFactorExempt?.reason,
      ).toBe('Viagem de serviço');

      const revoked = (
        (await api().delete(url).expect(200)).body as Envelope<AdminRow>
      ).data;
      expect(revoked.twoFactorExempt).toBeNull();
      const actions = (
        await sql<{ action: string }>(
          'select action from audit_logs where entity_id = $1 order by occurred_at',
          [active.id],
        )
      ).map((r) => r.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'ADMIN_2FA_EXEMPTION_GRANTED',
          'ADMIN_2FA_EXEMPTION_REVOKED',
        ]),
      );
    });
  });
});
