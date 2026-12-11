import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Client } from 'pg';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { testDatabaseUrl } from './setup/test-database';

interface Envelope<T> {
  data: T;
}
interface Section {
  title: string | null;
  columns: { key: string; kind: string }[];
  rows: Record<string, string | number | null>[];
  totals: Record<string, string | number | null> | null;
  rowCount: number;
}
interface Report {
  code: string;
  title: string;
  filters: { label: string; value: string }[];
  summary: { label: string; value: number | string | null }[];
  sections: Section[];
}
interface Catalog {
  reports: { code: string; filters: string[] }[];
  activities: { id: string }[];
  years: number[];
}

const CODES = ['R-01', 'R-02', 'R-03', 'R-04', 'R-05', 'R-06', 'R-07', 'R-08'];

describe('Relatórios — UC-17 R-01 a R-08 (e2e)', () => {
  let app: INestApplication<App>;
  let catalog: Catalog;
  const api = () => request(app.getHttpServer());

  async function report(code: string, query = ''): Promise<Report> {
    const res = await api().get(`/api/v1/reports/${code}${query}`).expect(200);
    return (res.body as Envelope<Report>).data;
  }

  beforeAll(async () => {
    app = await NestFactory.create<INestApplication<App>>(AppModule, {
      logger: false,
    });
    configureApp(app);
    await app.init();
    const res = await api().get('/api/v1/reports').expect(200);
    catalog = (res.body as Envelope<Catalog>).data;
  });

  afterAll(async () => {
    await app.close();
  });

  it('catálogo com os 8 relatórios e as opções dos filtros', () => {
    expect(catalog.reports.map((r) => r.code)).toEqual(CODES);
    expect(catalog.activities.length).toBeGreaterThan(0);
    expect(catalog.years.length).toBeGreaterThan(0);
  });

  it('todos os relatórios têm pré-visualização; R-06 exige a actividade', async () => {
    for (const code of CODES.filter((c) => c !== 'R-06')) {
      const r = await report(code);
      expect(r.code).toBe(code);
      expect(r.sections.length).toBeGreaterThan(0);
    }
    await api().get('/api/v1/reports/R-06').expect(422);
    const sales = await report(
      'R-06',
      `?activityId=${catalog.activities[0].id}`,
    );
    expect(sales.sections.map((s) => s.title)).toEqual([
      'Por tipo de ingresso',
      'Compradores',
    ]);
    await api().get('/api/v1/reports/R-99').expect(400);
  });

  it('critério 1: a receita do mês do dashboard bate certo com o R-04', async () => {
    const dashboard = await api().get('/api/v1/dashboard/summary').expect(200);
    const kpi = (
      dashboard.body as Envelope<{ confirmedRevenue: { current: number } }>
    ).data.confirmedRevenue.current;
    const revenue = await report('R-04');
    const total = revenue.summary.find(
      (s) => s.label === 'Total confirmado',
    )?.value;
    expect(total).toBe(kpi);
    // Totais por tipo e por método somam o total.
    const [byType, byMethod] = revenue.sections;
    expect(byType.totals?.total).toBe(kpi);
    expect(byMethod.totals?.total).toBe(kpi);
  });

  it('R-01: sem dados de saúde; R-02: matriz de 12 meses com totais por coluna', async () => {
    const members = await report('R-01', '?status=ACTIVE');
    const keys = members.sections[0].columns.map((c) => c.key);
    expect(keys).not.toContain('conditions');
    expect(members.filters).toEqual([{ label: 'Estado', value: 'Activo' }]);

    const year = new Date().getUTCFullYear();
    const map = await report('R-02', `?year=${year}`);
    const section = map.sections[0];
    expect(section.columns.filter((c) => c.kind === 'dues')).toHaveLength(12);
    const monthSum = Array.from({ length: 12 }, (_, i) =>
      Number(section.totals?.[`m${i + 1}`] ?? 0),
    ).reduce((a, b) => a + b, 0);
    expect(Math.round(monthSum * 100) / 100).toBe(section.totals?.total);
  });

  it('classificação clínica: filtro em R-01, R-02 e R-03', async () => {
    for (const code of ['R-01', 'R-02', 'R-03']) {
      expect(catalog.reports.find((r) => r.code === code)?.filters).toContain(
        'clinicalSeverity',
      );
    }
    const provinces = (
      (await api().get('/api/v1/locations/provinces').expect(200))
        .body as Envelope<{ id: number; municipalities: { id: number }[] }[]>
    ).data;
    const province = provinces.find((p) => p.municipalities.length > 0)!;
    const letters = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Relatorio Moderada ${letters}`;
    await api()
      .post('/api/v1/members')
      .send({
        fullName: name,
        birthDate: '1992-02-02',
        nationality: 'AO',
        address: 'Rua do teste, 3',
        provinceId: province.id,
        municipalityId: province.municipalities[0].id,
        phone: '923 777 888',
        email: `relatorio.${Date.now()}@exemplo.ao`,
        occupation: 'WORKER',
        familyHemophilia: false,
        familySickleCell: false,
        conditions: ['HEMOPHILIA_B'],
        clinicalSeverity: 'MODERATE',
        healthDataConsent: true,
      })
      .expect(201);

    const q = `?search=${encodeURIComponent(name)}`;
    const moderate = await report('R-01', `${q}&clinicalSeverity=MODERATE`);
    expect(moderate.sections[0].rows.map((r) => r.name)).toEqual([name]);
    expect(moderate.filters).toContainEqual({
      label: 'Classificação clínica',
      value: 'Moderada',
    });
    const severe = await report('R-01', `${q}&clinicalSeverity=SEVERE`);
    expect(severe.sections[0].rows).toHaveLength(0);

    const year = new Date().getUTCFullYear();
    const map = await report('R-02', `?year=${year}&clinicalSeverity=MODERATE`);
    expect(map.sections[0].rows.some((r) => r.name === name)).toBe(true);
    expect(map.filters).toContainEqual({
      label: 'Classificação clínica',
      value: 'Moderada',
    });
    const arrears = await report('R-03', '?clinicalSeverity=MILD');
    expect(arrears.filters).toContainEqual({
      label: 'Classificação clínica',
      value: 'Ligeira',
    });
    await api().get('/api/v1/reports/R-01?clinicalSeverity=XX').expect(400);
  });

  it('R-03 filtra pelo mínimo de meses; R-08 lista rejeitados e anulados do período', async () => {
    const arrears = await report('R-03', '?minMonths=3');
    expect(arrears.sections[0].rows.every((r) => Number(r.months) >= 3)).toBe(
      true,
    );
    const rejected = await report('R-08', '?from=2020-01-01');
    expect(
      rejected.sections[0].rows.some((r) => r.status === 'Rejeitado'),
    ).toBe(true);
  });

  it('exporta CSV e PDF e regista cada exportação na auditoria', async () => {
    const csv = await api()
      .get('/api/v1/reports/R-05/export?format=csv')
      .expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('R-05 Recibos emitidos');
    const pdf = await api()
      .get('/api/v1/reports/R-04/export?format=pdf')
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    const client = new Client({ connectionString: testDatabaseUrl() });
    await client.connect();
    try {
      const rows = await client.query<{ entity_id: string }>(
        `SELECT entity_id FROM audit_logs WHERE action = 'REPORT_EXPORTED'`,
      );
      expect(rows.rows.map((r) => r.entity_id)).toEqual(
        expect.arrayContaining(['R-04', 'R-05']),
      );
    } finally {
      await client.end();
    }
  });
});
