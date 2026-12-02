import {
  formatCalendarDate,
  luandaToday,
  parseCalendarDate,
} from '@/shared/domain/calendar';
import { FieldErrorCollector } from '@/shared/domain/errors/domain.error';
import { cleanText } from '@/shared/domain/text';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import {
  PaymentLineType,
  PaymentMethod,
  PaymentOrigin,
  PaymentPeriodicity,
  PaymentRejectionReason,
  PaymentStatus,
  ReceiptStatus,
  TicketStatus,
} from '../enums/payment.enums';
import {
  InvalidPaymentTransitionError,
  OwnPaymentActionError,
  PaymentAlreadyProcessedError,
  ReservationExpiredError,
  SegregationOfDutiesError,
} from '../errors/payment.errors';
import { BANK_METHODS } from '../value-objects/billing-settings';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_REFERENCE = 100;
const MAX_NOTES = 500;
const MIN_VOID_REASON = 20;
const MAX_REASON = 500;
const MIN_REJECTION_DETAILS = 5;
const MIN_REFUND_REASON = 10;
const MIN_DONATION_NOTE = 10;

/** Dados do pagador no momento do pagamento (snapshot, como nos recibos). */
export interface PaymentPayer {
  memberId: string | null;
  memberNumber: number | null;
  name: string;
  phone: string | null;
  /** Comprador externo (UC-14): para receber os ingressos e o recibo. */
  email: string | null;
}

export type PaymentLine =
  | { type: PaymentLineType.JOINING_FEE; amount: Money }
  | { type: PaymentLineType.MONTHLY_DUE; amount: Money; period: YearMonth }
  | {
      type: PaymentLineType.TICKET;
      /** = unitPrice × quantity */
      amount: Money;
      activityId: string;
      activityTitle: string;
      ticketTypeId: string;
      ticketTypeName: string;
      unitPrice: Money;
      quantity: number;
    };

export type TicketPaymentLine = Extract<
  PaymentLine,
  { type: PaymentLineType.TICKET }
>;

/** Ingresso emitido na confirmação (UC-14 passo 8). Só leitura no agregado. */
export interface IssuedTicket {
  id: string;
  number: string;
  ticketTypeId: string;
  ticketTypeName: string;
  price: Money;
  status: TicketStatus;
}

/** Quem executa a acção. `memberId` = ficha de associado ligada à conta (RN-11). */
export interface PaymentActor {
  id: string | null;
  name: string;
  memberId: string | null;
}

export interface PaymentProof {
  path: string;
  contentType: string;
}

export interface PaymentRefund {
  at: Date;
  byName: string;
  method: PaymentMethod;
  /** Data de calendário do reembolso (meia-noite UTC). */
  date: Date;
  reference: string | null;
  /** Obrigatório no reembolso individual (UC-16 regra 3). */
  reason: string | null;
  proof: PaymentProof | null;
}

export interface PaymentProps {
  id: string;
  payer: PaymentPayer;
  lines: PaymentLine[];
  /** Nulo numa reserva à espera do comprovativo ou num pedido gratuito. */
  method: PaymentMethod | null;
  reference: string | null;
  destinationAccountId: string | null;
  origin: PaymentOrigin;
  status: PaymentStatus;
  periodicity: PaymentPeriodicity | null;
  discount: Money;
  /** Data de calendário (meia-noite UTC); nula enquanto não há pagamento. */
  paidAt: Date | null;
  notes: string | null;
  proof: PaymentProof | null;
  possibleDuplicate: boolean;
  resubmissionOfId: string | null;
  submittedAt: Date;
  registeredBy: { id: string | null; name: string };
  confirmation: { at: Date; byId: string | null; byName: string } | null;
  rejection: {
    at: Date;
    byName: string;
    reason: PaymentRejectionReason;
    details: string;
  } | null;
  cancelledAt: Date | null;
  voiding: { at: Date; byName: string; reason: string } | null;
  /** UC-15 — reserva sem comprovativo: expira neste instante. */
  reservationExpiresAt: Date | null;
  expiredAt: Date | null;
  /** UC-16 — passou à lista de reembolsos (actividade cancelada). */
  refundRequest: { at: Date; reason: string } | null;
  refund: PaymentRefund | null;
  donation: { at: Date; byName: string; note: string } | null;
  /** Só leitura: recibo emitido na confirmação (UC-12). */
  receipt: { id: string; number: string; status: ReceiptStatus } | null;
  /** Só leitura: ingressos emitidos na confirmação. */
  tickets: IssuedTicket[];
}

export interface RegisterPaymentInput {
  id: string;
  payer: PaymentPayer;
  lines: PaymentLine[];
  discount: Money;
  periodicity: PaymentPeriodicity | null;
  /** Nulo nas reservas (UC-15) e nos pedidos de valor 0 (UC-15 A3). */
  method: PaymentMethod | null;
  reference: string | null | undefined;
  destinationAccountId: string | null | undefined;
  /** "AAAA-MM-DD"; nulo nas reservas e nos pedidos de valor 0. */
  paidAt: string | null;
  notes: string | null | undefined;
  proof: PaymentProof | null;
  origin: PaymentOrigin;
  registeredBy: { id: string | null; name: string };
  possibleDuplicate: boolean;
  resubmissionOfId: string | null;
  /** UC-09: a data do pagamento não pode ter mais de N dias (só o associado). */
  maxAgeDays: number | null;
  /** UC-15 — reserva de ingressos: o comprovativo chega depois, até este instante. */
  reservationExpiresAt?: Date | null;
}

/** UC-15 passo 6 — o associado submete o comprovativo da reserva. */
export interface SubmitProofInput {
  method: PaymentMethod;
  paidAt: string;
  reference: string | null | undefined;
  notes: string | null | undefined;
  proof: PaymentProof | null;
  maxAgeDays: number;
  /** UC-09 A5 — referência já usada noutro pagamento. */
  possibleDuplicate: boolean;
}

/** UC-16 — dados do reembolso. */
export interface RefundInput {
  method: PaymentMethod;
  /** "AAAA-MM-DD" */
  date: string;
  reference: string | null | undefined;
  reason: string | null | undefined;
  proof: PaymentProof | null;
}

/** Correcções permitidas na confirmação (UC-10 passo 6.1). */
export interface ConfirmCorrections {
  paidAt?: string;
  reference?: string | null;
  destinationAccountId?: string | null;
}

export interface PaymentFieldChange {
  field: 'paidAt' | 'reference' | 'destinationAccountId';
  before: string | null;
  after: string | null;
}

export interface ConfirmOptions {
  segregationOfDuties: boolean;
}

export class Payment {
  private constructor(private props: PaymentProps) {}

  static restore(props: PaymentProps): Payment {
    return new Payment({
      ...props,
      lines: [...props.lines],
      tickets: props.tickets.map((ticket) => ({ ...ticket })),
    });
  }

  /**
   * Novo pagamento `Pendente` (RN-01): lançado pelo Administrador (UC-08,
   * UC-14), submetido pelo Associado (UC-09) ou reserva de ingressos do
   * portal (UC-15). Valida os dados do formulário por campo.
   */
  static register(input: RegisterPaymentInput, now: Date): Payment {
    const errors = new FieldErrorCollector();
    const isMember = input.origin === PaymentOrigin.MEMBER;
    const reservationExpiresAt = input.reservationExpiresAt ?? null;
    const total = Money.sum(input.lines.map((l) => l.amount)).subtract(
      input.discount,
    );
    // Reserva (o pagamento vem depois) ou valor 0 (sem passo de pagamento).
    const withoutPayment = reservationExpiresAt !== null || !total.isPositive();

    errors.check(input.lines.length > 0, 'items', 'Escolha o que vai pagar.');

    let method: PaymentMethod | null = null;
    let reference: string | null = null;
    let destinationAccountId: string | null = null;
    let paidAt: Date | null = null;
    if (!withoutPayment) {
      method = input.method;
      errors.check(method !== null, 'method', 'Indique o método de pagamento.');
      if (isMember) {
        errors.check(
          method !== PaymentMethod.CASH,
          'method',
          'O pagamento em numerário só pode ser registado na sede.',
        );
        errors.check(
          input.proof !== null,
          'proof',
          'Anexe o comprovativo do pagamento.',
        );
      }
      reference = validateReference(
        errors,
        input.reference,
        method !== PaymentMethod.CASH || isMember,
      );
      destinationAccountId = input.destinationAccountId ?? null;
      if (!isMember && method !== null && BANK_METHODS.includes(method)) {
        errors.check(
          destinationAccountId !== null,
          'destinationAccountId',
          'Indique a conta da LADHA onde o valor entrou.',
        );
      }
      paidAt = validatePaidAt(
        errors,
        'paidAt',
        input.paidAt ?? '',
        now,
        input.maxAgeDays,
      );
    }

    const notes = cleanText(input.notes ?? null);
    errors.check(
      (notes?.length ?? 0) <= MAX_NOTES,
      'notes',
      `As observações têm no máximo ${MAX_NOTES} caracteres.`,
    );
    errors.throwIfAny();

    return new Payment({
      id: input.id,
      payer: input.payer,
      lines: [...input.lines],
      method,
      reference,
      destinationAccountId,
      origin: input.origin,
      status: PaymentStatus.PENDING,
      periodicity: input.periodicity,
      discount: input.discount,
      paidAt,
      notes,
      proof: withoutPayment ? null : input.proof,
      possibleDuplicate: input.possibleDuplicate,
      resubmissionOfId: input.resubmissionOfId,
      submittedAt: now,
      registeredBy: input.registeredBy,
      confirmation: null,
      rejection: null,
      cancelledAt: null,
      voiding: null,
      reservationExpiresAt: total.isPositive() ? reservationExpiresAt : null,
      expiredAt: null,
      refundRequest: null,
      refund: null,
      donation: null,
      receipt: null,
      tickets: [],
    });
  }

  // ─── Leitura ────────────────────────────────────────────────────────────

  get id(): string {
    return this.props.id;
  }
  get payer(): PaymentPayer {
    return this.props.payer;
  }
  get lines(): readonly PaymentLine[] {
    return this.props.lines;
  }
  get method(): PaymentMethod | null {
    return this.props.method;
  }
  get reference(): string | null {
    return this.props.reference;
  }
  get destinationAccountId(): string | null {
    return this.props.destinationAccountId;
  }
  get origin(): PaymentOrigin {
    return this.props.origin;
  }
  get status(): PaymentStatus {
    return this.props.status;
  }
  get periodicity(): PaymentPeriodicity | null {
    return this.props.periodicity;
  }
  get discount(): Money {
    return this.props.discount;
  }
  get paidAt(): Date | null {
    return this.props.paidAt;
  }
  get notes(): string | null {
    return this.props.notes;
  }
  get proof(): PaymentProof | null {
    return this.props.proof;
  }
  get submittedAt(): Date {
    return this.props.submittedAt;
  }
  get registeredBy(): { id: string | null; name: string } {
    return this.props.registeredBy;
  }
  get confirmation(): PaymentProps['confirmation'] {
    return this.props.confirmation;
  }
  get confirmedAt(): Date | null {
    return this.props.confirmation?.at ?? null;
  }
  get rejection(): PaymentProps['rejection'] {
    return this.props.rejection;
  }
  get cancelledAt(): Date | null {
    return this.props.cancelledAt;
  }
  get voiding(): PaymentProps['voiding'] {
    return this.props.voiding;
  }
  get possibleDuplicate(): boolean {
    return this.props.possibleDuplicate;
  }
  get resubmissionOfId(): string | null {
    return this.props.resubmissionOfId;
  }
  get reservationExpiresAt(): Date | null {
    return this.props.reservationExpiresAt;
  }
  get expiredAt(): Date | null {
    return this.props.expiredAt;
  }
  get refundRequest(): PaymentProps['refundRequest'] {
    return this.props.refundRequest;
  }
  get refund(): PaymentRefund | null {
    return this.props.refund;
  }
  get donation(): PaymentProps['donation'] {
    return this.props.donation;
  }
  /** RN-02: só existe recibo para pagamentos confirmados (ou depois anulados). */
  get receipt(): PaymentProps['receipt'] {
    return this.hasReceiptStatus() ? this.props.receipt : null;
  }
  get receiptNumber(): string | null {
    return this.receipt?.number ?? null;
  }
  /** UC-14 critério 2: ingressos só depois da confirmação. */
  get tickets(): readonly IssuedTicket[] {
    return this.hasReceiptStatus() ? this.props.tickets : [];
  }

  private hasReceiptStatus(): boolean {
    return [
      PaymentStatus.CONFIRMED,
      PaymentStatus.VOIDED,
      PaymentStatus.TO_REFUND,
      PaymentStatus.REFUNDED,
    ].includes(this.props.status);
  }

  subtotal(): Money {
    return Money.sum(this.props.lines.map((line) => line.amount));
  }

  total(): Money {
    return this.subtotal().subtract(this.props.discount);
  }

  hasLineType(type: PaymentLineType): boolean {
    return this.props.lines.some((line) => line.type === type);
  }

  lineTypes(): PaymentLineType[] {
    return [...new Set(this.props.lines.map((line) => line.type))];
  }

  /** Pagamento de jóia e/ou quotas (não de ingressos). */
  isDuesPayment(): boolean {
    return (
      this.hasLineType(PaymentLineType.JOINING_FEE) ||
      this.hasLineType(PaymentLineType.MONTHLY_DUE)
    );
  }

  /** Compra de ingressos (UC-14/UC-15). */
  isTicketPayment(): boolean {
    return this.hasLineType(PaymentLineType.TICKET);
  }

  ticketLines(): TicketPaymentLine[] {
    return this.props.lines.filter(
      (line): line is TicketPaymentLine => line.type === PaymentLineType.TICKET,
    );
  }

  /** Actividade da compra de ingressos (uma por compra). */
  activityId(): string | null {
    return this.ticketLines()[0]?.activityId ?? null;
  }

  ticketCount(): number {
    return this.ticketLines().reduce((sum, line) => sum + line.quantity, 0);
  }

  /** UC-15 — reserva à espera do comprovativo (não pode ser confirmada). */
  isAwaitingProof(): boolean {
    return (
      this.props.status === PaymentStatus.PENDING &&
      this.props.reservationExpiresAt !== null
    );
  }

  /** Ocupa lugares na actividade (UC-15 critério 1). */
  holdsSeats(): boolean {
    return (
      this.props.status === PaymentStatus.PENDING ||
      (this.props.status === PaymentStatus.CONFIRMED && !this.props.donation)
    );
  }

  /** Meses de quota cobertos, por ordem cronológica. */
  duesPeriods(): YearMonth[] {
    return this.props.lines
      .flatMap((line) =>
        line.type === PaymentLineType.MONTHLY_DUE ? [line.period] : [],
      )
      .sort((a, b) => (a.isBefore(b) ? -1 : a.equals(b) ? 0 : 1));
  }

  /** RN-11: o actor é o próprio pagador? */
  isOwnPayment(actor: PaymentActor): boolean {
    return (
      actor.memberId !== null && actor.memberId === this.props.payer.memberId
    );
  }

  /** Pode ser confirmado/rejeitado por este actor (sem lançar)? — UI (UC-10 A1/A2). */
  reviewBlockedReason(
    actor: PaymentActor,
    options: ConfirmOptions,
  ): string | null {
    if (this.props.status !== PaymentStatus.PENDING) return null;
    if (this.isAwaitingProof()) return AWAITING_PROOF_MESSAGE;
    if (this.isOwnPayment(actor)) return new OwnPaymentActionError().message;
    if (this.violatesSegregation(actor, options)) {
      return 'Este pagamento tem de ser confirmado por outro administrador.';
    }
    return null;
  }

  /** UC-16 — pode ser reembolsado ou convertido em donativo? */
  canBeRefunded(): boolean {
    return (
      this.isTicketPayment() &&
      (this.props.status === PaymentStatus.TO_REFUND ||
        (this.props.status === PaymentStatus.CONFIRMED && !this.props.donation))
    );
  }

  // ─── Transições (spec §7.3) ─────────────────────────────────────────────

  /** UC-10 — confirmar, com correcções opcionais (data, referência, conta). */
  confirm(
    actor: PaymentActor,
    corrections: ConfirmCorrections,
    options: ConfirmOptions,
    now: Date,
  ): PaymentFieldChange[] {
    this.assertPending();
    if (this.isAwaitingProof()) {
      throw new InvalidPaymentTransitionError(AWAITING_PROOF_MESSAGE);
    }
    this.assertNotOwn(actor);
    if (this.violatesSegregation(actor, options)) {
      throw new SegregationOfDutiesError(
        'Este pagamento tem de ser confirmado por outro administrador.',
      );
    }

    const errors = new FieldErrorCollector();
    const changes: PaymentFieldChange[] = [];
    const hasPayment = this.props.method !== null;

    if (hasPayment && corrections.paidAt !== undefined) {
      const paidAt = validatePaidAt(
        errors,
        'paidAt',
        corrections.paidAt,
        now,
        null,
      );
      if (paidAt && paidAt.getTime() !== this.props.paidAt?.getTime()) {
        changes.push({
          field: 'paidAt',
          before: this.props.paidAt
            ? formatCalendarDate(this.props.paidAt)
            : null,
          after: formatCalendarDate(paidAt),
        });
        this.props.paidAt = paidAt;
      }
    }
    if (hasPayment && corrections.reference !== undefined) {
      const reference = cleanText(corrections.reference);
      errors.check(
        (reference?.length ?? 0) <= MAX_REFERENCE,
        'reference',
        `A referência tem no máximo ${MAX_REFERENCE} caracteres.`,
      );
      if (reference !== this.props.reference) {
        changes.push({
          field: 'reference',
          before: this.props.reference,
          after: reference,
        });
        this.props.reference = reference;
      }
    }
    if (hasPayment && corrections.destinationAccountId !== undefined) {
      const account = corrections.destinationAccountId;
      if (account !== this.props.destinationAccountId) {
        changes.push({
          field: 'destinationAccountId',
          before: this.props.destinationAccountId,
          after: account,
        });
        this.props.destinationAccountId = account;
      }
    }

    const method = this.props.method;
    if (method !== null && method !== PaymentMethod.CASH) {
      errors.check(
        this.props.reference !== null,
        'reference',
        'Indique a referência ou o nº do comprovativo.',
      );
    }
    if (method !== null && BANK_METHODS.includes(method)) {
      errors.check(
        this.props.destinationAccountId !== null,
        'destinationAccountId',
        'Indique a conta da LADHA onde o valor entrou.',
      );
    }
    errors.throwIfAny();

    this.props.status = PaymentStatus.CONFIRMED;
    this.props.confirmation = { at: now, byId: actor.id, byName: actor.name };
    return changes;
  }

  /** UC-10 — rejeitar, com motivo e descrição obrigatórios. */
  reject(
    actor: PaymentActor,
    reason: PaymentRejectionReason,
    details: string,
    now: Date,
  ): void {
    this.assertPending();
    this.assertNotOwn(actor);
    const text = cleanText(details);
    const errors = new FieldErrorCollector();
    errors.check(
      (text?.length ?? 0) >= MIN_REJECTION_DETAILS,
      'details',
      'Descreva o motivo da rejeição — o pagador vai lê-lo.',
    );
    errors.check(
      (text?.length ?? 0) <= MAX_REASON,
      'details',
      `A descrição tem no máximo ${MAX_REASON} caracteres.`,
    );
    errors.throwIfAny();
    this.markRejected(actor.name, reason, text!, now);
  }

  /**
   * UC-16 passo 4 — rejeição automática dos pendentes de uma actividade
   * cancelada (não é uma decisão sobre o pagamento: não se aplica a RN-11).
   */
  rejectForCancelledActivity(
    actorName: string,
    cancellationReason: string,
    now: Date,
  ): void {
    this.assertPending();
    const details = `Actividade cancelada: ${cancellationReason}`.slice(
      0,
      MAX_REASON,
    );
    this.markRejected(actorName, PaymentRejectionReason.OTHER, details, now);
  }

  private markRejected(
    byName: string,
    reason: PaymentRejectionReason,
    details: string,
    now: Date,
  ): void {
    this.props.status = PaymentStatus.REJECTED;
    this.props.reservationExpiresAt = null;
    this.props.rejection = { at: now, byName, reason, details };
  }

  /** UC-09 A1 / UC-15 A2 — o associado cancela a sua submissão ou reserva. */
  cancelByPayer(memberId: string, now: Date): void {
    if (
      this.props.payer.memberId !== memberId ||
      this.props.origin !== PaymentOrigin.MEMBER
    ) {
      throw new InvalidPaymentTransitionError(
        'Só pode cancelar os pagamentos que submeteu.',
      );
    }
    this.assertPending();
    this.props.status = PaymentStatus.CANCELLED;
    this.props.reservationExpiresAt = null;
    this.props.cancelledAt = now;
  }

  /** UC-15 passo 6 — comprovativo da reserva (com os campos e regras do UC-09). */
  submitProof(memberId: string, input: SubmitProofInput, now: Date): void {
    if (
      this.props.payer.memberId !== memberId ||
      this.props.origin !== PaymentOrigin.MEMBER
    ) {
      throw new InvalidPaymentTransitionError(
        'Só pode submeter o comprovativo das suas reservas.',
      );
    }
    this.assertPending();
    if (!this.isAwaitingProof()) {
      throw new InvalidPaymentTransitionError(
        'O comprovativo desta compra já foi submetido.',
      );
    }
    if (this.isReservationExpired(now)) throw new ReservationExpiredError();

    const errors = new FieldErrorCollector();
    errors.check(
      input.method !== PaymentMethod.CASH,
      'method',
      'O pagamento em numerário só pode ser registado na sede.',
    );
    errors.check(
      input.proof !== null,
      'proof',
      'Anexe o comprovativo do pagamento.',
    );
    const reference = validateReference(errors, input.reference, true);
    const paidAt = validatePaidAt(
      errors,
      'paidAt',
      input.paidAt,
      now,
      input.maxAgeDays,
    );
    const notes = cleanText(input.notes ?? null);
    errors.check(
      (notes?.length ?? 0) <= MAX_NOTES,
      'notes',
      `As observações têm no máximo ${MAX_NOTES} caracteres.`,
    );
    errors.throwIfAny();

    this.props.method = input.method;
    this.props.reference = reference;
    this.props.paidAt = paidAt;
    this.props.notes = notes;
    this.props.proof = input.proof;
    this.props.possibleDuplicate = input.possibleDuplicate;
    // Depois do comprovativo a reserva não expira (UC-15 A1).
    this.props.reservationExpiresAt = null;
  }

  isReservationExpired(now: Date): boolean {
    const expiresAt = this.props.reservationExpiresAt;
    return this.isAwaitingProof() && expiresAt !== null && expiresAt <= now;
  }

  /** UC-15 A1 — o job passa a reserva a `Expirado` e liberta os lugares. */
  expire(now: Date): void {
    if (!this.isReservationExpired(now)) {
      throw new InvalidPaymentTransitionError(
        'Só expiram reservas sem comprovativo depois do prazo.',
      );
    }
    this.props.status = PaymentStatus.EXPIRED;
    this.props.expiredAt = now;
  }

  /** UC-11 — anular um pagamento confirmado (o recibo é anulado com ele). */
  void(
    actor: PaymentActor,
    reason: string,
    options: ConfirmOptions,
    now: Date,
  ): void {
    if (this.props.status !== PaymentStatus.CONFIRMED) {
      if (this.props.status === PaymentStatus.VOIDED) {
        throw this.alreadyProcessedError();
      }
      throw new InvalidPaymentTransitionError(
        this.props.status === PaymentStatus.PENDING
          ? 'Os pagamentos pendentes não se anulam: rejeite-o (UC-10).'
          : 'Só os pagamentos confirmados podem ser anulados.',
      );
    }
    if (this.props.donation) {
      throw new InvalidPaymentTransitionError(
        'O valor deste pagamento foi convertido em donativo: já não se anula.',
      );
    }
    this.assertNotOwn(actor);
    if (
      options.segregationOfDuties &&
      actor.id !== null &&
      actor.id === this.props.confirmation?.byId
    ) {
      throw new SegregationOfDutiesError(
        'A anulação tem de ser feita por um administrador diferente de quem confirmou.',
      );
    }
    const text = cleanText(reason);
    const errors = new FieldErrorCollector();
    errors.check(
      (text?.length ?? 0) >= MIN_VOID_REASON,
      'reason',
      `Explique o motivo da anulação (mínimo ${MIN_VOID_REASON} caracteres).`,
    );
    errors.check(
      (text?.length ?? 0) <= MAX_REASON,
      'reason',
      `O motivo tem no máximo ${MAX_REASON} caracteres.`,
    );
    errors.throwIfAny();

    this.props.status = PaymentStatus.VOIDED;
    this.props.voiding = { at: now, byName: actor.name, reason: text! };
    this.setReceiptStatus(ReceiptStatus.VOIDED);
    this.setTicketStatus(TicketStatus.VOIDED);
  }

  /** UC-16 passo 4 — actividade cancelada: a compra confirmada passa a "A reembolsar". */
  requestRefund(reason: string, now: Date): void {
    if (
      !this.isTicketPayment() ||
      this.props.status !== PaymentStatus.CONFIRMED ||
      this.props.donation
    ) {
      throw new InvalidPaymentTransitionError(
        'Só as compras de ingressos confirmadas passam à lista de reembolsos.',
      );
    }
    this.props.status = PaymentStatus.TO_REFUND;
    this.props.refundRequest = {
      at: now,
      reason: reason.slice(0, MAX_REASON),
    };
  }

  /**
   * UC-16 — Registar reembolso (sempre do valor total). A partir de "A
   * reembolsar" ou, com motivo, de uma compra confirmada (desistência).
   */
  refundTo(actor: PaymentActor, input: RefundInput, now: Date): void {
    this.assertRefundable(actor);
    const individual = this.props.status === PaymentStatus.CONFIRMED;
    const errors = new FieldErrorCollector();
    const reason = cleanText(input.reason ?? null);
    if (individual) {
      errors.check(
        (reason?.length ?? 0) >= MIN_REFUND_REASON,
        'reason',
        `Indique o motivo do reembolso (mínimo ${MIN_REFUND_REASON} caracteres).`,
      );
    }
    errors.check(
      (reason?.length ?? 0) <= MAX_REASON,
      'reason',
      `O motivo tem no máximo ${MAX_REASON} caracteres.`,
    );
    const reference = validateReference(
      errors,
      input.reference,
      input.method !== PaymentMethod.CASH,
    );
    const date = validatePaidAt(errors, 'date', input.date, now, null);
    if (date && this.props.confirmation) {
      errors.check(
        date >= luandaToday(this.props.confirmation.at),
        'date',
        'O reembolso não pode ser anterior à confirmação do pagamento.',
      );
    }
    errors.throwIfAny();

    this.props.status = PaymentStatus.REFUNDED;
    this.props.refund = {
      at: now,
      byName: actor.name,
      method: input.method,
      date: date!,
      reference,
      reason,
      proof: input.proof,
    };
    this.setReceiptStatus(ReceiptStatus.REFUNDED);
    this.setTicketStatus(TicketStatus.REFUNDED);
  }

  /**
   * UC-16 — Converter em donativo, com a concordância do comprador registada
   * na observação. O pagamento mantém-se confirmado; os ingressos são anulados.
   */
  convertToDonation(actor: PaymentActor, note: string, now: Date): void {
    this.assertRefundable(actor);
    const text = cleanText(note);
    const errors = new FieldErrorCollector();
    errors.check(
      (text?.length ?? 0) >= MIN_DONATION_NOTE,
      'note',
      'Registe a concordância do comprador (quem, quando e como aceitou).',
    );
    errors.check(
      (text?.length ?? 0) <= MAX_REASON,
      'note',
      `A observação tem no máximo ${MAX_REASON} caracteres.`,
    );
    errors.throwIfAny();

    this.props.status = PaymentStatus.CONFIRMED;
    this.props.donation = { at: now, byName: actor.name, note: text! };
    this.setTicketStatus(TicketStatus.VOIDED);
  }

  /** Recibo emitido na confirmação (preenchido pelo repositório). */
  attachReceipt(receipt: NonNullable<PaymentProps['receipt']>): void {
    this.props.receipt = receipt;
  }

  /** Ingressos emitidos na confirmação (preenchidos pelo repositório). */
  attachTickets(tickets: IssuedTicket[]): void {
    this.props.tickets = tickets.map((ticket) => ({ ...ticket }));
  }

  // ─── Regras internas ────────────────────────────────────────────────────

  private setReceiptStatus(status: ReceiptStatus): void {
    if (this.props.receipt) {
      this.props.receipt = { ...this.props.receipt, status };
    }
  }

  private setTicketStatus(status: TicketStatus): void {
    this.props.tickets = this.props.tickets.map((ticket) =>
      ticket.status === TicketStatus.ISSUED ? { ...ticket, status } : ticket,
    );
  }

  private assertRefundable(actor: PaymentActor): void {
    if (this.canBeRefunded()) {
      this.assertNotOwn(actor);
      return;
    }
    if (
      this.props.status === PaymentStatus.REFUNDED ||
      (this.props.status === PaymentStatus.CONFIRMED && this.props.donation)
    ) {
      throw this.alreadyProcessedError();
    }
    throw new InvalidPaymentTransitionError(
      this.isTicketPayment()
        ? 'Só se reembolsam compras confirmadas ou na lista de reembolsos.'
        : 'Só as compras de ingressos podem ser reembolsadas (UC-16).',
    );
  }

  private assertPending(): void {
    if (this.props.status !== PaymentStatus.PENDING) {
      throw this.alreadyProcessedError();
    }
  }

  /** UC-10 A4 — "Este pagamento já foi confirmado por <nome> em … às HH:MM." */
  alreadyProcessedError(): PaymentAlreadyProcessedError {
    const { status, confirmation, rejection, voiding, cancelledAt, donation } =
      this.props;
    switch (status) {
      case PaymentStatus.CONFIRMED:
        if (donation) {
          return new PaymentAlreadyProcessedError(
            status,
            donation.byName,
            donation.at,
          );
        }
        return new PaymentAlreadyProcessedError(
          status,
          confirmation?.byName ?? null,
          confirmation?.at ?? null,
        );
      case PaymentStatus.REJECTED:
        return new PaymentAlreadyProcessedError(
          status,
          rejection?.byName ?? null,
          rejection?.at ?? null,
        );
      case PaymentStatus.VOIDED:
        return new PaymentAlreadyProcessedError(
          status,
          voiding?.byName ?? null,
          voiding?.at ?? null,
        );
      case PaymentStatus.EXPIRED:
        return new PaymentAlreadyProcessedError(
          status,
          null,
          this.props.expiredAt,
        );
      case PaymentStatus.TO_REFUND:
        return new PaymentAlreadyProcessedError(
          status,
          null,
          this.props.refundRequest?.at ?? null,
        );
      case PaymentStatus.REFUNDED:
        return new PaymentAlreadyProcessedError(
          status,
          this.props.refund?.byName ?? null,
          this.props.refund?.at ?? null,
        );
      default:
        return new PaymentAlreadyProcessedError(status, null, cancelledAt);
    }
  }

  private assertNotOwn(actor: PaymentActor): void {
    if (this.isOwnPayment(actor)) throw new OwnPaymentActionError();
  }

  private violatesSegregation(
    actor: PaymentActor,
    options: ConfirmOptions,
  ): boolean {
    return (
      options.segregationOfDuties &&
      actor.id !== null &&
      actor.id === this.props.registeredBy.id
    );
  }
}

const AWAITING_PROOF_MESSAGE =
  'Reserva à espera do comprovativo do associado: só pode ser confirmada depois de o receber.';

function validateReference(
  errors: FieldErrorCollector,
  value: string | null | undefined,
  required: boolean,
): string | null {
  const reference = cleanText(value ?? null);
  if (required) {
    errors.check(
      reference !== null,
      'reference',
      'Indique a referência ou o nº do comprovativo.',
    );
  }
  errors.check(
    (reference?.length ?? 0) <= MAX_REFERENCE,
    'reference',
    `A referência tem no máximo ${MAX_REFERENCE} caracteres.`,
  );
  return reference;
}

/** Data do pagamento: data real, não futura e (associado) com no máximo N dias. */
function validatePaidAt(
  errors: FieldErrorCollector,
  field: string,
  value: string,
  now: Date,
  maxAgeDays: number | null,
): Date | null {
  const date = parseCalendarDate(value);
  const label = field === 'date' ? 'do reembolso' : 'do pagamento';
  if (!date) {
    errors.add(field, `Indique a data ${label}.`);
    return null;
  }
  const today = luandaToday(now);
  if (date.getTime() > today.getTime()) {
    errors.add(field, `A data ${label} não pode ser futura.`);
    return null;
  }
  if (
    maxAgeDays !== null &&
    today.getTime() - date.getTime() > maxAgeDays * DAY_MS
  ) {
    errors.add(
      field,
      `A data ${label} não pode ter mais de ${maxAgeDays} dias.`,
    );
    return null;
  }
  return date;
}
