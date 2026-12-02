import { PageRequest, PageResult } from '@/shared/application/pagination';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { IssuedTicket, Payment } from '../entities/payment.entity';
import { Receipt, ReceiptDraft } from '../entities/receipt.entity';
import {
  PaymentLineType,
  PaymentMethod,
  PaymentOrigin,
  PaymentStatus,
  ReceiptStatus,
} from '../enums/payment.enums';
import { BankAccountInfo } from '../value-objects/billing-settings';
import { FeeSchedule } from '../value-objects/fee-schedule';

export interface PaymentSearchCriteria extends PageRequest {
  status?: PaymentStatus;
  lineType?: PaymentLineType;
  method?: PaymentMethod;
  origin?: PaymentOrigin;
  /** Nome do pagador, nº de associado, referência ou nº de recibo. */
  search?: string;
  /** Só os pagamentos deste associado. */
  memberId?: string;
  /** Pagamentos com ingressos desta actividade (UC-10 filtros). */
  activityId?: string;
  /** Data de submissão (instantes; `to` exclusivo). */
  submittedFrom?: Date;
  submittedTo?: Date;
  /**
   * UC-15 — reservas à espera do comprovativo: `false` tira-as da fila "Por
   * confirmar" (ainda não há nada para confirmar); `true` só essas.
   */
  awaitingProof?: boolean;
  /** `oldest` = fila de confirmação (UC-10 passo 2). */
  order?: 'newest' | 'oldest';
}

export interface ConfirmResult {
  receipt: Receipt | null;
  /** Ingressos emitidos (UC-14 passo 8), um por unidade. */
  tickets: IssuedTicket[];
}

export interface PaymentStatusSummary {
  count: number;
  total: Money;
}

export interface IPaymentRepository {
  findById(id: string): Promise<Payment | null>;
  findMany(criteria: PaymentSearchCriteria): Promise<PageResult<Payment>>;
  findAllByIds(ids: string[]): Promise<Payment[]>;
  /** Os `Pendente` não incluem as reservas à espera do comprovativo (UC-15). */
  summarizeByStatus(status: PaymentStatus): Promise<PaymentStatusSummary>;
  /** Soma dos pagamentos confirmados com data de confirmação em [from, to[. */
  sumConfirmedBetween(from: Date, to: Date): Promise<Money>;
  /** Pagamentos pendentes de jóia/quotas do associado (UC-08 A2, UC-09 A3). */
  findPendingDuesPayments(memberId: string): Promise<Payment[]>;
  /** UC-09 A5 — referência já usada noutro pagamento pendente ou confirmado. */
  isReferenceInUse(reference: string): Promise<boolean>;
  /** UC-15 A1 — reservas sem comprovativo cujo prazo terminou. */
  findExpiredReservations(now: Date, limit: number): Promise<Payment[]>;
  /** Compras de ingressos de uma actividade (todas, mais antigas primeiro). */
  findByActivity(activityId: string): Promise<Payment[]>;
  /** UC-14 A1 — compradores externos já registados com este telefone. */
  findExternalBuyers(
    phone: string,
  ): Promise<Array<{ name: string; phone: string; email: string | null }>>;

  /**
   * Grava um pagamento novo. Bloqueia a ficha do associado e verifica, na
   * mesma transacção, que a jóia e os meses não estão noutro pagamento
   * pendente/confirmado (RN-03) — senão PaymentItemsUnavailableError.
   * Compras de ingressos: bloqueia a actividade e verifica a lotação e a
   * quantidade de cada tipo (UC-14 critério 1) — senão TicketsUnavailableError.
   */
  create(payment: Payment): Promise<void>;

  /**
   * Grava a confirmação e emite o recibo na mesma transacção (UC-10 passo
   * 6.2): só se o pagamento ainda estiver `Pendente` (UC-10 A4). O nº do
   * recibo vem da sequência do ano, com lock de linha (UC-12 critério 2).
   * Pagamentos de valor 0 não geram recibo (`receipt` nulo, UC-15 A3).
   * Compras de ingressos: emite os ingressos (ING AAAA/NNNNNN) na mesma
   * transacção. Devolve null se outro administrador tratou o pagamento.
   */
  confirm(
    payment: Payment,
    receipt: ReceiptDraft | null,
  ): Promise<ConfirmResult | null>;

  /**
   * Grava uma transição (rejeitar, cancelar, anular, expirar, comprovativo,
   * reembolsar, donativo) se o estado gravado ainda for `expected` (e, com
   * `awaitingProof`, se a reserva ainda esperar o comprovativo). A anulação
   * e o reembolso actualizam o recibo e os ingressos (UC-11, UC-16).
   * Devolve false se o pagamento mudou entretanto.
   */
  saveTransition(
    payment: Payment,
    expected: PaymentStatus,
    options?: { awaitingProof?: boolean },
  ): Promise<boolean>;
}

export interface ReceiptSearchCriteria extends PageRequest {
  /** Datas de emissão (instantes; `to` exclusivo). */
  issuedFrom?: Date;
  issuedTo?: Date;
  memberId?: string;
  lineType?: PaymentLineType;
  status?: ReceiptStatus;
  method?: PaymentMethod;
  /** Nº do recibo, nome ou nº do pagador. */
  search?: string;
}

export interface ReceiptListItem {
  receipt: Receipt;
  payment: Payment;
}

export interface IReceiptRepository {
  findById(id: string): Promise<ReceiptListItem | null>;
  findByVerificationCode(code: string): Promise<Receipt | null>;
  /** Mais recente primeiro. */
  findMany(
    criteria: ReceiptSearchCriteria,
  ): Promise<PageResult<ReceiptListItem>>;
  findAllMatching(
    criteria: Omit<ReceiptSearchCriteria, 'page' | 'limit'>,
  ): Promise<ReceiptListItem[]>;
}

/** Tabelas de valores (UC-06) e contas bancárias da LADHA. */
export interface IBillingCatalog {
  feeSchedule(): Promise<FeeSchedule>;
  bankAccounts(options?: { activeOnly?: boolean }): Promise<BankAccountInfo[]>;
}

export const PAYMENT_REPOSITORY = Symbol('IPaymentRepository');
export const RECEIPT_REPOSITORY = Symbol('IReceiptRepository');
export const BILLING_CATALOG = Symbol('IBillingCatalog');
