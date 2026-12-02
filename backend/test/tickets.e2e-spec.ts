import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Client } from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { ExpireReservationsUseCase } from '../src/modules/tickets/application/use-cases/expire-reservations.use-case';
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
interface TicketType {
  id: string;
  name: string;
  sold: number;
  remaining: number | null;
}
interface ActivityDetail {
  id: string;
  status: string;
  editMode: string;
  ticketsSold: number;
  ticketTypes: TicketType[];
  permissions: Record<string, boolean>;
  salesStartAt: string | null;
  salesEndAt: string | null;
}
interface Payment {
  id: string;
  status: string;
  total: number;
  method: string | null;
  awaitingProof: boolean;
  reservationExpiresAt: string | null;
  receipt: { id: string; number: string; status: string } | null;
  tickets: { number: string; status: string }[];
}
interface Province {
  id: number;
  name: string;
  municipalities: { id: number; name: string }[];
}

const PORTAL = 'x-ladha-member-id';
const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number, hours = 0) =>
  new Date(Date.now() + days * DAY + hours * 3600_000).toISOString();

describe('Actividades e ingressos — UC-13 a UC-16 (e2e)', () => {
  let app: INestApplication<App>;
  let province: Province;
  let proofPng: Buffer;
  const api = () => request(app.getHttpServer());

  const letters = () =>
    Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');

  async function sql<T>(query: string, params: unknown[] = []): Promise<T[]> {
    const client = new Client({ connectionString: testDatabaseUrl() });
    await client.connect();
    try {
      return (await client.query(query, params)).rows as T[];
    } finally {
      await client.end();
    }
  }

  async function newMember(): Promise<string> {
    const res = await api()
      .post('/api/v1/members')
      .send({
        fullName: `Comprador ${letters()}`,
        birthDate: '1990-05-10',
        nationality: 'AO',
        address: 'Rua dos Testes, 2',
        provinceId: province.id,
        municipalityId: province.municipalities[0].id,
        phone: '923 555 111',
        occupation: 'WORKER',
        familyHemophilia: false,
        familySickleCell: false,
        conditions: [],
        healthDataConsent: false,
      })
      .expect(201);
    return (res.body as Envelope<{ id: string }>).data.id;
  }

  function activityBody(overrides: Record<string, unknown> = {}) {
    return {
      title: `Actividade ${letters()}`,
      category: 'SOCIAL',
      description: 'Convívio **solidário**.',
      startsAt: iso(20),
      endsAt: iso(20, 4),
      location: 'Sede',
      city: 'Luanda',
      capacity: 10,
      salesStartAt: null,
      salesEndAt: null,
      maxPerPurchase: 5,
      visibleInPortal: true,
      ticketTypes: [
        {
          name: 'Normal',
          price: 2000,
          quantity: null,
          membersOnly: false,
          requiresDuesUpToDate: false,
          active: true,
        },
        {
          name: 'Criança',
          price: 0,
          quantity: null,
          membersOnly: false,
          requiresDuesUpToDate: false,
          active: true,
        },
      ],
      ...overrides,
    };
  }

  async function publishedActivity(
    overrides: Record<string, unknown> = {},
  ): Promise<ActivityDetail> {
    const res = await api()
      .post('/api/v1/activities')
      .send({ ...activityBody(overrides), publish: true })
      .expect(201);
    return (res.body as Envelope<ActivityDetail>).data;
  }

  async function activity(id: string): Promise<ActivityDetail> {
    const res = await api().get(`/api/v1/activities/${id}`).expect(200);
    return (res.body as Envelope<ActivityDetail>).data;
  }

  function sell(data: Record<string, unknown>) {
    return api()
      .post('/api/v1/tickets/sales')
      .field(
        'data',
        JSON.stringify({
          buyer: { name: 'Maria Externa', phone: '923 700 100' },
          method: 'CASH',
          paidAt: new Date().toISOString().slice(0, 10),
          confirmNow: false,
          ...data,
        }),
      );
  }

  async function confirm(id: string): Promise<Payment> {
    const res = await api()
      .post(`/api/v1/payments/${id}/confirm`)
      .send({})
      .expect(200);
    return (res.body as Envelope<Payment>).data;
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
      create: { width: 40, height: 40, channels: 3, background: '#B41527' },
    })
      .png()
      .toBuffer();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('UC-13 — gerir actividades', () => {
    it('rascunho: fora do portal, eliminável; duplicar não copia datas nem vendas', async () => {
      const memberId = await newMember();
      const created = await api()
        .post('/api/v1/activities')
        .send({
          ...activityBody({ startsAt: null, endsAt: null, ticketTypes: [] }),
          publish: false,
        })
        .expect(201);
      const draft = (created.body as Envelope<ActivityDetail>).data;
      expect(draft.status).toBe('DRAFT');
      expect(draft.permissions.canDelete).toBe(true);
      await api()
        .get(`/api/v1/portal/activities/${draft.id}`)
        .set(PORTAL, memberId)
        .expect(404);

      const published = await publishedActivity();
      const copy = await api()
        .post(`/api/v1/activities/${published.id}/duplicate`)
        .expect(201);
      const duplicate = (
        copy.body as Envelope<ActivityDetail & { startsAt: string | null }>
      ).data;
      expect(duplicate.status).toBe('DRAFT');
      expect(duplicate.startsAt).toBeNull();
      expect(duplicate.ticketTypes).toHaveLength(2);

      await api().delete(`/api/v1/activities/${draft.id}`).expect(204);
      await api().delete(`/api/v1/activities/${published.id}`).expect(409);
    });

    it('com vendas: não se altera o preço de tipos vendidos; local muda e avisa os compradores', async () => {
      const act = await publishedActivity();
      const normal = act.ticketTypes[0];
      await sell({
        activityId: act.id,
        items: [{ ticketTypeId: normal.id, quantity: 1 }],
      }).expect(201);

      const detail = await activity(act.id);
      expect(detail.editMode).toBe('WITH_SALES');
      const body = activityBody();
      const keep = {
        ...body,
        title: ((await activity(act.id)) as unknown as { title: string }).title,
        startsAt: (detail as unknown as { startsAt: string }).startsAt,
        endsAt: (detail as unknown as { endsAt: string }).endsAt,
        salesStartAt: detail.salesStartAt,
        salesEndAt: detail.salesEndAt,
        ticketTypes: detail.ticketTypes.map((t, i) => ({
          ...body.ticketTypes[i],
          id: t.id,
        })),
      };
      const locked = await api()
        .put(`/api/v1/activities/${act.id}`)
        .send({
          ...keep,
          ticketTypes: [
            { ...keep.ticketTypes[0], price: 1 },
            keep.ticketTypes[1],
          ],
        })
        .expect(422);
      expect((locked.body as Problem).errors).toHaveProperty([
        'ticketTypes.0.price',
      ]);

      const moved = await api()
        .put(`/api/v1/activities/${act.id}`)
        .send({ ...keep, location: 'Novo local' })
        .expect(200);
      expect(
        (moved.body as Envelope<{ warning: string }>).data.warning,
      ).toMatch(/1 comprador será notificado/);
    });
  });

  describe('UC-14 — vender ingressos (Administrador)', () => {
    it('venda a externo: pendente, sem ingressos; na confirmação emite um por unidade + recibo', async () => {
      const act = await publishedActivity();
      const res = await sell({
        activityId: act.id,
        items: [{ ticketTypeId: act.ticketTypes[0].id, quantity: 3 }],
        expectedTotal: 6000,
      }).expect(201);
      const payment = (res.body as Envelope<{ payment: Payment }>).data.payment;
      expect(payment.status).toBe('PENDING');
      expect(payment.tickets).toEqual([]);
      await api().get(`/api/v1/payments/${payment.id}/tickets/pdf`).expect(404);
      expect((await activity(act.id)).ticketsSold).toBe(3);

      const confirmed = await confirm(payment.id);
      expect(confirmed.tickets).toHaveLength(3);
      expect(confirmed.tickets[0].number).toMatch(/^ING \d{4}\/\d{6}$/);
      expect(confirmed.receipt?.number).toMatch(/^RC /);
      const pdf = await api()
        .get(`/api/v1/payments/${payment.id}/tickets/pdf`)
        .expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');

      // Um externo não cria ficha nem conta (critério 3).
      const [{ member_id }] = await sql<{ member_id: string | null }>(
        'SELECT member_id FROM payments WHERE id = $1',
        [payment.id],
      );
      expect(member_id).toBeNull();
    });

    it('sem overbooking: duas vendas em simultâneo para os últimos lugares (critério 1)', async () => {
      const act = await publishedActivity({ capacity: 3 });
      const item = [{ ticketTypeId: act.ticketTypes[0].id, quantity: 2 }];
      const results = await Promise.all([
        sell({ activityId: act.id, items: item }),
        sell({ activityId: act.id, items: item }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const rejected = results.find((r) => r.status === 409)!;
      expect(['TICKETS_UNAVAILABLE', 'VALIDATION_FAILED']).toContain(
        (rejected.body as Problem).title,
      );
      expect((await activity(act.id)).ticketsSold).toBe(2);
    });

    it('tipos exclusivos para associados não se vendem a externos (com o motivo)', async () => {
      const act = await publishedActivity({
        ticketTypes: [
          {
            name: 'Associado',
            price: 1000,
            quantity: null,
            membersOnly: true,
            requiresDuesUpToDate: false,
            active: true,
          },
        ],
      });
      const res = await sell({
        activityId: act.id,
        items: [{ ticketTypeId: act.ticketTypes[0].id, quantity: 1 }],
      }).expect(422);
      expect(
        (res.body as Problem).errors?.[`items.${act.ticketTypes[0].id}`],
      ).toEqual(['Exclusivo para associados.']);
    });
  });

  describe('UC-15 — comprar no portal', () => {
    it('reserva → comprovativo → confirmação; fora da fila enquanto não há comprovativo', async () => {
      const memberId = await newMember();
      const otherId = await newMember();
      const act = await publishedActivity();
      const countBefore = (
        (await api().get('/api/v1/payments/pending/count').expect(200))
          .body as Envelope<{
          count: number;
        }>
      ).data.count;

      const reserved = await api()
        .post('/api/v1/portal/tickets/reservations')
        .set(PORTAL, memberId)
        .send({
          activityId: act.id,
          items: [{ ticketTypeId: act.ticketTypes[0].id, quantity: 2 }],
          expectedTotal: 4000,
        })
        .expect(201);
      const payment = (reserved.body as Envelope<{ payment: Payment }>).data
        .payment;
      expect(payment.awaitingProof).toBe(true);
      expect(payment.method).toBeNull();
      expect(payment.reservationExpiresAt).not.toBeNull();
      expect((await activity(act.id)).ticketsSold).toBe(2);
      const countAfter = (
        (await api().get('/api/v1/payments/pending/count').expect(200))
          .body as Envelope<{
          count: number;
        }>
      ).data.count;
      expect(countAfter).toBe(countBefore);
      await api()
        .post(`/api/v1/payments/${payment.id}/confirm`)
        .send({})
        .expect(409);

      const info = await api()
        .get(`/api/v1/portal/tickets/${payment.id}/payment-info`)
        .set(PORTAL, memberId)
        .expect(200);
      expect(
        (info.body as Envelope<{ suggestedReference: string }>).data
          .suggestedReference,
      ).toMatch(/^LADHA-ACT[0-9A-F]{6}-\d{6}$/);
      await api()
        .get(`/api/v1/portal/tickets/${payment.id}/payment-info`)
        .set(PORTAL, otherId)
        .expect(404);

      await api()
        .post(`/api/v1/portal/tickets/${payment.id}/proof`)
        .set(PORTAL, memberId)
        .field(
          'data',
          JSON.stringify({
            method: 'MULTICAIXA_EXPRESS',
            paidAt: new Date().toISOString().slice(0, 10),
            reference: `MCX-${letters()}`,
          }),
        )
        .attach('proof', proofPng, 'comprovativo.png')
        .expect(201);
      const confirmed = await confirm(payment.id);
      expect(confirmed.tickets).toHaveLength(2);

      const mine = await api()
        .get('/api/v1/portal/tickets')
        .set(PORTAL, memberId)
        .expect(200);
      const groups = (
        mine.body as Envelope<{ purchases: { state: string }[] }[]>
      ).data;
      expect(groups[0].purchases[0].state).toBe('ISSUED');
      await api()
        .get(`/api/v1/portal/tickets/${payment.id}/pdf`)
        .set(PORTAL, memberId)
        .expect(200);
      // Critério 5: um associado só vê os seus ingressos.
      await api()
        .get(`/api/v1/portal/tickets/${payment.id}/pdf`)
        .set(PORTAL, otherId)
        .expect(404);
    });

    it('reserva sem comprovativo expira e liberta os lugares (A1)', async () => {
      const memberId = await newMember();
      const act = await publishedActivity();
      const res = await api()
        .post('/api/v1/portal/tickets/reservations')
        .set(PORTAL, memberId)
        .send({
          activityId: act.id,
          items: [{ ticketTypeId: act.ticketTypes[0].id, quantity: 4 }],
        })
        .expect(201);
      const payment = (res.body as Envelope<{ payment: Payment }>).data.payment;
      await sql(
        `UPDATE payments SET reservation_expires_at = NOW() - interval '1 minute' WHERE id = $1`,
        [payment.id],
      );
      expect(
        await app.get(ExpireReservationsUseCase).execute(),
      ).toBeGreaterThanOrEqual(1);
      const [{ status }] = await sql<{ status: string }>(
        'SELECT status FROM payments WHERE id = $1',
        [payment.id],
      );
      expect(status).toBe('EXPIRED');
      expect((await activity(act.id)).ticketsSold).toBe(0);
    });

    it('associado suspenso vê as actividades mas não compra (A5); gratuito sem pagamento (A3)', async () => {
      const memberId = await newMember();
      const act = await publishedActivity();
      const free = await api()
        .post('/api/v1/portal/tickets/reservations')
        .set(PORTAL, memberId)
        .send({
          activityId: act.id,
          items: [{ ticketTypeId: act.ticketTypes[1].id, quantity: 1 }],
        })
        .expect(201);
      const freePayment = (free.body as Envelope<{ payment: Payment }>).data
        .payment;
      expect(freePayment.awaitingProof).toBe(false);
      expect(freePayment.total).toBe(0);
      const confirmed = await confirm(freePayment.id);
      expect(confirmed.receipt).toBeNull();
      expect(confirmed.tickets).toHaveLength(1);

      await api()
        .post(`/api/v1/members/${memberId}/status`)
        .send({
          status: 'SUSPENDED',
          reason: 'Suspensão de teste e2e.',
          effectiveDate: new Date().toISOString().slice(0, 10),
        })
        .expect((res) => expect(res.status).toBeLessThan(300));
      const detail = await api()
        .get(`/api/v1/portal/activities/${act.id}`)
        .set(PORTAL, memberId)
        .expect(200);
      const data = (
        detail.body as Envelope<{ canBuy: boolean; cannotBuyReason: string }>
      ).data;
      expect(data.canBuy).toBe(false);
      expect(data.cannotBuyReason).toMatch(/suspensa/);
      await api()
        .post('/api/v1/portal/tickets/reservations')
        .set(PORTAL, memberId)
        .send({
          activityId: act.id,
          items: [{ ticketTypeId: act.ticketTypes[0].id, quantity: 1 }],
        })
        .expect(422);
    });
  });

  describe('UC-16 — cancelamento e reembolsos', () => {
    it('cancela: pendentes rejeitados, confirmados a reembolsar; reembolso e donativo', async () => {
      const act = await publishedActivity();
      const typeId = act.ticketTypes[0].id;
      const pending = (
        (
          await sell({
            activityId: act.id,
            items: [{ ticketTypeId: typeId, quantity: 1 }],
          }).expect(201)
        ).body as Envelope<{ payment: Payment }>
      ).data.payment;
      const toRefund = (
        (
          await sell({
            activityId: act.id,
            items: [{ ticketTypeId: typeId, quantity: 2 }],
            confirmNow: true,
          }).expect(201)
        ).body as Envelope<{ payment: Payment }>
      ).data.payment;
      const toDonate = (
        (
          await sell({
            activityId: act.id,
            items: [{ ticketTypeId: typeId, quantity: 1 }],
            confirmNow: true,
          }).expect(201)
        ).body as Envelope<{ payment: Payment }>
      ).data.payment;

      const impact = await api()
        .get(`/api/v1/activities/${act.id}/cancellation-impact`)
        .expect(200);
      expect(
        (impact.body as Envelope<Record<string, number>>).data,
      ).toMatchObject({
        issuedTickets: 3,
        confirmedAmount: 6000,
        pendingPurchases: 1,
      });

      await api()
        .post(`/api/v1/activities/${act.id}/cancel`)
        .send({ reason: 'curto' })
        .expect(422);
      const cancelled = await api()
        .post(`/api/v1/activities/${act.id}/cancel`)
        .send({ reason: 'Chuva intensa prevista para o dia.' })
        .expect(200);
      expect(
        (cancelled.body as Envelope<{ rejected: number; toRefund: number }>)
          .data,
      ).toMatchObject({
        rejected: 1,
        toRefund: 2,
      });
      const rows = await sql<{ id: string; status: string }>(
        'SELECT id, status FROM payments WHERE id = ANY($1)',
        [[pending.id, toRefund.id, toDonate.id]],
      );
      const byId = Object.fromEntries(rows.map((r) => [r.id, r.status]));
      expect(byId[pending.id]).toBe('REJECTED');
      expect(byId[toRefund.id]).toBe('TO_REFUND');
      // Critério 1: sem vendas depois do cancelamento.
      await sell({
        activityId: act.id,
        items: [{ ticketTypeId: typeId, quantity: 1 }],
      }).expect(422);

      const refunded = await api()
        .post(`/api/v1/payments/${toRefund.id}/refund`)
        .field(
          'data',
          JSON.stringify({
            method: 'CASH',
            date: new Date().toISOString().slice(0, 10),
          }),
        )
        .expect(200);
      const refundedPayment = (refunded.body as Envelope<Payment>).data;
      expect(refundedPayment.status).toBe('REFUNDED');
      expect(refundedPayment.receipt?.status).toBe('REFUNDED');
      expect(
        refundedPayment.tickets.every((t) => t.status === 'REFUNDED'),
      ).toBe(true);

      const donated = await api()
        .post(`/api/v1/payments/${toDonate.id}/donation`)
        .send({ note: 'O comprador aceitou por telefone.' })
        .expect(200);
      expect((donated.body as Envelope<Payment>).data.status).toBe('CONFIRMED');

      const summary = await api()
        .get(`/api/v1/activities/${act.id}/financial-summary`)
        .expect(200);
      expect(
        (summary.body as Envelope<{ totals: Record<string, number> }>).data
          .totals,
      ).toMatchObject({
        refundedAmount: 4000,
        donationAmount: 2000,
        confirmedAmount: 0,
      });
    });

    it('a BD recusa apagar ingressos ou alterar o seu conteúdo (RN-07)', async () => {
      const [ticket] = await sql<{ id: string }>(
        'SELECT id FROM tickets LIMIT 1',
      );
      await expect(
        sql('DELETE FROM tickets WHERE id = $1', [ticket.id]),
      ).rejects.toThrow();
      await expect(
        sql(`UPDATE tickets SET holder_name = 'Outro' WHERE id = $1`, [
          ticket.id,
        ]),
      ).rejects.toThrow(/immutable/);
    });
  });
});
