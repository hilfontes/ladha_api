import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import {
  DEFAULT_SITE_CONTENT,
  defaultSettings,
  mergeSiteContent,
} from '@/shared/domain/settings';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import {
  isValidAngolanIban,
  validateBankAccount,
  validateBillingConfig,
  validateFeeTable,
  validateSiteContent,
} from './settings-rules';

const errorsOf = (fn: () => unknown): Record<string, string[]> => {
  try {
    fn();
  } catch (error) {
    if (error instanceof DomainValidationError) return error.fieldErrors;
    throw error;
  }
  throw new Error('expected a validation error');
};

/** IBAN AO06 + 19 dígitos + 2 dígitos que tornam o mod 97 = 1. */
function validIban(base19: string): string {
  for (let c = 0; c < 100; c += 1) {
    const iban = `AO06${base19}${String(c).padStart(2, '0')}`;
    if (isValidAngolanIban(iban)) return iban;
  }
  throw new Error('none');
}

const billing = () =>
  defaultSettings({
    dueDay: 10,
    segregationOfDuties: false,
    ticketReservationHours: 48,
    autoConfirmFreeTickets: false,
  }).billing;

describe('IBAN angolano (UC-06 critério 2)', () => {
  it('aceita AO06 + 21 dígitos com o dígito de controlo certo, com ou sem espaços', () => {
    const iban = validIban('0040000012345678901');
    expect(isValidAngolanIban(iban)).toBe(true);
    expect(isValidAngolanIban(iban.replace(/(.{4})/g, '$1 '))).toBe(true);
  });

  it('recusa o formato errado e um dígito trocado', () => {
    const iban = validIban('0040000012345678901');
    const wrongDigit =
      iban.slice(0, 10) + ((Number(iban[10]) + 1) % 10) + iban.slice(11);
    expect(isValidAngolanIban(wrongDigit)).toBe(false);
    expect(isValidAngolanIban('PT50000201231234567890154')).toBe(false);
    expect(isValidAngolanIban('AO0600400000123')).toBe(false);
    expect(
      errorsOf(() =>
        validateBankAccount({
          bank: 'BAI',
          holder: 'LADHA',
          iban: wrongDigit,
          accountNumber: null,
          active: true,
        }),
      ),
    ).toHaveProperty('iban');
  });
});

describe('Tabela de valores (UC-06)', () => {
  const input = {
    validFrom: '2026-12',
    joiningFee: 5000,
    monthlyDue: { WORKER: 2500, STUDENT: 1000, OTHER: 2500 },
  };

  it('vigência no mês corrente ou futuro (regra 2) e valores > 0', () => {
    expect(validateFeeTable(input, YearMonth.of(2026, 11)).toString()).toBe(
      '2026-12',
    );
    expect(
      errorsOf(() =>
        validateFeeTable(
          { ...input, validFrom: '2026-10' },
          YearMonth.of(2026, 11),
        ),
      ),
    ).toHaveProperty('validFrom');
    expect(
      errorsOf(() =>
        validateFeeTable(
          { ...input, monthlyDue: { ...input.monthlyDue, STUDENT: 0 } },
          YearMonth.of(2026, 11),
        ),
      ),
    ).toHaveProperty(['monthlyDue.STUDENT']);
  });
});

describe('Parâmetros de cobrança (UC-06)', () => {
  it('normaliza (meses fixos por periodicidade) e valida os limites', () => {
    const config = billing();
    const result = validateBillingConfig({
      ...config,
      periodicities: config.periodicities.map((p) => ({
        ...p,
        months: 99,
        discountPercent: 5,
      })),
      multicaixaExpressNumber: '923 000 111',
    });
    expect(result.periodicities.map((p) => p.months)).toEqual([1, 3, 6, 12]);
    expect(result.multicaixaExpressNumber).toBe('+244923000111');

    const errors = errorsOf(() =>
      validateBillingConfig({
        ...config,
        dueDay: 31,
        activeMethods: ['CASH'],
        paymentInstructions: 'x',
      }),
    );
    expect(Object.keys(errors).sort()).toEqual([
      'activeMethods',
      'dueDay',
      'paymentInstructions',
    ]);
  });
});

describe('validateSiteContent (UC-19 — site público)', () => {
  const site = () => structuredClone(DEFAULT_SITE_CONTENT);

  it('aceita os textos de origem sem os alterar', () => {
    expect(validateSiteContent(site())).toEqual(DEFAULT_SITE_CONTENT);
  });

  it('permite mudar o nome do menu e os títulos, e esconder secções', () => {
    const input = site();
    input.pillars.menuLabel = '  Missão   e Visão ';
    input.pillars.items[0] = { title: 'A nossa missão', text: 'Cuidar.' };
    input.contacts.visible = false;
    const result = validateSiteContent(input);
    expect(result.pillars.menuLabel).toBe('Missão e Visão');
    expect(result.pillars.items[0].title).toBe('A nossa missão');
    expect(result.contacts.visible).toBe(false);
  });

  it('mantém os parágrafos e descarta campos desconhecidos', () => {
    const input = site() as unknown as Record<string, Record<string, unknown>>;
    input.about.body = 'Primeiro\r\n  parágrafo.\r\n\r\n\r\nSegundo.';
    input.about.extra = '<script>';
    const result = validateSiteContent(input);
    expect(result.about.body).toBe('Primeiro parágrafo.\n\nSegundo.');
    expect(result.about).not.toHaveProperty('extra');
  });

  it('devolve os erros por caminho (nome do menu, blocos)', () => {
    const input = site();
    input.about.menuLabel = ' ';
    input.pillars.items[1].text = '';
    input.actions.items = [];
    expect(
      Object.keys(errorsOf(() => validateSiteContent(input))).sort(),
    ).toEqual(['about.menuLabel', 'actions.items', 'pillars.items.1.text']);
  });

  it('limita o número de blocos a 6', () => {
    const input = site();
    input.pillars.items = Array.from({ length: 7 }, () => ({
      title: 'T',
      text: 'X',
    }));
    expect(errorsOf(() => validateSiteContent(input))).toHaveProperty([
      'pillars.items',
    ]);
  });
});

describe('validateSiteContent — Estatutos e menu', () => {
  const site = () => structuredClone(DEFAULT_SITE_CONTENT);

  it('aceita um caminho do site ou https:// e recusa outros esquemas', () => {
    const ok = site();
    ok.statutes.documentUrl = 'https://exemplo.ao/estatutos.pdf';
    expect(validateSiteContent(ok).statutes.documentUrl).toBe(
      'https://exemplo.ao/estatutos.pdf',
    );
    for (const bad of [
      'javascript:alert(1)',
      '//outro.site/x.pdf',
      'http://x.ao',
    ]) {
      const input = site();
      input.statutes.documentUrl = bad;
      expect(errorsOf(() => validateSiteContent(input))).toHaveProperty([
        'statutes.documentUrl',
      ]);
    }
  });

  it('guarda a opção "mostrar no menu" de cada secção', () => {
    const input = site();
    input.figures.inMenu = true;
    input.statutes.inMenu = false;
    const result = validateSiteContent(input);
    expect(result.figures.inMenu).toBe(true);
    expect(result.statutes.inMenu).toBe(false);
  });
});

describe('mergeSiteContent', () => {
  it('completa com os textos de origem os campos que não foram gravados', () => {
    const merged = mergeSiteContent({
      tagline: 'Outra',
      pillars: { menuLabel: 'Valores' },
    });
    expect(merged.tagline).toBe('Outra');
    expect(merged.pillars.menuLabel).toBe('Valores');
    expect(merged.pillars.items).toEqual(DEFAULT_SITE_CONTENT.pillars.items);
    expect(merged.hero).toEqual(DEFAULT_SITE_CONTENT.hero);
  });
});
