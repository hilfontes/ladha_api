import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { StoredFile } from '@/shared/application/ports/file-storage.port';
import { RequestMeta } from '@/shared/application/request-meta';
import {
  DUES_POLICY,
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '@/modules/members/domain/interfaces/member-repository.interface';
import { DuesPolicy } from '@/modules/members/domain/value-objects/dues-policy.vo';
import { Payment } from '../../../domain/entities/payment.entity';
import { PaymentStatus } from '../../../domain/enums/payment.enums';
import { PaymentNotFoundError } from '../../../domain/errors/payment.errors';
import {
  BILLING_CATALOG,
  type IBillingCatalog,
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '../../../domain/interfaces/payment-repository.interface';
import {
  BILLING_SETTINGS,
  type BillingSettings,
} from '../../../domain/value-objects/billing-settings';
import {
  PaymentDetailDto,
  PaymentResponseDto,
} from '../../dtos/payment-response.dto';
import { PaymentMapper } from '../../mappers/payment.mapper';
import { PAYMENT_ENTITY } from '../../payment-labels';
import { adminActor } from '../../services/payment-confirmer';
import { PaymentProofStore } from '../../services/payment-proof.store';

const HISTORY_LIMIT = 50;

/** ECR-12a — detalhe do pagamento (admin), com permissões e histórico. */
@Injectable()
export class GetPaymentUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(BILLING_CATALOG) private readonly catalog: IBillingCatalog,
    @Inject(BILLING_SETTINGS) private readonly settings: BillingSettings,
    @Inject(DUES_POLICY) private readonly policy: DuesPolicy,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(id: string, meta: RequestMeta): Promise<PaymentDetailDto> {
    const payment = await this.payments.findById(id);
    if (!payment) throw new PaymentNotFoundError(id);

    const [record, accounts, history] = await Promise.all([
      payment.payer.memberId
        ? this.members.findById(payment.payer.memberId)
        : Promise.resolve(null),
      this.catalog.bankAccounts(),
      this.audit.findByEntity(PAYMENT_ENTITY, id, {
        page: 1,
        limit: HISTORY_LIMIT,
      }),
    ]);
    const account = accounts.find((a) => a.id === payment.destinationAccountId);
    const actor = adminActor(meta);
    const options = { segregationOfDuties: this.settings.segregationOfDuties };
    const blockedReason = payment.reviewBlockedReason(actor, options);
    const isPending = payment.status === PaymentStatus.PENDING;

    return {
      ...PaymentMapper.toResponseDto(payment),
      payerDues: record
        ? PaymentMapper.toPayerDues(
            record.member,
            this.clock.now(),
            this.policy,
          )
        : null,
      destinationAccount: account
        ? PaymentMapper.toBankAccountDto(account)
        : null,
      bankAccounts: accounts
        .filter((a) => a.active)
        .map((a) => PaymentMapper.toBankAccountDto(a)),
      proofContentType: payment.proof?.contentType ?? null,
      permissions: {
        canConfirm: isPending && blockedReason === null,
        canReject: isPending && !payment.isOwnPayment(actor),
        canVoid:
          payment.status === PaymentStatus.CONFIRMED &&
          !payment.donation &&
          !payment.isOwnPayment(actor),
        canRefund: payment.canBeRefunded() && !payment.isOwnPayment(actor),
        blockedReason,
      },
      history: history.items.map((entry) => ({
        id: entry.id,
        occurredAt: entry.occurredAt.toISOString(),
        action: entry.action,
        actorName: entry.actorName,
        details: entry.details,
      })),
    };
  }
}

/** Comprovativo (admin) — pré-visualização no detalhe (UC-10 passo 4). */
@Injectable()
export class GetPaymentProofUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    private readonly proofs: PaymentProofStore,
  ) {}

  async execute(id: string, memberId?: string): Promise<StoredFile> {
    const payment = await this.payments.findById(id);
    if (!payment || (memberId && payment.payer.memberId !== memberId)) {
      throw new PaymentNotFoundError(id);
    }
    return this.proofs.read(payment.proof);
  }
}

/** Portal — um pagamento do próprio associado (404 para os outros). */
@Injectable()
export class GetMyPaymentUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
  ) {}

  async execute(memberId: string, id: string): Promise<PaymentResponseDto> {
    const payment: Payment | null = await this.payments.findById(id);
    if (!payment || payment.payer.memberId !== memberId) {
      throw new PaymentNotFoundError(id);
    }
    return PaymentMapper.toResponseDto(payment);
  }
}
