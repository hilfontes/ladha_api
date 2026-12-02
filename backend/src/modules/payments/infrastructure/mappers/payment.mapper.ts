import type { Prisma } from '@/generated/prisma/client';
import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  dateToYearMonth,
  decimalToMoney,
  moneyToDecimal,
  yearMonthToDate,
} from '@/shared/infrastructure/database/prisma-value.mappers';
import {
  Payment,
  PaymentLine,
  PaymentProof,
} from '../../domain/entities/payment.entity';
import { Receipt, ReceiptSnapshot } from '../../domain/entities/receipt.entity';
import { PaymentLineType } from '../../domain/enums/payment.enums';
import { InvalidPaymentRecordError } from '../errors/invalid-payment-record.error';
import {
  toDomainPaymentMethod,
  toDomainPaymentOrigin,
  toDomainPaymentPeriodicity,
  toDomainPaymentStatus,
  toDomainReceiptStatus,
  toDomainRejectionReason,
  toDomainTicketStatus,
  toPrismaPaymentLineType,
  toPrismaPaymentMethod,
  toPrismaPaymentOrigin,
  toPrismaPaymentPeriodicity,
  toPrismaPaymentStatus,
  toPrismaRejectionReason,
} from './payment-enum.mapper';

/** O que o repositório carrega para reconstruir o agregado Payment. */
export const PAYMENT_AGGREGATE_INCLUDE = {
  lines: {
    orderBy: { position: 'asc' },
    include: { ticketType: { select: { activityId: true } } },
  },
  receipt: { select: { id: true, number: true, status: true } },
  tickets: {
    orderBy: [{ year: 'asc' }, { sequence: 'asc' }],
    select: {
      id: true,
      number: true,
      ticketTypeId: true,
      ticketTypeName: true,
      price: true,
      status: true,
    },
  },
} satisfies Prisma.PaymentInclude;

export type PaymentAggregateRow = Prisma.PaymentGetPayload<{
  include: typeof PAYMENT_AGGREGATE_INCLUDE;
}>;
type PaymentLineRow = PaymentAggregateRow['lines'][number];

function proofOf(
  path: string | null,
  contentType: string | null,
): PaymentProof | null {
  return path && contentType ? { path, contentType } : null;
}

export function toDomainPayment(row: PaymentAggregateRow): Payment {
  return Payment.restore({
    id: row.id,
    payer: {
      memberId: row.memberId,
      memberNumber: row.payerMemberNumber,
      name: row.payerName,
      phone: row.payerPhone,
      email: row.payerEmail,
    },
    lines: row.lines.map((line) => toDomainPaymentLine(row.id, line)),
    method: row.method ? toDomainPaymentMethod(row.method) : null,
    reference: row.reference,
    destinationAccountId: row.destinationAccountId,
    origin: toDomainPaymentOrigin(row.origin),
    status: toDomainPaymentStatus(row.status),
    periodicity: row.periodicity
      ? toDomainPaymentPeriodicity(row.periodicity)
      : null,
    discount: decimalToMoney(row.discount),
    paidAt: row.paidAt,
    notes: row.notes,
    proof: proofOf(row.proofPath, row.proofContentType),
    possibleDuplicate: row.possibleDuplicate,
    resubmissionOfId: row.resubmissionOfId,
    submittedAt: row.submittedAt,
    registeredBy: { id: row.registeredById, name: row.registeredByName },
    confirmation: row.confirmedAt
      ? {
          at: row.confirmedAt,
          byId: row.confirmedById,
          byName: row.confirmedByName ?? '',
        }
      : null,
    rejection:
      row.rejectedAt && row.rejectionReason
        ? {
            at: row.rejectedAt,
            byName: row.rejectedByName ?? '',
            reason: toDomainRejectionReason(row.rejectionReason),
            details: row.rejectionDetails ?? '',
          }
        : null,
    cancelledAt: row.cancelledAt,
    voiding: row.voidedAt
      ? {
          at: row.voidedAt,
          byName: row.voidedByName ?? '',
          reason: row.voidReason ?? '',
        }
      : null,
    reservationExpiresAt: row.reservationExpiresAt,
    expiredAt: row.expiredAt,
    refundRequest: row.refundRequestedAt
      ? { at: row.refundRequestedAt, reason: row.refundRequestReason ?? '' }
      : null,
    refund:
      row.refundedAt && row.refundMethod && row.refundDate
        ? {
            at: row.refundedAt,
            byName: row.refundedByName ?? '',
            method: toDomainPaymentMethod(row.refundMethod),
            date: row.refundDate,
            reference: row.refundReference,
            reason: row.refundReason,
            proof: proofOf(row.refundProofPath, row.refundProofType),
          }
        : null,
    donation: row.donationAt
      ? {
          at: row.donationAt,
          byName: row.donationByName ?? '',
          note: row.donationNote ?? '',
        }
      : null,
    receipt: row.receipt
      ? {
          id: row.receipt.id,
          number: row.receipt.number,
          status: toDomainReceiptStatus(row.receipt.status),
        }
      : null,
    tickets: row.tickets.map((ticket) => ({
      id: ticket.id,
      number: ticket.number,
      ticketTypeId: ticket.ticketTypeId,
      ticketTypeName: ticket.ticketTypeName,
      price: decimalToMoney(ticket.price),
      status: toDomainTicketStatus(ticket.status),
    })),
  });
}

function toDomainPaymentLine(
  paymentId: string,
  line: PaymentLineRow,
): PaymentLine {
  const amount = decimalToMoney(line.amount);
  switch (line.type) {
    case 'JOINING_FEE':
      return { type: PaymentLineType.JOINING_FEE, amount };
    case 'MONTHLY_DUE':
      if (!line.periodMonth) {
        throw new InvalidPaymentRecordError(
          paymentId,
          'MONTHLY_DUE line without period',
        );
      }
      return {
        type: PaymentLineType.MONTHLY_DUE,
        amount,
        period: dateToYearMonth(line.periodMonth),
      };
    case 'TICKET':
      if (!line.ticketType || !line.ticketTypeId || !line.quantity) {
        throw new InvalidPaymentRecordError(
          paymentId,
          'TICKET line without ticket type/quantity',
        );
      }
      return {
        type: PaymentLineType.TICKET,
        amount,
        activityId: line.ticketType.activityId,
        activityTitle: line.activityTitle ?? '',
        ticketTypeId: line.ticketTypeId,
        ticketTypeName: line.ticketTypeName ?? '',
        unitPrice: Money.fromMinor(
          Math.round(amount.minorUnits / line.quantity),
        ),
        quantity: line.quantity,
      };
  }
}

/** Pagamento novo (UC-08/UC-09/UC-14/UC-15). */
export function toPaymentCreateData(
  payment: Payment,
): Prisma.PaymentUncheckedCreateInput {
  return {
    id: payment.id,
    memberId: payment.payer.memberId,
    payerName: payment.payer.name,
    payerPhone: payment.payer.phone,
    payerMemberNumber: payment.payer.memberNumber,
    payerEmail: payment.payer.email,
    method: payment.method ? toPrismaPaymentMethod(payment.method) : null,
    reference: payment.reference,
    destinationAccountId: payment.destinationAccountId,
    origin: toPrismaPaymentOrigin(payment.origin),
    status: toPrismaPaymentStatus(payment.status),
    periodicity: payment.periodicity
      ? toPrismaPaymentPeriodicity(payment.periodicity)
      : null,
    discount: moneyToDecimal(payment.discount),
    total: moneyToDecimal(payment.total()),
    paidAt: payment.paidAt,
    notes: payment.notes,
    proofPath: payment.proof?.path ?? null,
    proofContentType: payment.proof?.contentType ?? null,
    possibleDuplicate: payment.possibleDuplicate,
    resubmissionOfId: payment.resubmissionOfId,
    submittedAt: payment.submittedAt,
    registeredById: payment.registeredBy.id,
    registeredByName: payment.registeredBy.name,
    reservationExpiresAt: payment.reservationExpiresAt,
    lines: {
      createMany: {
        data: payment.lines.map((line, position) => ({
          position,
          type: toPrismaPaymentLineType(line.type),
          amount: moneyToDecimal(line.amount),
          periodMonth:
            line.type === PaymentLineType.MONTHLY_DUE
              ? yearMonthToDate(line.period)
              : null,
          ...(line.type === PaymentLineType.TICKET
            ? {
                ticketTypeId: line.ticketTypeId,
                quantity: line.quantity,
                activityTitle: line.activityTitle,
                ticketTypeName: line.ticketTypeName,
              }
            : {}),
        })),
      },
    },
  };
}

/** Campos que mudam nas transições (confirmar, rejeitar, comprovativo, reembolso…). */
export function toPaymentTransitionData(
  payment: Payment,
): Prisma.PaymentUncheckedUpdateInput {
  const { refund, donation, refundRequest } = payment;
  return {
    status: toPrismaPaymentStatus(payment.status),
    method: payment.method ? toPrismaPaymentMethod(payment.method) : null,
    paidAt: payment.paidAt,
    reference: payment.reference,
    destinationAccountId: payment.destinationAccountId,
    notes: payment.notes,
    proofPath: payment.proof?.path ?? null,
    proofContentType: payment.proof?.contentType ?? null,
    possibleDuplicate: payment.possibleDuplicate,
    confirmedAt: payment.confirmation?.at ?? null,
    confirmedById: payment.confirmation?.byId ?? null,
    confirmedByName: payment.confirmation?.byName ?? null,
    rejectedAt: payment.rejection?.at ?? null,
    rejectedByName: payment.rejection?.byName ?? null,
    rejectionReason: payment.rejection
      ? toPrismaRejectionReason(payment.rejection.reason)
      : null,
    rejectionDetails: payment.rejection?.details ?? null,
    cancelledAt: payment.cancelledAt,
    voidedAt: payment.voiding?.at ?? null,
    voidedByName: payment.voiding?.byName ?? null,
    voidReason: payment.voiding?.reason ?? null,
    reservationExpiresAt: payment.reservationExpiresAt,
    expiredAt: payment.expiredAt,
    refundRequestedAt: refundRequest?.at ?? null,
    refundRequestReason: refundRequest?.reason ?? null,
    refundedAt: refund?.at ?? null,
    refundedByName: refund?.byName ?? null,
    refundMethod: refund ? toPrismaPaymentMethod(refund.method) : null,
    refundDate: refund?.date ?? null,
    refundReference: refund?.reference ?? null,
    refundReason: refund?.reason ?? null,
    refundProofPath: refund?.proof?.path ?? null,
    refundProofType: refund?.proof?.contentType ?? null,
    donationAt: donation?.at ?? null,
    donationByName: donation?.byName ?? null,
    donationNote: donation?.note ?? null,
  };
}

type ReceiptRow = Prisma.ReceiptGetPayload<object>;

export function toDomainReceipt(row: ReceiptRow): Receipt {
  return Receipt.restore({
    id: row.id,
    paymentId: row.paymentId,
    number: row.number,
    year: row.year,
    sequence: row.sequence,
    issuedAt: row.issuedAt,
    verificationCode: row.verificationCode,
    snapshot: row.snapshot as unknown as ReceiptSnapshot,
    status: toDomainReceiptStatus(row.status),
    statusChangedAt: row.statusChangedAt,
    statusReason: row.statusReason,
  });
}
