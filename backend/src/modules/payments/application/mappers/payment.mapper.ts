import { formatCalendarDate } from '@/shared/domain/calendar';
import { Member } from '@/modules/members/domain/entities/member.entity';
import { DuesPolicy } from '@/modules/members/domain/value-objects/dues-policy.vo';
import { Payment, PaymentLine } from '../../domain/entities/payment.entity';
import { Receipt } from '../../domain/entities/receipt.entity';
import { PaymentLineType } from '../../domain/enums/payment.enums';
import { DuesQuote } from '../../domain/services/dues-quote';
import { BankAccountInfo } from '../../domain/value-objects/billing-settings';
import {
  BankAccountDto,
  PayerDuesDto,
  PaymentLineDto,
  PaymentQuoteDto,
  PaymentResponseDto,
} from '../dtos/payment-response.dto';
import { ReceiptListItemDto } from '../dtos/receipt-response.dto';
import {
  describeDuesPeriods,
  describePayment,
  describePaymentLine,
} from './payment-description';

export function toLineDto(line: PaymentLine): PaymentLineDto {
  return {
    type: line.type,
    description: describePaymentLine(line),
    amount: line.amount.toKwanza(),
    ...(line.type === PaymentLineType.MONTHLY_DUE
      ? { period: line.period.toString() }
      : {}),
    ...(line.type === PaymentLineType.TICKET
      ? {
          activityId: line.activityId,
          ticketTypeId: line.ticketTypeId,
          ticketTypeName: line.ticketTypeName,
          quantity: line.quantity,
          unitPrice: line.unitPrice.toKwanza(),
        }
      : {}),
  };
}

export const PaymentMapper = {
  toResponseDto(payment: Payment): PaymentResponseDto {
    const { rejection, voiding, confirmation, refund, donation } = payment;
    const [ticketLine] = payment.ticketLines();
    return {
      id: payment.id,
      payer: { ...payment.payer },
      description: describePayment(payment),
      lineTypes: payment.lineTypes(),
      lines: payment.lines.map(toLineDto),
      subtotal: payment.subtotal().toKwanza(),
      discount: payment.discount.toKwanza(),
      total: payment.total().toKwanza(),
      periodicity: payment.periodicity,
      method: payment.method,
      reference: payment.reference,
      destinationAccountId: payment.destinationAccountId,
      origin: payment.origin,
      status: payment.status,
      paidAt: payment.paidAt ? formatCalendarDate(payment.paidAt) : null,
      submittedAt: payment.submittedAt.toISOString(),
      registeredBy: payment.registeredBy.name,
      confirmedAt: confirmation?.at.toISOString() ?? null,
      confirmedBy: confirmation?.byName ?? null,
      rejection: rejection
        ? {
            at: rejection.at.toISOString(),
            by: rejection.byName,
            reason: rejection.reason,
            details: rejection.details,
          }
        : null,
      cancelledAt: payment.cancelledAt?.toISOString() ?? null,
      voiding: voiding
        ? {
            at: voiding.at.toISOString(),
            by: voiding.byName,
            reason: voiding.reason,
          }
        : null,
      receiptNumber: payment.receiptNumber,
      receipt: payment.receipt ? { ...payment.receipt } : null,
      hasProof: payment.proof !== null,
      notes: payment.notes,
      possibleDuplicate: payment.possibleDuplicate,
      resubmissionOfId: payment.resubmissionOfId,
      activity: ticketLine
        ? { id: ticketLine.activityId, title: ticketLine.activityTitle }
        : null,
      tickets: payment.tickets.map((ticket) => ({
        id: ticket.id,
        number: ticket.number,
        ticketTypeId: ticket.ticketTypeId,
        ticketTypeName: ticket.ticketTypeName,
        price: ticket.price.toKwanza(),
        status: ticket.status,
      })),
      awaitingProof: payment.isAwaitingProof(),
      reservationExpiresAt: payment.reservationExpiresAt?.toISOString() ?? null,
      expiredAt: payment.expiredAt?.toISOString() ?? null,
      refundRequest: payment.refundRequest
        ? {
            at: payment.refundRequest.at.toISOString(),
            reason: payment.refundRequest.reason,
          }
        : null,
      refund: refund
        ? {
            at: refund.at.toISOString(),
            by: refund.byName,
            method: refund.method,
            date: formatCalendarDate(refund.date),
            reference: refund.reference,
            reason: refund.reason,
            hasProof: refund.proof !== null,
          }
        : null,
      donation: donation
        ? {
            at: donation.at.toISOString(),
            by: donation.byName,
            note: donation.note,
          }
        : null,
    };
  },

  toQuoteDto(quote: DuesQuote): PaymentQuoteDto {
    return {
      months: quote.months.map((m) => m.toString()),
      periodLabel: describeDuesPeriods(quote.months),
      lines: quote.lines.map(toLineDto),
      subtotal: quote.subtotal.toKwanza(),
      discountPercent: quote.discountPercent,
      discount: quote.discount.toKwanza(),
      total: quote.total.toKwanza(),
    };
  },

  toPayerDues(member: Member, now: Date, policy: DuesPolicy): PayerDuesDto {
    const dues = member.duesSituation(now, policy);
    return {
      overdueMonths: dues.overdueMonths,
      pendingMonths: dues.pendingMonths,
      joiningFee: dues.joiningFee,
      isUpToDate: dues.isUpToDate,
      paidThrough: dues.paidThrough?.toString() ?? null,
    };
  },

  toBankAccountDto(account: BankAccountInfo): BankAccountDto {
    return {
      id: account.id,
      bank: account.bank,
      holder: account.holder,
      iban: account.iban,
      accountNumber: account.accountNumber,
    };
  },

  toReceiptListItem(receipt: Receipt, payment: Payment): ReceiptListItemDto {
    return {
      id: receipt.id,
      number: receipt.number,
      issuedAt: receipt.issuedAt.toISOString(),
      status: receipt.status,
      paymentId: payment.id,
      payer: { ...payment.payer },
      description: describePayment(payment),
      lineTypes: payment.lineTypes(),
      method: receipt.snapshot.payment.method,
      total: receipt.snapshot.total,
      confirmedBy: receipt.snapshot.confirmedBy,
    };
  },
};
