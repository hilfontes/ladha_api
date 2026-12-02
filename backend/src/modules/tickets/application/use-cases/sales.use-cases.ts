import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { RequestMeta } from '@/shared/application/request-meta';
import {
  DomainError,
  DomainValidationError,
  FieldErrorCollector,
} from '@/shared/domain/errors/domain.error';
import { Email } from '@/shared/domain/value-objects/email.vo';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { PhoneNumber } from '@/shared/domain/value-objects/phone-number.vo';
import { ActivityMapper } from '@/modules/activities/application/mappers/activity.mapper';
import { RegisterPaymentResultDto } from '@/modules/payments/application/dtos/payment-response.dto';
import { describePayment } from '@/modules/payments/application/mappers/payment-description';
import { PaymentMapper } from '@/modules/payments/application/mappers/payment.mapper';
import { PAYMENT_ENTITY } from '@/modules/payments/application/payment-labels';
import { BillingService } from '@/modules/payments/application/services/billing.service';
import { PaymentConfirmer } from '@/modules/payments/application/services/payment-confirmer';
import {
  PaymentProofStore,
  UploadedProof,
} from '@/modules/payments/application/services/payment-proof.store';
import {
  assertMethodAllowed,
  DUPLICATE_REFERENCE_WARNING,
  payerOf,
} from '@/modules/payments/application/use-cases/register-payment/register-payment.use-case';
import {
  Payment,
  PaymentPayer,
  PaymentProof,
} from '@/modules/payments/domain/entities/payment.entity';
import { PaymentOrigin } from '@/modules/payments/domain/enums/payment.enums';
import {
  PaymentQuoteChangedError,
  SegregationOfDutiesError,
} from '@/modules/payments/domain/errors/payment.errors';
import {
  BILLING_CATALOG,
  type IBillingCatalog,
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '@/modules/payments/domain/interfaces/payment-repository.interface';
import {
  ExternalBuyerDto,
  QuoteTicketsDto,
  SaleOptionsQueryDto,
  SellTicketsDto,
} from '../dtos/ticket-input.dto';
import {
  ExternalBuyerSuggestionDto,
  SaleOptionsDto,
  TicketQuoteDto,
} from '../dtos/ticket-response.dto';
import { TicketSalesService } from '../services/ticket-sales.service';

/** UC-08 critério 1 aplicado aos ingressos: o total mostrado tem de ser o actual. */
export function assertExpectedTicketTotal(
  expected: number | undefined,
  total: Money,
): void {
  if (expected === undefined) return;
  if (!Money.fromKwanza(expected).equals(total)) {
    throw new PaymentQuoteChangedError(expected, total.toKwanza());
  }
}

/** ECR-20 — actividade, tipos (disponibilidade e condições), métodos e contas. */
@Injectable()
export class GetSaleOptionsUseCase {
  constructor(
    private readonly sales: TicketSalesService,
    private readonly billing: BillingService,
    @Inject(BILLING_CATALOG) private readonly catalog: IBillingCatalog,
  ) {}

  async execute(
    activityId: string,
    query: SaleOptionsQueryDto,
  ): Promise<SaleOptionsDto> {
    const now = this.sales.now();
    const activity = await this.sales.loadActivity(activityId);
    const { buyer, member } = await this.sales.loadBuyer(query.memberId);
    const accounts = await this.catalog.bankAccounts({ activeOnly: true });
    const settings = this.billing.billingSettings;
    const doorSale =
      !activity.isSalesOpenAt(now) &&
      activity.canSellAt(now, { doorSale: true });
    const canSell = activity.isSalesOpenAt(now) || doorSale;
    return {
      activity: ActivityMapper.toResponseDto(activity, now),
      doorSale,
      cannotSellReason: canSell
        ? null
        : activity.isSoldOut()
          ? 'Esgotado: já não há ingressos para esta actividade.'
          : 'As vendas desta actividade não estão abertas.',
      ticketTypes: this.sales.typeOptions(activity, buyer),
      buyer: this.sales.buyerSummary(member, buyer),
      methods: settings.activeMethods,
      bankAccounts: accounts.map((a) => PaymentMapper.toBankAccountDto(a)),
      // TODO(UC-A01): RN-11 — falso se o comprador for o próprio administrador.
      canConfirmImmediately: !settings.segregationOfDuties,
      maxProofBytes: settings.maxProofBytes,
    };
  }
}

/** UC-14 passos 4–5 — disponibilidade, condições e total (no backend). */
@Injectable()
export class QuoteTicketsUseCase {
  constructor(private readonly sales: TicketSalesService) {}

  async execute(dto: QuoteTicketsDto): Promise<TicketQuoteDto> {
    const activity = await this.sales.loadActivity(dto.activityId);
    const { buyer } = await this.sales.loadBuyer(dto.memberId);
    const quote = this.sales.quote(activity, dto.items, buyer, {
      doorSale: dto.doorSale ?? false,
    });
    return TicketSalesService.toQuoteDto(quote);
  }
}

/** UC-14 A1 — compradores externos já registados com este telefone. */
@Injectable()
export class FindExternalBuyersUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
  ) {}

  async execute(phone: string): Promise<ExternalBuyerSuggestionDto[]> {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 3) return [];
    // Os telefones estão em E.164 (+244…): procura pelo início do nº nacional.
    const prefix = digits.startsWith('244')
      ? `+${digits}`
      : `+244${digits.replace(/^0+/, '')}`;
    return this.payments.findExternalBuyers(prefix);
  }
}

/**
 * UC-14 — Vender ingressos (Administrador): pagamento `Pendente` com os
 * lugares reservados (não expira) ou "Registar e confirmar" (RN-12).
 */
@Injectable()
export class SellTicketsUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(BILLING_CATALOG) private readonly catalog: IBillingCatalog,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    private readonly sales: TicketSalesService,
    private readonly billing: BillingService,
    private readonly proofs: PaymentProofStore,
    private readonly confirmer: PaymentConfirmer,
  ) {}

  async execute(
    dto: SellTicketsDto,
    proofFile: UploadedProof | undefined,
    meta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    const settings = this.billing.billingSettings;
    if (dto.confirmNow && settings.segregationOfDuties) {
      throw new SegregationOfDutiesError(
        '"Registar e confirmar" não está disponível com a segregação de funções activa.',
      );
    }
    const activity = await this.sales.loadActivity(dto.activityId);
    const { buyer, member } = await this.sales.loadBuyer(dto.memberId);
    const payer = member ? payerOf(member) : externalPayer(dto.buyer);

    const doorSale = dto.doorSale ?? false;
    const quote = this.sales.quote(activity, dto.items, buyer, { doorSale });
    assertExpectedTicketTotal(dto.expectedTotal, quote.total);
    const paid = quote.total.isPositive();
    if (paid && dto.method) {
      assertMethodAllowed(dto.method, settings.activeMethods);
    }
    if (paid) await this.assertAccountExists(dto.destinationAccountId ?? null);

    const reference = paid ? dto.reference?.trim() || null : null;
    const possibleDuplicate = reference
      ? await this.payments.isReferenceInUse(reference)
      : false;

    const id = randomUUID();
    let proof: PaymentProof | null = null;
    let payment: Payment;
    try {
      proof = paid && proofFile ? await this.proofs.save(id, proofFile) : null;
      payment = Payment.register(
        {
          id,
          payer,
          lines: quote.lines,
          discount: Money.zero(),
          periodicity: null,
          method: paid ? (dto.method ?? null) : null,
          reference,
          destinationAccountId: paid ? dto.destinationAccountId : null,
          paidAt: paid ? (dto.paidAt ?? null) : null,
          notes: dto.notes,
          proof,
          origin: PaymentOrigin.ADMIN,
          registeredBy: { id: meta.actorId, name: meta.actorName },
          possibleDuplicate,
          resubmissionOfId: null,
          maxAgeDays: null,
        },
        this.sales.now(),
      );
      // Verifica a disponibilidade com lock da actividade (critério 1).
      await this.payments.create(payment);
    } catch (error) {
      await this.proofs.discard(proof);
      throw error;
    }

    await this.audit.record({
      action: 'TICKETS_SOLD',
      entityType: PAYMENT_ENTITY,
      entityId: payment.id,
      meta,
      details: {
        activityId: activity.id,
        memberId: member?.id ?? null,
        external: member === null,
        description: describePayment(payment),
        count: quote.count,
        total: payment.total().toKwanza(),
        method: payment.method,
        reference: payment.reference,
        doorSale,
        possibleDuplicate,
      },
    });

    const warnings: string[] = [];
    if (doorSale) warnings.push('Venda à porta, com as vendas encerradas.');
    if (possibleDuplicate) warnings.push(DUPLICATE_REFERENCE_WARNING);
    if (dto.confirmNow) {
      try {
        const outcome = await this.confirmer.confirm(payment.id, {}, meta);
        return {
          payment: PaymentMapper.toResponseDto(outcome.payment),
          warning: warnings.join(' ') || null,
        };
      } catch (error) {
        // A venda fica registada; a confirmação pode ser repetida (UC-10).
        if (!(error instanceof DomainError)) throw error;
        warnings.push(`Venda registada mas não confirmada: ${error.message}`);
      }
    }
    return {
      payment: PaymentMapper.toResponseDto(payment),
      warning: warnings.join(' ') || null,
    };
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

/** UC-14 passo 3 — comprador externo: nome e telefone obrigatórios, email opcional. */
function externalPayer(dto: ExternalBuyerDto | null | undefined): PaymentPayer {
  const errors = new FieldErrorCollector();
  const name = dto?.name?.trim() ?? '';
  errors.check(name.length >= 3, 'buyer.name', 'Indique o nome do comprador.');
  const phone = errors.capture('buyer.phone', () =>
    PhoneNumber.create(dto?.phone ?? ''),
  );
  const email = dto?.email
    ? errors.capture('buyer.email', () => Email.create(dto.email!))
    : null;
  errors.throwIfAny();
  return {
    memberId: null,
    memberNumber: null,
    name,
    phone: phone!.value,
    email: email?.value ?? null,
  };
}
