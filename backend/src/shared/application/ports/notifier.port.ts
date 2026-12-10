/**
 * Notificações por email (UC-18). Os use cases chamam esta porta depois de a
 * transacção terminar; uma falha no envio nunca desfaz a operação.
 */
export type NotificationEvent =
  | { type: 'PAYMENT_SUBMITTED'; paymentId: string; payerName: string }
  | { type: 'PAYMENT_CONFIRMED'; paymentId: string; receiptId: string | null }
  | { type: 'PAYMENT_REJECTED'; paymentId: string; reason: string }
  | { type: 'PAYMENT_VOIDED'; paymentId: string; reason: string }
  | { type: 'RECEIPT_RESENT'; paymentId: string; receiptId: string }
  // UC-13 a UC-16 — actividades e ingressos
  | { type: 'ACTIVITY_PUBLISHED'; activityId: string; notifyMembers: boolean }
  | {
      type: 'ACTIVITY_CHANGED';
      activityId: string;
      buyers: number;
      changes: string[];
    }
  | {
      type: 'ACTIVITY_CANCELLED';
      activityId: string;
      reason: string;
      buyers: number;
    }
  | { type: 'TICKETS_RESERVED'; paymentId: string; expiresAt: string | null }
  | { type: 'RESERVATION_EXPIRED'; paymentId: string }
  | { type: 'PAYMENT_REFUNDED'; paymentId: string }
  | { type: 'PAYMENT_CONVERTED_TO_DONATION'; paymentId: string }
  // UC-A04 — conta de administrador bloqueada / desbloqueada.
  | { type: 'ADMIN_ACCOUNT_LOCKED'; adminUserId: string; email: string }
  | {
      type: 'ADMIN_ACCOUNT_UNLOCKED';
      adminUserId: string;
      email: string;
      unlockedBy: string;
      reason: string;
    }
  // UC-04 — convite de activação do acesso do associado ao portal.
  | {
      type: 'MEMBER_PORTAL_INVITED';
      memberId: string;
      email: string;
      /** Contém o token: nunca vai para os logs. */
      activationUrl: string;
      expiresAt: string;
    }
  // UC-19 — convite de activação de um administrador (mecanismo do UC-04).
  | {
      type: 'ADMIN_INVITED';
      adminUserId: string;
      email: string;
      /** Contém o token: nunca vai para os logs. */
      activationUrl: string;
      expiresAt: string;
    };

export interface INotifier {
  notify(event: NotificationEvent): Promise<void>;
}

export const NOTIFIER = Symbol('INotifier');
