import { IClock } from '@/shared/application/ports/clock.port';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { Member } from '@/modules/members/domain/entities/member.entity';
import {
  ClinicalSeverity,
  MemberCondition,
  MemberStatus,
} from '@/modules/members/domain/enums/member-status.enum';
import { IMemberRepository } from '@/modules/members/domain/interfaces/member-repository.interface';
import { DuesPolicy } from '@/modules/members/domain/value-objects/dues-policy.vo';
import { memberFixture } from '@/modules/members/testing/member.fixture';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';
import { IPaymentRepository } from '@/modules/payments/domain/interfaces/payment-repository.interface';
import { GetDashboardSummaryUseCase } from './get-dashboard-summary.use-case';

const NOW = new Date('2026-11-19T10:00:00Z');

function activeMember(id: string, paidThrough: YearMonth | null): Member {
  return memberFixture({ id, legacyDuesPaidThrough: paidThrough });
}

/** Mock parcial: só os métodos usados pelo use case. */
function mockOf<T>(methods: Partial<jest.Mocked<T>>): jest.Mocked<T> {
  return methods as jest.Mocked<T>;
}

describe('GetDashboardSummaryUseCase', () => {
  const members = mockOf<IMemberRepository>({
    findByStatus: jest.fn(),
    countAdmittedBetween: jest.fn(),
  });
  const payments = mockOf<IPaymentRepository>({
    summarizeByStatus: jest.fn(),
    sumConfirmedBetween: jest.fn(),
  });
  const clock: IClock = { now: () => NOW };
  const useCase = new GetDashboardSummaryUseCase(
    members,
    payments,
    DuesPolicy.create(10),
    clock,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    members.findByStatus.mockResolvedValue([
      activeMember('em-dia', YearMonth.of(2026, 11)),
      activeMember('adiantado', YearMonth.of(2027, 2)),
      activeMember('atrasado', YearMonth.of(2026, 9)),
      activeMember('nunca-pagou', null),
    ]);
    members.countAdmittedBetween.mockResolvedValue(2);
    payments.summarizeByStatus.mockResolvedValue({
      count: 3,
      total: Money.fromKwanza(12_500),
    });
    payments.sumConfirmedBetween
      .mockResolvedValueOnce(Money.fromKwanza(80_000))
      .mockResolvedValueOnce(Money.fromKwanza(64_000));
  });

  it('calcula os KPIs de associados e pagamentos', async () => {
    const summary = await useCase.execute();

    expect(members.findByStatus.mock.calls).toEqual([[MemberStatus.ACTIVE]]);
    expect(payments.summarizeByStatus.mock.calls).toEqual([
      [PaymentStatus.PENDING],
    ]);
    expect(summary.members).toEqual({
      active: 4,
      newThisMonth: 2,
      upToDate: 2,
      inArrears: 2,
      upToDateRate: 0.5,
    });
    expect(summary.pendingPayments).toEqual({ count: 3, total: 12_500 });
    expect(summary.confirmedRevenue).toEqual({
      current: 80_000,
      previous: 64_000,
    });
  });

  it('usa o início do mês em hora de Luanda para a receita', async () => {
    await useCase.execute();

    const [[currentFrom, currentTo], [previousFrom, previousTo]] =
      payments.sumConfirmedBetween.mock.calls;
    expect(currentFrom.toISOString()).toBe('2026-10-31T23:00:00.000Z');
    expect(currentTo.toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(previousFrom.toISOString()).toBe('2026-09-30T23:00:00.000Z');
    expect(previousTo).toEqual(currentFrom);
  });

  it('conta os hemofílicos activos por classificação clínica', async () => {
    const patient = (
      id: string,
      conditions: MemberCondition[],
      clinicalSeverity: ClinicalSeverity | null,
    ) =>
      memberFixture({
        id,
        profile: {
          conditions,
          clinicalSeverity,
          healthDataConsentAt: NOW,
        },
      });
    members.findByStatus.mockResolvedValue([
      patient(
        'a-grave',
        [MemberCondition.HEMOPHILIA_A],
        ClinicalSeverity.SEVERE,
      ),
      patient(
        'b-grave',
        [MemberCondition.HEMOPHILIA_B],
        ClinicalSeverity.SEVERE,
      ),
      patient(
        'a-ligeira',
        [MemberCondition.HEMOPHILIA_A],
        ClinicalSeverity.MILD,
      ),
      patient('b-sem', [MemberCondition.HEMOPHILIA_B], null),
      patient('drepanocitose', [MemberCondition.SICKLE_CELL], null),
      activeMember('amigo', null),
    ]);
    const summary = await useCase.execute();
    expect(summary.hemophilia).toEqual({
      total: 4,
      severe: 2,
      moderate: 0,
      mild: 1,
      notIndicated: 1,
    });
  });

  it('devolve taxa 0 quando não há associados activos', async () => {
    members.findByStatus.mockResolvedValue([]);
    const summary = await useCase.execute();
    expect(summary.members.upToDateRate).toBe(0);
  });
});
