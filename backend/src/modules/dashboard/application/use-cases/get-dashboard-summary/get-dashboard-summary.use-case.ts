import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { hasHemophilia } from '@/modules/members/domain/entities/member.entity';
import {
  ClinicalSeverity,
  MemberStatus,
} from '@/modules/members/domain/enums/member-status.enum';
import {
  DUES_POLICY,
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '@/modules/members/domain/interfaces/member-repository.interface';
import { DuesPolicy } from '@/modules/members/domain/value-objects/dues-policy.vo';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';
import {
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '@/modules/payments/domain/interfaces/payment-repository.interface';
import {
  DashboardSummaryResponseDto,
  HemophiliaKpiDto,
} from '../../dtos/dashboard-summary-response.dto';

/** Início do mês (00:00 de Luanda = 23:00 UTC do dia anterior). */
function startOfLuandaMonth(month: YearMonth): Date {
  return new Date(Date.UTC(month.year, month.month - 1, 1, -1));
}

/** KPIs do dashboard do Administrador (UC-17). */
@Injectable()
export class GetDashboardSummaryUseCase {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: IPaymentRepository,
    @Inject(DUES_POLICY) private readonly duesPolicy: DuesPolicy,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(): Promise<DashboardSummaryResponseDto> {
    const now = this.clock.now();
    const currentMonth = YearMonth.fromDate(now);
    const monthStart = startOfLuandaMonth(currentMonth);
    const nextMonthStart = startOfLuandaMonth(currentMonth.addMonths(1));
    const previousMonthStart = startOfLuandaMonth(currentMonth.addMonths(-1));

    const [active, newThisMonth, pending, revenueNow, revenueBefore] =
      await Promise.all([
        this.members.findByStatus(MemberStatus.ACTIVE),
        this.members.countAdmittedBetween(monthStart, nextMonthStart),
        this.payments.summarizeByStatus(PaymentStatus.PENDING),
        this.payments.sumConfirmedBetween(monthStart, nextMonthStart),
        this.payments.sumConfirmedBetween(previousMonthStart, monthStart),
      ]);

    const upToDate = active.filter(
      (member) => member.duesSituation(now, this.duesPolicy).isUpToDate,
    ).length;

    const hemophilia: HemophiliaKpiDto = {
      total: 0,
      severe: 0,
      moderate: 0,
      mild: 0,
      notIndicated: 0,
    };
    for (const member of active) {
      const { conditions, clinicalSeverity } = member.profile;
      if (!hasHemophilia(conditions)) continue;
      hemophilia.total += 1;
      if (clinicalSeverity === ClinicalSeverity.SEVERE) hemophilia.severe += 1;
      else if (clinicalSeverity === ClinicalSeverity.MODERATE)
        hemophilia.moderate += 1;
      else if (clinicalSeverity === ClinicalSeverity.MILD) hemophilia.mild += 1;
      else hemophilia.notIndicated += 1;
    }

    return {
      members: {
        active: active.length,
        newThisMonth,
        upToDate,
        inArrears: active.length - upToDate,
        upToDateRate: active.length === 0 ? 0 : upToDate / active.length,
      },
      hemophilia,
      pendingPayments: {
        count: pending.count,
        total: pending.total.toKwanza(),
      },
      confirmedRevenue: {
        current: revenueNow.toKwanza(),
        previous: revenueBefore.toKwanza(),
      },
      generatedAt: now.toISOString(),
    };
  }
}
