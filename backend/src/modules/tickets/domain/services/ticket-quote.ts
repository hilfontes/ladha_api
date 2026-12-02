import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  Activity,
  TicketType,
} from '@/modules/activities/domain/entities/activity.entity';
import { MemberStatus } from '@/modules/members/domain/enums/member-status.enum';
import { TicketPaymentLine } from '@/modules/payments/domain/entities/payment.entity';
import { PaymentLineType } from '@/modules/payments/domain/enums/payment.enums';

/** Quem compra: um associado (com a situação das quotas) ou um externo (UC-14). */
export type TicketBuyer =
  | {
      kind: 'MEMBER';
      memberId: string;
      status: MemberStatus;
      /** "Em dia" (UC-07). */
      duesUpToDate: boolean;
    }
  | { kind: 'EXTERNAL' };

export interface TicketRequestItem {
  ticketTypeId: string;
  quantity: number;
}

export interface TicketQuote {
  lines: TicketPaymentLine[];
  count: number;
  total: Money;
}

export interface QuoteOptions {
  /** UC-14 passo 2 — venda à porta com as vendas encerradas. */
  doorSale: boolean;
}

/**
 * Porque é que este comprador não pode comprar este tipo (UC-14 passo 4,
 * UC-15 passo 3) — null se pode.
 */
export function ticketIneligibility(
  type: TicketType,
  buyer: TicketBuyer,
): string | null {
  if (!type.active) return 'Este tipo de ingresso não está à venda.';
  const member = buyer.kind === 'MEMBER' ? buyer : null;
  if (type.membersOnly && member?.status !== MemberStatus.ACTIVE) {
    return member
      ? 'Exclusivo para associados activos.'
      : 'Exclusivo para associados.';
  }
  if (type.requiresDuesUpToDate && !member?.duesUpToDate) {
    return member
      ? 'Requer quotas em dia.'
      : 'Exclusivo para associados com as quotas em dia.';
  }
  return null;
}

/**
 * UC-14 passos 4–5 / UC-15 passo 4 — valida a escolha (vendas abertas,
 * disponibilidade, máximo por compra, condições de cada tipo) e calcula o
 * total. A disponibilidade volta a ser verificada com lock ao gravar.
 */
export function quoteTickets(
  activity: Activity,
  items: readonly TicketRequestItem[],
  buyer: TicketBuyer,
  now: Date,
  options: QuoteOptions,
): TicketQuote {
  const fail = (field: string, message: string): never => {
    throw new DomainValidationError({ [field]: [message] });
  };
  if (!activity.canSellAt(now, options)) {
    fail(
      'items',
      activity.isSoldOut()
        ? 'Esgotado: já não há ingressos para esta actividade.'
        : 'As vendas desta actividade não estão abertas.',
    );
  }

  const chosen = items.filter((item) => item.quantity > 0);
  if (chosen.length === 0) fail('items', 'Escolha pelo menos um ingresso.');
  const ids = new Set<string>();
  const errors: Record<string, string[]> = {};
  const lines: TicketPaymentLine[] = [];
  let count = 0;

  for (const item of chosen) {
    const field = `items.${item.ticketTypeId}`;
    const type = activity.ticketType(item.ticketTypeId);
    if (!type || ids.has(item.ticketTypeId)) {
      errors[field] = ['Tipo de ingresso desconhecido.'];
      continue;
    }
    ids.add(item.ticketTypeId);
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      errors[field] = ['Indique uma quantidade inteira.'];
      continue;
    }
    const reason = ticketIneligibility(type, buyer);
    if (reason) {
      errors[field] = [reason];
      continue;
    }
    const remaining = activity.remainingFor(type);
    if (remaining !== null && item.quantity > remaining) {
      errors[field] = [
        remaining === 0
          ? `Os ingressos do tipo "${type.name}" esgotaram.`
          : `Restam apenas ${remaining} ingressos do tipo "${type.name}".`,
      ];
      continue;
    }
    count += item.quantity;
    lines.push({
      type: PaymentLineType.TICKET,
      amount: type.price.times(item.quantity),
      activityId: activity.id,
      activityTitle: activity.title,
      ticketTypeId: type.id,
      ticketTypeName: type.name,
      unitPrice: type.price,
      quantity: item.quantity,
    });
  }
  if (Object.keys(errors).length > 0) throw new DomainValidationError(errors);

  if (count > activity.maxPerPurchase) {
    fail('items', `Máximo de ${activity.maxPerPurchase} ingressos por compra.`);
  }
  const remaining = activity.ticketsRemaining();
  if (remaining !== null && count > remaining) {
    fail(
      'items',
      `Já não há lugares suficientes nesta actividade. Restam ${remaining}.`,
    );
  }
  return {
    lines,
    count,
    total: Money.sum(lines.map((line) => line.amount)),
  };
}
