import { Injectable } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import { describePayment } from '@/modules/payments/application/mappers/payment-description';
import {
  PAYMENT_AGGREGATE_INCLUDE,
  toDomainPayment,
} from '@/modules/payments/infrastructure/mappers/payment.mapper';
import {
  toPrismaPaymentLineType,
  toPrismaPaymentMethod,
} from '@/modules/payments/infrastructure/mappers/payment-enum.mapper';
import { MemberStatus } from '@/modules/members/domain/enums/member-status.enum';
import {
  BankAccountRef,
  IReportsReadRepository,
  MemberMovementRecord,
  PaidDueCell,
  RejectedVoidedRecord,
  RevenueCriteria,
  RevenueRecord,
} from '../../application/ports/reports-read.port';

const toNumber = (value: Prisma.Decimal) => Number(value.toString());

@Injectable()
export class ReportsReadPrismaRepository implements IReportsReadRepository {
  constructor(private readonly prisma: PrismaService) {}

  async confirmedPayments(criteria: RevenueCriteria): Promise<RevenueRecord[]> {
    // Mesma regra do dashboard (receita do mês): estado CONFIRMED e data de
    // confirmação no período — os KPIs reconciliam (UC-17 critério 1).
    const rows = await this.prisma.payment.findMany({
      where: {
        status: 'CONFIRMED',
        confirmedAt: { gte: criteria.from, lt: criteria.to },
        // Pedidos gratuitos (0 Kz) não são receita.
        total: { gt: 0 },
        ...(criteria.method
          ? { method: toPrismaPaymentMethod(criteria.method) }
          : {}),
        ...(criteria.accountId
          ? { destinationAccountId: criteria.accountId }
          : {}),
        ...(criteria.type
          ? {
              lines: {
                some: { type: toPrismaPaymentLineType(criteria.type) },
              },
            }
          : {}),
      },
      include: {
        ...PAYMENT_AGGREGATE_INCLUDE,
        destinationAccount: { select: { bank: true, iban: true } },
      },
      orderBy: [{ confirmedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => {
      const payment = toDomainPayment(row);
      const byType: RevenueRecord['byType'] = {};
      for (const line of payment.lines) {
        byType[line.type] =
          Math.round(
            ((byType[line.type] ?? 0) + line.amount.toKwanza()) * 100,
          ) / 100;
      }
      // O desconto da periodicidade é só das quotas.
      if (payment.discount.isPositive() && byType.MONTHLY_DUE !== undefined) {
        byType.MONTHLY_DUE =
          Math.round((byType.MONTHLY_DUE - payment.discount.toKwanza()) * 100) /
          100;
      }
      return {
        paymentId: row.id,
        confirmedAt: row.confirmedAt!,
        receiptNumber: row.receipt?.number ?? null,
        payerName: row.payerName,
        payerMemberNumber: row.payerMemberNumber,
        method: payment.method,
        account: row.destinationAccount
          ? `${row.destinationAccount.bank} — ${row.destinationAccount.iban}`
          : null,
        origin: payment.origin,
        total: toNumber(row.total),
        byType,
        description: describePayment(payment),
      };
    });
  }

  async paidDues(year: number): Promise<PaidDueCell[]> {
    const rows = await this.prisma.$queryRaw<
      { member_id: string; month: number; amount: Prisma.Decimal }[]
    >`
      SELECT p.member_id, EXTRACT(MONTH FROM pl.period_month)::int AS month, SUM(pl.amount) AS amount
      FROM payment_lines pl JOIN payments p ON p.id = pl.payment_id
      WHERE pl.type = 'MONTHLY_DUE' AND p.status = 'CONFIRMED' AND p.member_id IS NOT NULL
        AND pl.period_month >= make_date(${year}, 1, 1) AND pl.period_month < make_date(${year + 1}, 1, 1)
      GROUP BY p.member_id, month`;
    return rows.map((r) => ({
      memberId: r.member_id,
      month: Number(r.month),
      amount: toNumber(r.amount),
    }));
  }

  async memberMovements(from: Date, to: Date): Promise<MemberMovementRecord[]> {
    const [admissions, changes] = await Promise.all([
      this.prisma.member.findMany({
        where: { admissionDate: { gte: from, lt: to } },
        select: {
          id: true,
          memberNumber: true,
          fullName: true,
          admissionDate: true,
        },
      }),
      this.prisma.memberStatusChange.findMany({
        // effective_date é uma data de calendário (meia-noite UTC).
        where: {
          effectiveDate: {
            gte: calendarDay(from),
            lt: calendarDay(new Date(to.getTime() + 60 * 60 * 1000)),
          },
        },
        include: {
          member: { select: { memberNumber: true, fullName: true } },
        },
      }),
    ]);
    const records: MemberMovementRecord[] = [
      ...admissions.map((m) => ({
        date: m.admissionDate,
        memberId: m.id,
        memberNumber: m.memberNumber,
        fullName: m.fullName,
        kind: 'ADMISSION' as const,
        fromStatus: null,
        toStatus: MemberStatus.ACTIVE,
        reason: null,
        by: null,
      })),
      ...changes.map((c) => ({
        date: c.effectiveDate,
        memberId: c.memberId,
        memberNumber: c.member.memberNumber,
        fullName: c.member.fullName,
        kind:
          c.toStatus === 'SUSPENDED'
            ? ('SUSPENSION' as const)
            : c.toStatus === 'INACTIVE'
              ? ('INACTIVATION' as const)
              : ('REACTIVATION' as const),
        fromStatus: c.fromStatus as MemberStatus,
        toStatus: c.toStatus as MemberStatus,
        reason: c.reason,
        by: c.changedBy,
      })),
    ];
    return records.sort(
      (a, b) =>
        a.date.getTime() - b.date.getTime() || a.memberNumber - b.memberNumber,
    );
  }

  async rejectedAndVoided(
    from: Date,
    to: Date,
  ): Promise<RejectedVoidedRecord[]> {
    const rows = await this.prisma.payment.findMany({
      where: {
        OR: [
          { status: 'REJECTED', rejectedAt: { gte: from, lt: to } },
          { status: 'VOIDED', voidedAt: { gte: from, lt: to } },
        ],
      },
      include: PAYMENT_AGGREGATE_INCLUDE,
    });
    return rows
      .map((row) => {
        const payment = toDomainPayment(row);
        const rejected = row.status === 'REJECTED';
        return {
          paymentId: row.id,
          date: (rejected ? row.rejectedAt : row.voidedAt)!,
          status: rejected ? ('REJECTED' as const) : ('VOIDED' as const),
          payerName: row.payerName,
          payerMemberNumber: row.payerMemberNumber,
          total: toNumber(row.total),
          description: describePayment(payment),
          rejectionReason: payment.rejection?.reason ?? null,
          reason: rejected
            ? (row.rejectionDetails ?? '')
            : (row.voidReason ?? ''),
          by: (rejected ? row.rejectedByName : row.voidedByName) ?? '',
          receiptNumber: row.receipt?.number ?? null,
        };
      })
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  async bankAccounts(): Promise<BankAccountRef[]> {
    const rows = await this.prisma.bankAccount.findMany({
      orderBy: { position: 'asc' },
    });
    return rows.map((r) => ({ id: r.id, label: `${r.bank} — ${r.iban}` }));
  }

  async activityTitles(): Promise<
    Array<{ id: string; title: string; startsAt: Date | null }>
  > {
    return this.prisma.activity.findMany({
      where: { ticketTypes: { some: {} } },
      select: { id: true, title: true, startsAt: true },
      orderBy: [{ startsAt: { sort: 'desc', nulls: 'last' } }],
    });
  }
}

/** Instante → data de calendário (meia-noite UTC) do dia em Luanda. */
function calendarDay(instant: Date): Date {
  const luanda = new Date(instant.getTime() + 60 * 60 * 1000);
  return new Date(
    Date.UTC(
      luanda.getUTCFullYear(),
      luanda.getUTCMonth(),
      luanda.getUTCDate(),
    ),
  );
}
