import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { StoredFile } from '@/shared/application/ports/file-storage.port';
import {
  type INotifier,
  NOTIFIER,
} from '@/shared/application/ports/notifier.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { ACTIVITY_ENTITY } from '@/modules/activities/application/activity-labels';
import { ActivityDetailLoader } from '@/modules/activities/application/services/activity-detail.loader';
import { ActivityConcurrentChangeError } from '@/modules/activities/domain/errors/activity.errors';
import { PaymentResponseDto } from '@/modules/payments/application/dtos/payment-response.dto';
import { describePayment } from '@/modules/payments/application/mappers/payment-description';
import { PaymentMapper } from '@/modules/payments/application/mappers/payment.mapper';
import {
  PAYMENT_ENTITY,
  RECEIPT_ENTITY,
} from '@/modules/payments/application/payment-labels';
import { adminActor } from '@/modules/payments/application/services/payment-confirmer';
import {
  PaymentProofStore,
  UploadedProof,
} from '@/modules/payments/application/services/payment-proof.store';
import {
  Payment,
  PaymentProof,
} from '@/modules/payments/domain/entities/payment.entity';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';
import {
  PaymentNotFoundError,
  PaymentProofNotFoundError,
} from '@/modules/payments/domain/errors/payment.errors';
import {
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '@/modules/payments/domain/interfaces/payment-repository.interface';
import {
  CancelActivityDto,
  ConvertToDonationDto,
  RefundPaymentDto,
} from '../dtos/ticket-input.dto';
import { CancelActivityResultDto } from '../dtos/ticket-response.dto';
import {
  ACTIVITY_CANCELLATION_REPOSITORY,
  type IActivityCancellationRepository,
  PaymentTransition,
} from '../ports/activity-cancellation.port';
import { TicketSalesService } from '../services/ticket-sales.service';

const MAX_ATTEMPTS = 3;

/**
 * UC-16 — Cancelar actividade: fecha as vendas, rejeita os pendentes
 * ("Actividade cancelada") e passa os confirmados a "A reembolsar", tudo na
 * mesma transacção. Nenhum registo é apagado (critério 4).
 */
@Injectable()
export class CancelActivityUseCase {
  private readonly logger = new Logger(CancelActivityUseCase.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(ACTIVITY_CANCELLATION_REPOSITORY)
    private readonly cancellations: IActivityCancellationRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    private readonly sales: TicketSalesService,
    private readonly loader: ActivityDetailLoader,
  ) {}

  async execute(
    activityId: string,
    dto: CancelActivityDto,
    meta: RequestMeta,
  ): Promise<CancelActivityResultDto> {
    // TODO(UC-A01): confirmar a password (`dto.password`) contra a sessão.
    let attempt = 0;
    for (;;) {
      attempt += 1;
      const now = this.sales.now();
      const activity = await this.sales.loadActivity(activityId);
      activity.cancel(meta.actorName, dto.reason, now);
      const reason = activity.cancellation!.reason;

      const transitions: PaymentTransition[] = [];
      for (const payment of await this.payments.findByActivity(activityId)) {
        if (payment.status === PaymentStatus.PENDING) {
          payment.rejectForCancelledActivity(meta.actorName, reason, now);
          transitions.push({ payment, expected: PaymentStatus.PENDING });
        } else if (
          payment.status === PaymentStatus.CONFIRMED &&
          !payment.donation
        ) {
          payment.requestRefund(`Actividade cancelada: ${reason}`, now);
          transitions.push({ payment, expected: PaymentStatus.CONFIRMED });
        }
      }
      try {
        await this.cancellations.cancel(activity, transitions);
      } catch (error) {
        // Uma venda ou confirmação cruzou-se com o cancelamento: recomeça.
        if (
          error instanceof ActivityConcurrentChangeError &&
          attempt < MAX_ATTEMPTS
        ) {
          continue;
        }
        throw error;
      }

      const rejected = transitions.filter(
        (t) => t.payment.status === PaymentStatus.REJECTED,
      );
      const toRefund = transitions.filter(
        (t) => t.payment.status === PaymentStatus.TO_REFUND,
      );
      await this.audit.record({
        action: 'ACTIVITY_CANCELLED',
        entityType: ACTIVITY_ENTITY,
        entityId: activityId,
        meta,
        details: {
          criticality: 'HIGH',
          title: activity.title,
          reason,
          rejected: rejected.length,
          toRefund: toRefund.length,
          reauthenticated: false,
        },
      });
      for (const { payment } of transitions) {
        await this.audit.record({
          action:
            payment.status === PaymentStatus.REJECTED
              ? 'PAYMENT_REJECTED'
              : 'PAYMENT_REFUND_REQUESTED',
          entityType: PAYMENT_ENTITY,
          entityId: payment.id,
          meta,
          details: {
            description: describePayment(payment),
            total: payment.total().toKwanza(),
            reason: `Actividade cancelada: ${reason}`,
            automatic: true,
          },
        });
      }
      await this.notifier
        .notify({
          type: 'ACTIVITY_CANCELLED',
          activityId,
          reason,
          buyers: transitions.length,
        })
        .catch((error: unknown) =>
          this.logger.warn(`Notification failed: ${String(error)}`),
        );
      return {
        activity: await this.loader.detail(activityId),
        rejected: rejected.length,
        toRefund: toRefund.length,
      };
    }
  }
}

async function loadTicketPayment(
  payments: IPaymentRepository,
  id: string,
): Promise<Payment> {
  const payment = await payments.findById(id);
  if (!payment) throw new PaymentNotFoundError(id);
  return payment;
}

/**
 * UC-16 — Registar reembolso (valor total): a partir de "A reembolsar" ou,
 * com motivo, de uma compra confirmada (desistência, regra 3).
 */
@Injectable()
export class RefundPaymentUseCase {
  private readonly logger = new Logger(RefundPaymentUseCase.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    private readonly sales: TicketSalesService,
    private readonly proofs: PaymentProofStore,
  ) {}

  async execute(
    id: string,
    dto: RefundPaymentDto,
    proofFile: UploadedProof | undefined,
    meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    const payment = await loadTicketPayment(this.payments, id);
    const expected = payment.status;
    let proof: PaymentProof | null = null;
    try {
      proof = proofFile ? await this.proofs.save(id, proofFile) : null;
      payment.refundTo(
        adminActor(meta),
        {
          method: dto.method,
          date: dto.date,
          reference: dto.reference,
          reason: dto.reason,
          proof,
        },
        this.sales.now(),
      );
      if (!(await this.payments.saveTransition(payment, expected))) {
        const current = await this.payments.findById(id);
        throw (current ?? payment).alreadyProcessedError();
      }
    } catch (error) {
      await this.proofs.discard(proof);
      throw error;
    }

    const refund = payment.refund!;
    await this.audit.record({
      action: 'PAYMENT_REFUNDED',
      entityType: PAYMENT_ENTITY,
      entityId: id,
      meta,
      details: {
        criticality: 'HIGH',
        description: describePayment(payment),
        total: payment.total().toKwanza(),
        method: refund.method,
        reference: refund.reference,
        reason: refund.reason ?? payment.refundRequest?.reason ?? null,
        individual: expected === PaymentStatus.CONFIRMED,
        tickets: payment.tickets.map((t) => t.number),
      },
    });
    if (payment.receipt) {
      await this.audit.record({
        action: 'RECEIPT_REFUNDED',
        entityType: RECEIPT_ENTITY,
        entityId: payment.receipt.id,
        meta,
        details: { number: payment.receipt.number },
      });
    }
    await this.notifier
      .notify({ type: 'PAYMENT_REFUNDED', paymentId: id })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );
    return PaymentMapper.toResponseDto(payment);
  }
}

/** UC-16 — Converter em donativo (concordância do comprador na observação). */
@Injectable()
export class ConvertToDonationUseCase {
  private readonly logger = new Logger(ConvertToDonationUseCase.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    private readonly sales: TicketSalesService,
  ) {}

  async execute(
    id: string,
    dto: ConvertToDonationDto,
    meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    const payment = await loadTicketPayment(this.payments, id);
    const expected = payment.status;
    payment.convertToDonation(adminActor(meta), dto.note, this.sales.now());
    if (!(await this.payments.saveTransition(payment, expected))) {
      const current = await this.payments.findById(id);
      throw (current ?? payment).alreadyProcessedError();
    }
    await this.audit.record({
      action: 'PAYMENT_CONVERTED_TO_DONATION',
      entityType: PAYMENT_ENTITY,
      entityId: id,
      meta,
      details: {
        criticality: 'HIGH',
        description: describePayment(payment),
        total: payment.total().toKwanza(),
        note: payment.donation?.note,
        tickets: payment.tickets.map((t) => t.number),
      },
    });
    await this.notifier
      .notify({ type: 'PAYMENT_CONVERTED_TO_DONATION', paymentId: id })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );
    return PaymentMapper.toResponseDto(payment);
  }
}

/** Comprovativo do reembolso (storage privado). */
@Injectable()
export class GetRefundProofUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    private readonly proofs: PaymentProofStore,
  ) {}

  async execute(id: string): Promise<StoredFile> {
    const payment = await loadTicketPayment(this.payments, id);
    if (!payment.refund?.proof) throw new PaymentProofNotFoundError();
    return this.proofs.read(payment.refund.proof);
  }
}
