import {
  ageOn,
  formatCalendarDate,
  luandaToday,
  parseCalendarDate,
} from '@/shared/domain/calendar';
import {
  DomainValidationError,
  FieldErrorCollector,
  InvalidDomainValueError,
} from '@/shared/domain/errors/domain.error';
import { cleanText } from '@/shared/domain/text';
import { Email } from '@/shared/domain/value-objects/email.vo';
import { PhoneNumber } from '@/shared/domain/value-objects/phone-number.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import {
  ClinicalSeverity,
  GuardianRelationship,
  InactivationCause,
  MemberCondition,
  MemberOccupation,
  MemberStatus,
} from '../enums/member-status.enum';
import {
  AdmissionDateLockedError,
  InvalidStatusTransitionError,
  MemberCannotBeDeletedError,
} from '../errors/member.errors';
import { DuesPolicy } from '../value-objects/dues-policy.vo';

/** Jóia e quotas só contam como dívida depois deste prazo após a admissão (UC-07). */
const ADMISSION_GRACE_DAYS = 30;
/** UC-03 A4 — só se elimina um associado criado por erro nas últimas 24 h. */
const DELETION_WINDOW_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ADULT_AGE = 18;
const MAX_AGE = 120;
const MAX_ADVANCE_MONTHS = 12;
/** Nº ainda por atribuir (só existe entre a validação e a gravação). */
const UNASSIGNED_NUMBER = 0;
const NAME_PATTERN = /^[^\d]+$/;
const COUNTRY_CODE = /^[A-Z]{2}$/;

const ALLOWED_TRANSITIONS: Record<MemberStatus, MemberStatus[]> = {
  [MemberStatus.ACTIVE]: [MemberStatus.SUSPENDED, MemberStatus.INACTIVE],
  [MemberStatus.SUSPENDED]: [MemberStatus.ACTIVE, MemberStatus.INACTIVE],
  [MemberStatus.INACTIVE]: [MemberStatus.ACTIVE],
};

// ─── Tipos ──────────────────────────────────────────────────────────────────

export interface Guardian {
  name: string;
  relationship: GuardianRelationship;
  phone: PhoneNumber;
  email: Email | null;
}

/** Campos editáveis da ficha (secções A–E e observações). */
export interface MemberProfile {
  fullName: string;
  /** Data de calendário (meia-noite UTC). */
  birthDate: Date;
  nationality: string;
  idDocumentNumber: string | null;
  address: string;
  provinceId: number;
  municipalityId: number;
  phone: PhoneNumber;
  phoneAlt: PhoneNumber | null;
  email: Email | null;
  occupation: MemberOccupation;
  occupationOther: string | null;
  familyHemophilia: boolean;
  familyHemophiliaDetails: string | null;
  familySickleCell: boolean;
  familySickleCellDetails: string | null;
  conditions: MemberCondition[];
  /** Só com uma doença marcada; null = não indicada. */
  clinicalSeverity: ClinicalSeverity | null;
  healthDataConsentAt: Date | null;
  guardian: Guardian | null;
  notes: string | null;
}

/** Dados da ficha tal como chegam da fronteira (texto por validar). */
export interface MemberProfileInput {
  fullName: string;
  birthDate: string;
  nationality: string;
  idDocumentNumber?: string | null;
  address: string;
  provinceId: number;
  municipalityId: number;
  phone: string;
  phoneAlt?: string | null;
  email?: string | null;
  occupation: MemberOccupation;
  occupationOther?: string | null;
  familyHemophilia: boolean;
  familyHemophiliaDetails?: string | null;
  familySickleCell: boolean;
  familySickleCellDetails?: string | null;
  conditions: MemberCondition[];
  clinicalSeverity?: ClinicalSeverity | null;
  healthDataConsent: boolean;
  guardian?: {
    name: string;
    relationship: GuardianRelationship;
    phone: string;
    email?: string | null;
  } | null;
  notes?: string | null;
}

export interface RegisterMemberInput {
  id: string;
  /** Nº da ficha em papel (migração). Sem ele, é atribuído depois da validação. */
  memberNumber?: number;
  profile: MemberProfileInput;
  /** AAAA-MM-DD */
  admissionDate: string;
  /** Migração de ficha em papel (UC-01 A1). */
  legacy?: { joiningFeePaid: boolean; duesPaidThrough: string | null };
}

export interface MemberStatusChange {
  id: string;
  from: MemberStatus;
  to: MemberStatus;
  /** Data de calendário. */
  effectiveDate: Date;
  reason: string;
  inactivationCause: InactivationCause | null;
  changedBy: string;
  createdAt: Date;
}

export interface ChangeStatusCommand {
  changeId: string;
  to: MemberStatus;
  /** AAAA-MM-DD */
  effectiveDate: string;
  reason: string;
  inactivationCause?: InactivationCause | null;
  changedBy: string;
}

/** Período sem quotas (suspensão/inactividade). `to` nulo = ainda em curso. */
export interface BillingPause {
  from: YearMonth;
  to: YearMonth | null;
}

export interface MemberProps {
  id: string;
  memberNumber: number;
  profile: MemberProfile;
  status: MemberStatus;
  /** Data de calendário. */
  admissionDate: Date;
  photoPath: string | null;
  signedFormPath: string | null;
  legacyJoiningFeePaid: boolean;
  legacyDuesPaidThrough: YearMonth | null;
  /** Derivado dos pagamentos pendentes e confirmados (só leitura). */
  coverage: PaymentCoverage;
  statusHistory: MemberStatusChange[];
  createdAt: Date;
}

/**
 * O que os pagamentos `Pendente`/`Confirmado` cobrem (RN-03): a jóia e os
 * meses de quota. Os meses ficam livres outra vez quando o pagamento é
 * rejeitado, cancelado ou anulado.
 */
export interface PaymentCoverage {
  joiningFee: 'PAID' | 'PENDING' | null;
  paidMonths: YearMonth[];
  pendingMonths: YearMonth[];
}

export const NO_PAYMENT_COVERAGE: PaymentCoverage = {
  joiningFee: null,
  paidMonths: [],
  pendingMonths: [],
};

export type JoiningFeeState = 'PAID' | 'PENDING' | 'DUE';

/** Estado de um mês de quota (UC-07, spec §7.2). */
export type DueMonthState = 'PAID' | 'PENDING' | 'PAUSED' | 'OPEN';

export interface DuesSituation {
  overdueMonths: number;
  /** Meses incluídos em pagamentos por confirmar (não contam como dívida). */
  pendingMonths: number;
  joiningFee: JoiningFeeState;
  joiningFeePaid: boolean;
  joiningFeeOverdue: boolean;
  isUpToDate: boolean;
  paidThrough: YearMonth | null;
}

export type FieldValue = string | number | boolean | string[] | null;

export interface FieldChange {
  field: string;
  before: FieldValue;
  after: FieldValue;
}

// ─── Entidade ───────────────────────────────────────────────────────────────

export class Member {
  private constructor(private props: MemberProps) {}

  /** UC-01 — nova ficha de associado. Valida todas as regras da ficha. */
  static register(input: RegisterMemberInput, now: Date): Member {
    const errors = new FieldErrorCollector();
    const today = luandaToday(now);
    const profile = parseProfile(input.profile, today, now, null, errors);

    const admissionDate = parseCalendarDate(input.admissionDate);
    if (!admissionDate) {
      errors.add('admissionDate', 'Data de admissão inválida.');
    } else {
      validateAdmissionDate(
        admissionDate,
        profile?.birthDate ?? null,
        today,
        errors,
      );
    }

    let legacyDuesPaidThrough: YearMonth | null = null;
    if (input.legacy?.duesPaidThrough) {
      legacyDuesPaidThrough = parseLegacyDues(
        input.legacy.duesPaidThrough,
        admissionDate,
        today,
        errors,
      );
    }
    if (input.memberNumber !== undefined) {
      errors.check(
        Number.isInteger(input.memberNumber) && input.memberNumber > 0,
        'memberNumber',
        'O nº de associado tem de ser um número positivo.',
      );
    }

    errors.throwIfAny();
    return new Member({
      id: input.id,
      memberNumber: input.memberNumber ?? UNASSIGNED_NUMBER,
      profile: profile!,
      status: MemberStatus.ACTIVE,
      admissionDate: admissionDate!,
      photoPath: null,
      signedFormPath: null,
      legacyJoiningFeePaid: input.legacy?.joiningFeePaid ?? false,
      legacyDuesPaidThrough,
      coverage: NO_PAYMENT_COVERAGE,
      statusHistory: [],
      createdAt: now,
    });
  }

  /** Reconstrói a partir da persistência (dados já validados). */
  static restore(props: MemberProps): Member {
    return new Member({ ...props, statusHistory: [...props.statusHistory] });
  }

  // ─── Leitura ────────────────────────────────────────────────────────────

  get id(): string {
    return this.props.id;
  }
  get memberNumber(): number {
    return this.props.memberNumber;
  }
  get profile(): Readonly<MemberProfile> {
    return this.props.profile;
  }
  get fullName(): string {
    return this.props.profile.fullName;
  }
  get status(): MemberStatus {
    return this.props.status;
  }
  get admissionDate(): Date {
    return this.props.admissionDate;
  }
  get photoPath(): string | null {
    return this.props.photoPath;
  }
  get signedFormPath(): string | null {
    return this.props.signedFormPath;
  }
  get legacyJoiningFeePaid(): boolean {
    return this.props.legacyJoiningFeePaid;
  }
  get legacyDuesPaidThrough(): YearMonth | null {
    return this.props.legacyDuesPaidThrough;
  }
  get statusHistory(): readonly MemberStatusChange[] {
    return this.props.statusHistory;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }

  isActive(): boolean {
    return this.props.status === MemberStatus.ACTIVE;
  }

  /** Estados para os quais o associado pode passar a partir do actual (UC-03). */
  allowedStatusTransitions(): MemberStatus[] {
    return [...ALLOWED_TRANSITIONS[this.props.status]];
  }

  age(now: Date): number {
    return ageOn(this.props.profile.birthDate, luandaToday(now));
  }

  isMinor(now: Date): boolean {
    return this.age(now) < ADULT_AGE;
  }

  /** "Amigo da LADHA" quando não há nenhuma ligação à causa marcada. */
  isFriend(): boolean {
    const p = this.props.profile;
    return (
      !p.familyHemophilia && !p.familySickleCell && p.conditions.length === 0
    );
  }

  hasMemberNumber(): boolean {
    return this.props.memberNumber !== UNASSIGNED_NUMBER;
  }

  /** Atribui o nº sequencial depois de a ficha estar validada (sem buracos). */
  assignMemberNumber(memberNumber: number): void {
    if (this.hasMemberNumber()) {
      throw new InvalidDomainValueError('O nº de associado já foi atribuído.');
    }
    if (!Number.isInteger(memberNumber) || memberNumber <= 0) {
      throw new InvalidDomainValueError('Nº de associado inválido.');
    }
    this.props = { ...this.props, memberNumber };
  }

  /** Ficha completa em valores simples — para a auditoria do registo. */
  snapshot(): Record<string, FieldValue> {
    return {
      memberNumber: this.props.memberNumber,
      ...profileSnapshot(this.props.profile),
      admissionDate: formatCalendarDate(this.props.admissionDate),
      legacyJoiningFeePaid: this.props.legacyJoiningFeePaid,
      legacyDuesPaidThrough:
        this.props.legacyDuesPaidThrough?.toString() ?? null,
    };
  }

  // ─── UC-03: edição ──────────────────────────────────────────────────────

  /**
   * Substitui a ficha (mesmas regras do UC-01) e devolve as alterações campo a
   * campo, para a auditoria (valores antes/depois).
   */
  updateProfile(input: MemberProfileInput, now: Date): FieldChange[] {
    const errors = new FieldErrorCollector();
    const today = luandaToday(now);
    const profile = parseProfile(
      input,
      today,
      now,
      this.props.profile.healthDataConsentAt,
      errors,
    );
    if (profile) {
      errors.check(
        profile.birthDate <= this.props.admissionDate,
        'birthDate',
        'A data de nascimento tem de ser anterior à data de admissão.',
      );
    }
    errors.throwIfAny();

    const changes = diffSnapshots(
      profileSnapshot(this.props.profile),
      profileSnapshot(profile!),
    );
    this.props = { ...this.props, profile: profile! };
    return changes;
  }

  /**
   * Só sem pagamentos confirmados (as quotas já confirmadas dependem dela).
   * TODO(UC-A01): restringir ao perfil Super Admin.
   */
  changeAdmissionDate(
    value: string,
    now: Date,
    hasConfirmedPayments: boolean,
  ): FieldChange | null {
    const date = parseCalendarDate(value);
    if (!date) {
      throw new DomainValidationError({
        admissionDate: ['Data de admissão inválida.'],
      });
    }
    if (date.getTime() === this.props.admissionDate.getTime()) return null;
    if (hasConfirmedPayments) throw new AdmissionDateLockedError();
    const errors = new FieldErrorCollector();
    validateAdmissionDate(
      date,
      this.props.profile.birthDate,
      luandaToday(now),
      errors,
    );
    errors.throwIfAny();

    const change: FieldChange = {
      field: 'admissionDate',
      before: formatCalendarDate(this.props.admissionDate),
      after: formatCalendarDate(date),
    };
    this.props = { ...this.props, admissionDate: date };
    return change;
  }

  setPhotoPath(path: string | null): void {
    this.props = { ...this.props, photoPath: path };
  }

  setSignedFormPath(path: string | null): void {
    this.props = { ...this.props, signedFormPath: path };
  }

  // ─── UC-03: estado ──────────────────────────────────────────────────────

  changeStatus(command: ChangeStatusCommand, now: Date): MemberStatusChange {
    const from = this.props.status;
    if (
      command.to === from ||
      !ALLOWED_TRANSITIONS[from].includes(command.to)
    ) {
      throw new InvalidStatusTransitionError(from, command.to);
    }

    const errors = new FieldErrorCollector();
    const today = luandaToday(now);
    const reason = cleanText(command.reason) ?? '';
    errors.check(
      reason.length >= 10,
      'reason',
      'Indique o motivo (mínimo 10 caracteres).',
    );
    errors.check(reason.length <= 500, 'reason', 'Máximo 500 caracteres.');

    const effectiveDate = parseCalendarDate(command.effectiveDate);
    if (!effectiveDate) {
      errors.add('effectiveDate', 'Data de efeito inválida.');
    } else {
      errors.check(
        effectiveDate <= today,
        'effectiveDate',
        'A data de efeito não pode ser futura.',
      );
      errors.check(
        effectiveDate >= this.props.admissionDate,
        'effectiveDate',
        'A data de efeito não pode ser anterior à admissão.',
      );
      const last = this.props.statusHistory.at(-1);
      errors.check(
        !last || effectiveDate >= last.effectiveDate,
        'effectiveDate',
        'A data de efeito não pode ser anterior à última mudança de estado.',
      );
    }

    const isInactivation = command.to === MemberStatus.INACTIVE;
    errors.check(
      !isInactivation || Boolean(command.inactivationCause),
      'inactivationCause',
      'Indique a causa da inactivação.',
    );
    errors.throwIfAny();

    const change: MemberStatusChange = {
      id: command.changeId,
      from,
      to: command.to,
      effectiveDate: effectiveDate!,
      reason,
      inactivationCause: isInactivation ? command.inactivationCause! : null,
      changedBy: command.changedBy,
      createdAt: now,
    };
    this.props = {
      ...this.props,
      status: command.to,
      statusHistory: [...this.props.statusHistory, change],
    };
    return change;
  }

  // ─── UC-03 A4: eliminação ───────────────────────────────────────────────

  /** TODO(UC-A01): restringir ao perfil Super Admin. */
  assertCanBeDeleted(now: Date, hasPayments: boolean): void {
    if (now.getTime() - this.props.createdAt.getTime() > DELETION_WINDOW_MS) {
      throw new MemberCannotBeDeletedError(
        'Só é possível eliminar associados criados há menos de 24 horas. Use a inactivação.',
      );
    }
    if (hasPayments) {
      throw new MemberCannotBeDeletedError(
        'O associado tem pagamentos registados: não pode ser eliminado. Use a inactivação.',
      );
    }
  }

  canBeDeleted(now: Date, hasPayments: boolean): boolean {
    try {
      this.assertCanBeDeleted(now, hasPayments);
      return true;
    } catch {
      return false;
    }
  }

  // ─── Quotas (UC-07) ─────────────────────────────────────────────────────

  /**
   * Períodos sem quotas (UC-03): a partir do mês seguinte à suspensão ou
   * inactivação, até ao mês anterior à reactivação.
   */
  billingPauses(): BillingPause[] {
    const pauses: BillingPause[] = [];
    let openFrom: YearMonth | null = null;
    for (const change of this.props.statusHistory) {
      const month = YearMonth.fromDate(change.effectiveDate);
      if (
        change.from === MemberStatus.ACTIVE &&
        change.to !== MemberStatus.ACTIVE
      ) {
        openFrom = month.addMonths(1);
      } else if (change.to === MemberStatus.ACTIVE && openFrom) {
        const to = month.addMonths(-1);
        if (!to.isBefore(openFrom)) pauses.push({ from: openFrom, to });
        openFrom = null;
      }
    }
    if (openFrom) pauses.push({ from: openFrom, to: null });
    return pauses;
  }

  get coverage(): PaymentCoverage {
    return this.props.coverage;
  }

  /** Cópia com outra cobertura de pagamentos (simulações e dados de demonstração). */
  withPaymentCoverage(coverage: PaymentCoverage): Member {
    return Member.restore({ ...this.props, coverage });
  }

  joiningFeeState(): JoiningFeeState {
    if (this.props.legacyJoiningFeePaid) return 'PAID';
    return this.props.coverage.joiningFee ?? 'DUE';
  }

  joiningFeePaid(): boolean {
    return this.joiningFeeState() === 'PAID';
  }

  get admissionMonth(): YearMonth {
    return YearMonth.fromDate(this.props.admissionDate);
  }

  /**
   * Estado de um mês de quota: pago (migração ou pagamento confirmado),
   * pendente de confirmação, sem quota (antes da admissão ou em suspensão/
   * inactividade) ou em aberto.
   */
  dueMonthState(month: YearMonth): DueMonthState {
    const { legacyDuesPaidThrough: legacy, coverage } = this.props;
    if (month.isBefore(this.admissionMonth)) return 'PAUSED';
    if (legacy && !month.isAfter(legacy)) return 'PAID';
    if (coverage.paidMonths.some((m) => m.equals(month))) return 'PAID';
    if (coverage.pendingMonths.some((m) => m.equals(month))) return 'PENDING';
    if (isPaused(month, this.billingPauses())) return 'PAUSED';
    return 'OPEN';
  }

  /**
   * RN-04: os `count` meses em aberto mais antigos, por ordem, sem passar de
   * `lastAllowed` (antecipação máxima, UC-06). Ignora os meses pagos,
   * pendentes (UC-08 A2) e sem quota. Pode devolver menos de `count`.
   */
  nextOpenMonths(count: number, lastAllowed: YearMonth): YearMonth[] {
    const months: YearMonth[] = [];
    for (
      let m = this.admissionMonth;
      months.length < count && !m.isAfter(lastAllowed);
      m = m.addMonths(1)
    ) {
      if (this.dueMonthState(m) === 'OPEN') months.push(m);
    }
    return months;
  }

  /**
   * "Quotas pagas até": último mês pago antes do primeiro mês por pagar
   * (pendente ou em aberto). Os meses sem quota não interrompem a contagem.
   */
  duesPaidThrough(): YearMonth | null {
    const { legacyDuesPaidThrough: legacy, coverage } = this.props;
    const candidates = [...coverage.paidMonths, ...(legacy ? [legacy] : [])];
    if (candidates.length === 0) return null;
    const lastPaid = candidates.reduce((a, b) => YearMonth.max(a, b));

    let paidThrough: YearMonth | null = null;
    for (
      let m = this.admissionMonth;
      !m.isAfter(lastPaid);
      m = m.addMonths(1)
    ) {
      const state = this.dueMonthState(m);
      if (state === 'PAID') paidThrough = m;
      else if (state !== 'PAUSED') break;
    }
    return paidThrough;
  }

  /**
   * Situação de quotas à data indicada (UC-07): meses vencidos e em aberto
   * desde a admissão, excluindo os pendentes de confirmação e os períodos de
   * suspensão/inactividade.
   */
  /** Meses vencidos e em aberto (R-03: valor em dívida), respeitando o período de graça. */
  overdueMonthList(now: Date, policy: DuesPolicy): YearMonth[] {
    const daysSinceAdmission =
      (now.getTime() - this.props.admissionDate.getTime()) / DAY_MS;
    if (daysSinceAdmission <= ADMISSION_GRACE_DAYS) return [];
    return this.openMonthsThrough(policy.lastDueMonth(now));
  }

  private openMonthsThrough(lastDue: YearMonth): YearMonth[] {
    const months: YearMonth[] = [];
    for (let m = this.admissionMonth; !m.isAfter(lastDue); m = m.addMonths(1)) {
      if (this.dueMonthState(m) === 'OPEN') months.push(m);
    }
    return months;
  }

  duesSituation(now: Date, policy: DuesPolicy): DuesSituation {
    const lastDue = policy.lastDueMonth(now);

    const daysSinceAdmission =
      (now.getTime() - this.props.admissionDate.getTime()) / DAY_MS;
    // Período de graça (UC-07): nos primeiros 30 dias após a admissão nada
    // conta como atraso — senão quem é admitido depois do dia de vencimento
    // ficaria "em atraso" no próprio dia da admissão.
    const inGracePeriod = daysSinceAdmission <= ADMISSION_GRACE_DAYS;

    const overdueMonths = inGracePeriod
      ? 0
      : this.openMonthsThrough(lastDue).length;
    const pendingMonths = this.props.coverage.pendingMonths.length;

    const joiningFee = this.joiningFeeState();
    const joiningFeeOverdue = joiningFee === 'DUE' && !inGracePeriod;

    return {
      overdueMonths,
      pendingMonths,
      joiningFee,
      joiningFeePaid: joiningFee === 'PAID',
      joiningFeeOverdue,
      isUpToDate: overdueMonths === 0 && !joiningFeeOverdue,
      paidThrough: this.duesPaidThrough(),
    };
  }
}

// ─── Regras da ficha (UC-01) ────────────────────────────────────────────────

function isPaused(month: YearMonth, pauses: BillingPause[]): boolean {
  return pauses.some(
    (p) => !month.isBefore(p.from) && (p.to === null || !month.isAfter(p.to)),
  );
}

function validateAdmissionDate(
  date: Date,
  birthDate: Date | null,
  today: Date,
  errors: FieldErrorCollector,
): void {
  errors.check(
    date <= today,
    'admissionDate',
    'A data de admissão não pode ser futura.',
  );
  if (birthDate) {
    errors.check(
      date >= birthDate,
      'admissionDate',
      'A data de admissão não pode ser anterior ao nascimento.',
    );
  }
}

function parseLegacyDues(
  value: string,
  admissionDate: Date | null,
  today: Date,
  errors: FieldErrorCollector,
): YearMonth | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  const month = match
    ? errors.capture('legacy.duesPaidThrough', () =>
        YearMonth.of(Number(match[1]), Number(match[2])),
      )
    : undefined;
  if (!month) {
    if (!match)
      errors.add('legacy.duesPaidThrough', 'Indique o mês no formato AAAA-MM.');
    return null;
  }
  if (admissionDate) {
    errors.check(
      !month.isBefore(YearMonth.fromDate(admissionDate)),
      'legacy.duesPaidThrough',
      'Não pode ser anterior ao mês de admissão.',
    );
  }
  errors.check(
    !month.isAfter(YearMonth.fromDate(today).addMonths(MAX_ADVANCE_MONTHS)),
    'legacy.duesPaidThrough',
    `No máximo ${MAX_ADVANCE_MONTHS} meses após o mês corrente.`,
  );
  return month;
}

function parseProfile(
  input: MemberProfileInput,
  today: Date,
  now: Date,
  previousConsentAt: Date | null,
  errors: FieldErrorCollector,
): MemberProfile | null {
  // A — Identificação
  const fullName = cleanText(input.fullName) ?? '';
  errors.check(
    fullName.length >= 3 && fullName.length <= 150,
    'fullName',
    'O nome deve ter entre 3 e 150 caracteres.',
  );
  errors.check(
    fullName === '' || NAME_PATTERN.test(fullName),
    'fullName',
    'O nome não pode conter números.',
  );

  const birthDate = parseCalendarDate(input.birthDate);
  if (!birthDate) {
    errors.add('birthDate', 'Data de nascimento inválida.');
  } else {
    errors.check(
      birthDate < today,
      'birthDate',
      'A data de nascimento tem de ser anterior a hoje.',
    );
    errors.check(
      ageOn(birthDate, today) <= MAX_AGE,
      'birthDate',
      `Idade superior a ${MAX_AGE} anos.`,
    );
  }

  const nationality = input.nationality?.trim().toUpperCase() ?? '';
  errors.check(
    COUNTRY_CODE.test(nationality),
    'nationality',
    'Nacionalidade inválida.',
  );

  const idDocumentNumber =
    cleanText(input.idDocumentNumber)?.toUpperCase() ?? null;
  errors.check(
    !idDocumentNumber || idDocumentNumber.length <= 30,
    'idDocumentNumber',
    'Máximo 30 caracteres.',
  );

  // B — Residência e contactos
  const address = cleanText(input.address) ?? '';
  errors.check(address.length > 0, 'address', 'Indique a morada.');
  errors.check(address.length <= 250, 'address', 'Máximo 250 caracteres.');
  errors.check(
    Number.isInteger(input.provinceId) && input.provinceId > 0,
    'provinceId',
    'Escolha a província.',
  );
  errors.check(
    Number.isInteger(input.municipalityId) && input.municipalityId > 0,
    'municipalityId',
    'Escolha o município.',
  );

  const phone = errors.capture('phone', () =>
    PhoneNumber.create(input.phone ?? ''),
  );
  const phoneAltText = cleanText(input.phoneAlt);
  const phoneAlt = phoneAltText
    ? (errors.capture('phoneAlt', () => PhoneNumber.create(phoneAltText)) ??
      null)
    : null;
  if (phone && phoneAlt) {
    errors.check(
      !phone.equals(phoneAlt),
      'phoneAlt',
      'O telefone alternativo tem de ser diferente do principal.',
    );
  }
  const emailText = cleanText(input.email);
  const email = emailText
    ? (errors.capture('email', () => Email.create(emailText)) ?? null)
    : null;

  // C — Situação profissional
  const occupationOther =
    input.occupation === MemberOccupation.OTHER
      ? cleanText(input.occupationOther)
      : null;
  if (input.occupation === MemberOccupation.OTHER) {
    errors.check(
      Boolean(occupationOther),
      'occupationOther',
      'Especifique a situação profissional.',
    );
    errors.check(
      (occupationOther?.length ?? 0) <= 100,
      'occupationOther',
      'Máximo 100 caracteres.',
    );
  }

  // D — Ligação à causa
  const familyHemophiliaDetails = input.familyHemophilia
    ? cleanText(input.familyHemophiliaDetails)
    : null;
  errors.check(
    !input.familyHemophilia || Boolean(familyHemophiliaDetails),
    'familyHemophiliaDetails',
    'Indique o nome do familiar e o grau de parentesco.',
  );
  const familySickleCellDetails = input.familySickleCell
    ? cleanText(input.familySickleCellDetails)
    : null;
  errors.check(
    !input.familySickleCell || Boolean(familySickleCellDetails),
    'familySickleCellDetails',
    'Indique o nome do familiar e o grau de parentesco.',
  );
  for (const [field, value] of [
    ['familyHemophiliaDetails', familyHemophiliaDetails],
    ['familySickleCellDetails', familySickleCellDetails],
  ] as const) {
    errors.check((value?.length ?? 0) <= 150, field, 'Máximo 150 caracteres.');
  }

  const conditions = [...new Set(input.conditions ?? [])];
  errors.check(
    !(
      conditions.includes(MemberCondition.HEMOPHILIA_A) &&
      conditions.includes(MemberCondition.HEMOPHILIA_B)
    ),
    'conditions',
    'Hemofilia A e Hemofilia B são mutuamente exclusivas.',
  );
  // Q-15 / RN-09: consentimento obrigatório para registar dados de saúde.
  errors.check(
    conditions.length === 0 || input.healthDataConsent,
    'healthDataConsent',
    'É obrigatório o consentimento para o tratamento de dados de saúde.',
  );
  const healthDataConsentAt =
    conditions.length > 0 && input.healthDataConsent
      ? (previousConsentAt ?? now)
      : null;
  // A classificação clínica só existe para doentes hemofílicos (A ou B).
  errors.check(
    !input.clinicalSeverity ||
      Object.values(ClinicalSeverity).includes(input.clinicalSeverity),
    'clinicalSeverity',
    'Classificação clínica inválida.',
  );
  const clinicalSeverity = hasHemophilia(conditions)
    ? (input.clinicalSeverity ?? null)
    : null;

  // E — Encarregado de educação (obrigatório para menores)
  // Só com uma data de nascimento válida (passada) é que a menoridade conta.
  const isMinor =
    birthDate && birthDate < today
      ? ageOn(birthDate, today) < ADULT_AGE
      : false;
  let guardian: Guardian | null = null;
  if (isMinor) {
    const g = input.guardian;
    const name = cleanText(g?.name) ?? '';
    errors.check(
      name.length >= 3 && name.length <= 150,
      'guardian.name',
      'Indique o nome do encarregado de educação.',
    );
    errors.check(
      Boolean(g?.relationship),
      'guardian.relationship',
      'Indique o parentesco.',
    );
    const guardianPhone = errors.capture('guardian.phone', () =>
      PhoneNumber.create(g?.phone ?? ''),
    );
    const guardianEmailText = cleanText(g?.email);
    const guardianEmail = guardianEmailText
      ? (errors.capture('guardian.email', () =>
          Email.create(guardianEmailText),
        ) ?? null)
      : null;
    if (g?.relationship && guardianPhone) {
      guardian = {
        name,
        relationship: g.relationship,
        phone: guardianPhone,
        email: guardianEmail,
      };
    }
  }

  const notes = cleanText(input.notes);
  errors.check(
    (notes?.length ?? 0) <= 1000,
    'notes',
    'Máximo 1000 caracteres.',
  );

  if (errors.hasErrors || !birthDate || !phone) return null;
  return {
    fullName,
    birthDate,
    nationality,
    idDocumentNumber,
    address,
    provinceId: input.provinceId,
    municipalityId: input.municipalityId,
    phone,
    phoneAlt,
    email,
    occupation: input.occupation,
    occupationOther,
    familyHemophilia: input.familyHemophilia,
    familyHemophiliaDetails,
    familySickleCell: input.familySickleCell,
    familySickleCellDetails,
    conditions,
    clinicalSeverity,
    healthDataConsentAt,
    guardian,
    notes,
  };
}

/** Hemofilia A ou B: os únicos doentes com classificação clínica. */
export function hasHemophilia(conditions: readonly MemberCondition[]): boolean {
  return (
    conditions.includes(MemberCondition.HEMOPHILIA_A) ||
    conditions.includes(MemberCondition.HEMOPHILIA_B)
  );
}

// ─── Diferenças para a auditoria ────────────────────────────────────────────

function profileSnapshot(p: MemberProfile): Record<string, FieldValue> {
  return {
    fullName: p.fullName,
    birthDate: formatCalendarDate(p.birthDate),
    nationality: p.nationality,
    idDocumentNumber: p.idDocumentNumber,
    address: p.address,
    provinceId: p.provinceId,
    municipalityId: p.municipalityId,
    phone: p.phone.value,
    phoneAlt: p.phoneAlt?.value ?? null,
    email: p.email?.value ?? null,
    occupation: p.occupation,
    occupationOther: p.occupationOther,
    familyHemophilia: p.familyHemophilia,
    familyHemophiliaDetails: p.familyHemophiliaDetails,
    familySickleCell: p.familySickleCell,
    familySickleCellDetails: p.familySickleCellDetails,
    conditions: [...p.conditions].sort(),
    clinicalSeverity: p.clinicalSeverity,
    healthDataConsent: p.healthDataConsentAt !== null,
    'guardian.name': p.guardian?.name ?? null,
    'guardian.relationship': p.guardian?.relationship ?? null,
    'guardian.phone': p.guardian?.phone.value ?? null,
    'guardian.email': p.guardian?.email?.value ?? null,
    notes: p.notes,
  };
}

function diffSnapshots(
  before: Record<string, FieldValue>,
  after: Record<string, FieldValue>,
): FieldChange[] {
  return Object.keys(after)
    .filter(
      (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
    )
    .map((field) => ({ field, before: before[field], after: after[field] }));
}
