import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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
import { formatMemberNumber } from '@/shared/infrastructure/documents/document-helpers';
import { Member } from '@/modules/members/domain/entities/member.entity';
import { Payment, PaymentProof } from '../../../domain/entities/payment.entity';
import {
  PaymentOrigin,
  PaymentStatus,
} from '../../../domain/enums/payment.enums';
import {
  InvalidPaymentTransitionError,
  PaymentNotFoundError,
  PendingPaymentExistsError,
} from '../../../domain/errors/payment.errors';
import {
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '../../../domain/interfaces/payment-repository.interface';
import { memberMethods } from '../../../domain/value-objects/billing-settings';
import { SubmitPaymentDto } from '../../dtos/payment-input.dto';
import {
  PaymentResponseDto,
  RegisterPaymentResultDto,
} from '../../dtos/payment-response.dto';
import { describePayment } from '../../mappers/payment-description';
import { PaymentMapper } from '../../mappers/payment.mapper';
import { PAYMENT_ENTITY } from '../../payment-labels';
import { BillingService } from '../../services/billing.service';
import {
  PaymentProofStore,
  UploadedProof,
} from '../../services/payment-proof.store';
import {
  assertExpectedTotal,
  assertMethodAllowed,
  DUPLICATE_REFERENCE_WARNING,
  payerOf,
} from '../register-payment/register-payment.use-case';

/** Nome do associado na auditoria das acções do portal. */
export function portalMeta(meta: RequestMeta, member: Member): RequestMeta {
  return {
    ...meta,
    actorId: member.id,
    actorName: `Associado nº ${formatMemberNumber(member.memberNumber)} — ${member.fullName}`,
  };
}

/** UC-09 — Submeter Pagamento (Associado), com comprovativo obrigatório. */
@Injectable()
export class SubmitPaymentUseCase {
  private readonly logger = new Logger(SubmitPaymentUseCase.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly billing: BillingService,
    private readonly proofs: PaymentProofStore,
  ) {}

  async execute(
    memberId: string,
    dto: SubmitPaymentDto,
    proofFile: UploadedProof | undefined,
    requestMeta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    const settings = this.billing.billingSettings;
    assertMethodAllowed(dto.method, memberMethods(settings));
    const member = await this.billing.loadMember(memberId);
    const meta = portalMeta(requestMeta, member);

    // UC-09 A3 — no máximo 1 pagamento de quotas pendente.
    const [pending] = await this.payments.findPendingDuesPayments(memberId);
    if (pending) throw new PendingPaymentExistsError(pending.submittedAt);

    if (dto.resubmissionOf) {
      await this.assertResubmittable(dto.resubmissionOf, memberId);
    }

    const quote = await this.billing.quote(member, {
      includeJoiningFee: dto.includeJoiningFee,
      periodicity: dto.periodicity ?? null,
      customMonths: dto.customMonths ?? null,
      origin: PaymentOrigin.MEMBER,
    });
    assertExpectedTotal(dto.expectedTotal, quote);

    const reference = dto.reference.trim();
    const possibleDuplicate = reference
      ? await this.payments.isReferenceInUse(reference)
      : false;

    const id = randomUUID();
    let proof: PaymentProof | null = null;
    let payment: Payment;
    try {
      proof = proofFile ? await this.proofs.save(id, proofFile) : null;
      payment = Payment.register(
        {
          id,
          payer: payerOf(member),
          lines: quote.lines,
          discount: quote.discount,
          periodicity: dto.periodicity ?? null,
          method: dto.method,
          reference,
          destinationAccountId: null,
          paidAt: dto.paidAt,
          notes: dto.notes,
          proof,
          origin: PaymentOrigin.MEMBER,
          registeredBy: { id: meta.actorId, name: meta.actorName },
          possibleDuplicate,
          resubmissionOfId: dto.resubmissionOf ?? null,
          maxAgeDays: settings.memberSubmissionMaxAgeDays,
        },
        this.clock.now(),
      );
      await this.payments.create(payment);
    } catch (error) {
      await this.proofs.discard(proof);
      throw error;
    }

    await this.audit.record({
      action: 'PAYMENT_SUBMITTED',
      entityType: PAYMENT_ENTITY,
      entityId: payment.id,
      meta,
      details: {
        memberId,
        description: describePayment(payment),
        total: payment.total().toKwanza(),
        method: payment.method,
        reference: payment.reference,
        paidAt: dto.paidAt,
        possibleDuplicate,
        resubmissionOf: dto.resubmissionOf ?? null,
      },
    });
    await this.notifier
      .notify({
        type: 'PAYMENT_SUBMITTED',
        paymentId: payment.id,
        payerName: member.fullName,
      })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );

    return {
      payment: PaymentMapper.toResponseDto(payment),
      warning: possibleDuplicate ? DUPLICATE_REFERENCE_WARNING : null,
    };
  }

  /** UC-09 A2 — só se submete de novo um pagamento próprio e rejeitado. */
  private async assertResubmittable(
    paymentId: string,
    memberId: string,
  ): Promise<void> {
    const original = await this.payments.findById(paymentId);
    if (!original || original.payer.memberId !== memberId) {
      throw new PaymentNotFoundError(paymentId);
    }
    if (original.status !== PaymentStatus.REJECTED) {
      throw new InvalidPaymentTransitionError(
        'Só pode submeter de novo um pagamento rejeitado.',
      );
    }
  }
}

/** UC-09 A1 — o associado cancela a sua submissão pendente. */
@Injectable()
export class CancelPaymentUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly billing: BillingService,
  ) {}

  async execute(
    memberId: string,
    paymentId: string,
    requestMeta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    const payment = await this.payments.findById(paymentId);
    // Pagamentos de outros associados: 404 (não revela que existem).
    if (!payment || payment.payer.memberId !== memberId) {
      throw new PaymentNotFoundError(paymentId);
    }
    const member = await this.billing.loadMember(memberId);
    payment.cancelByPayer(memberId, this.clock.now());
    const saved = await this.payments.saveTransition(
      payment,
      PaymentStatus.PENDING,
    );
    if (!saved) {
      const current = await this.payments.findById(paymentId);
      throw (current ?? payment).alreadyProcessedError();
    }
    await this.audit.record({
      action: 'PAYMENT_CANCELLED',
      entityType: PAYMENT_ENTITY,
      entityId: payment.id,
      meta: portalMeta(requestMeta, member),
      details: { description: describePayment(payment) },
    });
    return PaymentMapper.toResponseDto(payment);
  }
}
