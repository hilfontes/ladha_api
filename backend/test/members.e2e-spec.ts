import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Client } from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { testDatabaseUrl } from './setup/test-database';

interface Envelope<T> {
  data: T;
}
interface Problem {
  title: string;
  status: number;
  errors?: Record<string, string[]>;
  duplicates?: { id: string; memberNumber: number }[];
  pendingPayments?: number;
}
interface MemberDetail {
  id: string;
  memberNumber: number;
  fullName: string;
  status: string;
  address: string;
  hasPhoto: boolean;
  isFriend: boolean;
  email: string | null;
  clinicalSeverity: string | null;
  dues: { overdueMonths: number; isUpToDate: boolean };
  permissions: { canDelete: boolean; allowedStatusTransitions: string[] };
  statusHistory: { to: string; reason: string }[];
}
interface Paginated<T> {
  items: T[];
  total: number;
}
interface Province {
  id: number;
  name: string;
  municipalities: { id: number; name: string }[];
}

describe('Associados — UC-01 a UC-03 (e2e)', () => {
  let app: INestApplication<App>;
  let luanda: Province;
  let kilamba: { id: number };
  let lobito: { id: number };

  const api = () => request(app.getHttpServer());

  /** Sufixo só com letras (o nome não pode ter números). */
  function uniqueLetters(): string {
    return Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
  }

  function ficha(overrides: Record<string, unknown> = {}) {
    return {
      fullName: `Teste ${uniqueLetters()}`,
      birthDate: '1990-06-15',
      nationality: 'AO',
      address: 'Bairro Popular, Rua 12, Casa 4',
      provinceId: luanda.id,
      municipalityId: kilamba.id,
      phone: '923 111 222',
      email: `joao.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@exemplo.ao`,
      occupation: 'WORKER',
      familyHemophilia: false,
      familySickleCell: false,
      conditions: [],
      healthDataConsent: false,
      ...overrides,
    };
  }

  async function create(
    overrides: Record<string, unknown> = {},
  ): Promise<MemberDetail> {
    const res = await api()
      .post('/api/v1/members')
      .send(ficha(overrides))
      .expect(201);
    return (res.body as Envelope<MemberDetail>).data;
  }

  async function history(id: string): Promise<string[]> {
    const res = await api().get(`/api/v1/members/${id}/history`).expect(200);
    return (res.body as Envelope<Paginated<{ action: string }>>).data.items.map(
      (i) => i.action,
    );
  }

  beforeAll(async () => {
    app = await NestFactory.create<INestApplication<App>>(AppModule, {
      logger: false,
    });
    configureApp(app);
    await app.init();

    const res = await api().get('/api/v1/locations/provinces').expect(200);
    const provinces = (res.body as Envelope<Province[]>).data;
    expect(provinces).toHaveLength(21);
    luanda = provinces.find((p) => p.name === 'Luanda')!;
    kilamba = luanda.municipalities.find((m) => m.name === 'Kilamba Kiaxi')!;
    lobito = provinces
      .find((p) => p.name === 'Benguela')!
      .municipalities.find((m) => m.name === 'Lobito')!;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('UC-01 — registo', () => {
    it('regista a ficha, atribui o nº seguinte e audita', async () => {
      const member = await create();
      expect(member.memberNumber).toBeGreaterThan(118);
      expect(member.status).toBe('ACTIVE');
      expect(member.isFriend).toBe(true);
      expect(member.permissions.canDelete).toBe(true);
      expect(await history(member.id)).toEqual(['MEMBER_CREATED']);
    });

    it('rejeita email repetido (A3)', async () => {
      const first = ficha();
      await api().post('/api/v1/members').send(first).expect(201);
      const res = await api()
        .post('/api/v1/members')
        .send(ficha({ email: first.email, fullName: 'Outra Pessoa' }))
        .expect(409);
      expect((res.body as Problem).title).toBe('MEMBER_EMAIL_IN_USE');
    });

    it('avisa de possível duplicado e regista quando o Administrador confirma (A2)', async () => {
      const original = await create({
        fullName: 'Duplicado Possível',
        birthDate: '1985-02-02',
      });
      const again = ficha({
        fullName: 'duplicado  POSSÍVEL',
        birthDate: '1985-02-02',
      });

      const warning = await api()
        .post('/api/v1/members')
        .send(again)
        .expect(409);
      const problem = warning.body as Problem;
      expect(problem.title).toBe('POSSIBLE_DUPLICATE_MEMBER');
      expect(problem.duplicates?.map((d) => d.id)).toContain(original.id);

      const check = await api()
        .post('/api/v1/members/duplicates')
        .send({ fullName: 'Duplicado Possivel', birthDate: '1985-02-02' })
        .expect(200);
      expect(
        (check.body as Envelope<{ id: string }[]>).data.length,
      ).toBeGreaterThan(0);

      const res = await api()
        .post('/api/v1/members')
        .send({ ...again, acknowledgePossibleDuplicates: true })
        .expect(201);
      const created = (res.body as Envelope<MemberDetail>).data;
      expect(await history(created.id)).toContain(
        'MEMBER_DUPLICATE_WARNING_IGNORED',
      );
    });

    it('devolve os erros da ficha por campo (422)', async () => {
      const res = await api()
        .post('/api/v1/members')
        .send(
          ficha({
            birthDate: '2015-01-01', // menor sem encarregado
            conditions: ['HEMOPHILIA_A', 'HEMOPHILIA_B'],
            occupation: 'OTHER',
          }),
        )
        .expect(422);
      const errors = (res.body as Problem).errors!;
      expect(Object.keys(errors)).toEqual(
        expect.arrayContaining([
          'guardian.name',
          'conditions',
          'healthDataConsent',
          'occupationOther',
        ]),
      );
    });

    it('rejeita município de outra província', async () => {
      const res = await api()
        .post('/api/v1/members')
        .send(ficha({ municipalityId: lobito.id }))
        .expect(422);
      expect((res.body as Problem).title).toBe('INVALID_MUNICIPALITY');
    });

    it('migração: aceita o nº da ficha em papel e a sequência continua (A1)', async () => {
      const migrated = await create({
        migration: {
          memberNumber: 5000,
          joiningFeePaid: true,
          duesPaidThrough: '2026-01',
        },
        admissionDate: '2020-01-10',
      });
      expect(migrated.memberNumber).toBe(5000);
      const next = await create();
      expect(next.memberNumber).toBe(5001);

      await api()
        .post('/api/v1/members')
        .send(
          ficha({ migration: { memberNumber: 5000, joiningFeePaid: false } }),
        )
        .expect(409);
    });

    it('menor com encarregado e dados de saúde com consentimento', async () => {
      const member = await create({
        birthDate: '2012-03-03',
        conditions: ['HEMOPHILIA_B'],
        healthDataConsent: true,
        guardian: {
          name: 'Marta Teste',
          relationship: 'MOTHER',
          phone: '923 555 000',
        },
      });
      expect(member.isFriend).toBe(false);
    });

    it('classificação clínica: só para hemofílicos; edita, e só aparece na exportação com dados de saúde', async () => {
      const name = `Grave ${uniqueLetters()}`;
      const member = await create({
        fullName: name,
        conditions: ['HEMOPHILIA_A'],
        clinicalSeverity: 'SEVERE',
        healthDataConsent: true,
      });
      expect(member.clinicalSeverity).toBe('SEVERE');

      // Só para hemofílicos: na drepanocitose não é guardada.
      const sickleCell = await create({
        conditions: ['SICKLE_CELL'],
        clinicalSeverity: 'SEVERE',
        healthDataConsent: true,
      });
      expect(sickleCell.clinicalSeverity).toBeNull();

      await api()
        .post('/api/v1/members')
        .send(ficha({ clinicalSeverity: 'MUITO_GRAVE' }))
        .expect(400);

      const updated = (
        await api()
          .put(`/api/v1/members/${member.id}`)
          .send(
            ficha({
              fullName: name,
              email: member.email,
              conditions: ['HEMOPHILIA_A'],
              clinicalSeverity: 'MILD',
              healthDataConsent: true,
            }),
          )
          .expect(200)
      ).body as Envelope<MemberDetail>;
      expect(updated.data.clinicalSeverity).toBe('MILD');

      // Filtro da lista: só aparece na classificação certa.
      const listed = async (clinicalSeverity: string) =>
        (
          (
            await api()
              .get('/api/v1/members')
              .query({ search: name, clinicalSeverity })
              .expect(200)
          ).body as Envelope<Paginated<MemberDetail>>
        ).data.items.map((i) => i.id);
      expect(await listed('MILD')).toEqual([member.id]);
      expect(await listed('SEVERE')).toEqual([]);
      await api()
        .get('/api/v1/members')
        .query({ clinicalSeverity: 'MUITO_GRAVE' })
        .expect(400);

      const csv = await api()
        .get('/api/v1/members/export')
        .query({ format: 'csv', search: name })
        .expect(200);
      expect(csv.text).not.toContain('Classificação clínica');
      const withHealth = await api()
        .get('/api/v1/members/export')
        .query({
          format: 'csv',
          search: name,
          includeHealthData: true,
          reason: 'Teste da classificação clínica',
        })
        .expect(200);
      expect(withHealth.text).toContain('Classificação clínica: Ligeira');

      // Portal (UC-05): o próprio associado vê a classificação, nunca as notas internas.
      await api()
        .put(`/api/v1/members/${member.id}`)
        .send(
          ficha({
            fullName: name,
            email: member.email,
            conditions: ['HEMOPHILIA_A'],
            clinicalSeverity: 'MILD',
            healthDataConsent: true,
            notes: 'Nota interna confidencial',
          }),
        )
        .expect(200);
      const profile = (
        await api()
          .get('/api/v1/portal/profile')
          .set('x-ladha-member-id', member.id)
          .expect(200)
      ).body as Envelope<Record<string, unknown>>;
      expect(profile.data).toMatchObject({
        fullName: name,
        conditions: ['HEMOPHILIA_A'],
        clinicalSeverity: 'MILD',
      });
      expect(profile.data).not.toHaveProperty('notes');
      expect(JSON.stringify(profile.data)).not.toContain('Nota interna');
      await api().get('/api/v1/portal/profile').expect(401);
    });
  });

  describe('UC-02 — pesquisa, detalhe, documentos', () => {
    it('pesquisa sem acentos nem maiúsculas ("joao baptista")', async () => {
      await create({ fullName: 'João Baptista Pesquisa' });
      const res = await api()
        .get('/api/v1/members')
        .query({ search: 'joao baptista pesq' })
        .expect(200);
      const page = (res.body as Envelope<Paginated<MemberDetail>>).data;
      expect(page.items.map((m) => m.fullName)).toContain(
        'João Baptista Pesquisa',
      );
    });

    it('filtra por situação de quotas e ligação à causa', async () => {
      const arrears = await api()
        .get('/api/v1/members')
        .query({ duesStatus: 'IN_ARREARS', limit: 100 })
        .expect(200);
      const items = (arrears.body as Envelope<Paginated<MemberDetail>>).data
        .items;
      expect(items.length).toBeGreaterThan(0);
      expect(items.every((m) => m.dues.overdueMonths > 0)).toBe(true);

      const sickle = await api()
        .get('/api/v1/members')
        .query({ causeLink: 'SICKLE_CELL' })
        .expect(200);
      expect(
        (sickle.body as Envelope<Paginated<MemberDetail>>).data.total,
      ).toBeGreaterThan(0);
    });

    it('exporta CSV sem dados de saúde por omissão; com eles exige motivo (RN-09)', async () => {
      const csv = await api()
        .get('/api/v1/members/export')
        .query({ format: 'csv' })
        .expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain('Nº associado;Nome');
      expect(csv.text).not.toContain('Ligação à causa');

      await api()
        .get('/api/v1/members/export')
        .query({ format: 'csv', includeHealthData: true })
        .expect(422);

      const withHealth = await api()
        .get('/api/v1/members/export')
        .query({
          format: 'csv',
          includeHealthData: true,
          reason: 'Relatório para a direcção clínica',
        })
        .expect(200);
      expect(withHealth.text).toContain('Ligação à causa');
    });

    it('gera o PDF da ficha e o PDF da lista', async () => {
      const member = await create();
      const pdf = await api()
        .get(`/api/v1/members/${member.id}/form.pdf`)
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
      expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
      expect(await history(member.id)).toContain('MEMBER_FORM_PRINTED');

      await api()
        .get('/api/v1/members/export')
        .query({ format: 'pdf', status: 'ACTIVE' })
        .expect(200)
        .expect('content-type', 'application/pdf');
    });

    it('fotografia: valida o conteúdo, redimensiona e serve pela API', async () => {
      const member = await create();
      const png = await sharp({
        create: { width: 900, height: 600, channels: 3, background: '#0965b2' },
      })
        .png()
        .toBuffer();

      const res = await api()
        .put(`/api/v1/members/${member.id}/photo`)
        .attach('file', png, 'foto.png')
        .expect(200);
      expect((res.body as Envelope<MemberDetail>).data.hasPhoto).toBe(true);

      const photo = await api()
        .get(`/api/v1/members/${member.id}/photo`)
        .buffer(true)
        .parse((r, done) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200)
        .expect('content-type', 'image/jpeg')
        .expect('cache-control', 'private, no-store');
      const meta = await sharp(photo.body as Buffer).metadata();
      expect([meta.width, meta.height]).toEqual([400, 400]);

      await api()
        .put(`/api/v1/members/${member.id}/photo`)
        .attach('file', Buffer.from('não sou uma imagem'), 'foto.png')
        .expect(422);
    });
  });

  describe('UC-03 — edição, estado, eliminação', () => {
    it('edita a ficha e audita os valores antes/depois', async () => {
      const member = await create();
      const res = await api()
        .put(`/api/v1/members/${member.id}`)
        .send(ficha({ email: undefined, address: 'Nova morada, Rua 99' }))
        .expect(200);
      expect((res.body as Envelope<MemberDetail>).data.address).toBe(
        'Nova morada, Rua 99',
      );

      const audit = await api()
        .get(`/api/v1/members/${member.id}/history`)
        .expect(200);
      const updated = (
        audit.body as Envelope<
          Paginated<{
            action: string;
            details: { changes: { field: string }[] };
          }>
        >
      ).data.items.find((i) => i.action === 'MEMBER_UPDATED');
      expect(updated?.details.changes.map((c) => c.field)).toEqual(
        expect.arrayContaining(['address', 'email']),
      );
    });

    it('suspende, reactiva e rejeita transições inválidas', async () => {
      const member = await create();
      const suspended = await api()
        .post(`/api/v1/members/${member.id}/status`)
        .send({ status: 'SUSPENDED', reason: 'Ausência prolongada do país' })
        .expect(200);
      const detail = (suspended.body as Envelope<MemberDetail>).data;
      expect(detail.status).toBe('SUSPENDED');
      expect(detail.permissions.allowedStatusTransitions).toEqual([
        'ACTIVE',
        'INACTIVE',
      ]);

      await api()
        .post(`/api/v1/members/${member.id}/status`)
        .send({ status: 'SUSPENDED', reason: 'Outra vez o mesmo estado' })
        .expect(422);
      await api()
        .post(`/api/v1/members/${member.id}/status`)
        .send({ status: 'ACTIVE', reason: 'curto' })
        .expect(422);
      await api()
        .post(`/api/v1/members/${member.id}/status`)
        .send({ status: 'INACTIVE', reason: 'Desistência por carta' })
        .expect(422); // falta a causa

      expect(await history(member.id)).toContain('MEMBER_STATUS_CHANGED');
    });

    it('bloqueia a inactivação com pagamentos por confirmar (A1)', async () => {
      const res = await api()
        .get('/api/v1/members')
        .query({ search: 'Patrícia Vunge' })
        .expect(200);
      const patricia = (res.body as Envelope<Paginated<MemberDetail>>).data
        .items[0];
      const blocked = await api()
        .post(`/api/v1/members/${patricia.id}/status`)
        .send({
          status: 'INACTIVE',
          reason: 'Teste de bloqueio',
          inactivationCause: 'OTHER',
        })
        .expect(409);
      expect((blocked.body as Problem).pendingPayments).toBeGreaterThan(0);
    });

    it('elimina um associado criado por erro; não elimina com pagamentos (A4)', async () => {
      const member = await create();
      await api()
        .delete(`/api/v1/members/${member.id}`)
        .send({ reason: 'Criado por engano em duplicado' })
        .expect(204);
      await api().get(`/api/v1/members/${member.id}`).expect(404);

      const res = await api()
        .get('/api/v1/members')
        .query({ search: 'Ana Paula Mendes' })
        .expect(200);
      const ana = (res.body as Envelope<Paginated<MemberDetail>>).data.items[0];
      await api()
        .delete(`/api/v1/members/${ana.id}`)
        .send({ reason: 'Tentativa que deve falhar' })
        .expect(409);
    });
  });

  it('a auditoria é imutável na base de dados (UC-A05)', async () => {
    const client = new Client({ connectionString: testDatabaseUrl() });
    await client.connect();
    try {
      await expect(
        client.query(`UPDATE audit_logs SET action = 'X'`),
      ).rejects.toThrow(/append-only/);
      await expect(client.query('DELETE FROM audit_logs')).rejects.toThrow(
        /append-only/,
      );
    } finally {
      await client.end();
    }
  });
});
