import { Activity } from '@/modules/activities/domain/entities/activity.entity';
import { Payment } from '@/modules/payments/domain/entities/payment.entity';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';

export interface PaymentTransition {
  payment: Payment;
  /** Estado gravado esperado antes da transição. */
  expected: PaymentStatus;
}

/**
 * UC-16 passo 4 — grava o cancelamento e as transições dos pagamentos numa
 * única transacção, com a actividade bloqueada (as vendas também a bloqueiam).
 * Lança ActivityConcurrentChangeError se algum pagamento mudou entretanto ou
 * se apareceu uma compra que não está na lista.
 */
export interface IActivityCancellationRepository {
  cancel(activity: Activity, transitions: PaymentTransition[]): Promise<void>;
}

export const ACTIVITY_CANCELLATION_REPOSITORY = Symbol(
  'IActivityCancellationRepository',
);
