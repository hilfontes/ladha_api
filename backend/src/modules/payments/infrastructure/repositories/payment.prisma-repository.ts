import { Injectable } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { PageResult } from '@/shared/application/pagination';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import {
  decimalToMoney,
  moneyToDecimal,
  yearMonthToDate,
} from '@/shared/infrastructure/database/prisma-value.mappers';
import { IssuedTicket, Payment } from '../../domain/entities/payment.entity';
import {
  DONATION_RECEIPT_NOTE,
  Receipt,
  ReceiptDraft,
} from '../../domain/entities/receipt.entity';
import { formatTicketNumber } from '../../domain/entities/ticket-number';
import {
  PaymentLineType,
  PaymentStatus,
  TicketStatus,
} from '../../domain/enums/payment.enums';
import {
  PaymentItemsUnavailableError,
  TicketsUnavailableError,
} from '../../domain/errors/payment.errors';
import {
  ConfirmResult,
  IPaymentRepository,
  PaymentSearchCriteria,
  PaymentStatusSummary,
} from '../../domain/interfaces/payment-repository.interface';
import {
  PAYMENT_AGGREGATE_INCLUDE,
  toDomainPayment,
  toDomainReceipt,
  toPaymentCreateData,
  toPaymentTransitionData,
} from '../mappers/payment.mapper';
import {
  toPrismaPaymentLineType,
  toPrismaPaymentMethod,
  toPrismaPaymentOrigin,
  toPrismaPaymentStatus,
} from '../mappers/payment-enum.mapper';

/** Estados que ocupam a jóia/os meses (RN-03) e os lugares dos ingressos. */
const ACTIVE_STATUSES = ['PENDING', 'CONFIRMED'] as const;
/** Pagamentos que ocupam lugar: pendentes e confirmados não convertidos em donativo. */
export const SEAT_HOLDING_PAYMENT: Prisma.PaymentWhereInput = {
  status: { in: [...ACTIVE_STATUSES] },
  donationAt: null,
};
const LUANDA_OFFSET_MS = 60 * 60 * 1000;

type Tx = Prisma.TransactionClient;

@Injectable()
export class PaymentPrismaRepository implements IPaymentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<Payment | null> {
    const row = await this.prisma.payment.findUnique({
      where: { id },
      include: PAYMENT_AGGREGATE_INCLUDE,
    });
    return row ? toDomainPayment(row) : null;
  }

  async findAllByIds(ids: string[]): Promise<Payment[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.payment.findMany({
      where: { id: { in: ids } },
      include: PAYMENT_AGGREGATE_INCLUDE,
    });
    return rows.map(toDomainPayment);
  }

  async findMany(
    criteria: PaymentSearchCriteria,
  ): Promise<PageResult<Payment>> {
    const where = this.buildWhere(criteria);
    const direction = criteria.order === 'oldest' ? 'asc' : 'desc';
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        include: PAYMENT_AGGREGATE_INCLUDE,
        orderBy: [{ submittedAt: direction }, { id: 'asc' }],
        skip: (criteria.page - 1) * criteria.limit,
        take: criteria.limit,
      }),
      this.prisma.payment.count({ where }),
    ]);
    return { items: rows.map(toDomainPayment), total };
  }

  async summarizeByStatus(
    status: PaymentStatus,
  ): Promise<PaymentStatusSummary> {
    const sum = await this.prisma.payment.aggregate({
      where: {
        status: toPrismaPaymentStatus(status),
        // Reservas sem comprovativo ainda não estão "por confirmar" (UC-15).
        ...(status === PaymentStatus.PENDING
          ? { reservationExpiresAt: null }
          : {}),
      },
      _count: true,
      _sum: { total: true },
    });
    return { count: sum._count, total: this.toMoney(sum._sum.total) };
  }

  async sumConfirmedBetween(from: Date, to: Date): Promise<Money> {
    const sum = await this.prisma.payment.aggregate({
      where: {
        status: toPrismaPaymentStatus(PaymentStatus.CONFIRMED),
        confirmedAt: { gte: from, lt: to },
      },
      _sum: { total: true },
    });
    return this.toMoney(sum._sum.total);
  }

  async findPendingDuesPayments(memberId: string): Promise<Payment[]> {
    const rows = await this.prisma.payment.findMany({
      where: {
        memberId,
        status: 'PENDING',
        lines: { some: { type: { in: ['JOINING_FEE', 'MONTHLY_DUE'] } } },
      },
      include: PAYMENT_AGGREGATE_INCLUDE,
      orderBy: { submittedAt: 'asc' },
    });
    return rows.map(toDomainPayment);
  }

  async isReferenceInUse(reference: string): Promise<boolean> {
    const count = await this.prisma.payment.count({
      where: {
        reference: { equals: reference, mode: 'insensitive' },
        status: { in: [...ACTIVE_STATUSES] },
      },
    });
    return count > 0;
  }

  async findExpiredReservations(now: Date, limit: number): Promise<Payment[]> {
    const rows = await this.prisma.payment.findMany({
      where: { status: 'PENDING', reservationExpiresAt: { lte: now } },
      include: PAYMENT_AGGREGATE_INCLUDE,
      orderBy: { reservationExpiresAt: 'asc' },
      take: limit,
    });
    return rows.map(toDomainPayment);
  }

  async findByActivity(activityId: string): Promise<Payment[]> {
    const rows = await this.prisma.payment.findMany({
      where: { lines: { some: { ticketType: { activityId } } } },
      include: PAYMENT_AGGREGATE_INCLUDE,
      orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toDomainPayment);
  }

  async findExternalBuyers(
    phone: string,
  ): Promise<Array<{ name: string; phone: string; email: string | null }>> {
    const rows = await this.prisma.payment.findMany({
      where: {
        memberId: null,
        payerPhone: { startsWith: phone },
        lines: { some: { type: 'TICKET' } },
      },
      select: { payerName: true, payerPhone: true, payerEmail: true },
      orderBy: { submittedAt: 'desc' },
      take: 30,
    });
    // O mais recente de cada (nome, telefone).
    const seen = new Map<
      string,
      { name: string; phone: string; email: string | null }
    >();
    for (const row of rows) {
      const key = `${row.payerName.toLowerCase()}|${row.payerPhone}`;
      if (!seen.has(key) && row.payerPhone) {
        seen.set(key, {
          name: row.payerName,
          phone: row.payerPhone,
          email: row.payerEmail,
        });
      }
    }
    return [...seen.values()].slice(0, 5);
  }

  async create(payment: Payment): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const memberId = payment.payer.memberId;
      if (memberId && payment.isDuesPayment()) {
        // Lock da ficha: dois pagamentos do mesmo associado nunca se cruzam (RN-03).
        await tx.$queryRaw`SELECT id FROM members WHERE id = ${memberId}::uuid FOR UPDATE`;
        const items: Prisma.PaymentLineWhereInput[] = [];
        const months = payment.duesPeriods().map(yearMonthToDate);
        if (months.length > 0) {
          items.push({ type: 'MONTHLY_DUE', periodMonth: { in: months } });
        }
        if (payment.hasLineType(PaymentLineType.JOINING_FEE)) {
          items.push({ type: 'JOINING_FEE' });
        }
        const taken = await tx.paymentLine.count({
          where: {
            payment: { memberId, status: { in: [...ACTIVE_STATUSES] } },
            OR: items,
          },
        });
        if (taken > 0) throw new PaymentItemsUnavailableError();
      }
      if (payment.isTicketPayment()) {
        await this.assertSeatsAvailable(tx, payment);
      }
      await tx.payment.create({ data: toPaymentCreateData(payment) });
    });
  }

  /**
   * UC-14 critério 1 — lock da actividade (as vendas da mesma actividade
   * ficam em série) e contagem dos lugares ocupados dentro da transacção.
   */
  private async assertSeatsAvailable(tx: Tx, payment: Payment): Promise<void> {
    const activityId = payment.activityId()!;
    const [activity] = await tx.$queryRaw<
      { capacity: number | null; publication: string }[]
    >`SELECT capacity, publication::text AS publication FROM activities WHERE id = ${activityId}::uuid FOR UPDATE`;
    if (!activity || activity.publication !== 'PUBLISHED') {
      throw new TicketsUnavailableError(
        'As vendas desta actividade já não estão abertas.',
        [],
      );
    }
    const [types, held] = await Promise.all([
      tx.ticketType.findMany({
        where: { activityId },
        select: { id: true, name: true, quantity: true },
      }),
      tx.paymentLine.groupBy({
        by: ['ticketTypeId'],
        where: { ticketType: { activityId }, payment: SEAT_HOLDING_PAYMENT },
        _sum: { quantity: true },
      }),
    ]);
    const heldByType = new Map(
      held.map((g) => [g.ticketTypeId, g._sum.quantity ?? 0]),
    );
    const totalHeld = [...heldByType.values()].reduce((a, b) => a + b, 0);

    const availability = types.map((type) => ({
      ticketTypeId: type.id,
      remaining:
        type.quantity === null
          ? Number.MAX_SAFE_INTEGER
          : Math.max(0, type.quantity - (heldByType.get(type.id) ?? 0)),
    }));
    const capacityRemaining =
      activity.capacity === null
        ? Number.MAX_SAFE_INTEGER
        : Math.max(0, activity.capacity - totalHeld);
    const report = [
      ...availability.filter((a) => a.remaining !== Number.MAX_SAFE_INTEGER),
      ...(activity.capacity === null
        ? []
        : [{ ticketTypeId: null, remaining: capacityRemaining }]),
    ];

    for (const line of payment.ticketLines()) {
      const type = types.find((t) => t.id === line.ticketTypeId);
      const remaining =
        availability.find((a) => a.ticketTypeId === line.ticketTypeId)
          ?.remaining ?? 0;
      if (!type || line.quantity > remaining) {
        throw new TicketsUnavailableError(
          remaining > 0
            ? `Já não há ingressos suficientes do tipo "${line.ticketTypeName}". Restam ${remaining}.`
            : `Os ingressos do tipo "${line.ticketTypeName}" esgotaram.`,
          report,
        );
      }
    }
    if (payment.ticketCount() > capacityRemaining) {
      throw new TicketsUnavailableError(
        capacityRemaining > 0
          ? `Já não há lugares suficientes nesta actividade. Restam ${capacityRemaining}.`
          : 'A lotação desta actividade esgotou.',
        report,
      );
    }
  }

  async confirm(
    payment: Payment,
    draft: ReceiptDraft | null,
  ): Promise<ConfirmResult | null> {
    return this.prisma.$transaction(async (tx) => {
      // Só a primeira confirmação conta (UC-10 A4).
      const updated = await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: 'PENDING',
          reservationExpiresAt: null,
        },
        data: toPaymentTransitionData(payment),
      });
      if (updated.count === 0) return null;

      let receipt: Receipt | null = null;
      if (draft) {
        // Sequência anual com lock de linha: sem lacunas nem duplicados; se a
        // transacção falhar, o número volta atrás (UC-12 critério 2).
        const sequence = await this.nextNumbers(
          tx,
          'receipt_sequences',
          draft.year,
          1,
        );
        const number = Receipt.formatNumber(draft.year, sequence);
        const created = await tx.receipt.create({
          data: {
            paymentId: payment.id,
            number,
            year: draft.year,
            sequence,
            issuedAt: draft.issuedAt,
            verificationCode: draft.verificationCode,
            snapshot: { ...draft.snapshot, number },
          },
        });
        receipt = toDomainReceipt(created);
      }
      const tickets = payment.isTicketPayment()
        ? await this.issueTickets(tx, payment)
        : [];
      return { receipt, tickets };
    });
  }

  /** UC-14 passo 8 — um ingresso por unidade, numerados por ano (Luanda). */
  private async issueTickets(
    tx: Tx,
    payment: Payment,
  ): Promise<IssuedTicket[]> {
    const issuedAt = payment.confirmedAt!;
    const year = new Date(
      issuedAt.getTime() + LUANDA_OFFSET_MS,
    ).getUTCFullYear();
    const lines = await tx.paymentLine.findMany({
      where: { paymentId: payment.id, type: 'TICKET' },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        ticketTypeId: true,
        ticketTypeName: true,
        quantity: true,
        amount: true,
        ticketType: { select: { activityId: true, name: true } },
      },
    });
    const units = lines.reduce((sum, line) => sum + (line.quantity ?? 0), 0);
    if (units === 0) return [];
    const last = await this.nextNumbers(tx, 'ticket_sequences', year, units);
    let sequence = last - units + 1;

    const data: Prisma.TicketCreateManyInput[] = [];
    for (const line of lines) {
      const quantity = line.quantity ?? 0;
      const price = Money.fromMinor(
        Math.round(decimalToMoney(line.amount).minorUnits / quantity),
      );
      for (let i = 0; i < quantity; i += 1) {
        data.push({
          number: formatTicketNumber(year, sequence),
          year,
          sequence,
          paymentId: payment.id,
          paymentLineId: line.id,
          ticketTypeId: line.ticketTypeId!,
          activityId: line.ticketType!.activityId,
          ticketTypeName: line.ticketTypeName ?? line.ticketType!.name,
          price: moneyToDecimal(price),
          holderName: payment.payer.name,
          issuedAt,
        });
        sequence += 1;
      }
    }
    await tx.ticket.createMany({ data });
    const rows = await tx.ticket.findMany({
      where: { paymentId: payment.id },
      orderBy: [{ year: 'asc' }, { sequence: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      number: row.number,
      ticketTypeId: row.ticketTypeId,
      ticketTypeName: row.ticketTypeName,
      price: decimalToMoney(row.price),
      status: TicketStatus.ISSUED,
    }));
  }

  /** Reserva `count` números seguidos na sequência do ano; devolve o último. */
  private async nextNumbers(
    tx: Tx,
    table: 'receipt_sequences' | 'ticket_sequences',
    year: number,
    count: number,
  ): Promise<number> {
    const [row] =
      table === 'receipt_sequences'
        ? await tx.$queryRaw<{ last_number: number }[]>`
            INSERT INTO receipt_sequences (year, last_number) VALUES (${year}, ${count})
            ON CONFLICT (year) DO UPDATE SET last_number = receipt_sequences.last_number + ${count}
            RETURNING last_number`
        : await tx.$queryRaw<{ last_number: number }[]>`
            INSERT INTO ticket_sequences (year, last_number) VALUES (${year}, ${count})
            ON CONFLICT (year) DO UPDATE SET last_number = ticket_sequences.last_number + ${count}
            RETURNING last_number`;
    return Number(row.last_number);
  }

  async saveTransition(
    payment: Payment,
    expected: PaymentStatus,
    options: { awaitingProof?: boolean } = {},
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: toPrismaPaymentStatus(expected),
          ...(options.awaitingProof
            ? { reservationExpiresAt: { not: null } }
            : {}),
        },
        data: toPaymentTransitionData(payment),
      });
      if (updated.count === 0) return false;
      await this.applyDocumentEffects(tx, payment);
      return true;
    });
  }

  /** Recibo e ingressos acompanham a anulação, o reembolso e o donativo. */
  private async applyDocumentEffects(tx: Tx, payment: Payment): Promise<void> {
    const where = { paymentId: payment.id };
    if (payment.status === PaymentStatus.VOIDED && payment.voiding) {
      // UC-11: o recibo fica consultável, marcado como anulado.
      await tx.receipt.updateMany({
        where,
        data: {
          status: 'VOIDED',
          statusChangedAt: payment.voiding.at,
          statusReason: payment.voiding.reason,
        },
      });
      await tx.ticket.updateMany({
        where: { ...where, status: 'ISSUED' },
        data: { status: 'VOIDED', statusChangedAt: payment.voiding.at },
      });
    } else if (payment.status === PaymentStatus.REFUNDED && payment.refund) {
      // UC-16: "REEMBOLSADO em DD/MM/AAAA" no recibo original.
      await tx.receipt.updateMany({
        where,
        data: {
          status: 'REFUNDED',
          statusChangedAt: payment.refund.date,
          statusReason:
            payment.refund.reason ?? payment.refundRequest?.reason ?? null,
        },
      });
      await tx.ticket.updateMany({
        where: { ...where, status: 'ISSUED' },
        data: { status: 'REFUNDED', statusChangedAt: payment.refund.at },
      });
    } else if (payment.status === PaymentStatus.CONFIRMED && payment.donation) {
      // UC-16 / Q-14: o recibo mantém-se válido, com a menção do donativo.
      await tx.receipt.updateMany({
        where,
        data: {
          statusChangedAt: payment.donation.at,
          statusReason: DONATION_RECEIPT_NOTE,
        },
      });
      await tx.ticket.updateMany({
        where: { ...where, status: 'ISSUED' },
        data: { status: 'VOIDED', statusChangedAt: payment.donation.at },
      });
    }
  }

  private buildWhere(
    criteria: PaymentSearchCriteria,
  ): Prisma.PaymentWhereInput {
    const and: Prisma.PaymentWhereInput[] = [];
    if (criteria.memberId) and.push({ memberId: criteria.memberId });
    if (criteria.status)
      and.push({ status: toPrismaPaymentStatus(criteria.status) });
    if (criteria.method)
      and.push({ method: toPrismaPaymentMethod(criteria.method) });
    if (criteria.origin)
      and.push({ origin: toPrismaPaymentOrigin(criteria.origin) });
    if (criteria.lineType) {
      and.push({
        lines: { some: { type: toPrismaPaymentLineType(criteria.lineType) } },
      });
    }
    if (criteria.activityId) {
      and.push({
        lines: { some: { ticketType: { activityId: criteria.activityId } } },
      });
    }
    if (criteria.awaitingProof !== undefined) {
      and.push(
        criteria.awaitingProof
          ? { status: 'PENDING', reservationExpiresAt: { not: null } }
          : {
              OR: [
                { reservationExpiresAt: null },
                { status: { not: 'PENDING' } },
              ],
            },
      );
    }
    if (criteria.submittedFrom || criteria.submittedTo) {
      and.push({
        submittedAt: {
          ...(criteria.submittedFrom ? { gte: criteria.submittedFrom } : {}),
          ...(criteria.submittedTo ? { lt: criteria.submittedTo } : {}),
        },
      });
    }
    if (criteria.search)
      and.push({ OR: this.searchConditions(criteria.search) });
    return { AND: and };
  }

  /** Nome do pagador, nº de associado, referência, nº de recibo ou de ingresso. */
  private searchConditions(search: string): Prisma.PaymentWhereInput[] {
    const contains = { contains: search, mode: 'insensitive' as const };
    const conditions: Prisma.PaymentWhereInput[] = [
      { payerName: contains },
      { reference: contains },
      { receipt: { number: contains } },
      { tickets: { some: { number: contains } } },
    ];
    if (/^\d{1,9}$/.test(search)) {
      conditions.push({ payerMemberNumber: Number(search) });
    }
    return conditions;
  }

  private toMoney(value: Prisma.Decimal | null): Money {
    return value ? decimalToMoney(value) : Money.zero();
  }
}
