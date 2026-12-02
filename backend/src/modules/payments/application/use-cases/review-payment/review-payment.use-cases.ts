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
import { DomainError } from '@/shared/domain/errors/domain.error';
import { PaymentStatus } from '../../../domain/enums/payment.enums';
import { PaymentNotFoundError } from '../../../domain/errors/payment.errors';
import {
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '../../../domain/interfaces/payment-repository.interface';
import {
  BILLING_SETTINGS,
  type BillingSettings,
} from '../../../domain/value-objects/billing-settings';
import {
  ConfirmPaymentDto,
  ConfirmPaymentsBatchDto,
  RejectPaymentDto,
  VoidPaymentDto,
} from '../../dtos/payment-input.dto';
import {
  BatchConfirmResultDto,
  PaymentResponseDto,
} from '../../dtos/payment-response.dto';
import { describePayment } from '../../mappers/payment-description';
import { PaymentMapper } from '../../mappers/payment.mapper';
import {
  PAYMENT_ENTITY,
  PAYMENT_LABELS,
  RECEIPT_ENTITY,
} from '../../payment-labels';
import { adminActor, PaymentConfirmer } from '../../services/payment-confirmer';

/** UC-10 — Confirmar (correcções opcionais de data, referência e conta). */
@Injectable()
export class ConfirmPaymentUseCase {
  constructor(private readonly confirmer: PaymentConfirmer) {}

  async execute(
    id: string,
    dto: ConfirmPaymentDto,
    meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    const { payment } = await this.confirmer.confirm(id, dto, meta);
    return PaymentMapper.toResponseDto(payment);
  }
}

/**
 * UC-10 A3 — Confirmação em lote. Cada pagamento é independente: uma falha
 * não anula os outros. Os "possíveis duplicados" ficam de fora (revisão
 * individual obrigatória).
 */
@Injectable()
export class ConfirmPaymentsBatchUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    private readonly confirmer: PaymentConfirmer,
  ) {}

  async execute(
    dto: ConfirmPaymentsBatchDto,
    meta: RequestMeta,
  ): Promise<BatchConfirmResultDto> {
    const found = new Map(
      (await this.payments.findAllByIds(dto.ids)).map((p) => [p.id, p]),
    );
    const results: BatchConfirmResultDto['results'] = [];
    // Em série: a numeração dos recibos segue a ordem pedida.
    for (const id of dto.ids) {
      const payment = found.get(id);
      if (!payment) {
        results.push({
          id,
          ok: false,
          receiptNumber: null,
          error: 'Pagamento não encontrado.',
        });
        continue;
      }
      if (payment.possibleDuplicate) {
        results.push({
          id,
          ok: false,
          receiptNumber: null,
          error:
            'Possível duplicado: confirme-o individualmente, depois de o verificar.',
        });
        continue;
      }
      try {
        const { receipt } = await this.confirmer.confirm(id, {}, meta);
        results.push({
          id,
          ok: true,
          receiptNumber: receipt?.number ?? null,
          error: null,
        });
      } catch (error) {
        if (!(error instanceof DomainError)) throw error;
        results.push({
          id,
          ok: false,
          receiptNumber: null,
          error: error.message,
        });
      }
    }
    const confirmed = results.filter((r) => r.ok).length;
    return { results, confirmed, failed: results.length - confirmed };
  }
}

/** UC-10 — Rejeitar, com motivo e descrição; liberta as quotas/lugares. */
@Injectable()
export class RejectPaymentUseCase {
  private readonly logger = new Logger(RejectPaymentUseCase.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(
    id: string,
    dto: RejectPaymentDto,
    meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    const payment = await this.payments.findById(id);
    if (!payment) throw new PaymentNotFoundError(id);
    payment.reject(adminActor(meta), dto.reason, dto.details, this.clock.now());

    if (!(await this.payments.saveTransition(payment, PaymentStatus.PENDING))) {
      const current = await this.payments.findById(id);
      throw (current ?? payment).alreadyProcessedError();
    }
    await this.audit.record({
      action: 'PAYMENT_REJECTED',
      entityType: PAYMENT_ENTITY,
      entityId: id,
      meta,
      details: {
        description: describePayment(payment),
        total: payment.total().toKwanza(),
        reason: dto.reason,
        details: payment.rejection?.details,
      },
    });
    await this.notifier
      .notify({
        type: 'PAYMENT_REJECTED',
        paymentId: id,
        reason: `${PAYMENT_LABELS.rejectionReason[dto.reason]}: ${payment.rejection?.details ?? ''}`,
      })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );
    return PaymentMapper.toResponseDto(payment);
  }
}

/**
 * UC-11 — Anular pagamento confirmado: o recibo passa a "Anulado" (o nº nunca
 * é reutilizado) e as quotas/jóia voltam a ficar em aberto.
 */
@Injectable()
export class VoidPaymentUseCase {
  private readonly logger = new Logger(VoidPaymentUseCase.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(BILLING_SETTINGS) private readonly settings: BillingSettings,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(
    id: string,
    dto: VoidPaymentDto,
    meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    // TODO(UC-A01): re-autenticação — validar `dto.password` contra a sessão.
    const payment = await this.payments.findById(id);
    if (!payment) throw new PaymentNotFoundError(id);
    payment.void(
      adminActor(meta),
      dto.reason,
      { segregationOfDuties: this.settings.segregationOfDuties },
      this.clock.now(),
    );

    if (
      !(await this.payments.saveTransition(payment, PaymentStatus.CONFIRMED))
    ) {
      const current = await this.payments.findById(id);
      throw (current ?? payment).alreadyProcessedError();
    }
    const receipt = payment.receipt;
    await this.audit.record({
      action: 'PAYMENT_VOIDED',
      entityType: PAYMENT_ENTITY,
      entityId: id,
      meta,
      details: {
        criticality: 'HIGH',
        description: describePayment(payment),
        total: payment.total().toKwanza(),
        receiptNumber: receipt?.number ?? null,
        reason: payment.voiding?.reason,
        reauthenticated: false,
      },
    });
    if (receipt) {
      await this.audit.record({
        action: 'RECEIPT_VOIDED',
        entityType: RECEIPT_ENTITY,
        entityId: receipt.id,
        meta,
        details: {
          criticality: 'HIGH',
          number: receipt.number,
          reason: payment.voiding?.reason,
        },
      });
    }
    await this.notifier
      .notify({ type: 'PAYMENT_VOIDED', paymentId: id, reason: dto.reason })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );
    return PaymentMapper.toResponseDto(payment);
  }
}
