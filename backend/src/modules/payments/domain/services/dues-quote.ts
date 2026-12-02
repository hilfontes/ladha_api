import { FieldErrorCollector } from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { Member } from '@/modules/members/domain/entities/member.entity';
import { MemberStatus } from '@/modules/members/domain/enums/member-status.enum';
import { PaymentLine } from '../entities/payment.entity';
import {
  PaymentLineType,
  PaymentOrigin,
  PaymentPeriodicity,
} from '../enums/payment.enums';
import { PayerNotEligibleError } from '../errors/payment.errors';
import { BillingSettings } from '../value-objects/billing-settings';
import { FeeSchedule } from '../value-objects/fee-schedule';

export interface DuesQuoteRequest {
  includeJoiningFee: boolean;
  /** Nulo = só a jóia. */
  periodicity: PaymentPeriodicity | null;
  /** Só com CUSTOM. */
  customMonths?: number | null;
  origin: PaymentOrigin;
}

export interface DuesQuote {
  months: YearMonth[];
  lines: PaymentLine[];
  subtotal: Money;
  duesSubtotal: Money;
  discountPercent: number;
  discount: Money;
  total: Money;
}

const MONTH_NAMES = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];
const label = (m: YearMonth) => `${MONTH_NAMES[m.month - 1]}/${m.year}`;

/** Associados que podem pagar quotas: Activo/Suspenso (admin), só Activo (portal). */
export function assertCanPayDues(member: Member, origin: PaymentOrigin): void {
  if (member.status === MemberStatus.INACTIVE) {
    throw new PayerNotEligibleError(
      'O associado está inactivo: não é possível registar pagamentos de quotas.',
    );
  }
  if (
    origin === PaymentOrigin.MEMBER &&
    member.status !== MemberStatus.ACTIVE
  ) {
    throw new PayerNotEligibleError(
      'O pagamento de quotas no portal só está disponível para associados activos.',
    );
  }
}

/** Último mês que se pode pagar: mês corrente + antecipação máxima (UC-06). */
export function lastPayableMonth(
  now: Date,
  settings: BillingSettings,
): YearMonth {
  return YearMonth.fromDate(now).addMonths(settings.maxAdvanceMonths);
}

/**
 * Cálculo do pagamento (UC-08 passo 5 / UC-09 passo 4), sempre no backend:
 * os N meses em aberto mais antigos (RN-04), o valor de cada mês pela tabela
 * em vigor nesse mês e a situação profissional (UC-07 regra 4), a jóia pela
 * tabela em vigor no mês corrente e o desconto da periodicidade (UC-06 regra 3).
 */
export function quoteDues(
  member: Member,
  request: DuesQuoteRequest,
  schedule: FeeSchedule,
  settings: BillingSettings,
  now: Date,
): DuesQuote {
  assertCanPayDues(member, request.origin);
  const errors = new FieldErrorCollector();
  const currentMonth = YearMonth.fromDate(now);

  if (request.includeJoiningFee && member.joiningFeeState() !== 'DUE') {
    errors.add(
      'includeJoiningFee',
      member.joiningFeeState() === 'PAID'
        ? 'A jóia já está paga.'
        : 'A jóia já está num pagamento a aguardar confirmação.',
    );
  }
  if (!request.includeJoiningFee && request.periodicity === null) {
    errors.add('items', 'Escolha o que vai pagar (jóia e/ou quotas).');
  }

  let monthsWanted = 0;
  let discountPercent = 0;
  if (request.periodicity === PaymentPeriodicity.CUSTOM) {
    const n = request.customMonths ?? 0;
    if (request.origin === PaymentOrigin.MEMBER) {
      errors.add(
        'periodicity',
        'A periodicidade personalizada só está disponível na sede.',
      );
    } else if (!Number.isInteger(n) || n < 1 || n > settings.customMaxMonths) {
      errors.add(
        'customMonths',
        `Indique entre 1 e ${settings.customMaxMonths} meses.`,
      );
    } else {
      monthsWanted = n;
    }
  } else if (request.periodicity !== null) {
    const option = settings.periodicities.find(
      (p) => p.periodicity === request.periodicity,
    );
    if (!option?.active) {
      errors.add('periodicity', 'Esta periodicidade não está disponível.');
    } else {
      monthsWanted = option.months;
      discountPercent = option.discountPercent;
    }
  }

  const lastAllowed = lastPayableMonth(now, settings);
  const months =
    monthsWanted > 0 ? member.nextOpenMonths(monthsWanted, lastAllowed) : [];
  if (monthsWanted > 0 && months.length < monthsWanted) {
    errors.add(
      request.periodicity === PaymentPeriodicity.CUSTOM
        ? 'customMonths'
        : 'periodicity',
      months.length === 0
        ? `Não há quotas em aberto até ${label(lastAllowed)} (antecipação máxima de ${settings.maxAdvanceMonths} meses).`
        : `Só é possível pagar até ${label(lastAllowed)} (antecipação máxima de ${settings.maxAdvanceMonths} meses): restam ${months.length} ${months.length === 1 ? 'mês' : 'meses'} em aberto.`,
    );
  }
  errors.throwIfAny();

  const occupation = member.profile.occupation;
  const lines: PaymentLine[] = [];
  if (request.includeJoiningFee) {
    lines.push({
      type: PaymentLineType.JOINING_FEE,
      amount: schedule.joiningFee(currentMonth),
    });
  }
  for (const period of months) {
    lines.push({
      type: PaymentLineType.MONTHLY_DUE,
      period,
      amount: schedule.monthlyDue(period, occupation),
    });
  }

  const duesSubtotal = Money.sum(
    lines
      .filter((line) => line.type === PaymentLineType.MONTHLY_DUE)
      .map((line) => line.amount),
  );
  const subtotal = Money.sum(lines.map((line) => line.amount));
  const discount = duesSubtotal.percent(discountPercent);
  return {
    months,
    lines,
    subtotal,
    duesSubtotal,
    discountPercent,
    discount,
    total: subtotal.subtract(discount),
  };
}
