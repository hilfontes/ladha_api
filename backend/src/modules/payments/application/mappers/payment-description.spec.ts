import { Money } from '@/shared/domain/value-objects/money.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { Payment, PaymentLine } from '../../domain/entities/payment.entity';
import {
  PaymentLineType,
  PaymentStatus,
  ReceiptStatus,
} from '../../domain/enums/payment.enums';
import { paymentFixture } from '../../testing/payment.fixture';
import { describeDuesPeriods, describePayment } from './payment-description';

function payment(
  lines: PaymentLine[],
  status = PaymentStatus.CONFIRMED,
): Payment {
  return paymentFixture({
    lines,
    status,
    receipt: {
      id: 'rc-1',
      number: 'RC 2026/000001',
      status: ReceiptStatus.VALID,
    },
  });
}

const due = (year: number, month: number): PaymentLine => ({
  type: PaymentLineType.MONTHLY_DUE,
  amount: Money.fromKwanza(2_000),
  period: YearMonth.of(year, month),
});

describe('describeDuesPeriods', () => {
  it('um mês', () => {
    expect(describeDuesPeriods([YearMonth.of(2026, 11)])).toBe(
      'Quota Nov/2026',
    );
  });
  it('vários meses no mesmo ano', () => {
    expect(
      describeDuesPeriods([YearMonth.of(2026, 1), YearMonth.of(2026, 3)]),
    ).toBe('Quotas Jan–Mar/2026');
  });
  it('meses em anos diferentes', () => {
    expect(
      describeDuesPeriods([YearMonth.of(2026, 11), YearMonth.of(2027, 1)]),
    ).toBe('Quotas Nov/2026–Jan/2027');
  });
});

describe('describePayment / Payment', () => {
  it('junta jóia e quotas ordenadas', () => {
    const p = payment([
      due(2026, 3),
      { type: PaymentLineType.JOINING_FEE, amount: Money.fromKwanza(5_000) },
      due(2026, 1),
      due(2026, 2),
    ]);
    expect(describePayment(p)).toBe('Jóia + Quotas Jan–Mar/2026');
    expect(p.total().toKwanza()).toBe(11_000);
  });

  it('agrupa os ingressos por actividade', () => {
    const ticket = (name: string, quantity: number): PaymentLine => ({
      type: PaymentLineType.TICKET,
      amount: Money.fromKwanza(1_000 * quantity),
      activityId: 'act-1',
      activityTitle: 'Caminhada',
      ticketTypeId: `tt-${name}`,
      ticketTypeName: name,
      unitPrice: Money.fromKwanza(1_000),
      quantity,
    });
    expect(
      describePayment(payment([ticket('Normal', 2), ticket('Criança', 3)])),
    ).toBe('Caminhada — 2× Normal, 3× Criança');
  });

  it('não expõe o nº de recibo de pagamentos pendentes (RN-02)', () => {
    expect(
      payment([due(2026, 1)], PaymentStatus.PENDING).receiptNumber,
    ).toBeNull();
    expect(payment([due(2026, 1)], PaymentStatus.CONFIRMED).receiptNumber).toBe(
      'RC 2026/000001',
    );
  });
});
