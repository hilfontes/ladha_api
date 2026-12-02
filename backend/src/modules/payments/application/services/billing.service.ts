import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { Member } from '@/modules/members/domain/entities/member.entity';
import { MemberNotFoundError } from '@/modules/members/domain/errors/member.errors';
import {
  DUES_POLICY,
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '@/modules/members/domain/interfaces/member-repository.interface';
import { DuesPolicy } from '@/modules/members/domain/value-objects/dues-policy.vo';
import { formatMemberNumber } from '@/shared/infrastructure/documents/document-helpers';
import { DomainError } from '@/shared/domain/errors/domain.error';
import {
  PaymentOrigin,
  PaymentPeriodicity,
} from '../../domain/enums/payment.enums';
import {
  BILLING_CATALOG,
  type IBillingCatalog,
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '../../domain/interfaces/payment-repository.interface';
import {
  assertCanPayDues,
  DuesQuote,
  DuesQuoteRequest,
  lastPayableMonth,
  quoteDues,
} from '../../domain/services/dues-quote';
import {
  BILLING_SETTINGS,
  type BillingSettings,
  memberMethods,
} from '../../domain/value-objects/billing-settings';
import { BillingOverviewDto } from '../dtos/payment-response.dto';
import { describePayment } from '../mappers/payment-description';
import { PaymentMapper } from '../mappers/payment.mapper';

/** Associado + cálculo da jóia e das quotas (UC-07/UC-08/UC-09). */
@Injectable()
export class BillingService {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(BILLING_CATALOG) private readonly catalog: IBillingCatalog,
    @Inject(BILLING_SETTINGS) private readonly settings: BillingSettings,
    @Inject(DUES_POLICY) private readonly policy: DuesPolicy,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  get billingSettings(): BillingSettings {
    return this.settings;
  }

  async loadMember(memberId: string): Promise<Member> {
    const record = await this.members.findById(memberId);
    if (!record) throw new MemberNotFoundError(memberId);
    return record.member;
  }

  async quote(member: Member, request: DuesQuoteRequest): Promise<DuesQuote> {
    const schedule = await this.catalog.feeSchedule();
    return quoteDues(
      member,
      request,
      schedule,
      this.settings,
      this.clock.now(),
    );
  }

  /** ECR-10 (admin) / ECR-11 (portal): resumo, pendentes e opções. */
  async overview(
    member: Member,
    origin: PaymentOrigin,
  ): Promise<BillingOverviewDto> {
    const now = this.clock.now();
    const currentMonth = YearMonth.fromDate(now);
    const [schedule, accounts, pending] = await Promise.all([
      this.catalog.feeSchedule(),
      this.catalog.bankAccounts({ activeOnly: true }),
      this.payments.findPendingDuesPayments(member.id),
    ]);
    const lastPayable = lastPayableMonth(now, this.settings);
    const [nextOpen] = member.nextOpenMonths(1, lastPayable);

    let cannotPayReason: string | null = null;
    try {
      assertCanPayDues(member, origin);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      cannotPayReason = error.message;
    }

    const isAdmin = origin === PaymentOrigin.ADMIN;
    return {
      payer: {
        id: member.id,
        memberNumber: member.memberNumber,
        fullName: member.fullName,
        phone: member.profile.phone.value,
        status: member.status,
        occupation: member.profile.occupation,
      },
      dues: PaymentMapper.toPayerDues(member, now, this.policy),
      canPay: cannotPayReason === null,
      cannotPayReason,
      nextOpenMonth: nextOpen?.toString() ?? null,
      lastPayableMonth: lastPayable.toString(),
      joiningFeeAmount: schedule.joiningFee(currentMonth).toKwanza(),
      monthlyDueAmount: schedule
        .monthlyDue(nextOpen ?? currentMonth, member.profile.occupation)
        .toKwanza(),
      pendingPayments: pending.map((payment) => ({
        id: payment.id,
        submittedAt: payment.submittedAt.toISOString(),
        origin: payment.origin,
        description: describePayment(payment),
        total: payment.total().toKwanza(),
      })),
      periodicities: [
        ...this.settings.periodicities
          .filter((p) => p.active)
          .map((p) => ({
            periodicity: p.periodicity,
            months: p.months,
            discountPercent: p.discountPercent,
          })),
        ...(isAdmin
          ? [
              {
                periodicity: PaymentPeriodicity.CUSTOM,
                months: null,
                discountPercent: 0,
              },
            ]
          : []),
      ],
      customMaxMonths: isAdmin ? this.settings.customMaxMonths : null,
      methods: isAdmin
        ? this.settings.activeMethods
        : memberMethods(this.settings),
      bankAccounts: accounts.map((a) => PaymentMapper.toBankAccountDto(a)),
      multicaixaExpressNumber: this.settings.multicaixaExpressNumber,
      paymentInstructions: this.settings.paymentInstructions,
      suggestedReference: `LADHA-${formatMemberNumber(member.memberNumber)}`,
      // TODO(UC-A01): RN-11 — falso se o associado for o próprio administrador.
      canConfirmImmediately: isAdmin && !this.settings.segregationOfDuties,
      maxProofBytes: this.settings.maxProofBytes,
    };
  }
}
