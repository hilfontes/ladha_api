import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { defaultSettings } from '@/shared/domain/settings';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import {
  isValidAngolanIban,
  validateBankAccount,
  validateBillingConfig,
  validateFeeTable,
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
