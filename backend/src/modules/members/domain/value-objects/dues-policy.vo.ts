import { InvalidDomainValueError } from '@/shared/domain/errors/domain.error';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';

const LUANDA_OFFSET_MS = 60 * 60 * 1000;

/**
 * Regras de vencimento das quotas (UC-06): a quota do mês M vence no dia
 * `dueDay` do mês M.
 */
export class DuesPolicy {
  private constructor(private readonly dueDayOf: () => number) {}

  static create(dueDay: number): DuesPolicy {
    DuesPolicy.assertDay(dueDay);
    return new DuesPolicy(() => dueDay);
  }

  /** Dia de vencimento lido em cada uso (configurável no UC-06). */
  static live(dueDay: () => number): DuesPolicy {
    return new DuesPolicy(() => {
      const day = dueDay();
      DuesPolicy.assertDay(day);
      return day;
    });
  }

  private static assertDay(dueDay: number): void {
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) {
      throw new InvalidDomainValueError('Due day must be between 1 and 28');
    }
  }

  get dueDay(): number {
    return this.dueDayOf();
  }

  /** Último mês cuja quota já venceu à data indicada. */
  lastDueMonth(today: Date): YearMonth {
    const dayInLuanda = new Date(
      today.getTime() + LUANDA_OFFSET_MS,
    ).getUTCDate();
    const current = YearMonth.fromDate(today);
    return dayInLuanda > this.dueDay ? current : current.addMonths(-1);
  }
}
