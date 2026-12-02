import {
  PaymentLineType,
  PaymentMethod,
  PaymentOrigin,
  PaymentPeriodicity,
  PaymentRejectionReason,
  PaymentStatus,
  ReceiptStatus,
} from '../domain/enums/payment.enums';

/** Textos em português dos enums (documentos, CSV, auditoria). */
export const PAYMENT_LABELS = {
  method: {
    [PaymentMethod.BANK_TRANSFER]: 'Transferência bancária',
    [PaymentMethod.BANK_DEPOSIT]: 'Depósito bancário',
    [PaymentMethod.MULTICAIXA_EXPRESS]: 'Multicaixa Express',
    [PaymentMethod.POS]: 'TPA',
    [PaymentMethod.CASH]: 'Numerário',
  } satisfies Record<PaymentMethod, string>,
  status: {
    [PaymentStatus.PENDING]: 'Pendente',
    [PaymentStatus.CONFIRMED]: 'Confirmado',
    [PaymentStatus.REJECTED]: 'Rejeitado',
    [PaymentStatus.CANCELLED]: 'Cancelado',
    [PaymentStatus.EXPIRED]: 'Expirado',
    [PaymentStatus.VOIDED]: 'Anulado',
    [PaymentStatus.TO_REFUND]: 'A reembolsar',
    [PaymentStatus.REFUNDED]: 'Reembolsado',
  } satisfies Record<PaymentStatus, string>,
  origin: {
    [PaymentOrigin.ADMIN]: 'Administrador',
    [PaymentOrigin.MEMBER]: 'Associado',
  } satisfies Record<PaymentOrigin, string>,
  lineType: {
    [PaymentLineType.JOINING_FEE]: 'Jóia',
    [PaymentLineType.MONTHLY_DUE]: 'Quotas',
    [PaymentLineType.TICKET]: 'Ingressos',
  } satisfies Record<PaymentLineType, string>,
  periodicity: {
    [PaymentPeriodicity.MONTHLY]: 'Mensal',
    [PaymentPeriodicity.QUARTERLY]: 'Trimestral',
    [PaymentPeriodicity.SEMIANNUAL]: 'Semestral',
    [PaymentPeriodicity.ANNUAL]: 'Anual',
    [PaymentPeriodicity.CUSTOM]: 'Personalizado',
  } satisfies Record<PaymentPeriodicity, string>,
  rejectionReason: {
    [PaymentRejectionReason.ILLEGIBLE_PROOF]: 'Comprovativo ilegível',
    [PaymentRejectionReason.NOT_IN_STATEMENT]:
      'Pagamento não encontrado no extracto',
    [PaymentRejectionReason.AMOUNT_MISMATCH]: 'Valor recebido diferente',
    [PaymentRejectionReason.DUPLICATE_PROOF]: 'Comprovativo duplicado',
    [PaymentRejectionReason.OTHER]: 'Outro',
  } satisfies Record<PaymentRejectionReason, string>,
  receiptStatus: {
    [ReceiptStatus.VALID]: 'Válido',
    [ReceiptStatus.VOIDED]: 'Anulado',
    [ReceiptStatus.REFUNDED]: 'Reembolsado',
  } satisfies Record<ReceiptStatus, string>,
};

export const PAYMENT_ENTITY = 'PAYMENT';
export const RECEIPT_ENTITY = 'RECEIPT';
