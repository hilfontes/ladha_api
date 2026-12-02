import { InvalidDomainValueError } from '../errors/domain.error';

/** Mês civil (ex.: Março/2026). É a unidade de uma quota mensal. */
export class YearMonth {
  private constructor(
    public readonly year: number,
    /** 1 a 12 */
    public readonly month: number,
  ) {}

  static of(year: number, month: number): YearMonth {
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12
    ) {
      throw new InvalidDomainValueError(`Invalid year/month: ${year}-${month}`);
    }
    return new YearMonth(year, month);
  }

  /** Mês da data indicada, no fuso de Luanda (UTC+1, sem horário de verão). */
  static fromDate(date: Date): YearMonth {
    const luanda = new Date(date.getTime() + 60 * 60 * 1000);
    return new YearMonth(luanda.getUTCFullYear(), luanda.getUTCMonth() + 1);
  }

  /** Índice absoluto em meses — útil para comparações e diferenças. */
  private get index(): number {
    return this.year * 12 + (this.month - 1);
  }

  addMonths(months: number): YearMonth {
    const index = this.index + months;
    return new YearMonth(Math.floor(index / 12), (index % 12) + 1);
  }

  /** Número de meses de `this` até `other` (positivo se `other` for posterior). */
  monthsUntil(other: YearMonth): number {
    return other.index - this.index;
  }

  isBefore(other: YearMonth): boolean {
    return this.index < other.index;
  }

  isAfter(other: YearMonth): boolean {
    return this.index > other.index;
  }

  equals(other: YearMonth): boolean {
    return this.index === other.index;
  }

  static max(a: YearMonth, b: YearMonth): YearMonth {
    return a.isAfter(b) ? a : b;
  }

  /** Formato ISO `AAAA-MM`. */
  toString(): string {
    return `${this.year}-${String(this.month).padStart(2, '0')}`;
  }
}
