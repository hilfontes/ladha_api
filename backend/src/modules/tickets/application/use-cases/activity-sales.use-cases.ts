import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { ACTIVITY_ENTITY } from '@/modules/activities/application/activity-labels';
import { Activity } from '@/modules/activities/domain/entities/activity.entity';
import { PAYMENT_ENTITY } from '@/modules/payments/application/payment-labels';
import { Payment } from '@/modules/payments/domain/entities/payment.entity';
import {
  PaymentStatus,
  TicketStatus,
} from '@/modules/payments/domain/enums/payment.enums';
import {
  PaymentNotFoundError,
  TicketsNotIssuedError,
} from '@/modules/payments/domain/errors/payment.errors';
import { ticketsFileName } from '@/modules/payments/domain/entities/ticket-number';
import {
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '@/modules/payments/domain/interfaces/payment-repository.interface';
import {
  ActivitySaleRowDto,
  ActivitySalesDto,
  CancellationImpactDto,
  FinancialSummaryDto,
  FinancialSummaryRowDto,
} from '../dtos/ticket-response.dto';
import {
  type ITicketDocuments,
  SalesListRow,
  TICKET_DOCUMENTS,
} from '../ports/ticket-documents.port';
import {
  TICKET_PURCHASE_STATE_LABEL,
  ticketPurchaseState,
} from '../ticket-purchase-state';
import { TicketSalesService } from '../services/ticket-sales.service';

export interface DownloadedFile {
  content: Buffer;
  contentType: string;
  filename: string;
}

function toSaleRow(payment: Payment): ActivitySaleRowDto {
  const state = ticketPurchaseState(payment);
  return {
    paymentId: payment.id,
    submittedAt: payment.submittedAt.toISOString(),
    buyerName: payment.payer.name,
    memberNumber: payment.payer.memberNumber,
    memberId: payment.payer.memberId,
    phone: payment.payer.phone,
    origin: payment.origin,
    items: payment
      .ticketLines()
      .map((line) => `${line.quantity}× ${line.ticketTypeName}`)
      .join(', '),
    quantity: payment.ticketCount(),
    total: payment.total().toKwanza(),
    status: payment.status,
    state,
    stateLabel: TICKET_PURCHASE_STATE_LABEL[state],
    ticketNumbers: payment.tickets.map((ticket) => ticket.number),
    receiptNumber: payment.receiptNumber,
  };
}

/** ECR-19 — "Ingressos vendidos": compradores, tipos, quantidades e estado. */
@Injectable()
export class GetActivitySalesUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    private readonly sales: TicketSalesService,
  ) {}

  async execute(activityId: string): Promise<ActivitySalesDto> {
    await this.sales.loadActivity(activityId);
    const payments = await this.payments.findByActivity(activityId);
    return {
      rows: payments.map(toSaleRow),
      issued: payments
        .filter((p) => p.status === PaymentStatus.CONFIRMED && !p.donation)
        .reduce((sum, p) => sum + p.ticketCount(), 0),
      pending: payments
        .filter((p) => p.status === PaymentStatus.PENDING)
        .reduce((sum, p) => sum + p.ticketCount(), 0),
    };
  }
}

/** ECR-19 — exportar a lista (CSV/PDF): só as compras que ocupam lugar. */
@Injectable()
export class ExportActivitySalesUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(TICKET_DOCUMENTS) private readonly documents: ITicketDocuments,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    private readonly sales: TicketSalesService,
  ) {}

  async execute(
    activityId: string,
    format: 'csv' | 'pdf',
    meta: RequestMeta,
  ): Promise<DownloadedFile> {
    const activity = await this.sales.loadActivity(activityId);
    const payments = (await this.payments.findByActivity(activityId)).filter(
      (payment) => payment.holdsSeats(),
    );
    const rows: SalesListRow[] = payments.map((payment) => {
      const row = toSaleRow(payment);
      return {
        submittedAt: payment.submittedAt,
        buyerName: row.buyerName,
        memberNumber: row.memberNumber,
        phone: row.phone,
        items: row.items,
        quantity: row.quantity,
        total: row.total,
        stateLabel: row.stateLabel,
        ticketNumbers: row.ticketNumbers,
        receiptNumber: row.receiptNumber,
      };
    });
    const doc = {
      activityTitle: activity.title,
      startsAt: activity.startsAt,
      location: [activity.location, activity.city].filter(Boolean).join(', '),
      generatedAt: this.sales.now(),
      rows,
    };
    const slug = activity.title
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 60);
    const file: DownloadedFile =
      format === 'csv'
        ? {
            content: this.documents.renderSalesCsv(doc),
            contentType: 'text/csv; charset=utf-8',
            filename: `Ingressos_${slug}.csv`,
          }
        : {
            content: await this.documents.renderSalesPdf(doc),
            contentType: 'application/pdf',
            filename: `Ingressos_${slug}.pdf`,
          };
    await this.audit.record({
      action: 'ACTIVITY_SALES_EXPORTED',
      entityType: ACTIVITY_ENTITY,
      entityId: activityId,
      meta,
      details: { format, rows: rows.length },
    });
    return file;
  }
}

const emptyRow = (ticketTypeName: string): FinancialSummaryRowDto => ({
  ticketTypeName,
  pendingQuantity: 0,
  confirmedQuantity: 0,
  pendingAmount: 0,
  confirmedAmount: 0,
  toRefundAmount: 0,
  refundedAmount: 0,
  donationAmount: 0,
});

/** ECR-19 — "Resumo financeiro" por tipo (UC-16 critério 3). */
@Injectable()
export class GetFinancialSummaryUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    private readonly sales: TicketSalesService,
  ) {}

  async execute(activityId: string): Promise<FinancialSummaryDto> {
    const activity = await this.sales.loadActivity(activityId);
    const payments = await this.payments.findByActivity(activityId);
    const rows = new Map<string, FinancialSummaryRowDto>(
      activity.ticketTypes.map((type) => [type.id, emptyRow(type.name)]),
    );
    const add = (
      row: FinancialSummaryRowDto,
      field: keyof Omit<FinancialSummaryRowDto, 'ticketTypeName'>,
      value: number,
    ) => {
      row[field] = Math.round((row[field] + value) * 100) / 100;
    };
    for (const payment of payments) {
      for (const line of payment.ticketLines()) {
        const row =
          rows.get(line.ticketTypeId) ??
          rows
            .set(line.ticketTypeId, emptyRow(line.ticketTypeName))
            .get(line.ticketTypeId)!;
        const amount = line.amount.toKwanza();
        switch (payment.status) {
          case PaymentStatus.PENDING:
            add(row, 'pendingQuantity', line.quantity);
            add(row, 'pendingAmount', amount);
            break;
          case PaymentStatus.CONFIRMED:
            if (payment.donation) {
              add(row, 'donationAmount', amount);
            } else {
              add(row, 'confirmedQuantity', line.quantity);
              add(row, 'confirmedAmount', amount);
            }
            break;
          case PaymentStatus.TO_REFUND:
            add(row, 'toRefundAmount', amount);
            break;
          case PaymentStatus.REFUNDED:
            add(row, 'refundedAmount', amount);
            break;
          default:
            break;
        }
      }
    }
    const list = [...rows.values()];
    const totals = emptyRow('Total');
    for (const row of list) {
      for (const key of Object.keys(
        totals,
      ) as (keyof FinancialSummaryRowDto)[]) {
        if (key === 'ticketTypeName') continue;
        add(totals, key, row[key]);
      }
    }
    return { rows: list, totals };
  }
}

/** UC-16 passo 2 — impacto do cancelamento. */
@Injectable()
export class GetCancellationImpactUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    private readonly sales: TicketSalesService,
  ) {}

  async execute(activityId: string): Promise<CancellationImpactDto> {
    await this.sales.loadActivity(activityId);
    const payments = await this.payments.findByActivity(activityId);
    const confirmed = payments.filter(
      (p) => p.status === PaymentStatus.CONFIRMED && !p.donation,
    );
    const pending = payments.filter((p) => p.status === PaymentStatus.PENDING);
    return {
      issuedTickets: confirmed.reduce((sum, p) => sum + p.ticketCount(), 0),
      confirmedPurchases: confirmed.length,
      confirmedAmount: Money.sum(confirmed.map((p) => p.total())).toKwanza(),
      pendingPurchases: pending.length,
      pendingTickets: pending.reduce((sum, p) => sum + p.ticketCount(), 0),
    };
  }
}

/**
 * UC-14 passo 9 / UC-15 passo 8 — PDF dos ingressos (só depois da
 * confirmação; um associado só descarrega os seus, critério 5).
 */
@Injectable()
export class GetTicketsPdfUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(TICKET_DOCUMENTS) private readonly documents: ITicketDocuments,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    private readonly sales: TicketSalesService,
  ) {}

  async execute(
    paymentId: string,
    meta: RequestMeta,
    memberId?: string,
  ): Promise<DownloadedFile> {
    const payment = await this.payments.findById(paymentId);
    if (
      !payment ||
      !payment.isTicketPayment() ||
      (memberId !== undefined && payment.payer.memberId !== memberId)
    ) {
      throw new PaymentNotFoundError(paymentId);
    }
    const issued = payment.tickets.filter(
      (ticket) => ticket.status === TicketStatus.ISSUED,
    );
    if (issued.length === 0) throw new TicketsNotIssuedError();
    const activity: Activity = await this.sales.loadActivity(
      payment.activityId()!,
    );
    const content = await this.documents.renderTicketsPdf({
      activity: {
        title: activity.title,
        startsAt: activity.startsAt,
        endsAt: activity.endsAt,
        location: activity.location,
        city: activity.city,
      },
      buyerName: payment.payer.name,
      receiptNumber: payment.receiptNumber,
      tickets: issued.map((ticket) => ({
        number: ticket.number,
        typeName: ticket.ticketTypeName,
        price: ticket.price.toKwanza(),
      })),
    });
    await this.audit.record({
      action: 'TICKETS_DOWNLOADED',
      entityType: PAYMENT_ENTITY,
      entityId: payment.id,
      meta,
      details: { count: issued.length, byMember: memberId !== undefined },
    });
    return {
      content,
      contentType: 'application/pdf',
      filename: ticketsFileName(issued[0].number),
    };
  }
}
