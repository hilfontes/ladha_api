import { DomainError } from '@/shared/domain/errors/domain.error';

/** Registo inconsistente na BD (nunca deveria acontecer — indica um bug). */
export class InvalidPaymentRecordError extends DomainError {
  constructor(paymentId: string, reason: string) {
    super(
      `Payment ${paymentId} is inconsistent: ${reason}`,
      'INVALID_PAYMENT_RECORD',
      500,
    );
  }
}
