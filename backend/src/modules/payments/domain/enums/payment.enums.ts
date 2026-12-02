/** Estados do pagamento (spec README §7.3). */
export enum PaymentStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
  VOIDED = 'VOIDED',
  TO_REFUND = 'TO_REFUND',
  REFUNDED = 'REFUNDED',
}

/** O que cada linha do pagamento paga. */
export enum PaymentLineType {
  JOINING_FEE = 'JOINING_FEE',
  MONTHLY_DUE = 'MONTHLY_DUE',
  TICKET = 'TICKET',
}

export enum PaymentMethod {
  BANK_TRANSFER = 'BANK_TRANSFER',
  BANK_DEPOSIT = 'BANK_DEPOSIT',
  MULTICAIXA_EXPRESS = 'MULTICAIXA_EXPRESS',
  POS = 'POS',
  CASH = 'CASH',
}

/** Quem lançou o pagamento (UC-08 vs UC-09/UC-15). */
export enum PaymentOrigin {
  ADMIN = 'ADMIN',
  MEMBER = 'MEMBER',
}

/** Periodicidade das quotas (UC-06): nº de meses pagos de uma vez. */
export enum PaymentPeriodicity {
  MONTHLY = 'MONTHLY',
  QUARTERLY = 'QUARTERLY',
  SEMIANNUAL = 'SEMIANNUAL',
  ANNUAL = 'ANNUAL',
  /** Só o Administrador: N meses (1–24), sem desconto. */
  CUSTOM = 'CUSTOM',
}

/** Motivos de rejeição (UC-10). */
export enum PaymentRejectionReason {
  ILLEGIBLE_PROOF = 'ILLEGIBLE_PROOF',
  NOT_IN_STATEMENT = 'NOT_IN_STATEMENT',
  AMOUNT_MISMATCH = 'AMOUNT_MISMATCH',
  DUPLICATE_PROOF = 'DUPLICATE_PROOF',
  OTHER = 'OTHER',
}

export enum ReceiptStatus {
  VALID = 'VALID',
  VOIDED = 'VOIDED',
  REFUNDED = 'REFUNDED',
}

/** Estado de um ingresso emitido (UC-14/UC-16). Antes da confirmação não há ingressos. */
export enum TicketStatus {
  ISSUED = 'ISSUED',
  VOIDED = 'VOIDED',
  REFUNDED = 'REFUNDED',
}
