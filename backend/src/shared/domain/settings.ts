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

/** Secção da página inicial: nome no menu do topo, etiqueta e título. */
export interface SiteSection {
  /** Mostrar a secção na página e no menu. */
  visible: boolean;
  /** Nome do item no menu do topo. */
  menuLabel: string;
  /** Etiqueta pequena por cima do título. */
  eyebrow: string;
  title: string;
}

export interface SiteCard {
  title: string;
  text: string;
}

export const SITE_SECTIONS = [
  'about',
  'pillars',
  'actions',
  'contacts',
] as const;
export type SiteSectionKey = (typeof SITE_SECTIONS)[number];
export const SITE_MAX_CARDS = 6;

/** UC-19 — textos do site público (página inicial e página de entrada). */
export interface SiteContent {
  /** Frase de destaque ("Diagnosticar é cuidar!"). */
  tagline: string;
  hero: {
    /** Palavras entre *asteriscos* ficam realçadas na cor da LADHA. */
    title: string;
    text: string;
    primaryButton: string;
    secondaryButton: string;
  };
  about: SiteSection & {
    lead: string;
    /** Parágrafos separados por uma linha em branco. */
    body: string;
    quote: string;
    quoteCaption: string;
  };
  pillars: SiteSection & { items: SiteCard[] };
  actions: SiteSection & {
    items: SiteCard[];
    ctaTitle: string;
    ctaText: string;
    ctaButton: string;
  };
  contacts: SiteSection & { text: string };
}

export interface SettingsValues {
  billing: BillingConfig;
  organization: OrganizationProfile;
  system: SystemParameters;
  site: SiteContent;
}

/** Textos de origem do site (provisórios, a validar pela Direcção). */
export const DEFAULT_SITE_CONTENT: SiteContent = {
  tagline: 'Diagnosticar é cuidar!',
  hero: {
    title: 'Liga dos Amigos de Doentes *Hematológicos* de Angola',
    text: 'Apoiamos as pessoas com doenças do sangue e as suas famílias, e trabalhamos com os profissionais de saúde por um diagnóstico mais precoce em todo o país.',
    primaryButton: 'Conheça a LADHA',
    secondaryButton: 'Área reservada',
  },
  about: {
    visible: true,
    menuLabel: 'Quem somos',
    eyebrow: 'A associação',
    title: 'Quem somos',
    lead: 'A LADHA — Liga dos Amigos de Doentes Hematológicos de Angola — é uma associação sem fins lucrativos que reúne doentes, familiares, profissionais de saúde e amigos em torno de uma causa comum: melhorar a vida das pessoas com doenças do sangue em Angola.',
    body: 'Com sede no Hospital Pediátrico David Bernardino, em Luanda, acompanhamos crianças e adultos com hemofilia, outras coagulopatias, anemias e demais doenças hematológicas, e apoiamos as suas famílias ao longo do tratamento.\n\nPromovemos formação para profissionais de saúde, palestras para a comunidade e acções de sensibilização em todo o país, porque um diagnóstico precoce muda o curso da doença.',
    quote:
      'Um diagnóstico precoce muda o curso da doença. Por isso, diagnosticar é cuidar.',
    quoteCaption:
      'LADHA · Sede no Hospital Pediátrico David Bernardino, Luanda',
  },
  pillars: {
    visible: true,
    menuLabel: 'Missão',
    eyebrow: 'O que nos move',
    title: 'Missão, visão e valores',
    items: [
      {
        title: 'Missão',
        text: 'Apoiar os doentes hematológicos e as suas famílias, promovendo o diagnóstico precoce, o acesso ao tratamento e a defesa dos seus direitos.',
      },
      {
        title: 'Visão',
        text: 'Uma Angola onde todas as pessoas com doenças do sangue são diagnosticadas a tempo e vivem com dignidade e qualidade de vida.',
      },
      {
        title: 'Valores',
        text: 'Solidariedade, humanização do cuidado, rigor científico, transparência e trabalho em rede com hospitais, profissionais e comunidade.',
      },
    ],
  },
  actions: {
    visible: true,
    menuLabel: 'O que fazemos',
    eyebrow: 'Actividades',
    title: 'O que fazemos',
    items: [
      {
        title: 'Formação',
        text: 'Seminários e cursos para médicos, enfermeiros e técnicos de laboratório sobre diagnóstico e manejo das doenças do sangue.',
      },
      {
        title: 'Sensibilização',
        text: 'Palestras abertas e campanhas para ajudar a reconhecer os sinais de alerta e procurar ajuda a tempo.',
      },
      {
        title: 'Apoio às famílias',
        text: 'Acompanhamento, orientação e encaminhamento de doentes e familiares durante o tratamento.',
      },
    ],
    ctaTitle: 'Junte-se à LADHA',
    ctaText:
      'Torne-se associado e ajude-nos a chegar a mais doentes e famílias.',
    ctaButton: 'Fale connosco',
  },
  contacts: {
    visible: true,
    menuLabel: 'Contactos',
    eyebrow: 'Fale connosco',
    title: 'Contactos',
    text: 'Para se tornar associado, pedir apoio ou saber mais sobre as nossas actividades, visite-nos ou contacte-nos.',
  },
};

/**
 * Junta o que está gravado com os valores de origem, secção a secção: campos
 * acrescentados em versões futuras ficam com o texto de origem.
 */
export function mergeSiteContent(stored: unknown): SiteContent {
  const base = structuredClone(DEFAULT_SITE_CONTENT);
  if (!stored || typeof stored !== 'object') return base;
  const raw = stored as Record<string, unknown>;
  const out = base as unknown as Record<string, unknown>;
  for (const key of Object.keys(base) as Array<keyof SiteContent>) {
    const value = raw[key];
    if (value === undefined || value === null) continue;
    const current = out[key];
    out[key] =
      typeof current === 'object' && typeof value === 'object'
        ? { ...(current as object), ...value }
        : value;
  }
  return base;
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
