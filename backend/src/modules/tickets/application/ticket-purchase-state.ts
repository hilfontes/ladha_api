import { Payment } from '@/modules/payments/domain/entities/payment.entity';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';

/** Estado de uma compra de ingressos, como o associado o vê (UC-15 "Os Meus Ingressos"). */
export enum TicketPurchaseState {
  AWAITING_PROOF = 'AWAITING_PROOF',
  AWAITING_CONFIRMATION = 'AWAITING_CONFIRMATION',
  ISSUED = 'ISSUED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
  VOIDED = 'VOIDED',
  TO_REFUND = 'TO_REFUND',
  REFUNDED = 'REFUNDED',
  DONATED = 'DONATED',
}

export const TICKET_PURCHASE_STATE_LABEL: Record<TicketPurchaseState, string> =
  {
    [TicketPurchaseState.AWAITING_PROOF]: 'Reservado — aguarda comprovativo',
    [TicketPurchaseState.AWAITING_CONFIRMATION]: 'Aguarda confirmação',
    [TicketPurchaseState.ISSUED]: 'Emitido',
    [TicketPurchaseState.EXPIRED]: 'Expirado',
    [TicketPurchaseState.CANCELLED]: 'Cancelado',
    [TicketPurchaseState.VOIDED]: 'Anulado',
    [TicketPurchaseState.TO_REFUND]: 'A reembolsar',
    [TicketPurchaseState.REFUNDED]: 'Reembolsado',
    [TicketPurchaseState.DONATED]: 'Convertido em donativo',
  };

export function ticketPurchaseState(payment: Payment): TicketPurchaseState {
  switch (payment.status) {
    case PaymentStatus.PENDING:
      return payment.isAwaitingProof()
        ? TicketPurchaseState.AWAITING_PROOF
        : TicketPurchaseState.AWAITING_CONFIRMATION;
    case PaymentStatus.CONFIRMED:
      return payment.donation
        ? TicketPurchaseState.DONATED
        : TicketPurchaseState.ISSUED;
    case PaymentStatus.EXPIRED:
      return TicketPurchaseState.EXPIRED;
    case PaymentStatus.CANCELLED:
      return TicketPurchaseState.CANCELLED;
    case PaymentStatus.TO_REFUND:
      return TicketPurchaseState.TO_REFUND;
    case PaymentStatus.REFUNDED:
      return TicketPurchaseState.REFUNDED;
    case PaymentStatus.REJECTED:
    case PaymentStatus.VOIDED:
      return TicketPurchaseState.VOIDED;
  }
}
