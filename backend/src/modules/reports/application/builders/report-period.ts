import {
  formatCalendarDate,
  luandaDayStart,
  luandaToday,
  parseCalendarDate,
} from '@/shared/domain/calendar';
import { DomainValidationError } from '@/shared/domain/errors/domain.error';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReportPeriod {
  /** Datas de calendário (AAAA-MM-DD), inclusivas. */
  fromDay: string;
  toDay: string;
  /** Instantes: [from, to[ em hora de Luanda. */
  from: Date;
  to: Date;
}

/** Período do relatório; por omissão, o mês corrente em Luanda. */
export function reportPeriod(
  from: string | undefined,
  to: string | undefined,
  now: Date,
): ReportPeriod {
  const today = luandaToday(now);
  const monthStart = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1),
  );
  const fromDate = (from && parseCalendarDate(from)) || monthStart;
  const toDate = (to && parseCalendarDate(to)) || today;
  if (toDate < fromDate) {
    throw new DomainValidationError({
      to: ['O fim do período não pode ser anterior ao início.'],
    });
  }
  return {
    fromDay: formatCalendarDate(fromDate),
    toDay: formatCalendarDate(toDate),
    from: luandaDayStart(fromDate),
    to: new Date(luandaDayStart(toDate).getTime() + DAY_MS),
  };
}

/** "01/11/2026 a 22/11/2026" */
export function periodLabel(period: ReportPeriod): string {
  const fmt = (day: string) => day.split('-').reverse().join('/');
  return `${fmt(period.fromDay)} a ${fmt(period.toDay)}`;
}
