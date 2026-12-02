import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { formatCalendarDate } from '@/shared/domain/calendar';
import { ORGANIZATION } from '@/shared/infrastructure/documents/document-helpers';
import { Payment } from '../../domain/entities/payment.entity';
import { Receipt, ReceiptDraft } from '../../domain/entities/receipt.entity';
import { PaymentPeriodicity } from '../../domain/enums/payment.enums';
import { amountInWords } from '../../domain/services/amount-in-words';
import { BankAccountInfo } from '../../domain/value-objects/billing-settings';
import { describePaymentLine } from '../mappers/payment-description';
import { PAYMENT_LABELS } from '../payment-labels';

const LUANDA_OFFSET_MS = 60 * 60 * 1000;

/**
 * Conteúdo do recibo no momento da confirmação (UC-12 passo 3): dados do
 * pagador, linhas, valores e dados da LADHA ficam congelados no snapshot.
 */
@Injectable()
export class ReceiptDraftFactory {
  build(
    payment: Payment,
    account: BankAccountInfo | null,
  ): ReceiptDraft | null {
    const confirmation = payment.confirmation;
    if (!confirmation) throw new Error('Payment must be confirmed first');
    // UC-15 A3: pagamentos de valor 0 (ingressos gratuitos) não têm recibo.
    if (!payment.total().isPositive()) return null;
    const { method, paidAt } = payment;
    if (!method || !paidAt) throw new Error('Paid payment without method/date');

    const issuedAt = confirmation.at;
    // O ano da numeração é o da data de confirmação, em Luanda.
    const year = new Date(
      issuedAt.getTime() + LUANDA_OFFSET_MS,
    ).getUTCFullYear();
    const verificationCode = Receipt.verificationCodeFrom(randomBytes(8));
    const periodicity = payment.periodicity;

    return {
      year,
      issuedAt,
      verificationCode,
      snapshot: {
        issuedAt: issuedAt.toISOString(),
        organization: {
          name: ORGANIZATION.name,
          shortName: ORGANIZATION.shortName,
          address: ORGANIZATION.address,
          contacts: ORGANIZATION.contacts,
          nif: ORGANIZATION.nif,
          email: ORGANIZATION.email,
        },
        payer: {
          memberNumber: payment.payer.memberNumber,
          name: payment.payer.name,
          phone: payment.payer.phone,
        },
        lines: payment.lines.map((line) => ({
          description: describePaymentLine(line),
          amount: line.amount.toKwanza(),
        })),
        subtotal: payment.subtotal().toKwanza(),
        discount: payment.discount.toKwanza(),
        discountLabel:
          payment.discount.isPositive() &&
          periodicity &&
          periodicity !== PaymentPeriodicity.CUSTOM
            ? `Desconto ${PAYMENT_LABELS.periodicity[periodicity].toLowerCase()}`
            : null,
        total: payment.total().toKwanza(),
        totalInWords: amountInWords(payment.total()),
        payment: {
          method,
          methodLabel: PAYMENT_LABELS.method[method],
          paidAt: formatCalendarDate(paidAt),
          reference: payment.reference,
          destinationAccount: account
            ? `${account.bank} — ${account.iban}`
            : null,
        },
        confirmedBy: confirmation.byName,
        confirmedAt: confirmation.at.toISOString(),
        verificationCode,
      },
    };
  }
}
