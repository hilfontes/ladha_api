import { DEFAULT_SITE_CONTENT, type SiteContent } from './site-content';

export {
  DEFAULT_SITE_CONTENT,
  mergeSiteContent,
  SITE_MAX_CARDS,
  SITE_SECTION_RULES,
  SITE_SECTIONS,
} from './site-content';
export type {
  SiteCard,
  SiteContent,
  SiteListRule,
  SiteSection,
  SiteSectionKey,
  SiteTextRule,
} from './site-content';

/**
 * Configurações editáveis no ecrã (UC-06 e UC-19). Guardadas em JSON
 * (`system_settings`), validadas pelo módulo `settings` antes de gravar.
 */

export type SettingsKey = 'billing' | 'organization' | 'system' | 'site';

export type PeriodicityCode = 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUAL' | 'ANNUAL';
export type MethodCode =
  'BANK_TRANSFER' | 'BANK_DEPOSIT' | 'MULTICAIXA_EXPRESS' | 'POS' | 'CASH';

/** UC-06 — parâmetros da cobrança (os valores estão nas tabelas `fee_tables`). */
export interface BillingConfig {
  /** Dia de vencimento da quota do mês (1–28). */
  dueDay: number;
  /** Meses futuros que se podem pagar além do mês corrente. */
  maxAdvanceMonths: number;
  periodicities: Array<{
    periodicity: PeriodicityCode;
    months: number;
    active: boolean;
    discountPercent: number;
  }>;
  /** Personalizado (só o Administrador): 1 a N meses, sem desconto. */
  customMaxMonths: number;
  activeMethods: MethodCode[];
  multicaixaExpressNumber: string | null;
  paymentInstructions: string;
  /** Cobrar a jóia de novo quando um associado inactivo é readmitido. */
  chargeJoiningFeeOnReadmission: boolean;
}

/** UC-19 — dados da organização (recibos, ingressos, fichas, relatórios, emails). */
export interface OrganizationProfile {
  name: string;
  shortName: string;
  nif: string | null;
  address: string;
  phones: string;
  fax: string | null;
  email: string | null;
  /** Texto do rodapé dos documentos. */
  documentFooter: string;
  /** Logótipo carregado (storage privado); null = o logótipo de origem. */
  logo: { path: string; contentType: string } | null;
}

/** UC-19 — parâmetros do sistema. */
export interface SystemParameters {
  twoFactorAdmins: boolean;
  twoFactorMembers: boolean;
  /** RN-12. */
  segregationOfDuties: boolean;
  inviteValidityHours: number;
  ticketReservationHours: number;
  autoConfirmFreeTickets: boolean;
  duesRemindersEnabled: boolean;
  duesReminderDaysBefore: number;
  sessionTimeoutMinutes: number;
  maxProofMb: number;
}

export interface SettingsValues {
  billing: BillingConfig;
  organization: OrganizationProfile;
  system: SystemParameters;
  site: SiteContent;
}

export const DEFAULT_PAYMENT_INSTRUCTIONS =
  'Faça a transferência ou o depósito para uma das contas da LADHA e indique no descritivo a referência sugerida. Depois, submeta aqui o comprovativo: a LADHA confirma o pagamento e o recibo fica disponível.';

/** Valores por omissão do UC-06 / UC-19 (a primeira vez, antes de serem gravados). */
export function defaultSettings(env: {
  dueDay: number;
  segregationOfDuties: boolean;
  ticketReservationHours: number;
  autoConfirmFreeTickets: boolean;
}): SettingsValues {
  return {
    billing: {
      dueDay: env.dueDay,
      maxAdvanceMonths: 12,
      periodicities: [
        { periodicity: 'MONTHLY', months: 1, active: true, discountPercent: 0 },
        {
          periodicity: 'QUARTERLY',
          months: 3,
          active: true,
          discountPercent: 0,
        },
        {
          periodicity: 'SEMIANNUAL',
          months: 6,
          active: true,
          discountPercent: 0,
        },
        { periodicity: 'ANNUAL', months: 12, active: true, discountPercent: 0 },
      ],
      customMaxMonths: 24,
      activeMethods: [
        'BANK_TRANSFER',
        'BANK_DEPOSIT',
        'MULTICAIXA_EXPRESS',
        'POS',
        'CASH',
      ],
      multicaixaExpressNumber: null,
      paymentInstructions: DEFAULT_PAYMENT_INSTRUCTIONS,
      chargeJoiningFeeOnReadmission: false,
    },
    organization: {
      name: 'Liga dos Amigos de Doentes Hematológicos de Angola',
      shortName: 'LADHA',
      nif: null,
      address:
        'Sede: Hospital Pediátrico David Bernardino, Província de Luanda, à Rua Amílcar Cabral, Distrito Urbano da Maianga, C.P. 3335',
      phones: '222 39 15 45/14 42',
      fax: '222 39 18 36',
      email: null,
      documentFooter:
        'LADHA — Liga dos Amigos de Doentes Hematológicos de Angola',
      logo: null,
    },
    system: {
      twoFactorAdmins: true,
      twoFactorMembers: false,
      segregationOfDuties: env.segregationOfDuties,
      inviteValidityHours: 72,
      ticketReservationHours: env.ticketReservationHours,
      autoConfirmFreeTickets: env.autoConfirmFreeTickets,
      duesRemindersEnabled: true,
      duesReminderDaysBefore: 3,
      sessionTimeoutMinutes: 30,
      maxProofMb: 5,
    },
    site: structuredClone(DEFAULT_SITE_CONTENT),
  };
}

/** Parâmetros que contam como "configurações de segurança" na auditoria (UC-A05). */
export const SECURITY_PARAMETERS: ReadonlyArray<keyof SystemParameters> = [
  'twoFactorAdmins',
  'twoFactorMembers',
  'segregationOfDuties',
  'sessionTimeoutMinutes',
];
