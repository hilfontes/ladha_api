import { MemberStatus } from '@/modules/members/domain/enums/member-status.enum';
import {
  PaymentLineType,
  PaymentMethod,
  PaymentOrigin,
  PaymentRejectionReason,
} from '@/modules/payments/domain/enums/payment.enums';

/** Pagamento confirmado (R-04), com as linhas por tipo. */
export interface RevenueRecord {
  paymentId: string;
  confirmedAt: Date;
  receiptNumber: string | null;
  payerName: string;
  payerMemberNumber: number | null;
  method: PaymentMethod | null;
  account: string | null;
  origin: PaymentOrigin;
  total: number;
  /** Valor por tipo de linha (Σ = total; os ingressos não têm desconto). */
  byType: Partial<Record<PaymentLineType, number>>;
  description: string;
}

export interface RevenueCriteria {
  from: Date;
  /** Exclusivo. */
  to: Date;
  type?: PaymentLineType;
  method?: PaymentMethod;
  accountId?: string;
}

/** Quotas confirmadas de um associado num mês (R-02). */
export interface PaidDueCell {
  memberId: string;
  /** 1–12 */
  month: number;
  amount: number;
}

export interface MemberMovementRecord {
  date: Date;
  memberId: string;
  memberNumber: number;
  fullName: string;
  kind: 'ADMISSION' | 'SUSPENSION' | 'INACTIVATION' | 'REACTIVATION';
  fromStatus: MemberStatus | null;
  toStatus: MemberStatus;
  reason: string | null;
  by: string | null;
}

export interface RejectedVoidedRecord {
  paymentId: string;
  date: Date;
  status: 'REJECTED' | 'VOIDED';
  payerName: string;
  payerMemberNumber: number | null;
  total: number;
  description: string;
  rejectionReason: PaymentRejectionReason | null;
  reason: string;
  by: string;
  receiptNumber: string | null;
}

export interface BankAccountRef {
  id: string;
  label: string;
}

/** Consultas só de leitura dos relatórios (UC-17). */
export interface IReportsReadRepository {
  confirmedPayments(criteria: RevenueCriteria): Promise<RevenueRecord[]>;
  paidDues(year: number): Promise<PaidDueCell[]>;
  memberMovements(from: Date, to: Date): Promise<MemberMovementRecord[]>;
  rejectedAndVoided(from: Date, to: Date): Promise<RejectedVoidedRecord[]>;
  bankAccounts(): Promise<BankAccountRef[]>;
  activityTitles(): Promise<
    Array<{ id: string; title: string; startsAt: Date | null }>
  >;
}

export const REPORTS_READ_REPOSITORY = Symbol('IReportsReadRepository');
