import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { Payment, PaymentLine } from '../../domain/entities/payment.entity';
import { PaymentLineType } from '../../domain/enums/payment.enums';

const MONTHS_PT = [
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
] as const;

function formatMonth(period: YearMonth): string {
  return `${MONTHS_PT[period.month - 1]}/${period.year}`;
}

/** "Quota Nov/2026", "Quotas Jan–Mar/2026" ou "Quotas Nov/2026–Jan/2027". */
export function describeDuesPeriods(
  periods: readonly YearMonth[],
): string | null {
  if (periods.length === 0) return null;
  const first = periods[0];
  const last = periods[periods.length - 1];
  if (periods.length === 1) return `Quota ${formatMonth(first)}`;
  if (first.year === last.year) {
    return `Quotas ${MONTHS_PT[first.month - 1]}–${formatMonth(last)}`;
  }
  return `Quotas ${formatMonth(first)}–${formatMonth(last)}`;
}

export function describePaymentLine(line: PaymentLine): string {
  switch (line.type) {
    case PaymentLineType.JOINING_FEE:
      return 'Jóia de admissão';
    case PaymentLineType.MONTHLY_DUE:
      return `Quota mensal — ${formatMonth(line.period)}`;
    case PaymentLineType.TICKET:
      return `${line.quantity}× Ingresso ${line.ticketTypeName} — ${line.activityTitle}`;
  }
}

/** Resumo de uma linha para listas: "Jóia + Quotas Jan–Mar/2026". */
export function describePayment(payment: Payment): string {
  const parts: string[] = [];
  if (payment.hasLineType(PaymentLineType.JOINING_FEE)) parts.push('Jóia');

  const dues = describeDuesPeriods(payment.duesPeriods());
  if (dues) parts.push(dues);

  // Ingressos agrupados por actividade: "Gala — 2× Normal, 1× Associado".
  const ticketsByActivity = new Map<string, string[]>();
  for (const line of payment.lines) {
    if (line.type === PaymentLineType.TICKET) {
      const items = ticketsByActivity.get(line.activityTitle) ?? [];
      items.push(`${line.quantity}× ${line.ticketTypeName}`);
      ticketsByActivity.set(line.activityTitle, items);
    }
  }
  for (const [activityTitle, items] of ticketsByActivity) {
    parts.push(`${activityTitle} — ${items.join(', ')}`);
  }
  return parts.join(' + ');
}
