import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import {
  MemberOccupation,
  MemberStatus,
} from '@/modules/members/domain/enums/member-status.enum';
import { memberFixture } from '@/modules/members/testing/member.fixture';
import {
  PaymentLineType,
  PaymentMethod,
  PaymentOrigin,
  PaymentPeriodicity,
} from '../enums/payment.enums';
import { PayerNotEligibleError } from '../errors/payment.errors';
import { BillingSettings } from '../value-objects/billing-settings';
import { FeeSchedule } from '../value-objects/fee-schedule';
import { quoteDues } from './dues-quote';

const NOW = new Date('2026-11-20T10:00:00Z');

const settings: BillingSettings = {
  maxAdvanceMonths: 12,
  periodicities: [
    {
      periodicity: PaymentPeriodicity.MONTHLY,
      months: 1,
      active: true,
      discountPercent: 0,
    },
    {
      periodicity: PaymentPeriodicity.QUARTERLY,
      months: 3,
      active: true,
      discountPercent: 0,
    },
    {
      periodicity: PaymentPeriodicity.SEMIANNUAL,
      months: 6,
      active: false,
      discountPercent: 0,
    },
    {
      periodicity: PaymentPeriodicity.ANNUAL,
      months: 12,
      active: true,
      discountPercent: 10,
    },
  ],
  customMaxMonths: 24,
  activeMethods: Object.values(PaymentMethod),
  multicaixaExpressNumber: null,
  paymentInstructions: '',
  segregationOfDuties: false,
  memberSubmissionMaxAgeDays: 90,
  maxProofBytes: 5 * 1024 * 1024,
};

const kz = (value: number) => Money.fromKwanza(value);
const schedule = new FeeSchedule([
  {
    validFrom: YearMonth.of(2024, 1),
    joiningFee: kz(5_000),
    monthlyDue: {
      [MemberOccupation.WORKER]: kz(2_000),
      [MemberOccupation.STUDENT]: kz(1_000),
      [MemberOccupation.OTHER]: kz(2_000),
    },
  },
  {
    // Nova tabela a partir de Jan/2027 (UC-06): só os meses abrangidos mudam.
    validFrom: YearMonth.of(2027, 1),
    joiningFee: kz(6_000),
    monthlyDue: {
      [MemberOccupation.WORKER]: kz(2_500),
      [MemberOccupation.STUDENT]: kz(1_200),
      [MemberOccupation.OTHER]: kz(2_500),
    },
  },
]);

const admin = (
  periodicity: PaymentPeriodicity | null,
  extra: Partial<{ includeJoiningFee: boolean; customMonths: number }> = {},
) => ({
  includeJoiningFee: false,
  periodicity,
  origin: PaymentOrigin.ADMIN,
  ...extra,
});

describe('quoteDues (UC-08 passo 5 / RN-04 / RN-05)', () => {
  const member = memberFixture({
    admissionDate: new Date('2026-01-15T00:00:00Z'),
    legacyJoiningFeePaid: false,
    legacyDuesPaidThrough: YearMonth.of(2026, 9),
  });

  it('cobre os meses em aberto mais antigos, por ordem', () => {
    const quote = quoteDues(
      member,
      admin(PaymentPeriodicity.QUARTERLY),
      schedule,
      settings,
      NOW,
    );
    expect(quote.months.map(String)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(quote.total.toKwanza()).toBe(6_000);
  });

  it('usa a tabela em vigor em cada mês e a jóia da tabela actual', () => {
    const quote = quoteDues(
      member,
      admin(PaymentPeriodicity.CUSTOM, {
        customMonths: 5,
        includeJoiningFee: true,
      }),
      schedule,
      settings,
      NOW,
    );
    expect(quote.lines.map((l) => l.amount.toKwanza())).toEqual([
      5_000, 2_000, 2_000, 2_000, 2_500, 2_500,
    ]);
    expect(quote.lines[0].type).toBe(PaymentLineType.JOINING_FEE);
    expect(quote.total.toKwanza()).toBe(16_000);
  });

  it('desconto da periodicidade só sobre as quotas (UC-06 regra 3)', () => {
    const quote = quoteDues(
      member,
      admin(PaymentPeriodicity.ANNUAL, { includeJoiningFee: true }),
      schedule,
      settings,
      NOW,
    );
    // Out–Dez/2026 a 2 000 + Jan–Set/2027 a 2 500 = 28 500; 10% = 2 850.
    expect(quote.duesSubtotal.toKwanza()).toBe(28_500);
    expect(quote.discount.toKwanza()).toBe(2_850);
    expect(quote.total.toKwanza()).toBe(5_000 + 28_500 - 2_850);
  });

  it('quota por situação profissional (Q-03)', () => {
    const student = memberFixture({
      legacyDuesPaidThrough: YearMonth.of(2026, 10),
      profile: { occupation: MemberOccupation.STUDENT },
    });
    expect(
      quoteDues(
        student,
        admin(PaymentPeriodicity.MONTHLY),
        schedule,
        settings,
        NOW,
      ).total.toKwanza(),
    ).toBe(1_000);
  });

  it('respeita a antecipação máxima (12 meses)', () => {
    const upToDate = memberFixture({
      legacyDuesPaidThrough: YearMonth.of(2027, 6),
    });
    let error: unknown;
    try {
      quoteDues(
        upToDate,
        admin(PaymentPeriodicity.ANNUAL),
        schedule,
        settings,
        NOW,
      );
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(DomainValidationError);
    expect((error as DomainValidationError).fieldErrors.periodicity[0]).toMatch(
      /Nov\/2027.*restam 5 meses/,
    );
  });

  it('regras de selecção: nada escolhido, jóia já paga, periodicidade inactiva, personalizado no portal', () => {
    const errorsOf = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return (e as DomainValidationError).fieldErrors;
      }
      return {};
    };
    expect(
      errorsOf(() => quoteDues(member, admin(null), schedule, settings, NOW)),
    ).toHaveProperty('items');
    expect(
      errorsOf(() =>
        quoteDues(
          memberFixture({ legacyJoiningFeePaid: true }),
          admin(null, { includeJoiningFee: true }),
          schedule,
          settings,
          NOW,
        ),
      ),
    ).toHaveProperty('includeJoiningFee');
    expect(
      errorsOf(() =>
        quoteDues(
          member,
          admin(PaymentPeriodicity.SEMIANNUAL),
          schedule,
          settings,
          NOW,
        ),
      ),
    ).toHaveProperty('periodicity');
    expect(
      errorsOf(() =>
        quoteDues(
          member,
          {
            ...admin(PaymentPeriodicity.CUSTOM, { customMonths: 2 }),
            origin: PaymentOrigin.MEMBER,
          },
          schedule,
          settings,
          NOW,
        ),
      ),
    ).toHaveProperty('periodicity');
  });

  it('inactivos não pagam; suspensos só pela administração (UC-08 passo 2, UC-09 A4)', () => {
    const inactive = memberFixture({ status: MemberStatus.INACTIVE });
    expect(() =>
      quoteDues(
        inactive,
        admin(PaymentPeriodicity.MONTHLY),
        schedule,
        settings,
        NOW,
      ),
    ).toThrow(PayerNotEligibleError);
    const suspended = memberFixture({
      status: MemberStatus.SUSPENDED,
      legacyDuesPaidThrough: YearMonth.of(2026, 5),
    });
    expect(() =>
      quoteDues(
        suspended,
        { ...admin(PaymentPeriodicity.MONTHLY), origin: PaymentOrigin.MEMBER },
        schedule,
        settings,
        NOW,
      ),
    ).toThrow(PayerNotEligibleError);
    expect(
      quoteDues(
        suspended,
        admin(PaymentPeriodicity.MONTHLY),
        schedule,
        settings,
        NOW,
      ).months.map(String),
    ).toEqual(['2026-06']);
  });
});
