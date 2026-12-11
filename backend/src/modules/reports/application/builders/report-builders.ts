import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { formatCalendarDate } from '@/shared/domain/calendar';
import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { ACTIVITY_LABELS } from '@/modules/activities/application/activity-labels';
import { ActivityDetailLoader } from '@/modules/activities/application/services/activity-detail.loader';
import {
  type ILocationRepository,
  LOCATION_REPOSITORY,
} from '@/modules/locations/domain/interfaces/location-repository.interface';
import {
  matchesDuesStatus,
  toSearchCriteria,
} from '@/modules/members/application/use-cases/list-members/list-members.use-case';
import { MEMBER_LABELS } from '@/modules/members/application/member-labels';
import { Member } from '@/modules/members/domain/entities/member.entity';
import {
  DUES_POLICY,
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '@/modules/members/domain/interfaces/member-repository.interface';
import { DuesPolicy } from '@/modules/members/domain/value-objects/dues-policy.vo';
import { PAYMENT_LABELS } from '@/modules/payments/application/payment-labels';
import { describePayment } from '@/modules/payments/application/mappers/payment-description';
import {
  PaymentLineType,
  PaymentMethod,
  ReceiptStatus,
} from '@/modules/payments/domain/enums/payment.enums';
import {
  BILLING_CATALOG,
  type IBillingCatalog,
  type IReceiptRepository,
  RECEIPT_REPOSITORY,
} from '@/modules/payments/domain/interfaces/payment-repository.interface';
import {
  GetActivitySalesUseCase,
  GetFinancialSummaryUseCase,
} from '@/modules/tickets/application/use-cases/activity-sales.use-cases';
import { MemberMovement, ReportQueryDto } from '../dtos/report-query.dto';
import {
  type IReportsReadRepository,
  REPORTS_READ_REPOSITORY,
} from '../ports/reports-read.port';
import {
  AppliedFilter,
  ReportCode,
  ReportColumn,
  ReportResult,
  ReportRow,
  section,
  sumKz,
} from '../report.types';
import { periodLabel, reportPeriod } from './report-period';

const MONTHS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const MOVEMENT_LABEL: Record<MemberMovement, string> = {
  ADMISSION: 'Admissão',
  SUSPENSION: 'Suspensão',
  INACTIVATION: 'Inactivação',
  REACTIVATION: 'Reactivação',
};

const col = (
  key: string,
  label: string,
  kind: ReportColumn['kind'] = 'text',
): ReportColumn => ({ key, label, kind });

const memberNo = (n: number | null) =>
  n === null ? null : String(n).padStart(6, '0');

/** Títulos e descrições do catálogo (ECR-29). */
export const REPORT_CATALOG: Record<
  ReportCode,
  { title: string; description: string; filters: string[] }
> = {
  [ReportCode.MEMBERS]: {
    title: 'Lista de associados',
    description:
      'Nº, nome, contactos, estado, situação profissional, província, admissão e situação de quotas. Sem dados de saúde (RN-09).',
    filters: [
      'search',
      'status',
      'duesStatus',
      'occupation',
      'causeLink',
      'clinicalSeverity',
      'provinceId',
      'admittedFrom',
      'admittedTo',
    ],
  },
  [ReportCode.DUES_MAP]: {
    title: 'Mapa de quotas',
    description:
      'Associado × mês (12 meses) com o estado de cada quota e os valores pagos, com totais por linha e por coluna.',
    filters: ['year', 'memberStatus', 'occupation', 'clinicalSeverity'],
  },
  [ReportCode.ARREARS]: {
    title: 'Associados em atraso',
    description:
      'Meses em atraso, valor em dívida (pela tabela em vigor em cada mês) e último pagamento.',
    filters: ['minMonths', 'provinceId', 'clinicalSeverity'],
  },
  [ReportCode.REVENUE]: {
    title: 'Receitas',
    description:
      'Pagamentos confirmados no período, com totais por tipo e por método.',
    filters: ['from', 'to', 'type', 'method', 'accountId'],
  },
  [ReportCode.RECEIPTS]: {
    title: 'Recibos emitidos',
    description:
      'Numeração, estado (válido, anulado, reembolsado) e valor dos recibos emitidos no período.',
    filters: ['from', 'to', 'receiptStatus'],
  },
  [ReportCode.ACTIVITY_SALES]: {
    title: 'Vendas por actividade',
    description:
      'Por tipo de ingresso: vendidos, pendentes, receita confirmada e reembolsos; lista de compradores.',
    filters: ['activityId'],
  },
  [ReportCode.MEMBER_MOVEMENTS]: {
    title: 'Movimentos de associados',
    description:
      'Admissões, suspensões, inactivações e reactivações no período.',
    filters: ['from', 'to', 'movement'],
  },
  [ReportCode.REJECTED_VOIDED]: {
    title: 'Pagamentos rejeitados e anulados',
    description:
      'Data, pagador, valor, motivo e responsável das rejeições e anulações do período.',
    filters: ['from', 'to'],
  },
};

/** Constrói os relatórios R-01 a R-08 (dados sempre calculados no servidor). */
@Injectable()
export class ReportBuilders {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(DUES_POLICY) private readonly policy: DuesPolicy,
    @Inject(BILLING_CATALOG) private readonly catalog: IBillingCatalog,
    @Inject(RECEIPT_REPOSITORY) private readonly receipts: IReceiptRepository,
    @Inject(LOCATION_REPOSITORY)
    private readonly locations: ILocationRepository,
    @Inject(REPORTS_READ_REPOSITORY)
    private readonly read: IReportsReadRepository,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly activities: ActivityDetailLoader,
    private readonly activitySales: GetActivitySalesUseCase,
    private readonly financialSummary: GetFinancialSummaryUseCase,
  ) {}

  build(code: ReportCode, query: ReportQueryDto): Promise<ReportResult> {
    switch (code) {
      case ReportCode.MEMBERS:
        return this.members01(query);
      case ReportCode.DUES_MAP:
        return this.duesMap02(query);
      case ReportCode.ARREARS:
        return this.arrears03(query);
      case ReportCode.REVENUE:
        return this.revenue04(query);
      case ReportCode.RECEIPTS:
        return this.receipts05(query);
      case ReportCode.ACTIVITY_SALES:
        return this.activitySales06(query);
      case ReportCode.MEMBER_MOVEMENTS:
        return this.movements07(query);
      case ReportCode.REJECTED_VOIDED:
        return this.rejected08(query);
    }
  }

  private base(
    code: ReportCode,
    filters: AppliedFilter[],
    landscape = false,
  ): ReportResult {
    return {
      code,
      title: `${code} ${REPORT_CATALOG[code].title}`,
      description: REPORT_CATALOG[code].description,
      generatedAt: this.clock.now(),
      filters,
      summary: [],
      sections: [],
      notes: [],
      landscape,
    };
  }

  // ─── R-01 Lista de associados ──────────────────────────────────────────

  private async members01(q: ReportQueryDto): Promise<ReportResult> {
    const now = this.clock.now();
    let records = await this.members.findAllMatching(toSearchCriteria(q));
    if (q.duesStatus) {
      records = records.filter((r) =>
        matchesDuesStatus(r.member, q.duesStatus!, now, this.policy),
      );
    }
    records.sort((a, b) => a.member.memberNumber - b.member.memberNumber);
    const filters: AppliedFilter[] = [];
    if (q.search) filters.push({ label: 'Pesquisa', value: q.search });
    if (q.status)
      filters.push({ label: 'Estado', value: MEMBER_LABELS.status[q.status] });
    if (q.duesStatus)
      filters.push({
        label: 'Quotas',
        value: MEMBER_LABELS.duesStatus[q.duesStatus],
      });
    if (q.occupation)
      filters.push({
        label: 'Situação profissional',
        value: MEMBER_LABELS.occupation[q.occupation],
      });
    if (q.causeLink)
      filters.push({
        label: 'Ligação à causa',
        value: MEMBER_LABELS.causeLink[q.causeLink],
      });
    if (q.clinicalSeverity)
      filters.push({
        label: 'Classificação clínica',
        value: MEMBER_LABELS.clinicalSeverity[q.clinicalSeverity],
      });
    await this.pushProvince(filters, q.provinceId);
    if (q.admittedFrom || q.admittedTo)
      filters.push({
        label: 'Admissão',
        value: `${q.admittedFrom ?? '…'} a ${q.admittedTo ?? '…'}`,
      });

    const result = this.base(ReportCode.MEMBERS, filters, true);
    let upToDate = 0;
    const rows: ReportRow[] = records.map((record) => {
      const { member } = record;
      const dues = member.duesSituation(now, this.policy);
      if (dues.isUpToDate) upToDate += 1;
      return {
        number: memberNo(member.memberNumber),
        name: member.fullName,
        phone: member.profile.phone.value,
        email: member.profile.email?.value ?? null,
        status: MEMBER_LABELS.status[member.status],
        occupation: MEMBER_LABELS.occupation[member.profile.occupation],
        province: `${record.provinceName} / ${record.municipalityName}`,
        admission: formatCalendarDate(member.admissionDate),
        dues: duesLabel(dues),
      };
    });
    result.summary = [
      { label: 'Associados', value: rows.length, kind: 'number' },
      { label: 'Em dia', value: upToDate, kind: 'number' },
      { label: 'Em atraso', value: rows.length - upToDate, kind: 'number' },
    ];
    result.sections = [
      section(
        [
          col('number', 'Nº'),
          col('name', 'Nome'),
          col('phone', 'Telefone'),
          col('email', 'Email'),
          col('status', 'Estado'),
          col('occupation', 'Sit. profissional'),
          col('province', 'Província / município'),
          col('admission', 'Admissão', 'date'),
          col('dues', 'Quotas'),
        ],
        rows,
      ),
    ];
    result.notes.push(
      'Dados de saúde excluídos (RN-09). Para os incluir, use a exportação da lista de associados com motivo.',
    );
    return result;
  }

  // ─── R-02 Mapa de quotas ──────────────────────────────────────────────

  private async duesMap02(q: ReportQueryDto): Promise<ReportResult> {
    const now = this.clock.now();
    const year = q.year ?? YearMonth.fromDate(now).year;
    const records = (
      await this.members.findAllMatching({
        status: q.memberStatus,
        occupation: q.occupation,
        clinicalSeverity: q.clinicalSeverity,
      })
    )
      .filter((r) => r.member.admissionMonth.year <= year)
      .sort((a, b) => a.member.memberNumber - b.member.memberNumber);
    const paid = await this.read.paidDues(year);
    const paidBy = new Map<string, number>();
    for (const cell of paid)
      paidBy.set(`${cell.memberId}|${cell.month}`, cell.amount);

    const filters: AppliedFilter[] = [{ label: 'Ano', value: String(year) }];
    if (q.memberStatus)
      filters.push({
        label: 'Estado',
        value: MEMBER_LABELS.status[q.memberStatus],
      });
    if (q.occupation)
      filters.push({
        label: 'Situação profissional',
        value: MEMBER_LABELS.occupation[q.occupation],
      });
    if (q.clinicalSeverity)
      filters.push({
        label: 'Classificação clínica',
        value: MEMBER_LABELS.clinicalSeverity[q.clinicalSeverity],
      });
    const result = this.base(ReportCode.DUES_MAP, filters, true);

    const monthTotals = Array.from({ length: 12 }, () => 0);
    let paidCells = 0;
    let overdueCells = 0;
    const rows: ReportRow[] = records.map(({ member }) => {
      const overdue = new Set(
        member.overdueMonthList(now, this.policy).map((m) => m.toString()),
      );
      const row: ReportRow = {
        number: memberNo(member.memberNumber),
        name: member.fullName,
      };
      const amounts: number[] = [];
      for (let i = 1; i <= 12; i += 1) {
        const month = YearMonth.of(year, i);
        const amount = paidBy.get(`${member.id}|${i}`) ?? 0;
        amounts.push(amount);
        monthTotals[i - 1] = sumKz([monthTotals[i - 1], amount]);
        const cell = this.duesCell(member, month, overdue);
        if (cell === 'PAID') paidCells += 1;
        if (cell === 'OVERDUE') overdueCells += 1;
        row[`m${i}`] = cell;
      }
      row.total = sumKz(amounts);
      return row;
    });

    const totals: ReportRow = { number: null, name: 'Total pago (Kz)' };
    monthTotals.forEach((value, i) => (totals[`m${i + 1}`] = value));
    totals.total = sumKz(monthTotals);
    result.summary = [
      { label: 'Associados', value: rows.length, kind: 'number' },
      { label: 'Quotas pagas', value: paidCells, kind: 'number' },
      { label: 'Quotas em atraso', value: overdueCells, kind: 'number' },
      { label: 'Total pago no ano', value: totals.total, kind: 'money' },
    ];
    result.sections = [
      section(
        [
          col('number', 'Nº'),
          col('name', 'Associado'),
          ...MONTHS.map((label, i) => col(`m${i + 1}`, label, 'dues')),
          col('total', 'Total pago', 'money'),
        ],
        rows,
        { totals },
      ),
    ];
    result.notes.push(
      'Legenda: ✓ paga · … por confirmar · ✗ em atraso · · por vencer · – suspensão/inactivo. Os totais por coluna são os valores pagos em cada mês (quotas confirmadas). Os meses regularizados antes do sistema (migração das fichas em papel) aparecem como pagos, sem valor.',
    );
    return result;
  }

  private duesCell(
    member: Member,
    month: YearMonth,
    overdue: Set<string>,
  ): string {
    if (month.isBefore(member.admissionMonth)) return 'NA';
    const state = member.dueMonthState(month);
    if (state === 'PAID') return 'PAID';
    if (state === 'PENDING') return 'PENDING';
    if (state === 'PAUSED') return 'PAUSED';
    if (overdue.has(month.toString())) return 'OVERDUE';
    // Em aberto mas ainda não vencido (ou dentro do período de graça).
    return 'OPEN';
  }

  // ─── R-03 Associados em atraso ─────────────────────────────────────────

  private async arrears03(q: ReportQueryDto): Promise<ReportResult> {
    const now = this.clock.now();
    const minMonths = q.minMonths ?? 1;
    const schedule = await this.catalog.feeSchedule();
    const records = await this.members.findAllMatching({
      provinceId: q.provinceId,
      clinicalSeverity: q.clinicalSeverity,
    });
    const filters: AppliedFilter[] = [
      { label: 'Mínimo de meses em atraso', value: String(minMonths) },
    ];
    await this.pushProvince(filters, q.provinceId);
    if (q.clinicalSeverity)
      filters.push({
        label: 'Classificação clínica',
        value: MEMBER_LABELS.clinicalSeverity[q.clinicalSeverity],
      });
    const result = this.base(ReportCode.ARREARS, filters, true);

    let missingTable = false;
    const rows = records
      .map((record) => {
        const { member } = record;
        const months = member.overdueMonthList(now, this.policy);
        const dues = member.duesSituation(now, this.policy);
        let owed = Money.zero();
        for (const month of months) {
          owed = owed.add(
            this.safeAmount(
              () => schedule.monthlyDue(month, member.profile.occupation),
              () => (missingTable = true),
            ),
          );
        }
        if (dues.joiningFeeOverdue) {
          owed = owed.add(
            this.safeAmount(
              () => schedule.joiningFee(member.admissionMonth),
              () => (missingTable = true),
            ),
          );
        }
        return { record, months, dues, owed };
      })
      .filter((r) => r.months.length >= minMonths)
      .sort(
        (a, b) =>
          b.months.length - a.months.length ||
          b.owed.minorUnits - a.owed.minorUnits,
      );

    const tableRows: ReportRow[] = rows.map(
      ({ record, months, dues, owed }) => ({
        number: memberNo(record.member.memberNumber),
        name: record.member.fullName,
        phone: record.member.profile.phone.value,
        status: MEMBER_LABELS.status[record.member.status],
        province: record.provinceName,
        months: months.length,
        period:
          months.length > 0
            ? `${monthName(months[0])} – ${monthName(months[months.length - 1])}`
            : null,
        joiningFee: dues.joiningFeeOverdue ? 'Por pagar' : null,
        owed: owed.toKwanza(),
        lastPayment: record.lastConfirmedPaymentAt
          ? formatCalendarDate(record.lastConfirmedPaymentAt)
          : null,
      }),
    );
    const totalOwed = sumKz(tableRows.map((r) => Number(r.owed)));
    result.summary = [
      {
        label: 'Associados em atraso',
        value: tableRows.length,
        kind: 'number',
      },
      {
        label: 'Meses em atraso',
        value: tableRows.reduce((s, r) => s + Number(r.months), 0),
        kind: 'number',
      },
      { label: 'Valor em dívida', value: totalOwed, kind: 'money' },
    ];
    result.sections = [
      section(
        [
          col('number', 'Nº'),
          col('name', 'Nome'),
          col('phone', 'Telefone'),
          col('status', 'Estado'),
          col('province', 'Província'),
          col('months', 'Meses em atraso', 'number'),
          col('period', 'Período'),
          col('joiningFee', 'Jóia'),
          col('owed', 'Valor em dívida', 'money'),
          col('lastPayment', 'Último pagamento', 'date'),
        ],
        tableRows,
        {
          totals: {
            name: 'Total',
            months: tableRows.reduce((s, r) => s + Number(r.months), 0),
            owed: totalOwed,
          },
        },
      ),
    ];
    if (missingTable) {
      result.notes.push(
        'Alguns meses não têm tabela de valores (UC-06): contam como 0 Kz no valor em dívida.',
      );
    }
    return result;
  }

  private safeAmount(fn: () => Money, onMissing: () => void): Money {
    try {
      return fn();
    } catch {
      onMissing();
      return Money.zero();
    }
  }

  // ─── R-04 Receitas ────────────────────────────────────────────────────

  private async revenue04(q: ReportQueryDto): Promise<ReportResult> {
    const period = reportPeriod(q.from, q.to, this.clock.now());
    const records = await this.read.confirmedPayments({
      from: period.from,
      to: period.to,
      type: q.type,
      method: q.method,
      accountId: q.accountId,
    });
    const filters: AppliedFilter[] = [
      { label: 'Período (confirmação)', value: periodLabel(period) },
    ];
    if (q.type)
      filters.push({ label: 'Tipo', value: PAYMENT_LABELS.lineType[q.type] });
    if (q.method)
      filters.push({ label: 'Método', value: PAYMENT_LABELS.method[q.method] });
    if (q.accountId) {
      const account = (await this.read.bankAccounts()).find(
        (a) => a.id === q.accountId,
      );
      filters.push({
        label: 'Conta de destino',
        value: account?.label ?? q.accountId,
      });
    }
    const result = this.base(ReportCode.REVENUE, filters, true);

    const rows: ReportRow[] = records.map((r) => ({
      date: r.confirmedAt.toISOString(),
      receipt: r.receiptNumber,
      payer:
        r.payerMemberNumber !== null
          ? `${r.payerName} (Nº ${memberNo(r.payerMemberNumber)})`
          : r.payerName,
      description: r.description,
      type: Object.keys(r.byType)
        .map((t) => PAYMENT_LABELS.lineType[t as PaymentLineType])
        .join(' + '),
      method: r.method ? PAYMENT_LABELS.method[r.method] : 'Gratuito',
      account: r.account,
      total: r.total,
    }));
    const total = sumKz(records.map((r) => r.total));

    const byType = Object.values(PaymentLineType).map((type) => ({
      label: PAYMENT_LABELS.lineType[type],
      count: records.filter((r) => r.byType[type] !== undefined).length,
      total: sumKz(records.map((r) => r.byType[type] ?? 0)),
    }));
    const byMethod = [
      ...Object.values(PaymentMethod).map((method) => ({
        label: PAYMENT_LABELS.method[method],
        list: records.filter((r) => r.method === method),
      })),
      {
        label: 'Sem pagamento (gratuitos)',
        list: records.filter((r) => !r.method),
      },
    ]
      .filter((m) => m.list.length > 0)
      .map((m) => ({
        label: m.label,
        count: m.list.length,
        total: sumKz(m.list.map((r) => r.total)),
      }));

    result.summary = [
      {
        label: 'Pagamentos confirmados',
        value: records.length,
        kind: 'number',
      },
      { label: 'Total confirmado', value: total, kind: 'money' },
      ...byType
        .filter((t) => t.count > 0)
        .map((t) => ({
          label: t.label,
          value: t.total,
          kind: 'money' as const,
        })),
    ];
    const summaryColumns = [
      col('label', 'Tipo'),
      col('count', 'Pagamentos', 'number'),
      col('total', 'Total', 'money'),
    ];
    result.sections = [
      section(summaryColumns, byType, {
        title: 'Totais por tipo',
        totals: { label: 'Total', count: records.length, total },
      }),
      section(
        [col('label', 'Método'), summaryColumns[1], summaryColumns[2]],
        byMethod,
        {
          title: 'Totais por método',
          totals: { label: 'Total', count: records.length, total },
        },
      ),
      section(
        [
          col('date', 'Confirmado em', 'datetime'),
          col('receipt', 'Recibo'),
          col('payer', 'Pagador'),
          col('description', 'Descrição'),
          col('type', 'Tipo'),
          col('method', 'Método'),
          col('account', 'Conta de destino'),
          col('total', 'Valor', 'money'),
        ],
        rows,
        { title: 'Pagamentos', totals: { payer: 'Total', total } },
      ),
    ];
    result.notes.push(
      'Pagamentos no estado "Confirmado" com data de confirmação no período (os convertidos em donativo incluídos; anulados, reembolsados e pedidos gratuitos fora) — o mesmo critério da "Receita confirmada" do dashboard.',
    );
    return result;
  }

  // ─── R-05 Recibos emitidos ────────────────────────────────────────────

  private async receipts05(q: ReportQueryDto): Promise<ReportResult> {
    const period = reportPeriod(q.from, q.to, this.clock.now());
    const items = (
      await this.receipts.findAllMatching({
        issuedFrom: period.from,
        issuedTo: period.to,
        status: q.receiptStatus,
      })
    ).sort(
      (a, b) => a.receipt.issuedAt.getTime() - b.receipt.issuedAt.getTime(),
    );
    const filters: AppliedFilter[] = [
      { label: 'Período (emissão)', value: periodLabel(period) },
    ];
    if (q.receiptStatus)
      filters.push({
        label: 'Estado',
        value: PAYMENT_LABELS.receiptStatus[q.receiptStatus],
      });
    const result = this.base(ReportCode.RECEIPTS, filters, true);

    const rows: ReportRow[] = items.map(({ receipt, payment }) => ({
      number: receipt.number,
      issuedAt: receipt.issuedAt.toISOString(),
      status: PAYMENT_LABELS.receiptStatus[receipt.status],
      payer: receipt.snapshot.payer.name,
      description: describePayment(payment),
      method: receipt.snapshot.payment.methodLabel,
      total: receipt.snapshot.total,
      statusNote: receipt.statusReason,
    }));
    const byStatus = Object.values(ReceiptStatus).map((status) => {
      const list = items.filter((i) => i.receipt.status === status);
      return {
        label: PAYMENT_LABELS.receiptStatus[status],
        count: list.length,
        total: sumKz(list.map((i) => i.receipt.snapshot.total)),
      };
    });
    const total = sumKz(items.map((i) => i.receipt.snapshot.total));
    result.summary = [
      { label: 'Recibos emitidos', value: items.length, kind: 'number' },
      ...byStatus.map((s) => ({
        label: s.label,
        value: s.count,
        kind: 'number' as const,
      })),
      {
        label: 'Valor dos válidos',
        value: byStatus[0].total,
        kind: 'money',
      },
    ];
    result.sections = [
      section(
        [
          col('label', 'Estado'),
          col('count', 'Recibos', 'number'),
          col('total', 'Valor', 'money'),
        ],
        byStatus,
        {
          title: 'Totais por estado',
          totals: { label: 'Total', count: items.length, total },
        },
      ),
      section(
        [
          col('number', 'Nº'),
          col('issuedAt', 'Emitido em', 'datetime'),
          col('status', 'Estado'),
          col('payer', 'Pagador'),
          col('description', 'Descrição'),
          col('method', 'Método'),
          col('total', 'Valor', 'money'),
          col('statusNote', 'Observação'),
        ],
        rows,
        { title: 'Recibos', totals: { payer: 'Total', total } },
      ),
    ];
    return result;
  }

  // ─── R-06 Vendas por actividade ───────────────────────────────────────

  private async activitySales06(q: ReportQueryDto): Promise<ReportResult> {
    if (!q.activityId) {
      throw new DomainValidationError({
        activityId: ['Escolha a actividade.'],
      });
    }
    const now = this.clock.now();
    const activity = await this.activities.load(q.activityId);
    const [summary, sales] = await Promise.all([
      this.financialSummary.execute(q.activityId),
      this.activitySales.execute(q.activityId),
    ]);
    const result = this.base(
      ReportCode.ACTIVITY_SALES,
      [
        { label: 'Actividade', value: activity.title },
        {
          label: 'Estado',
          value: ACTIVITY_LABELS.status[activity.statusAt(now)],
        },
        {
          label: 'Data',
          value: activity.startsAt
            ? formatLuanda(activity.startsAt)
            : 'A anunciar',
        },
      ],
      true,
    );
    const t = summary.totals;
    result.summary = [
      { label: 'Ingressos emitidos', value: sales.issued, kind: 'number' },
      { label: 'Pendentes', value: sales.pending, kind: 'number' },
      { label: 'Receita confirmada', value: t.confirmedAmount, kind: 'money' },
      { label: 'Reembolsado', value: t.refundedAmount, kind: 'money' },
    ];
    if (t.toRefundAmount > 0) {
      result.summary.push({
        label: 'A reembolsar',
        value: t.toRefundAmount,
        kind: 'money',
      });
    }
    if (t.donationAmount > 0) {
      result.summary.push({
        label: 'Convertido em donativo',
        value: t.donationAmount,
        kind: 'money',
      });
    }
    const toRow = (r: typeof t): ReportRow => ({ ...r });
    result.sections = [
      section(
        [
          col('ticketTypeName', 'Tipo de ingresso'),
          col('confirmedQuantity', 'Vendidos', 'number'),
          col('pendingQuantity', 'Pendentes', 'number'),
          col('confirmedAmount', 'Receita confirmada', 'money'),
          col('pendingAmount', 'Valor pendente', 'money'),
          col('toRefundAmount', 'A reembolsar', 'money'),
          col('refundedAmount', 'Reembolsado', 'money'),
          col('donationAmount', 'Donativo', 'money'),
        ],
        summary.rows.map(toRow),
        { title: 'Por tipo de ingresso', totals: toRow(t) },
      ),
      section(
        [
          col('submittedAt', 'Data', 'datetime'),
          col('buyer', 'Comprador'),
          col('phone', 'Telefone'),
          col('items', 'Ingressos'),
          col('quantity', 'Qtd.', 'number'),
          col('total', 'Valor', 'money'),
          col('state', 'Estado'),
          col('tickets', 'Nº dos ingressos'),
          col('receipt', 'Recibo'),
        ],
        sales.rows.map((r) => ({
          submittedAt: r.submittedAt,
          buyer:
            r.memberNumber !== null
              ? `${r.buyerName} (Nº ${memberNo(r.memberNumber)})`
              : r.buyerName,
          phone: r.phone,
          items: r.items,
          quantity: r.quantity,
          total: r.total,
          state: r.stateLabel,
          tickets: r.ticketNumbers.join(', ') || null,
          receipt: r.receiptNumber,
        })),
        { title: 'Compradores' },
      ),
    ];
    return result;
  }

  // ─── R-07 Movimentos de associados ────────────────────────────────────

  private async movements07(q: ReportQueryDto): Promise<ReportResult> {
    const period = reportPeriod(q.from, q.to, this.clock.now());
    let records = await this.read.memberMovements(period.from, period.to);
    if (q.movement) records = records.filter((r) => r.kind === q.movement);
    const filters: AppliedFilter[] = [
      { label: 'Período', value: periodLabel(period) },
    ];
    if (q.movement)
      filters.push({ label: 'Movimento', value: MOVEMENT_LABEL[q.movement] });
    const result = this.base(ReportCode.MEMBER_MOVEMENTS, filters);
    const kinds = Object.keys(MOVEMENT_LABEL) as MemberMovement[];
    result.summary = kinds.map((kind) => ({
      label: MOVEMENT_LABEL[kind],
      value: records.filter((r) => r.kind === kind).length,
      kind: 'number' as const,
    }));
    result.sections = [
      section(
        [
          col('date', 'Data', 'date'),
          col('kind', 'Movimento'),
          col('number', 'Nº'),
          col('name', 'Associado'),
          col('change', 'Estado'),
          col('reason', 'Motivo'),
          col('by', 'Por'),
        ],
        records.map((r) => ({
          date: formatCalendarDate(toCalendar(r.date)),
          kind: MOVEMENT_LABEL[r.kind],
          number: memberNo(r.memberNumber),
          name: r.fullName,
          change: r.fromStatus
            ? `${MEMBER_LABELS.status[r.fromStatus]} → ${MEMBER_LABELS.status[r.toStatus]}`
            : MEMBER_LABELS.status[r.toStatus],
          reason: r.reason,
          by: r.by,
        })),
      ),
    ];
    return result;
  }

  // ─── R-08 Pagamentos rejeitados e anulados ────────────────────────────

  private async rejected08(q: ReportQueryDto): Promise<ReportResult> {
    const period = reportPeriod(q.from, q.to, this.clock.now());
    const records = await this.read.rejectedAndVoided(period.from, period.to);
    const result = this.base(
      ReportCode.REJECTED_VOIDED,
      [{ label: 'Período', value: periodLabel(period) }],
      true,
    );
    const rejected = records.filter((r) => r.status === 'REJECTED');
    const voided = records.filter((r) => r.status === 'VOIDED');
    result.summary = [
      { label: 'Rejeitados', value: rejected.length, kind: 'number' },
      {
        label: 'Valor rejeitado',
        value: sumKz(rejected.map((r) => r.total)),
        kind: 'money',
      },
      { label: 'Anulados', value: voided.length, kind: 'number' },
      {
        label: 'Valor anulado',
        value: sumKz(voided.map((r) => r.total)),
        kind: 'money',
      },
    ];
    result.sections = [
      section(
        [
          col('date', 'Data', 'datetime'),
          col('status', 'Acção'),
          col('payer', 'Pagador'),
          col('description', 'Descrição'),
          col('total', 'Valor', 'money'),
          col('reason', 'Motivo'),
          col('by', 'Responsável'),
          col('receipt', 'Recibo'),
        ],
        records.map((r) => ({
          date: r.date.toISOString(),
          status: r.status === 'REJECTED' ? 'Rejeitado' : 'Anulado',
          payer:
            r.payerMemberNumber !== null
              ? `${r.payerName} (Nº ${memberNo(r.payerMemberNumber)})`
              : r.payerName,
          description: r.description,
          total: r.total,
          reason: r.rejectionReason
            ? `${PAYMENT_LABELS.rejectionReason[r.rejectionReason]}: ${r.reason}`
            : r.reason,
          by: r.by,
          receipt: r.receiptNumber,
        })),
        {
          totals: { payer: 'Total', total: sumKz(records.map((r) => r.total)) },
        },
      ),
    ];
    return result;
  }

  private async pushProvince(
    filters: AppliedFilter[],
    provinceId: number | undefined,
  ): Promise<void> {
    if (!provinceId) return;
    const province = (await this.locations.findAllProvinces()).find(
      (p) => p.id === provinceId,
    );
    filters.push({
      label: 'Província',
      value: province?.name ?? String(provinceId),
    });
  }
}

function duesLabel(dues: ReturnType<Member['duesSituation']>): string {
  if (dues.overdueMonths > 0) {
    return `Em atraso · ${dues.overdueMonths} ${dues.overdueMonths === 1 ? 'mês' : 'meses'}`;
  }
  if (dues.joiningFeeOverdue) return 'Jóia por pagar';
  return 'Em dia';
}

function monthName(month: YearMonth): string {
  return `${MONTHS[month.month - 1]}/${month.year}`;
}

function formatLuanda(date: Date): string {
  return new Intl.DateTimeFormat('pt-AO', {
    timeZone: 'Africa/Luanda',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

/** Datas de admissão são instantes; as mudanças de estado, datas de calendário. */
function toCalendar(date: Date): Date {
  const isMidnightUtc =
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0;
  if (isMidnightUtc) return date;
  const luanda = new Date(date.getTime() + 60 * 60 * 1000);
  return new Date(
    Date.UTC(
      luanda.getUTCFullYear(),
      luanda.getUTCMonth(),
      luanda.getUTCDate(),
    ),
  );
}
