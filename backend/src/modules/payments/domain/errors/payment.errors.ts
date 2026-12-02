import { DomainError } from '@/shared/domain/errors/domain.error';
import { PaymentStatus } from '../enums/payment.enums';

export class PaymentNotFoundError extends DomainError {
  constructor(id: string) {
    super(`Pagamento ${id} não encontrado.`, 'PAYMENT_NOT_FOUND', 404);
  }
}

const LUANDA_DAY = new Intl.DateTimeFormat('pt-AO', {
  timeZone: 'Africa/Luanda',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const LUANDA_TIME = new Intl.DateTimeFormat('pt-AO', {
  timeZone: 'Africa/Luanda',
  hour: '2-digit',
  minute: '2-digit',
});

function when(date: Date | null): string {
  if (!date) return '';
  return ` em ${LUANDA_DAY.format(date)} às ${LUANDA_TIME.format(date)}`;
}

/** UC-10 A4 — outro administrador já tratou este pagamento. */
export class PaymentAlreadyProcessedError extends DomainError {
  constructor(status: PaymentStatus, by: string | null, at: Date | null) {
    const who = by ? ` por ${by}` : '';
    const messages: Partial<Record<PaymentStatus, string>> = {
      [PaymentStatus.CONFIRMED]: `Este pagamento já foi confirmado${who}${when(at)}.`,
      [PaymentStatus.REJECTED]: `Este pagamento já foi rejeitado${who}${when(at)}.`,
      [PaymentStatus.CANCELLED]: `Este pagamento foi cancelado pelo associado${when(at)}.`,
      [PaymentStatus.VOIDED]: `Este pagamento já foi anulado${who}${when(at)}.`,
      [PaymentStatus.EXPIRED]: `Esta reserva expirou${when(at)}.`,
      [PaymentStatus.TO_REFUND]: `Este pagamento já está na lista de reembolsos${when(at)}.`,
      [PaymentStatus.REFUNDED]: `Este pagamento já foi reembolsado${who}${when(at)}.`,
    };
    super(
      messages[status] ?? 'Este pagamento já não está pendente.',
      'PAYMENT_ALREADY_PROCESSED',
      409,
      { paymentStatus: status },
    );
  }
}

export class InvalidPaymentTransitionError extends DomainError {
  constructor(message: string) {
    super(message, 'INVALID_PAYMENT_TRANSITION', 409);
  }
}

/** RN-11 — ninguém confirma, rejeita ou anula pagamentos de que é o pagador. */
export class OwnPaymentActionError extends DomainError {
  constructor() {
    super(
      'Não pode confirmar, rejeitar nem anular um pagamento de que é o pagador.',
      'OWN_PAYMENT_ACTION',
      403,
    );
  }
}

/** RN-12 — segregação de funções. */
export class SegregationOfDutiesError extends DomainError {
  constructor(message: string) {
    super(message, 'SEGREGATION_OF_DUTIES', 403);
  }
}

/** UC-08 passo 2 / UC-09 A4. */
export class PayerNotEligibleError extends DomainError {
  constructor(message: string) {
    super(message, 'PAYER_NOT_ELIGIBLE', 422);
  }
}

/** RN-03 — outro pagamento ocupou a jóia ou os meses entretanto (detectado com lock). */
export class PaymentItemsUnavailableError extends DomainError {
  constructor() {
    super(
      'A jóia ou alguns dos meses escolhidos já estão noutro pagamento pendente ou confirmado. Actualize o cálculo e tente de novo.',
      'PAYMENT_ITEMS_UNAVAILABLE',
      409,
    );
  }
}

/** UC-08 critério 1 — o valor mostrado ao utilizador já não é o calculado. */
export class PaymentQuoteChangedError extends DomainError {
  constructor(expected: number, actual: number) {
    super(
      'O valor a pagar mudou entretanto. Reveja o cálculo antes de submeter.',
      'PAYMENT_QUOTE_CHANGED',
      409,
      { expectedTotal: expected, total: actual },
    );
  }
}

/** UC-09 A3 — no máximo 1 pagamento de quotas pendente. */
export class PendingPaymentExistsError extends DomainError {
  constructor(since: Date) {
    const day = new Intl.DateTimeFormat('pt-AO', {
      timeZone: 'Africa/Luanda',
      day: '2-digit',
      month: '2-digit',
    }).format(since);
    super(
      `Tem um pagamento a aguardar confirmação desde ${day}. Aguarde a confirmação ou cancele-o.`,
      'PENDING_PAYMENT_EXISTS',
      409,
    );
  }
}

/** UC-06 — não há tabela de valores para o mês pedido. */
export class FeeTableMissingError extends DomainError {
  constructor(month: string) {
    super(
      `Não há tabela de valores da jóia e das quotas em vigor em ${month} (UC-06).`,
      'FEE_TABLE_MISSING',
      422,
    );
  }
}

export class InvalidPaymentProofError extends DomainError {
  constructor(message: string) {
    super(message, 'INVALID_PAYMENT_PROOF', 422, {
      errors: { proof: [message] },
    });
  }
}

export class PaymentProofNotFoundError extends DomainError {
  constructor() {
    super(
      'Este pagamento não tem comprovativo.',
      'PAYMENT_PROOF_NOT_FOUND',
      404,
    );
  }
}

/** UC-12 A1/A2 — 404 sem revelar se o recibo existe. */
export class ReceiptNotFoundError extends DomainError {
  constructor() {
    super('Recibo não encontrado.', 'RECEIPT_NOT_FOUND', 404);
  }
}

/** UC-14 A2 / UC-15 A4 — a disponibilidade mudou entre a escolha e a gravação. */
export class TicketsUnavailableError extends DomainError {
  constructor(
    message: string,
    availability: Array<{ ticketTypeId: string | null; remaining: number }>,
  ) {
    super(message, 'TICKETS_UNAVAILABLE', 409, { availability });
  }
}

/** UC-15 A1 — a reserva expirou antes de o comprovativo chegar. */
export class ReservationExpiredError extends DomainError {
  constructor() {
    super(
      'A reserva expirou e os lugares foram libertados. Faça uma nova compra.',
      'RESERVATION_EXPIRED',
      409,
    );
  }
}

/** Ficheiro de ingressos pedido antes da confirmação (UC-14 critério 2). */
export class TicketsNotIssuedError extends DomainError {
  constructor() {
    super(
      'Os ingressos só ficam disponíveis depois de o pagamento ser confirmado.',
      'TICKETS_NOT_ISSUED',
      404,
    );
  }
}
