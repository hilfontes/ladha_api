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
  detail: string;
  errors?: Record<string, string[]>;
}
interface Payment {
  id: string;
  status: string;
  total: number;
  lines: { type: string; period?: string; amount: number }[];
  receipt: { id: string; number: string; status: string } | null;
  receiptNumber: string | null;
  possibleDuplicate: boolean;
  confirmedBy: string | null;
}
interface Billing {
  dues: {
    pendingMonths: number;
    joiningFee: string;
    paidThrough: string | null;
  };
  nextOpenMonth: string | null;
  pendingPayments: { id: string }[];
  bankAccounts: { id: string }[];
  methods: string[];
  periodicities: { periodicity: string }[];
}
interface Quote {
  months: string[];
  total: number;
}
interface Province {
  id: number;
  name: string;
  municipalities: { id: number; name: string }[];
}
interface Paginated<T> {
  items: T[];
  total: number;
}

const PORTAL_HEADER = 'x-ladha-member-id';

describe('Pagamentos e recibos — UC-08 a UC-12 (e2e)', () => {
  let app: INestApplication<App>;
  let province: Province;
  let accountId: string;
  let proofPng: Buffer;

  const api = () => request(app.getHttpServer());

  function letters(): string {
    return Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
  }

  async function newMember(): Promise<string> {
    const res = await api()
      .post('/api/v1/members')
      .send({
        fullName: `Pagador ${letters()}`,
        birthDate: '1988-03-10',
        nationality: 'AO',
        address: 'Rua dos Testes, 1',
        provinceId: province.id,
        municipalityId: province.municipalities[0].id,
        phone: '923 555 000',
        occupation: 'WORKER',
        familyHemophilia: false,
        familySickleCell: false,
        conditions: [],
        healthDataConsent: false,
      })
      .expect(201);
    return (res.body as Envelope<{ id: string }>).data.id;
  }

  async function billing(memberId: string): Promise<Billing> {
    const res = await api()
      .get(`/api/v1/payments/billing/${memberId}`)
      .expect(200);
    return (res.body as Envelope<Billing>).data;
  }

  function register(memberId: string, data: Record<string, unknown> = {}) {
    return api()
      .post('/api/v1/payments')
      .field(
        'data',
        JSON.stringify({
          memberId,
          includeJoiningFee: false,
          periodicity: 'QUARTERLY',
          method: 'BANK_TRANSFER',
          paidAt: '2026-11-18',
          reference: `TRF-${letters()}`,
          destinationAccountId: accountId,
          ...data,
        }),
      );
  }

  async function registered(
    memberId: string,
    data: Record<string, unknown> = {},
  ): Promise<Payment> {
    const res = await register(memberId, data).expect(201);
    return (res.body as Envelope<{ payment: Payment }>).data.payment;
  }

  async function confirm(id: string): Promise<Payment> {
    const res = await api()
      .post(`/api/v1/payments/${id}/confirm`)
      .send({})
      .expect(200);
    return (res.body as Envelope<Payment>).data;
  }

  async function auditActions(entityId: string): Promise<string[]> {
    const client = new Client({ connectionString: testDatabaseUrl() });
    await client.connect();
    try {
      const rows = await client.query<{ action: string }>(
        'SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY occurred_at',
        [entityId],
      );
      return rows.rows.map((r) => r.action);
    } finally {
      await client.end();
    }
  }

  beforeAll(async () => {
    app = await NestFactory.create<INestApplication<App>>(AppModule, {
      logger: false,
    });
    configureApp(app);
    await app.init();

    const res = await api().get('/api/v1/locations/provinces').expect(200);
    province = (res.body as Envelope<Province[]>).data.find(
      (p) => p.name === 'Luanda',
    )!;
    proofPng = await sharp({
      create: { width: 40, height: 40, channels: 3, background: '#0965B2' },
    })
      .png()
      .toBuffer();
    const memberId = await newMember();
    accountId = (await billing(memberId)).bankAccounts[0].id;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('UC-08 — registar (Administrador)', () => {
    it('calcula no backend os meses mais antigos em aberto e fica Pendente sem recibo', async () => {
      const memberId = await newMember();
      const quoteRes = await api()
        .post('/api/v1/payments/quote')
        .send({ memberId, includeJoiningFee: true, periodicity: 'QUARTERLY' })
        .expect(200);
      const quote = (quoteRes.body as Envelope<Quote>).data;
      expect(quote.months).toHaveLength(3);

      const payment = await registered(memberId, {
        includeJoiningFee: true,
        expectedTotal: quote.total,
      });
      expect(payment.status).toBe('PENDING');
      expect(payment.receipt).toBeNull();
      expect(payment.total).toBe(quote.total);
      expect(
        payment.lines
          .filter((l) => l.type === 'MONTHLY_DUE')
          .map((l) => l.period),
      ).toEqual(quote.months);

      const after = await billing(memberId);
      expect(after.dues.pendingMonths).toBe(3);
      expect(after.dues.joiningFee).toBe('PENDING');
      expect(after.pendingPayments).toHaveLength(1);
      // A2: o cálculo seguinte começa no mês em aberto a seguir aos pendentes.
      const next = await api()
        .post('/api/v1/payments/quote')
        .send({ memberId, includeJoiningFee: false, periodicity: 'MONTHLY' })
        .expect(200);
      expect(
        (next.body as Envelope<Quote>).data.months[0] > quote.months[2],
      ).toBe(true);
      expect(await auditActions(payment.id)).toEqual(['PAYMENT_REGISTERED']);
    });

    it('409 se o total mostrado já não é o calculado (critério 1)', async () => {
      const memberId = await newMember();
      const res = await register(memberId, { expectedTotal: 1 }).expect(409);
      expect((res.body as Problem).title).toBe('PAYMENT_QUOTE_CHANGED');
    });

    it('erros por campo: referência e conta de destino nas transferências', async () => {
      const memberId = await newMember();
      const res = await register(memberId, {
        reference: '',
        destinationAccountId: null,
      }).expect(422);
      expect(Object.keys((res.body as Problem).errors ?? {}).sort()).toEqual([
        'destinationAccountId',
        'reference',
      ]);
    });

    it('RN-03: dois registos simultâneos da mesma jóia — só um passa (lock)', async () => {
      const memberId = await newMember();
      const results = await Promise.all(
        [1, 2].map(() =>
          register(memberId, { includeJoiningFee: true, periodicity: null }),
        ),
      );
      const statuses = results.map((r) => r.status).sort();
      expect(statuses[0]).toBe(201);
      expect([409, 422]).toContain(statuses[1]);
    });

    it('"Registar e confirmar" emite logo o recibo', async () => {
      const memberId = await newMember();
      const res = await register(memberId, {
        method: 'CASH',
        reference: null,
        destinationAccountId: null,
        confirmNow: true,
      }).expect(201);
      const payment = (res.body as Envelope<{ payment: Payment }>).data.payment;
      expect(payment.status).toBe('CONFIRMED');
      expect(payment.receiptNumber).toMatch(/^RC \d{4}\/\d{6}$/);
    });
  });

  describe('UC-10 — confirmar ou rejeitar', () => {
    it('confirma, emite recibo e reflecte na conta-corrente', async () => {
      const memberId = await newMember();
      const payment = await registered(memberId);
      const confirmed = await confirm(payment.id);
      expect(confirmed.status).toBe('CONFIRMED');
      expect(confirmed.receipt?.status).toBe('VALID');
      expect(confirmed.confirmedBy).toBeTruthy();

      const after = await billing(memberId);
      expect(after.dues.pendingMonths).toBe(0);
      expect(after.dues.paidThrough).toBe(payment.lines[2].period);
      expect(await auditActions(payment.id)).toEqual([
        'PAYMENT_REGISTERED',
        'PAYMENT_CONFIRMED',
      ]);
      expect(await auditActions(confirmed.receipt!.id)).toEqual([
        'RECEIPT_ISSUED',
      ]);
    });

    it('A4: duas confirmações em simultâneo — só a primeira conta', async () => {
      const memberId = await newMember();
      const payment = await registered(memberId);
      const results = await Promise.all(
        [1, 2].map(() =>
          api().post(`/api/v1/payments/${payment.id}/confirm`).send({}),
        ),
      );
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([200, 409]);
      const loser = results.find((r) => r.status === 409)!;
      expect((loser.body as Problem).title).toBe('PAYMENT_ALREADY_PROCESSED');
      expect((loser.body as Problem).detail).toMatch(/já foi confirmado por/);
    });

    it('rejeita com motivo e liberta os meses', async () => {
      const memberId = await newMember();
      const payment = await registered(memberId);
      await api()
        .post(`/api/v1/payments/${payment.id}/reject`)
        .send({ reason: 'NOT_IN_STATEMENT', details: '' })
        .expect(422);
      const res = await api()
        .post(`/api/v1/payments/${payment.id}/reject`)
        .send({
          reason: 'NOT_IN_STATEMENT',
          details: 'Não consta do extracto.',
        })
        .expect(200);
      expect((res.body as Envelope<Payment>).data.status).toBe('REJECTED');
      expect((await billing(memberId)).dues.pendingMonths).toBe(0);
      await api()
        .post(`/api/v1/payments/${payment.id}/confirm`)
        .send({})
        .expect(409);
    });

    it('A3: confirmação em lote com relatório (duplicados ficam de fora)', async () => {
      const a = await registered(await newMember());
      const b = await registered(await newMember());
      const reference = `DUP-${letters()}`;
      await registered(await newMember(), { reference });
      const duplicate = await registered(await newMember(), { reference });
      expect(duplicate.possibleDuplicate).toBe(true);

      const res = await api()
        .post('/api/v1/payments/confirm-batch')
        .send({ ids: [a.id, b.id, duplicate.id] })
        .expect(200);
      const report = (
        res.body as Envelope<{
          confirmed: number;
          failed: number;
          results: { id: string; ok: boolean; error: string | null }[];
        }>
      ).data;
      expect(report.confirmed).toBe(2);
      expect(report.failed).toBe(1);
      expect(report.results.find((r) => r.id === duplicate.id)?.error).toMatch(
        /duplicado/i,
      );
    });

    it('fila "Por confirmar": mais antigos primeiro, com contagem (sem reservas à espera do comprovativo)', async () => {
      const res = await api()
        .get(
          '/api/v1/payments?status=PENDING&awaitingProof=false&order=oldest&limit=100',
        )
        .expect(200);
      const items = (
        res.body as Envelope<Paginated<Payment & { submittedAt: string }>>
      ).data.items;
      const dates = items.map((p) => p.submittedAt);
      expect([...dates].sort()).toEqual(dates);
      const count = await api()
        .get('/api/v1/payments/pending/count')
        .expect(200);
      expect((count.body as Envelope<{ count: number }>).data.count).toBe(
        (res.body as Envelope<Paginated<Payment>>).data.total,
      );
    });
  });

  describe('UC-11 — anular e UC-12 — recibos', () => {
    it('anula: recibo ANULADO (nº mantido), quotas reabertas, verificação pública', async () => {
      const memberId = await newMember();
      const confirmed = await confirm((await registered(memberId)).id);
      const receipt = confirmed.receipt!;

      const pdf = await api()
        .get(`/api/v1/receipts/${receipt.id}/pdf?download=1`)
        .expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect(pdf.headers['content-disposition']).toContain(
        `Recibo_${receipt.number.replace(/[ /]/g, '-')}.pdf`,
      );

      const client = new Client({ connectionString: testDatabaseUrl() });
      await client.connect();
      const code = (
        await client.query<{ verification_code: string }>(
          'SELECT verification_code FROM receipts WHERE id = $1',
          [receipt.id],
        )
      ).rows[0].verification_code;

      const valid = await api()
        .get(`/api/v1/public/receipts/verify/${code}`)
        .expect(200);
      expect(
        (
          valid.body as Envelope<{
            status: string;
            payerInitials: string;
            number: string;
          }>
        ).data,
      ).toMatchObject({
        status: 'VALID',
        number: receipt.number,
      });
      expect(
        (valid.body as Envelope<{ payerInitials: string }>).data.payerInitials,
      ).toMatch(/^P\. /);

      await api()
        .post(`/api/v1/payments/${confirmed.id}/void`)
        .send({ reason: 'curto' })
        .expect(422);
      const voided = await api()
        .post(`/api/v1/payments/${confirmed.id}/void`)
        .send({ reason: 'Pagamento lançado no associado errado.' })
        .expect(200);
      const body = (voided.body as Envelope<Payment>).data;
      expect(body.status).toBe('VOIDED');
      expect(body.receipt).toMatchObject({
        number: receipt.number,
        status: 'VOIDED',
      });
      expect((await billing(memberId)).dues.paidThrough).toBeNull();

      const after = await api()
        .get(`/api/v1/public/receipts/verify/${code}`)
        .expect(200);
      expect((after.body as Envelope<{ status: string }>).data.status).toBe(
        'VOIDED',
      );

      // RN-07: a BD recusa apagar registos financeiros.
      await expect(
        client.query('DELETE FROM receipts WHERE id = $1', [receipt.id]),
      ).rejects.toThrow(/cannot be deleted/);
      await expect(
        client.query(
          `UPDATE receipts SET number = 'RC 1999/000001' WHERE id = $1`,
          [receipt.id],
        ),
      ).rejects.toThrow(/immutable/);
      await client.end();
    });

    it('numeração sequencial sem lacunas, por ano', async () => {
      const client = new Client({ connectionString: testDatabaseUrl() });
      await client.connect();
      const rows = await client.query<{
        year: number;
        count: string;
        max: number;
        last: number;
      }>(
        `SELECT r.year, COUNT(*) AS count, MAX(r.sequence) AS max, s.last_number AS last
           FROM receipts r JOIN receipt_sequences s ON s.year = r.year
          GROUP BY r.year, s.last_number`,
      );
      await client.end();
      for (const row of rows.rows) {
        expect(Number(row.count)).toBe(row.max);
        expect(row.last).toBe(row.max);
      }
    });

    it('lista e exportação CSV dos recibos', async () => {
      const list = await api().get('/api/v1/receipts?limit=5').expect(200);
      expect(
        (list.body as Envelope<Paginated<{ number: string }>>).data.items
          .length,
      ).toBeGreaterThan(0);
      const csv = await api()
        .get('/api/v1/receipts/export?status=VALID')
        .expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain('Nº recibo;Emitido em');
    });

    it('código de verificação inexistente → 404', async () => {
      await api().get('/api/v1/public/receipts/verify/ZZZZ9999').expect(404);
    });
  });

  describe('UC-09 / UC-12 — portal do associado', () => {
    function submit(
      memberId: string | null,
      data: Record<string, unknown> = {},
      proof = true,
    ) {
      const req = api().post('/api/v1/portal/payments');
      if (memberId) req.set(PORTAL_HEADER, memberId);
      req.field(
        'data',
        JSON.stringify({
          includeJoiningFee: false,
          periodicity: 'MONTHLY',
          method: 'MULTICAIXA_EXPRESS',
          paidAt: '2026-11-19',
          reference: `MCX-${letters()}`,
          ...data,
        }),
      );
      if (proof) req.attach('proof', proofPng, 'comprovativo.png');
      return req;
    }

    it('sem identidade → 401', async () => {
      await submit(null).expect(401);
    });

    it('submete com comprovativo, 1 pendente de cada vez, cancela', async () => {
      const memberId = await newMember();
      const noProof = await submit(memberId, {}, false).expect(422);
      expect((noProof.body as Problem).errors).toHaveProperty('proof');
      await submit(memberId, { method: 'CASH' }).expect(422);

      const res = await submit(memberId).expect(201);
      const payment = (res.body as Envelope<{ payment: Payment }>).data.payment;
      expect(payment.status).toBe('PENDING');

      const again = await submit(memberId).expect(409);
      expect((again.body as Problem).title).toBe('PENDING_PAYMENT_EXISTS');

      const other = await newMember();
      await api()
        .post(`/api/v1/portal/payments/${payment.id}/cancel`)
        .set(PORTAL_HEADER, other)
        .expect(404);
      const cancelled = await api()
        .post(`/api/v1/portal/payments/${payment.id}/cancel`)
        .set(PORTAL_HEADER, memberId)
        .expect(200);
      expect((cancelled.body as Envelope<Payment>).data.status).toBe(
        'CANCELLED',
      );
      expect(await auditActions(payment.id)).toEqual([
        'PAYMENT_SUBMITTED',
        'PAYMENT_CANCELLED',
      ]);

      const proof = await api()
        .get(`/api/v1/payments/${payment.id}/proof`)
        .expect(200);
      expect(proof.headers['content-type']).toContain('image/png');
    });

    it('recibo de outro associado → 404 e auditoria (A2)', async () => {
      const owner = await newMember();
      const confirmed = await confirm((await registered(owner)).id);
      const intruder = await newMember();
      await api()
        .get(`/api/v1/portal/receipts/${confirmed.receipt!.id}/pdf`)
        .set(PORTAL_HEADER, intruder)
        .expect(404);
      expect(await auditActions(confirmed.receipt!.id)).toContain(
        'RECEIPT_ACCESS_DENIED',
      );
      await api()
        .get(`/api/v1/portal/receipts/${confirmed.receipt!.id}/pdf`)
        .set(PORTAL_HEADER, owner)
        .expect(200);

      const mine = await api()
        .get('/api/v1/portal/payments')
        .set(PORTAL_HEADER, owner)
        .expect(200);
      expect((mine.body as Envelope<Paginated<Payment>>).data.total).toBe(1);
    });
  });
});
