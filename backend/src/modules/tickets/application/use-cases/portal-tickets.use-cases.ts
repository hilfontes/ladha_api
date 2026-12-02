import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import {
  type INotifier,
  NOTIFIER,
} from '@/shared/application/ports/notifier.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { DomainError } from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { formatMemberNumber } from '@/shared/infrastructure/documents/document-helpers';
import { ActivityMapper } from '@/modules/activities/application/mappers/activity.mapper';
import { Activity } from '@/modules/activities/domain/entities/activity.entity';
import { ActivityStatus } from '@/modules/activities/domain/enums/activity.enums';
import { ActivityNotFoundError } from '@/modules/activities/domain/errors/activity.errors';
import {
  ACTIVITY_REPOSITORY,
  type IActivityRepository,
} from '@/modules/activities/domain/interfaces/activity-repository.interface';
import { Member } from '@/modules/members/domain/entities/member.entity';
import { MemberStatus } from '@/modules/members/domain/enums/member-status.enum';
import { ActivityResponseDto } from '@/modules/activities/application/dtos/activity-response.dto';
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
import { portalMeta } from '@/modules/payments/application/use-cases/submit-payment/submit-payment.use-cases';
import {
  Payment,
  PaymentProof,
} from '@/modules/payments/domain/entities/payment.entity';
import {
  PaymentLineType,
  PaymentOrigin,
  PaymentStatus,
} from '@/modules/payments/domain/enums/payment.enums';
import {
  PayerNotEligibleError,
  PaymentNotFoundError,
  ReservationExpiredError,
} from '@/modules/payments/domain/errors/payment.errors';
import {
  BILLING_CATALOG,
  type IBillingCatalog,
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '@/modules/payments/domain/interfaces/payment-repository.interface';
import { memberMethods } from '@/modules/payments/domain/value-objects/billing-settings';
import {
  PortalTicketQuoteDto,
  ReserveTicketsDto,
  SubmitTicketProofDto,
} from '../dtos/ticket-input.dto';
import {
  MyTicketsGroupDto,
  PortalActivityDetailDto,
  ReservationInfoDto,
  TicketQuoteDto,
} from '../dtos/ticket-response.dto';
import {
  TICKET_PURCHASE_STATE_LABEL,
  ticketPurchaseState,
} from '../ticket-purchase-state';
import { TicketSalesService } from '../services/ticket-sales.service';
import { assertExpectedTicketTotal } from './sales.use-cases';

const HOUR_MS = 60 * 60 * 1000;
/** No portal: publicadas e com vendas encerradas (só consulta), UC-15 passo 2. */
const PORTAL_STATUSES = [ActivityStatus.PUBLISHED, ActivityStatus.SALES_CLOSED];

/** Quem executa as acções automáticas (job de expiração, confirmação de gratuitos). */
export const SYSTEM_META: RequestMeta = {
  actorId: null,
  actorName: 'Sistema',
  ipAddress: null,
  userAgent: null,
};

/** UC-15 A5 — porque é que o associado não pode comprar (null = pode). */
function memberCannotBuyReason(member: Member): string | null {
  if (member.status === MemberStatus.ACTIVE) return null;
  return member.status === MemberStatus.SUSPENDED
    ? 'A sua inscrição está suspensa: pode ver as actividades, mas não comprar ingressos.'
    : 'A sua inscrição não está activa.';
}

/** "LADHA-ACT3F2A1B-000045" (UC-15 passo 5). */
export function suggestedTicketReference(
  activityId: string,
  memberNumber: number | null,
): string {
  const code = activityId.replace(/-/g, '').slice(0, 6).toUpperCase();
  return `LADHA-ACT${code}-${memberNumber !== null ? formatMemberNumber(memberNumber) : 'EXT'}`;
}

/** Actividade visível no portal (404 para rascunhos e ocultas, critério 1). */
async function loadPortalActivity(
  activities: IActivityRepository,
  id: string,
  now: Date,
): Promise<Activity> {
  const activity = await activities.findById(id);
  if (
    !activity ||
    !activity.visibleInPortal ||
    activity.statusAt(now) === ActivityStatus.DRAFT
  ) {
    throw new ActivityNotFoundError(id);
  }
  return activity;
}

/** ECR-21 — actividades publicadas (e com vendas encerradas), por data. */
@Injectable()
export class ListPortalActivitiesUseCase {
  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    private readonly activities: IActivityRepository,
    private readonly sales: TicketSalesService,
    private readonly billing: BillingService,
  ) {}

  async execute(memberId: string): Promise<ActivityResponseDto[]> {
    await this.billing.loadMember(memberId);
    const now = this.sales.now();
    return (await this.activities.findAll())
      .filter(
        (a) => a.visibleInPortal && PORTAL_STATUSES.includes(a.statusAt(now)),
      )
      .map((a) => ActivityMapper.toResponseDto(a, now));
  }
}

/** ECR-22 — detalhe, tipos (com o motivo dos indisponíveis) e reservas em curso. */
@Injectable()
export class GetPortalActivityUseCase {
  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    private readonly activities: IActivityRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    private readonly sales: TicketSalesService,
    private readonly billing: BillingService,
  ) {}

  async execute(
    memberId: string,
    activityId: string,
  ): Promise<PortalActivityDetailDto> {
    const now = this.sales.now();
    const member = await this.billing.loadMember(memberId);
    const activity = await loadPortalActivity(this.activities, activityId, now);
    const buyer = this.sales.buyerOf(member);
    const pending = await this.payments.findMany({
      page: 1,
      limit: 20,
      memberId,
      activityId,
      status: PaymentStatus.PENDING,
    });
    const reason =
      memberCannotBuyReason(member) ??
      (activity.isSalesOpenAt(now)
        ? null
        : activity.isSoldOut()
          ? 'Esgotado.'
          : 'As vendas estão encerradas.');
    return {
      activity: ActivityMapper.toResponseDto(activity, now),
      ticketTypes: this.sales.typeOptions(activity, buyer),
      canBuy: reason === null,
      cannotBuyReason: reason,
      reservationHours: this.sales.settings.reservationHours,
      myPending: pending.items.map((payment) => ({
        paymentId: payment.id,
        awaitingProof: payment.isAwaitingProof(),
        expiresAt: payment.reservationExpiresAt?.toISOString() ?? null,
        count: payment.ticketCount(),
      })),
    };
  }
}

/** UC-15 passo 4 — total calculado no backend. */
@Injectable()
export class QuoteMyTicketsUseCase {
  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    private readonly activities: IActivityRepository,
    private readonly sales: TicketSalesService,
    private readonly billing: BillingService,
  ) {}

  async execute(
    memberId: string,
    dto: PortalTicketQuoteDto,
  ): Promise<TicketQuoteDto> {
    const member = await this.billing.loadMember(memberId);
    const activity = await loadPortalActivity(
      this.activities,
      dto.activityId,
      this.sales.now(),
    );
    const quote = this.sales.quote(
      activity,
      dto.items,
      this.sales.buyerOf(member),
      { doorSale: false },
    );
    return TicketSalesService.toQuoteDto(quote);
  }
}

/**
 * UC-15 passo 5 — "Comprar": reserva os ingressos (`Pendente`, contam para a
 * lotação) durante o prazo de reserva. Gratuitos: pedido sem pagamento (A3).
 */
@Injectable()
export class ReserveTicketsUseCase {
  private readonly logger = new Logger(ReserveTicketsUseCase.name);

  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    private readonly activities: IActivityRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    private readonly sales: TicketSalesService,
    private readonly billing: BillingService,
    private readonly confirmer: PaymentConfirmer,
  ) {}

  async execute(
    memberId: string,
    dto: ReserveTicketsDto,
    requestMeta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    const now = this.sales.now();
    const member = await this.billing.loadMember(memberId);
    const cannotBuy = memberCannotBuyReason(member);
    if (cannotBuy) throw new PayerNotEligibleError(cannotBuy);
    const meta = portalMeta(requestMeta, member);

    const activity = await loadPortalActivity(
      this.activities,
      dto.activityId,
      now,
    );
    const quote = this.sales.quote(
      activity,
      dto.items,
      this.sales.buyerOf(member),
      { doorSale: false },
    );
    assertExpectedTicketTotal(dto.expectedTotal, quote.total);
    const paid = quote.total.isPositive();
    const expiresAt = paid
      ? new Date(now.getTime() + this.sales.settings.reservationHours * HOUR_MS)
      : null;

    const payment = Payment.register(
      {
        id: randomUUID(),
        payer: payerOf(member),
        lines: quote.lines,
        discount: Money.zero(),
        periodicity: null,
        method: null,
        reference: null,
        destinationAccountId: null,
        paidAt: null,
        notes: null,
        proof: null,
        origin: PaymentOrigin.MEMBER,
        registeredBy: { id: meta.actorId, name: meta.actorName },
        possibleDuplicate: false,
        resubmissionOfId: null,
        maxAgeDays: null,
        reservationExpiresAt: expiresAt,
      },
      now,
    );
    await this.payments.create(payment);

    await this.audit.record({
      action: paid ? 'TICKETS_RESERVED' : 'TICKETS_REQUESTED',
      entityType: PAYMENT_ENTITY,
      entityId: payment.id,
      meta,
      details: {
        activityId: activity.id,
        description: describePayment(payment),
        count: quote.count,
        total: payment.total().toKwanza(),
        expiresAt: expiresAt?.toISOString() ?? null,
      },
    });
    await this.notifier
      .notify(
        paid
          ? {
              type: 'TICKETS_RESERVED',
              paymentId: payment.id,
              expiresAt: expiresAt!.toISOString(),
            }
          : {
              type: 'PAYMENT_SUBMITTED',
              paymentId: payment.id,
              payerName: member.fullName,
            },
      )
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );

    // Nota do UC-15 A3: confirmação automática dos gratuitos (por omissão, não).
    if (!paid && this.sales.settings.autoConfirmFree) {
      try {
        const outcome = await this.confirmer.confirm(
          payment.id,
          {},
          SYSTEM_META,
        );
        return {
          payment: PaymentMapper.toResponseDto(outcome.payment),
          warning: null,
        };
      } catch (error) {
        if (!(error instanceof DomainError)) throw error;
        this.logger.warn(`Auto-confirm failed: ${error.message}`);
      }
    }
    return { payment: PaymentMapper.toResponseDto(payment), warning: null };
  }
}

/** Compra de ingressos do próprio associado (404 para as dos outros). */
async function loadMyTicketPayment(
  payments: IPaymentRepository,
  memberId: string,
  paymentId: string,
): Promise<Payment> {
  const payment = await payments.findById(paymentId);
  if (
    !payment ||
    payment.payer.memberId !== memberId ||
    !payment.isTicketPayment()
  ) {
    throw new PaymentNotFoundError(paymentId);
  }
  return payment;
}

/** ECR-23 — instruções e coordenadas de pagamento da reserva. */
@Injectable()
export class GetReservationInfoUseCase {
  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    private readonly activities: IActivityRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(BILLING_CATALOG) private readonly catalog: IBillingCatalog,
    private readonly sales: TicketSalesService,
    private readonly billing: BillingService,
  ) {}

  async execute(
    memberId: string,
    paymentId: string,
  ): Promise<ReservationInfoDto> {
    const payment = await loadMyTicketPayment(
      this.payments,
      memberId,
      paymentId,
    );
    const activityId = payment.activityId()!;
    const [activity, accounts] = await Promise.all([
      this.activities.findById(activityId),
      this.catalog.bankAccounts({ activeOnly: true }),
    ]);
    const settings = this.billing.billingSettings;
    return {
      payment: PaymentMapper.toResponseDto(payment),
      activity: activity
        ? ActivityMapper.toResponseDto(activity, this.sales.now())
        : null,
      bankAccounts: accounts.map((a) => PaymentMapper.toBankAccountDto(a)),
      methods: memberMethods(settings),
      multicaixaExpressNumber: settings.multicaixaExpressNumber,
      paymentInstructions: settings.paymentInstructions,
      suggestedReference: suggestedTicketReference(
        activityId,
        payment.payer.memberNumber,
      ),
      maxProofBytes: settings.maxProofBytes,
      maxAgeDays: settings.memberSubmissionMaxAgeDays,
    };
  }
}

/** UC-15 passo 6 — comprovativo da reserva (dentro do prazo). */
@Injectable()
export class SubmitTicketProofUseCase {
  private readonly logger = new Logger(SubmitTicketProofUseCase.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    private readonly sales: TicketSalesService,
    private readonly billing: BillingService,
    private readonly proofs: PaymentProofStore,
  ) {}

  async execute(
    memberId: string,
    paymentId: string,
    dto: SubmitTicketProofDto,
    proofFile: UploadedProof | undefined,
    requestMeta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    const now = this.sales.now();
    const settings = this.billing.billingSettings;
    assertMethodAllowed(dto.method, memberMethods(settings));
    const member = await this.billing.loadMember(memberId);
    const meta = portalMeta(requestMeta, member);
    const payment = await loadMyTicketPayment(
      this.payments,
      memberId,
      paymentId,
    );
    if (payment.isReservationExpired(now)) {
      // O job ainda não passou: expira já e liberta os lugares (A1).
      payment.expire(now);
      await this.payments.saveTransition(payment, PaymentStatus.PENDING, {
        awaitingProof: true,
      });
      throw new ReservationExpiredError();
    }

    const reference = dto.reference.trim();
    const possibleDuplicate = reference
      ? await this.payments.isReferenceInUse(reference)
      : false;
    let proof: PaymentProof | null = null;
    try {
      proof = proofFile ? await this.proofs.save(payment.id, proofFile) : null;
      payment.submitProof(
        memberId,
        {
          method: dto.method,
          paidAt: dto.paidAt,
          reference,
          notes: dto.notes,
          proof,
          maxAgeDays: settings.memberSubmissionMaxAgeDays,
          possibleDuplicate,
        },
        now,
      );
      const saved = await this.payments.saveTransition(
        payment,
        PaymentStatus.PENDING,
        { awaitingProof: true },
      );
      if (!saved) {
        const current = await this.payments.findById(payment.id);
        throw (current ?? payment).alreadyProcessedError();
      }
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
}

/** ECR-24 — "Os meus ingressos", agrupados por actividade (as próximas primeiro). */
@Injectable()
export class ListMyTicketsUseCase {
  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    private readonly activities: IActivityRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    private readonly sales: TicketSalesService,
    private readonly billing: BillingService,
  ) {}

  async execute(memberId: string): Promise<MyTicketsGroupDto[]> {
    await this.billing.loadMember(memberId);
    const now = this.sales.now();
    const { items } = await this.payments.findMany({
      page: 1,
      limit: 100,
      memberId,
      lineType: PaymentLineType.TICKET,
    });
    const byActivity = new Map<string, Payment[]>();
    for (const payment of items) {
      const id = payment.activityId();
      if (!id) continue;
      byActivity.set(id, [...(byActivity.get(id) ?? []), payment]);
    }
    const groups: { activity: Activity; purchases: Payment[] }[] = [];
    for (const [id, purchases] of byActivity) {
      const activity = await this.activities.findById(id);
      if (activity) groups.push({ activity, purchases });
    }
    const upcoming = (a: Activity) =>
      a.endsAt !== null && a.endsAt > now ? 0 : 1;
    groups.sort(
      (a, b) =>
        upcoming(a.activity) - upcoming(b.activity) ||
        (a.activity.startsAt?.getTime() ?? 0) -
          (b.activity.startsAt?.getTime() ?? 0),
    );
    return groups.map(({ activity, purchases }) => ({
      activity: ActivityMapper.toResponseDto(activity, now),
      purchases: purchases.map((payment) => {
        const state = ticketPurchaseState(payment);
        return {
          payment: PaymentMapper.toResponseDto(payment),
          state,
          stateLabel: TICKET_PURCHASE_STATE_LABEL[state],
        };
      }),
    }));
  }
}
