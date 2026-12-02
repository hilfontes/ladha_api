import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import {
  type INotifier,
  NOTIFIER,
} from '@/shared/application/ports/notifier.port';
import { describePayment } from '@/modules/payments/application/mappers/payment-description';
import { PAYMENT_ENTITY } from '@/modules/payments/application/payment-labels';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';
import {
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '@/modules/payments/domain/interfaces/payment-repository.interface';
import { TicketSalesService } from '../services/ticket-sales.service';
import { SYSTEM_META } from './portal-tickets.use-cases';

const BATCH = 200;

/**
 * UC-15 A1 — reservas sem comprovativo depois do prazo passam a `Expirado`,
 * os lugares são libertados e o associado recebe um email.
 */
@Injectable()
export class ExpireReservationsUseCase {
  private readonly logger = new Logger(ExpireReservationsUseCase.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    private readonly sales: TicketSalesService,
  ) {}

  /** Devolve quantas reservas expiraram. */
  async execute(): Promise<number> {
    const now = this.sales.now();
    let expired = 0;
    for (const payment of await this.payments.findExpiredReservations(
      now,
      BATCH,
    )) {
      payment.expire(now);
      // Só se ainda estiver à espera do comprovativo (pode ter chegado agora).
      const saved = await this.payments.saveTransition(
        payment,
        PaymentStatus.PENDING,
        { awaitingProof: true },
      );
      if (!saved) continue;
      expired += 1;
      await this.audit.record({
        action: 'PAYMENT_EXPIRED',
        entityType: PAYMENT_ENTITY,
        entityId: payment.id,
        meta: SYSTEM_META,
        details: {
          description: describePayment(payment),
          total: payment.total().toKwanza(),
        },
      });
      await this.notifier
        .notify({ type: 'RESERVATION_EXPIRED', paymentId: payment.id })
        .catch((error: unknown) =>
          this.logger.warn(`Notification failed: ${String(error)}`),
        );
    }
    if (expired > 0) this.logger.log(`${expired} reserva(s) expirada(s).`);
    return expired;
  }
}
