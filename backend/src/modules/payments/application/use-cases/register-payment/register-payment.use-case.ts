import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { RequestMeta } from '@/shared/application/request-meta';
import {
  DomainError,
  DomainValidationError,
} from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { Member } from '@/modules/members/domain/entities/member.entity';
import {
  Payment,
  PaymentPayer,
  PaymentProof,
} from '../../../domain/entities/payment.entity';
import {
  PaymentMethod,
  PaymentOrigin,
} from '../../../domain/enums/payment.enums';
import {
  PaymentQuoteChangedError,
  SegregationOfDutiesError,
} from '../../../domain/errors/payment.errors';
import {
  BILLING_CATALOG,
  type IBillingCatalog,
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '../../../domain/interfaces/payment-repository.interface';
import { DuesQuote } from '../../../domain/services/dues-quote';
import { RegisterPaymentDto } from '../../dtos/payment-input.dto';
import { RegisterPaymentResultDto } from '../../dtos/payment-response.dto';
import { describePayment } from '../../mappers/payment-description';
import { PaymentMapper } from '../../mappers/payment.mapper';
import { PAYMENT_ENTITY } from '../../payment-labels';
import { BillingService } from '../../services/billing.service';
import { PaymentConfirmer } from '../../services/payment-confirmer';
import {
  PaymentProofStore,
  UploadedProof,
} from '../../services/payment-proof.store';

export const DUPLICATE_REFERENCE_WARNING =
  'Já existe outro pagamento pendente ou confirmado com esta referência: este ficou marcado como "possível duplicado".';

export function payerOf(member: Member): PaymentPayer {
  return {
    memberId: member.id,
    memberNumber: member.memberNumber,
    name: member.fullName,
    phone: member.profile.phone.value,
    email: null,
  };
}

/** UC-08 critério 1 — o total mostrado ao utilizador tem de ser o calculado agora. */
export function assertExpectedTotal(
  expected: number | undefined,
  quote: DuesQuote,
): void {
  if (expected === undefined) return;
  if (!Money.fromKwanza(expected).equals(quote.total)) {
    throw new PaymentQuoteChangedError(expected, quote.total.toKwanza());
  }
}

export function assertMethodAllowed(
  method: PaymentMethod,
  allowed: readonly PaymentMethod[],
): void {
  if (!allowed.includes(method)) {
    throw new DomainValidationError({
      method: ['Este método de pagamento não está disponível.'],
    });
  }
}

/** UC-08 — Registar Pagamento (Administrador): fica `Pendente` ou é confirmado logo. */
@Injectable()
export class RegisterPaymentUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(BILLING_CATALOG) private readonly catalog: IBillingCatalog,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly billing: BillingService,
    private readonly proofs: PaymentProofStore,
    private readonly confirmer: PaymentConfirmer,
  ) {}

  async execute(
    dto: RegisterPaymentDto,
    proofFile: UploadedProof | undefined,
    meta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    const settings = this.billing.billingSettings;
    if (dto.confirmNow && settings.segregationOfDuties) {
      throw new SegregationOfDutiesError(
        '"Registar e confirmar" não está disponível com a segregação de funções activa.',
      );
    }
    assertMethodAllowed(dto.method, settings.activeMethods);

    const member = await this.billing.loadMember(dto.memberId);
    const quote = await this.billing.quote(member, {
      includeJoiningFee: dto.includeJoiningFee,
      periodicity: dto.periodicity ?? null,
      customMonths: dto.customMonths ?? null,
      origin: PaymentOrigin.ADMIN,
    });
    assertExpectedTotal(dto.expectedTotal, quote);
    await this.assertAccountExists(dto.destinationAccountId ?? null);

    const reference = dto.reference?.trim() || null;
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
          destinationAccountId: dto.destinationAccountId ?? null,
          paidAt: dto.paidAt,
          notes: dto.notes,
          proof,
          origin: PaymentOrigin.ADMIN,
          registeredBy: { id: meta.actorId, name: meta.actorName },
          possibleDuplicate,
          resubmissionOfId: null,
          maxAgeDays: null,
        },
        this.clock.now(),
      );
      await this.payments.create(payment);
    } catch (error) {
      await this.proofs.discard(proof);
      throw error;
    }

    await this.audit.record({
      action: 'PAYMENT_REGISTERED',
      entityType: PAYMENT_ENTITY,
      entityId: payment.id,
      meta,
      details: {
        memberId: member.id,
        description: describePayment(payment),
        total: payment.total().toKwanza(),
        discount: payment.discount.toKwanza(),
        method: payment.method,
        reference: payment.reference,
        paidAt: dto.paidAt,
        hasProof: proof !== null,
        possibleDuplicate,
      },
    });

    let warning = possibleDuplicate ? DUPLICATE_REFERENCE_WARNING : null;
    if (dto.confirmNow) {
      try {
        const outcome = await this.confirmer.confirm(payment.id, {}, meta);
        return {
          payment: PaymentMapper.toResponseDto(outcome.payment),
          warning,
        };
      } catch (error) {
        // O registo fica feito; a confirmação pode ser repetida na fila (UC-10).
        if (!(error instanceof DomainError)) throw error;
        warning = `Pagamento registado mas não confirmado: ${error.message}`;
      }
    }
    return { payment: PaymentMapper.toResponseDto(payment), warning };
  }

  private async assertAccountExists(id: string | null): Promise<void> {
    if (!id) return;
    const accounts = await this.catalog.bankAccounts({ activeOnly: true });
    if (!accounts.some((account) => account.id === id)) {
      throw new DomainValidationError({
        destinationAccountId: ['Escolha uma das contas da LADHA.'],
      });
    }
  }
}
