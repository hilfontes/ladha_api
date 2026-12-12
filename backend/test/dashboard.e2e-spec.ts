import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

interface Envelope<T> {
  data: T;
  timestamp: string;
  path: string;
}

describe('Dashboard API (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    // NestFactory (e não Test.createTestingModule): o ServeStaticModule escolhe o
    // loader quando os providers são criados, e o TestingModule cria-os antes de
    // existir adaptador HTTP — o que desligaria /uploads só nos testes.
    app = await NestFactory.create<INestApplication<App>>(AppModule, {
      logger: false,
    });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/dashboard/summary devolve os KPIs no envelope padrão', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .expect(200);
    const body = res.body as Envelope<{
      members: { active: number; upToDateRate: number };
      pendingPayments: { count: number };
    }>;
    expect(body.path).toBe('/api/v1/dashboard/summary');
    expect(body.data.members.active).toBeGreaterThan(0);
    expect(body.data.members.upToDateRate).toBeGreaterThanOrEqual(0);
    expect(body.data.members.upToDateRate).toBeLessThanOrEqual(1);
    expect(body.data.pendingPayments.count).toBeGreaterThan(0);
  });

  it('GET /api/v1/payments filtra por estado e pagina', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/payments')
      .query({ status: 'PENDING', limit: 2 })
      .expect(200);
    const body = res.body as Envelope<{
      items: { status: string; receiptNumber: string | null }[];
      limit: number;
    }>;
    expect(body.data.limit).toBe(2);
    expect(body.data.items.length).toBeLessThanOrEqual(2);
    for (const item of body.data.items) {
      expect(item.status).toBe('PENDING');
      expect(item.receiptNumber).toBeNull();
    }
  });

  it('GET /api/v1/payments rejeita filtros inválidos com Problem Details', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/payments')
      .query({ status: 'PAGO' })
      .expect(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('GET /api/v1/activities/featured não inclui rascunhos', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/activities/featured')
      .expect(200);
    const body = res.body as Envelope<{ id: string; status: string }[]>;
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data.every((a) => a.status !== 'DRAFT')).toBe(true);
  });

  it('GET /api/v1/activities/carousel (site público): só com cartaz e só dados públicos', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/activities/carousel')
      .expect(200);
    const body = res.body as Envelope<Record<string, unknown>[]>;
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data.length).toBeLessThanOrEqual(6);
    for (const activity of body.data) {
      expect(activity.posterUrl).toMatch(/^\/uploads\//);
      expect(['PUBLISHED', 'SALES_CLOSED', 'COMPLETED']).toContain(
        activity.status,
      );
      expect(activity).not.toHaveProperty('ticketsSold');
      expect(activity).not.toHaveProperty('ticketTypes');
    }
  });

  it('GET /api/v1/activities/:id devolve 404 para id inexistente', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/activities/nao-existe')
      .expect(404);
  });

  it('serve o cartaz da actividade em /uploads', async () => {
    await request(app.getHttpServer())
      .get('/uploads/activities/seminario-hematologia-benguela-2026.jpg')
      .expect(200)
      .expect('content-type', /image\/jpeg/);
  });
});
