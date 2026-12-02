import { Prisma } from '@/generated/prisma/client';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';

/** DECIMAL(14,2) em Kz → Money (cêntimos), sem passar por vírgula flutuante. */
export function decimalToMoney(value: Prisma.Decimal): Money {
  return Money.fromMinor(value.times(100).toNumber());
}

export function moneyToDecimal(money: Money): Prisma.Decimal {
  return new Prisma.Decimal(money.minorUnits).dividedBy(100);
}

/** Coluna DATE com o 1.º dia do mês → YearMonth (lida em UTC, sem fuso). */
export function dateToYearMonth(value: Date): YearMonth {
  return YearMonth.of(value.getUTCFullYear(), value.getUTCMonth() + 1);
}

export function yearMonthToDate(period: YearMonth): Date {
  return new Date(Date.UTC(period.year, period.month - 1, 1));
}
