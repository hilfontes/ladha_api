import { FieldErrorCollector } from '@/shared/domain/errors/domain.error';
import { cleanText } from '@/shared/domain/text';
import { Email } from '@/shared/domain/value-objects/email.vo';
import { PhoneNumber } from '@/shared/domain/value-objects/phone-number.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import {
  BillingConfig,
  MethodCode,
  OrganizationProfile,
  PeriodicityCode,
  SITE_MAX_CARDS,
  SiteCard,
  SiteContent,
  SiteSection,
  SystemParameters,
} from '@/shared/domain/settings';

const PERIODICITY_MONTHS: Record<PeriodicityCode, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  SEMIANNUAL: 6,
  ANNUAL: 12,
};
export const ALL_METHODS: MethodCode[] = [
  'BANK_TRANSFER',
  'BANK_DEPOSIT',
  'MULTICAIXA_EXPRESS',
  'POS',
  'CASH',
];
const MAX_AMOUNT = 10_000_000;

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

// ─── IBAN (UC-06 critério 2) ────────────────────────────────────────────────

/** "AO06 0000 0000 …" → "AO060000…" */
export function normalizeIban(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

/**
 * IBAN angolano: `AO06` + 21 dígitos (NIB) e dígito de controlo ISO 13616
 * (mod 97 = 1). Os IBAN angolanos começam sempre por AO06.
 */
export function isValidAngolanIban(value: string): boolean {
  const iban = normalizeIban(value);
  if (!/^AO06\d{21}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (c) =>
    String(c.charCodeAt(0) - 55),
  );
  let remainder = 0;
  for (const digit of numeric) {
    remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

// ─── Tabelas de valores (UC-06) ─────────────────────────────────────────────

export interface FeeTableInput {
  /** "AAAA-MM" */
  validFrom: string;
  joiningFee: number;
  monthlyDue: { WORKER: number; STUDENT: number; OTHER: number };
}

/** Regra 2: não se cria vigência num mês passado; valores > 0. */
export function validateFeeTable(
  input: FeeTableInput,
  currentMonth: YearMonth,
): YearMonth {
  const errors = new FieldErrorCollector();
  let month: YearMonth | null = null;
  const match = /^(\d{4})-(\d{2})$/.exec(input.validFrom);
  if (match) month = YearMonth.of(Number(match[1]), Number(match[2]));
  errors.check(
    month !== null,
    'validFrom',
    'Indique o mês de início de vigência.',
  );
  if (month) {
    errors.check(
      !month.isBefore(currentMonth),
      'validFrom',
      'A vigência começa no mês corrente ou num mês futuro.',
    );
  }
  const amount = (field: string, value: number, label: string) =>
    errors.check(
      typeof value === 'number' && value > 0 && value <= MAX_AMOUNT,
      field,
      `${label} tem de ser maior do que 0 Kz.`,
    );
  amount('joiningFee', input.joiningFee, 'A jóia');
  amount('monthlyDue.WORKER', input.monthlyDue.WORKER, 'A quota');
  amount('monthlyDue.STUDENT', input.monthlyDue.STUDENT, 'A quota');
  amount('monthlyDue.OTHER', input.monthlyDue.OTHER, 'A quota');
  errors.throwIfAny();
  return month!;
}

// ─── Parâmetros de cobrança (UC-06) ─────────────────────────────────────────

export function validateBillingConfig(input: BillingConfig): BillingConfig {
  const errors = new FieldErrorCollector();
  errors.check(
    isInt(input.dueDay, 1, 28),
    'dueDay',
    'O dia de vencimento é de 1 a 28.',
  );
  errors.check(
    isInt(input.maxAdvanceMonths, 0, 60),
    'maxAdvanceMonths',
    'A antecipação máxima é de 0 a 60 meses.',
  );
  errors.check(
    isInt(input.customMaxMonths, 1, 24),
    'customMaxMonths',
    'O personalizado é de 1 a 24 meses.',
  );
  const codes = input.periodicities.map((p) => p.periodicity);
  errors.check(
    codes.length === 4 &&
      (Object.keys(PERIODICITY_MONTHS) as PeriodicityCode[]).every((c) =>
        codes.includes(c),
      ),
    'periodicities',
    'Indique as quatro periodicidades.',
  );
  errors.check(
    input.periodicities.some((p) => p.active),
    'periodicities',
    'Deixe pelo menos uma periodicidade activa.',
  );
  input.periodicities.forEach((p, i) =>
    errors.check(
      typeof p.discountPercent === 'number' &&
        p.discountPercent >= 0 &&
        p.discountPercent <= 50 &&
        Math.round(p.discountPercent * 100) === p.discountPercent * 100,
      `periodicities.${i}.discountPercent`,
      'O desconto é de 0 a 50 % (até 2 casas decimais).',
    ),
  );
  const methods = [...new Set(input.activeMethods)];
  errors.check(
    methods.every((m) => ALL_METHODS.includes(m)),
    'activeMethods',
    'Método desconhecido.',
  );
  errors.check(
    methods.some((m) => m !== 'CASH'),
    'activeMethods',
    'Deixe pelo menos um método que o associado possa usar no portal (numerário é só na sede).',
  );
  let multicaixa: string | null = null;
  if (input.multicaixaExpressNumber?.trim()) {
    multicaixa =
      errors.capture('multicaixaExpressNumber', () =>
        PhoneNumber.create(input.multicaixaExpressNumber!),
      )?.value ?? null;
  }
  const instructions = cleanText(input.paymentInstructions);
  errors.check(
    (instructions?.length ?? 0) >= 10 && (instructions?.length ?? 0) <= 2000,
    'paymentInstructions',
    'Escreva as instruções de pagamento (10 a 2000 caracteres).',
  );
  errors.throwIfAny();
  return {
    dueDay: input.dueDay,
    maxAdvanceMonths: input.maxAdvanceMonths,
    customMaxMonths: input.customMaxMonths,
    periodicities: (Object.keys(PERIODICITY_MONTHS) as PeriodicityCode[]).map(
      (code) => {
        const p = input.periodicities.find((x) => x.periodicity === code)!;
        return {
          periodicity: code,
          months: PERIODICITY_MONTHS[code],
          active: p.active,
          discountPercent: p.discountPercent,
        };
      },
    ),
    activeMethods: ALL_METHODS.filter((m) => methods.includes(m)),
    multicaixaExpressNumber: multicaixa,
    paymentInstructions: input.paymentInstructions.trim(),
    chargeJoiningFeeOnReadmission: input.chargeJoiningFeeOnReadmission,
  };
}

// ─── Contas bancárias (UC-06) ──────────────────────────────────────────────

export interface BankAccountInput {
  bank: string;
  holder: string;
  iban: string;
  accountNumber: string | null;
  active: boolean;
}

export function validateBankAccount(input: BankAccountInput): BankAccountInput {
  const errors = new FieldErrorCollector();
  const bank = cleanText(input.bank) ?? '';
  const holder = cleanText(input.holder) ?? '';
  const iban = normalizeIban(input.iban ?? '');
  const accountNumber =
    cleanText(input.accountNumber)?.replace(/\s+/g, '') ?? null;
  errors.check(
    bank.length >= 2 && bank.length <= 80,
    'bank',
    'Indique o banco.',
  );
  errors.check(
    holder.length >= 3 && holder.length <= 150,
    'holder',
    'Indique o titular da conta.',
  );
  errors.check(
    isValidAngolanIban(iban),
    'iban',
    'IBAN inválido: AO06 seguido de 21 dígitos, com o dígito de controlo certo.',
  );
  errors.check(
    accountNumber === null || /^\d{4,30}$/.test(accountNumber),
    'accountNumber',
    'O nº de conta tem só dígitos.',
  );
  errors.throwIfAny();
  return { bank, holder, iban, accountNumber, active: input.active };
}

// ─── Organização (UC-19) ────────────────────────────────────────────────────

export function validateOrganization(
  input: Omit<OrganizationProfile, 'logo'>,
): Omit<OrganizationProfile, 'logo'> {
  const errors = new FieldErrorCollector();
  const text = (v: string | null | undefined) => cleanText(v ?? null);
  const name = text(input.name) ?? '';
  const shortName = text(input.shortName) ?? '';
  const address = text(input.address) ?? '';
  const phones = text(input.phones) ?? '';
  const footer = text(input.documentFooter) ?? '';
  const nif = text(input.nif);
  const fax = text(input.fax);
  errors.check(
    name.length >= 3 && name.length <= 150,
    'name',
    'Indique o nome (3 a 150 caracteres).',
  );
  errors.check(
    shortName.length >= 2 && shortName.length <= 20,
    'shortName',
    'Indique a sigla (2 a 20 caracteres).',
  );
  errors.check(
    address.length >= 5 && address.length <= 300,
    'address',
    'Indique a morada da sede.',
  );
  errors.check(
    phones.length <= 100,
    'phones',
    'Os telefones têm no máximo 100 caracteres.',
  );
  errors.check(
    (fax?.length ?? 0) <= 50,
    'fax',
    'O fax tem no máximo 50 caracteres.',
  );
  errors.check(
    nif === null || /^[0-9A-Z]{6,20}$/i.test(nif),
    'nif',
    'NIF inválido.',
  );
  errors.check(
    footer.length <= 300,
    'documentFooter',
    'O rodapé tem no máximo 300 caracteres.',
  );
  const email = input.email?.trim()
    ? (errors.capture('email', () => Email.create(input.email!))?.value ?? null)
    : null;
  errors.throwIfAny();
  return {
    name,
    shortName,
    nif,
    address,
    phones,
    fax,
    email,
    documentFooter: footer,
  };
}

// ─── Parâmetros do sistema (UC-19) ──────────────────────────────────────────

export function validateSystemParameters(
  input: SystemParameters,
): SystemParameters {
  const errors = new FieldErrorCollector();
  errors.check(
    isInt(input.inviteValidityHours, 1, 720),
    'inviteValidityHours',
    'De 1 a 720 horas.',
  );
  errors.check(
    isInt(input.ticketReservationHours, 1, 720),
    'ticketReservationHours',
    'De 1 a 720 horas.',
  );
  errors.check(
    isInt(input.duesReminderDaysBefore, 0, 30),
    'duesReminderDaysBefore',
    'De 0 a 30 dias.',
  );
  errors.check(
    isInt(input.sessionTimeoutMinutes, 5, 480),
    'sessionTimeoutMinutes',
    'De 5 a 480 minutos.',
  );
  errors.check(isInt(input.maxProofMb, 1, 20), 'maxProofMb', 'De 1 a 20 MB.');
  errors.throwIfAny();
  return { ...input };
}

// ─── Termos (UC-19) ─────────────────────────────────────────────────────────

export function validateTerms(
  title: string,
  content: string,
): { title: string; content: string } {
  const errors = new FieldErrorCollector();
  const t = cleanText(title) ?? '';
  const c = (content ?? '').trim();
  errors.check(
    t.length >= 3 && t.length <= 150,
    'title',
    'Indique o título (3 a 150 caracteres).',
  );
  errors.check(
    c.length >= 50 && c.length <= 50_000,
    'content',
    'O texto tem de 50 a 50 000 caracteres.',
  );
  errors.throwIfAny();
  return { title: t, content: c };
}

/** Diferenças campo a campo (auditoria com antes/depois, UC-06 regra 5). */
export function diffObjects(
  before: object,
  after: object,
): Array<{ field: string; before: unknown; after: unknown }> {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  return Object.keys({ ...b, ...a })
    .filter((key) => JSON.stringify(b[key]) !== JSON.stringify(a[key]))
    .map((field) => ({
      field,
      before: b[field] ?? null,
      after: a[field] ?? null,
    }));
}

// ─── UC-19 — Textos do site público ─────────────────────────────────────────

/** Texto de uma linha: espaços normalizados. */
const line = (value: unknown): string =>
  typeof value === 'string' ? (cleanText(value) ?? '') : '';

/** Texto longo: mantém as quebras de linha (parágrafos), sem espaços a mais. */
const paragraphs = (value: unknown): string =>
  typeof value === 'string'
    ? value
        .replace(/\r\n?/g, '\n')
        .split(/\n\s*\n/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n\n')
    : '';

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/**
 * Valida e normaliza os textos do site. Só os campos conhecidos passam; os
 * erros vêm por caminho (ex.: `pillars.items.0.title`) para o formulário.
 */
export function validateSiteContent(input: unknown): SiteContent {
  const errors = new FieldErrorCollector();
  const raw = record(input);

  const text = (
    path: string,
    value: unknown,
    max: number,
    label: string,
    opts: { min?: number; multiline?: boolean } = {},
  ): string => {
    const v = opts.multiline ? paragraphs(value) : line(value);
    const min = opts.min ?? 1;
    errors.check(
      v.length >= min && v.length <= max,
      path,
      min > 0
        ? `Indique ${label} (até ${max} caracteres).`
        : `${label[0].toUpperCase()}${label.slice(1)} tem no máximo ${max} caracteres.`,
    );
    return v;
  };

  const section = (
    key: string,
  ): SiteSection & { raw: Record<string, unknown> } => {
    const s = record(raw[key]);
    return {
      raw: s,
      visible: s.visible !== false,
      menuLabel: text(`${key}.menuLabel`, s.menuLabel, 30, 'o nome no menu'),
      eyebrow: text(`${key}.eyebrow`, s.eyebrow, 60, 'a etiqueta', { min: 0 }),
      title: text(`${key}.title`, s.title, 120, 'o título'),
    };
  };

  const cards = (key: string, items: unknown): SiteCard[] => {
    const list = Array.isArray(items) ? items : [];
    errors.check(
      list.length >= 1 && list.length <= SITE_MAX_CARDS,
      `${key}.items`,
      `Indique entre 1 e ${SITE_MAX_CARDS} blocos.`,
    );
    return list.slice(0, SITE_MAX_CARDS).map((item, i) => {
      const c = record(item);
      return {
        title: text(`${key}.items.${i}.title`, c.title, 60, 'o título'),
        text: text(`${key}.items.${i}.text`, c.text, 600, 'o texto', {
          multiline: true,
        }),
      };
    });
  };

  const strip = <T extends { raw: unknown }>({ raw: _raw, ...rest }: T) => rest;

  const hero = record(raw.hero);
  const about = section('about');
  const pillars = section('pillars');
  const actions = section('actions');
  const contacts = section('contacts');

  const result: SiteContent = {
    tagline: text('tagline', raw.tagline, 80, 'a frase de destaque'),
    hero: {
      title: text('hero.title', hero.title, 150, 'o título principal'),
      text: text('hero.text', hero.text, 400, 'o texto de apresentação', {
        multiline: true,
      }),
      primaryButton: text(
        'hero.primaryButton',
        hero.primaryButton,
        40,
        'o texto do botão',
      ),
      secondaryButton: text(
        'hero.secondaryButton',
        hero.secondaryButton,
        40,
        'o texto do botão',
      ),
    },
    about: {
      ...strip(about),
      lead: text('about.lead', about.raw.lead, 600, 'o texto de abertura', {
        multiline: true,
      }),
      body: text('about.body', about.raw.body, 3000, 'o texto', {
        min: 0,
        multiline: true,
      }),
      quote: text('about.quote', about.raw.quote, 300, 'a citação', { min: 0 }),
      quoteCaption: text(
        'about.quoteCaption',
        about.raw.quoteCaption,
        150,
        'a legenda da citação',
        {
          min: 0,
        },
      ),
    },
    pillars: { ...strip(pillars), items: cards('pillars', pillars.raw.items) },
    actions: {
      ...strip(actions),
      items: cards('actions', actions.raw.items),
      ctaTitle: text(
        'actions.ctaTitle',
        actions.raw.ctaTitle,
        80,
        'o título do convite',
        {
          min: 0,
        },
      ),
      ctaText: text(
        'actions.ctaText',
        actions.raw.ctaText,
        300,
        'o texto do convite',
        {
          min: 0,
          multiline: true,
        },
      ),
      ctaButton: text(
        'actions.ctaButton',
        actions.raw.ctaButton,
        40,
        'o texto do botão',
        {
          min: 0,
        },
      ),
    },
    contacts: {
      ...strip(contacts),
      text: text('contacts.text', contacts.raw.text, 400, 'o texto', {
        min: 0,
        multiline: true,
      }),
    },
  };

  // Sem botão: o convite "Junte-se" aparece sem botão; com botão é preciso título.
  errors.check(
    result.actions.ctaTitle !== '' || result.actions.ctaButton === '',
    'actions.ctaTitle',
    'Indique o título do convite (ou apague também o texto do botão).',
  );
  errors.throwIfAny();
  return result;
}
