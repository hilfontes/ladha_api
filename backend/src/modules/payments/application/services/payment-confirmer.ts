import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import {
  type INotifier,
  NOTIFIER,
} from '@/shared/application/ports/notifier.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import {
  ConfirmCorrections,
  IssuedTicket,
  Payment,
  PaymentActor,
} from '../../domain/entities/payment.entity';
import { Receipt } from '../../domain/entities/receipt.entity';
import { PaymentNotFoundError } from '../../domain/errors/payment.errors';
import {
  BILLING_CATALOG,
  type IBillingCatalog,
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '../../domain/interfaces/payment-repository.interface';
import {
  BILLING_SETTINGS,
  type BillingSettings,
} from '../../domain/value-objects/billing-settings';
import { PAYMENT_ENTITY, RECEIPT_ENTITY } from '../payment-labels';
import { ReceiptDraftFactory } from './receipt-draft.factory';

/** Quem está a usar a API de administração (sem sessão ainda). */
export function adminActor(meta: RequestMeta): PaymentActor {
  // TODO(UC-A01): `memberId` = ficha de associado ligada à conta (RN-11).
  return { id: meta.actorId, name: meta.actorName, memberId: null };
}

export interface ConfirmOutcome {
  payment: Payment;
  receipt: Receipt | null;
  tickets: IssuedTicket[];
}

/**
 * UC-10 passo 6 — confirmar e emitir o recibo numa única transacção; depois,
 * auditoria e notificação do pagador. Usado na confirmação individual, em
 * lote e em "Registar e confirmar" (UC-08).
 */
@Injectable()
export class PaymentConfirmer {
  private readonly logger = new Logger(PaymentConfirmer.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(BILLING_CATALOG) private readonly catalog: IBillingCatalog,
    @Inject(BILLING_SETTINGS) private readonly settings: BillingSettings,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly receipts: ReceiptDraftFactory,
  ) {}

  async confirm(
    paymentId: string,
    corrections: ConfirmCorrections,
    meta: RequestMeta,
  ): Promise<ConfirmOutcome> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new PaymentNotFoundError(paymentId);

    const changes = payment.confirm(
      adminActor(meta),
      corrections,
      { segregationOfDuties: this.settings.segregationOfDuties },
      this.clock.now(),
    );
    const accounts = await this.catalog.bankAccounts();
    const account =
      accounts.find((a) => a.id === payment.destinationAccountId) ?? null;
    if (payment.destinationAccountId && !account) {
      // Conta inexistente: falha cedo com erro de campo, antes da transacção.
      throw new DomainValidationError({
        destinationAccountId: ['Conta de destino desconhecida.'],
      });
    }

    const result = await this.payments.confirm(
      payment,
      this.receipts.build(payment, account),
    );
    if (!result) {
      // UC-10 A4 — outro administrador foi mais rápido.
      const current = await this.payments.findById(paymentId);
      throw (current ?? payment).alreadyProcessedError();
    }
    const { receipt, tickets } = result;
    payment.attachTickets(tickets);
    if (receipt) {
      payment.attachReceipt({
        id: receipt.id,
        number: receipt.number,
        status: receipt.status,
      });
    }

    await this.audit.record({
      action: 'PAYMENT_CONFIRMED',
      entityType: PAYMENT_ENTITY,
      entityId: payment.id,
      meta,
      details: {
        total: payment.total().toKwanza(),
        receiptNumber: receipt?.number ?? null,
        corrections: changes,
      },
    });
    if (receipt) {
      await this.audit.record({
        action: 'RECEIPT_ISSUED',
        entityType: RECEIPT_ENTITY,
        entityId: receipt.id,
        meta,
        details: { number: receipt.number, paymentId: payment.id },
      });
    }
    if (tickets.length > 0) {
      // UC-14 passo 8 — ingressos emitidos (um por unidade).
      await this.audit.record({
        action: 'TICKETS_ISSUED',
        entityType: PAYMENT_ENTITY,
        entityId: payment.id,
        meta,
        details: {
          activityId: payment.activityId(),
          count: tickets.length,
          first: tickets[0].number,
          last: tickets[tickets.length - 1].number,
        },
      });
    }
    await this.notifier
      .notify({
        type: 'PAYMENT_CONFIRMED',
        paymentId: payment.id,
        receiptId: receipt?.id ?? null,
      })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );
    return { payment, receipt, tickets };
  }
}
