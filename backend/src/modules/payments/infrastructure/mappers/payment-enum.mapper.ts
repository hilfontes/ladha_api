import {
  PaymentLineType as PrismaPaymentLineType,
  PaymentMethod as PrismaPaymentMethod,
  PaymentOrigin as PrismaPaymentOrigin,
  PaymentPeriodicity as PrismaPaymentPeriodicity,
  PaymentRejectionReason as PrismaPaymentRejectionReason,
  PaymentStatus as PrismaPaymentStatus,
  ReceiptStatus as PrismaReceiptStatus,
  TicketStatus as PrismaTicketStatus,
} from '@/generated/prisma/client';
import {
  PaymentLineType,
  PaymentMethod,
  PaymentOrigin,
  PaymentPeriodicity,
  PaymentRejectionReason,
  PaymentStatus,
  ReceiptStatus,
  TicketStatus,
} from '../../domain/enums/payment.enums';

/** Os enums do domínio têm os mesmos valores que os do Prisma (verificado pelo tipo). */
function same<D extends string, P extends string>(map: Record<P, D>) {
  const inverse = Object.fromEntries(
    Object.entries(map).map(([k, v]) => [v, k]),
  ) as Record<D, P>;
  return {
    toDomain: (value: P): D => map[value],
    toPrisma: (value: D): P => inverse[value],
  };
}

const PERIODICITY = same<PaymentPeriodicity, PrismaPaymentPeriodicity>({
  MONTHLY: PaymentPeriodicity.MONTHLY,
  QUARTERLY: PaymentPeriodicity.QUARTERLY,
  SEMIANNUAL: PaymentPeriodicity.SEMIANNUAL,
  ANNUAL: PaymentPeriodicity.ANNUAL,
  CUSTOM: PaymentPeriodicity.CUSTOM,
});
const REJECTION = same<PaymentRejectionReason, PrismaPaymentRejectionReason>({
  ILLEGIBLE_PROOF: PaymentRejectionReason.ILLEGIBLE_PROOF,
  NOT_IN_STATEMENT: PaymentRejectionReason.NOT_IN_STATEMENT,
  AMOUNT_MISMATCH: PaymentRejectionReason.AMOUNT_MISMATCH,
  DUPLICATE_PROOF: PaymentRejectionReason.DUPLICATE_PROOF,
  OTHER: PaymentRejectionReason.OTHER,
});
const RECEIPT_STATUS = same<ReceiptStatus, PrismaReceiptStatus>({
  VALID: ReceiptStatus.VALID,
  VOIDED: ReceiptStatus.VOIDED,
  REFUNDED: ReceiptStatus.REFUNDED,
});
const ORIGIN = same<PaymentOrigin, PrismaPaymentOrigin>({
  ADMIN: PaymentOrigin.ADMIN,
  MEMBER: PaymentOrigin.MEMBER,
});

export const toDomainPaymentPeriodicity = PERIODICITY.toDomain;
export const toPrismaPaymentPeriodicity = PERIODICITY.toPrisma;
export const toDomainRejectionReason = REJECTION.toDomain;
export const toPrismaRejectionReason = REJECTION.toPrisma;
const TICKET_STATUS = same<TicketStatus, PrismaTicketStatus>({
  ISSUED: TicketStatus.ISSUED,
  VOIDED: TicketStatus.VOIDED,
  REFUNDED: TicketStatus.REFUNDED,
});
export const toDomainTicketStatus = TICKET_STATUS.toDomain;
export const toPrismaTicketStatus = TICKET_STATUS.toPrisma;
export const toDomainReceiptStatus = RECEIPT_STATUS.toDomain;
export const toPrismaReceiptStatus = RECEIPT_STATUS.toPrisma;
export const toPrismaPaymentOrigin = ORIGIN.toPrisma;

const STATUS_TO_DOMAIN: Record<PrismaPaymentStatus, PaymentStatus> = {
  PENDING: PaymentStatus.PENDING,
  CONFIRMED: PaymentStatus.CONFIRMED,
  REJECTED: PaymentStatus.REJECTED,
  CANCELLED: PaymentStatus.CANCELLED,
  EXPIRED: PaymentStatus.EXPIRED,
  VOIDED: PaymentStatus.VOIDED,
  TO_REFUND: PaymentStatus.TO_REFUND,
  REFUNDED: PaymentStatus.REFUNDED,
};

const STATUS_TO_PRISMA: Record<PaymentStatus, PrismaPaymentStatus> = {
  [PaymentStatus.PENDING]: PrismaPaymentStatus.PENDING,
  [PaymentStatus.CONFIRMED]: PrismaPaymentStatus.CONFIRMED,
  [PaymentStatus.REJECTED]: PrismaPaymentStatus.REJECTED,
  [PaymentStatus.CANCELLED]: PrismaPaymentStatus.CANCELLED,
  [PaymentStatus.EXPIRED]: PrismaPaymentStatus.EXPIRED,
  [PaymentStatus.VOIDED]: PrismaPaymentStatus.VOIDED,
  [PaymentStatus.TO_REFUND]: PrismaPaymentStatus.TO_REFUND,
  [PaymentStatus.REFUNDED]: PrismaPaymentStatus.REFUNDED,
};

const METHOD_TO_DOMAIN: Record<PrismaPaymentMethod, PaymentMethod> = {
  BANK_TRANSFER: PaymentMethod.BANK_TRANSFER,
  BANK_DEPOSIT: PaymentMethod.BANK_DEPOSIT,
  MULTICAIXA_EXPRESS: PaymentMethod.MULTICAIXA_EXPRESS,
  POS: PaymentMethod.POS,
  CASH: PaymentMethod.CASH,
};

const METHOD_TO_PRISMA: Record<PaymentMethod, PrismaPaymentMethod> = {
  [PaymentMethod.BANK_TRANSFER]: PrismaPaymentMethod.BANK_TRANSFER,
  [PaymentMethod.BANK_DEPOSIT]: PrismaPaymentMethod.BANK_DEPOSIT,
  [PaymentMethod.MULTICAIXA_EXPRESS]: PrismaPaymentMethod.MULTICAIXA_EXPRESS,
  [PaymentMethod.POS]: PrismaPaymentMethod.POS,
  [PaymentMethod.CASH]: PrismaPaymentMethod.CASH,
};

const ORIGIN_TO_DOMAIN: Record<PrismaPaymentOrigin, PaymentOrigin> = {
  ADMIN: PaymentOrigin.ADMIN,
  MEMBER: PaymentOrigin.MEMBER,
};

const LINE_TYPE_TO_PRISMA: Record<PaymentLineType, PrismaPaymentLineType> = {
  [PaymentLineType.JOINING_FEE]: PrismaPaymentLineType.JOINING_FEE,
  [PaymentLineType.MONTHLY_DUE]: PrismaPaymentLineType.MONTHLY_DUE,
  [PaymentLineType.TICKET]: PrismaPaymentLineType.TICKET,
};

export const toDomainPaymentStatus = (s: PrismaPaymentStatus): PaymentStatus =>
  STATUS_TO_DOMAIN[s];
export const toPrismaPaymentStatus = (s: PaymentStatus): PrismaPaymentStatus =>
  STATUS_TO_PRISMA[s];
export const toDomainPaymentMethod = (m: PrismaPaymentMethod): PaymentMethod =>
  METHOD_TO_DOMAIN[m];
export const toPrismaPaymentMethod = (m: PaymentMethod): PrismaPaymentMethod =>
  METHOD_TO_PRISMA[m];
export const toDomainPaymentOrigin = (o: PrismaPaymentOrigin): PaymentOrigin =>
  ORIGIN_TO_DOMAIN[o];
export const toPrismaPaymentLineType = (
  t: PaymentLineType,
): PrismaPaymentLineType => LINE_TYPE_TO_PRISMA[t];
