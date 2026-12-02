import { PaymentMethod, PaymentPeriodicity } from '../enums/payment.enums';

export type FixedPeriodicity = Exclude<
  PaymentPeriodicity,
  PaymentPeriodicity.CUSTOM
>;

export interface PeriodicityOption {
  periodicity: FixedPeriodicity;
  months: number;
  active: boolean;
  /** 0–100; aplica-se ao total das quotas do pagamento (UC-06 regra 3). */
  discountPercent: number;
}

export interface BankAccountInfo {
  id: string;
  bank: string;
  holder: string;
  iban: string;
  accountNumber: string | null;
  active: boolean;
}

/** Parâmetros de cobrança (UC-06) usados nos pagamentos. */
export interface BillingSettings {
  /** Meses futuros que se podem pagar além do mês corrente (por omissão 12). */
  maxAdvanceMonths: number;
  periodicities: PeriodicityOption[];
  /** Personalizado (só o Administrador): 1 a N meses, sem desconto. */
  customMaxMonths: number;
  activeMethods: PaymentMethod[];
  multicaixaExpressNumber: string | null;
  paymentInstructions: string;
  /** RN-12: quem confirma tem de ser diferente de quem registou. */
  segregationOfDuties: boolean;
  /** UC-09: a data do pagamento não pode ter mais de N dias. */
  memberSubmissionMaxAgeDays: number;
  /** UC-19: tamanho máximo do comprovativo (bytes). */
  maxProofBytes: number;
}

/** Métodos que o associado pode usar no portal (Numerário só na sede). */
export function memberMethods(settings: BillingSettings): PaymentMethod[] {
  return settings.activeMethods.filter((m) => m !== PaymentMethod.CASH);
}

/** Métodos que exigem a conta de destino da LADHA (UC-08). */
export const BANK_METHODS: readonly PaymentMethod[] = [
  PaymentMethod.BANK_TRANSFER,
  PaymentMethod.BANK_DEPOSIT,
];

export const BILLING_SETTINGS = Symbol('BillingSettings');
