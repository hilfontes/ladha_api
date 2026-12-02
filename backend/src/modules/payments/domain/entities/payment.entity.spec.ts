import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import {
  PaymentLineType,
  PaymentMethod,
  PaymentOrigin,
  PaymentRejectionReason,
  PaymentStatus,
  ReceiptStatus,
  TicketStatus,
} from '../enums/payment.enums';
import {
  InvalidPaymentTransitionError,
  OwnPaymentActionError,
  PaymentAlreadyProcessedError,
  SegregationOfDutiesError,
} from '../errors/payment.errors';
import { paymentFixture } from '../../testing/payment.fixture';
import { Payment, PaymentActor, RegisterPaymentInput } from './payment.entity';
import { Receipt } from './receipt.entity';

const NOW = new Date('2026-11-20T10:00:00Z');
const ADMIN: PaymentActor = { id: 'adm-2', name: 'Admin Dois', memberId: null };
const NO_SEGREGATION = { segregationOfDuties: false };

const dueLine = (month: number) => ({
  type: PaymentLineType.MONTHLY_DUE as const,
  amount: Money.fromKwanza(2_000),
  period: YearMonth.of(2026, month),
});

function input(
  overrides: Partial<RegisterPaymentInput> = {},
): RegisterPaymentInput {
  return {
    id: 'pay-new',
    payer: {
      memberId: 'mbr-1',
      memberNumber: 101,
      name: 'Ana',
      phone: null,
      email: null,
    },
    lines: [dueLine(1), dueLine(2), dueLine(3)],
    discount: Money.zero(),
    periodicity: null,
    method: PaymentMethod.BANK_TRANSFER,
    reference: 'TRF-123',
    destinationAccountId: 'acc-1',
    paidAt: '2026-11-18',
    notes: null,
    proof: null,
    origin: PaymentOrigin.ADMIN,
    registeredBy: { id: 'adm-1', name: 'Admin Um' },
    possibleDuplicate: false,
    resubmissionOfId: null,
    maxAgeDays: null,
    ...overrides,
  };
}

function fieldErrors(fn: () => unknown): Record<string, string[]> {
  try {
    fn();
  } catch (error) {
    if (error instanceof DomainValidationError) return error.fieldErrors;
    throw error;
  }
  throw new Error('expected DomainValidationError');
}

describe('Payment.register (UC-08/UC-09)', () => {
  it('começa sempre Pendente e sem recibo (RN-01, RN-02)', () => {
    const payment = Payment.register(input(), NOW);
    expect(payment.status).toBe(PaymentStatus.PENDING);
    expect(payment.receipt).toBeNull();
    expect(payment.total().toKwanza()).toBe(6_000);
  });

  it('total = Σ linhas − desconto', () => {
    const payment = Payment.register(
      input({ discount: Money.fromKwanza(300) }),
      NOW,
    );
    expect(payment.subtotal().toKwanza()).toBe(6_000);
    expect(payment.total().toKwanza()).toBe(5_700);
  });

  it('referência obrigatória excepto em numerário; conta de destino nas transferências', () => {
    expect(
      fieldErrors(() =>
        Payment.register(
          input({ reference: '  ', destinationAccountId: null }),
          NOW,
        ),
      ),
    ).toEqual({
      reference: [expect.any(String)],
      destinationAccountId: [expect.any(String)],
    });
    expect(() =>
      Payment.register(
        input({
          method: PaymentMethod.CASH,
          reference: null,
          destinationAccountId: null,
        }),
        NOW,
      ),
    ).not.toThrow();
  });

  it('data do pagamento: não futura; associado com no máximo 90 dias', () => {
    expect(
      fieldErrors(() => Payment.register(input({ paidAt: '2026-11-21' }), NOW)),
    ).toHaveProperty('paidAt');
    expect(
      fieldErrors(() =>
        Payment.register(
          input({
            paidAt: '2026-08-01',
            origin: PaymentOrigin.MEMBER,
            proof: { path: 'p', contentType: 'image/png' },
            maxAgeDays: 90,
          }),
          NOW,
        ),
      ),
    ).toHaveProperty('paidAt');
  });

  it('associado: comprovativo obrigatório e sem numerário (UC-09)', () => {
    const errors = fieldErrors(() =>
      Payment.register(
        input({
          origin: PaymentOrigin.MEMBER,
          method: PaymentMethod.CASH,
          proof: null,
          destinationAccountId: null,
        }),
        NOW,
      ),
    );
    expect(errors).toHaveProperty('proof');
    expect(errors).toHaveProperty('method');
  });
});

describe('Payment — confirmar, rejeitar, cancelar, anular', () => {
  it('confirma com correcções e regista o antes/depois (UC-10 6.1)', () => {
    const payment = paymentFixture();
    const changes = payment.confirm(
      ADMIN,
      { paidAt: '2026-11-17', reference: 'TRF-1B' },
      NO_SEGREGATION,
      NOW,
    );
    expect(payment.status).toBe(PaymentStatus.CONFIRMED);
    expect(payment.confirmation?.byName).toBe('Admin Dois');
    expect(changes).toEqual([
      { field: 'paidAt', before: '2026-11-18', after: '2026-11-17' },
      { field: 'reference', before: 'TRF-1', after: 'TRF-1B' },
    ]);
  });

  it('exige a conta de destino nas transferências submetidas pelo associado', () => {
    const payment = paymentFixture({ destinationAccountId: null });
    expect(
      fieldErrors(() => payment.confirm(ADMIN, {}, NO_SEGREGATION, NOW)),
    ).toHaveProperty('destinationAccountId');
    expect(payment.status).toBe(PaymentStatus.PENDING);
  });

  it('só a primeira acção conta: "já foi confirmado por <nome>" (UC-10 A4)', () => {
    const payment = paymentFixture();
    payment.confirm(ADMIN, {}, NO_SEGREGATION, NOW);
    expect(() => payment.confirm(ADMIN, {}, NO_SEGREGATION, NOW)).toThrow(
      PaymentAlreadyProcessedError,
    );
    expect(() => payment.confirm(ADMIN, {}, NO_SEGREGATION, NOW)).toThrow(
      /confirmado por Admin Dois em 20\/11\/2026 às 11:00/,
    );
  });

  it('RN-11: o pagador não confirma, não rejeita nem anula o próprio pagamento', () => {
    const own: PaymentActor = { id: 'adm-9', name: 'Ana', memberId: 'mbr-1' };
    expect(() =>
      paymentFixture().confirm(own, {}, NO_SEGREGATION, NOW),
    ).toThrow(OwnPaymentActionError);
    expect(() =>
      paymentFixture().reject(
        own,
        PaymentRejectionReason.OTHER,
        'Motivo qualquer',
        NOW,
      ),
    ).toThrow(OwnPaymentActionError);
  });

  it('RN-12: com segregação, quem registou não confirma', () => {
    const payment = paymentFixture();
    const registrar: PaymentActor = {
      id: 'adm-1',
      name: 'Admin Um',
      memberId: null,
    };
    expect(() =>
      payment.confirm(registrar, {}, { segregationOfDuties: true }, NOW),
    ).toThrow(SegregationOfDutiesError);
    expect(
      payment.reviewBlockedReason(registrar, { segregationOfDuties: true }),
    ).toMatch(/outro administrador/);
    expect(() =>
      payment.confirm(ADMIN, {}, { segregationOfDuties: true }, NOW),
    ).not.toThrow();
  });

  it('rejeitar exige descrição (UC-10)', () => {
    const payment = paymentFixture();
    expect(
      fieldErrors(() =>
        payment.reject(ADMIN, PaymentRejectionReason.ILLEGIBLE_PROOF, ' ', NOW),
      ),
    ).toHaveProperty('details');
    payment.reject(
      ADMIN,
      PaymentRejectionReason.ILLEGIBLE_PROOF,
      'Imagem desfocada',
      NOW,
    );
    expect(payment.status).toBe(PaymentStatus.REJECTED);
    expect(payment.rejection?.details).toBe('Imagem desfocada');
  });

  it('o associado só cancela as suas submissões pendentes (UC-09 A1)', () => {
    expect(() => paymentFixture().cancelByPayer('outro', NOW)).toThrow(
      InvalidPaymentTransitionError,
    );
    const payment = paymentFixture();
    payment.cancelByPayer('mbr-1', NOW);
    expect(payment.status).toBe(PaymentStatus.CANCELLED);
    expect(() => payment.cancelByPayer('mbr-1', NOW)).toThrow(
      PaymentAlreadyProcessedError,
    );
  });

  it('anular: só confirmados, motivo ≥ 20 caracteres, recibo passa a Anulado (UC-11)', () => {
    expect(() =>
      paymentFixture().void(ADMIN, 'x'.repeat(30), NO_SEGREGATION, NOW),
    ).toThrow(/rejeite-o/);

    const payment = paymentFixture({
      status: PaymentStatus.CONFIRMED,
      confirmation: { at: NOW, byId: 'adm-1', byName: 'Admin Um' },
      receipt: {
        id: 'rc-1',
        number: 'RC 2026/000001',
        status: ReceiptStatus.VALID,
      },
    });
    expect(
      fieldErrors(() => payment.void(ADMIN, 'curto', NO_SEGREGATION, NOW)),
    ).toHaveProperty('reason');
    expect(() =>
      payment.void(
        { id: 'adm-1', name: 'Admin Um', memberId: null },
        'Associado errado no lançamento original',
        { segregationOfDuties: true },
        NOW,
      ),
    ).toThrow(SegregationOfDutiesError);

    payment.void(
      ADMIN,
      'Associado errado no lançamento original',
      NO_SEGREGATION,
      NOW,
    );
    expect(payment.status).toBe(PaymentStatus.VOIDED);
    expect(payment.receipt?.status).toBe(ReceiptStatus.VOIDED);
    // O nº do recibo continua visível (nunca é reutilizado).
    expect(payment.receiptNumber).toBe('RC 2026/000001');
  });
});

describe('Receipt', () => {
  it('numeração RC AAAA/NNNNNN e nome do ficheiro', () => {
    expect(Receipt.formatNumber(2026, 45)).toBe('RC 2026/000045');
  });

  it('código de verificação de 8 caracteres sem ambíguos', () => {
    const code = Receipt.verificationCodeFrom(
      new Uint8Array([0, 1, 2, 3, 250, 251, 252, 255]),
    );
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(Receipt.normalizeCode(' ab-cd ef12 ')).toBe('ABCDEF12');
  });
});

describe('Payment — ingressos: reserva, comprovativo, expiração (UC-15)', () => {
  const ticketLine = {
    type: PaymentLineType.TICKET as const,
    amount: Money.fromKwanza(10_000),
    activityId: 'act-1',
    activityTitle: 'Gala',
    ticketTypeId: 'tt-1',
    ticketTypeName: 'Normal',
    unitPrice: Money.fromKwanza(5_000),
    quantity: 2,
  };
  const expiresAt = new Date(NOW.getTime() + 48 * 3600_000);
  const reservation = () =>
    Payment.register(
      input({
        lines: [ticketLine],
        origin: PaymentOrigin.MEMBER,
        method: null,
        paidAt: null,
        reference: null,
        destinationAccountId: null,
        reservationExpiresAt: expiresAt,
      }),
      NOW,
    );
  const proofInput = {
    method: PaymentMethod.MULTICAIXA_EXPRESS,
    paidAt: '2026-11-20',
    reference: 'MCX-1',
    notes: null,
    proof: { path: 'payments/x/proof.png', contentType: 'image/png' },
    maxAgeDays: 90,
    possibleDuplicate: false,
  };

  it('a reserva ocupa lugares, não tem método e não pode ser confirmada', () => {
    const payment = reservation();
    expect(payment.isAwaitingProof()).toBe(true);
    expect(payment.holdsSeats()).toBe(true);
    expect(payment.method).toBeNull();
    expect(() => payment.confirm(ADMIN, {}, NO_SEGREGATION, NOW)).toThrow(
      InvalidPaymentTransitionError,
    );
  });

  it('o comprovativo (regras do UC-09) tira o prazo; depois confirma e emite', () => {
    const payment = reservation();
    expect(
      fieldErrors(() =>
        payment.submitProof('mbr-1', { ...proofInput, proof: null }, NOW),
      ),
    ).toHaveProperty('proof');
    payment.submitProof('mbr-1', proofInput, NOW);
    expect(payment.isAwaitingProof()).toBe(false);
    expect(payment.reservationExpiresAt).toBeNull();
    payment.confirm(ADMIN, {}, NO_SEGREGATION, NOW);
    expect(payment.status).toBe(PaymentStatus.CONFIRMED);
  });

  it('sem comprovativo dentro do prazo, expira e liberta os lugares (A1)', () => {
    const payment = reservation();
    expect(() => payment.expire(NOW)).toThrow(InvalidPaymentTransitionError);
    const after = new Date(expiresAt.getTime() + 1);
    expect(() => payment.submitProof('mbr-1', proofInput, after)).toThrow(
      /expirou/,
    );
    payment.expire(after);
    expect(payment.status).toBe(PaymentStatus.EXPIRED);
    expect(payment.holdsSeats()).toBe(false);
  });

  it('gratuito (A3): sem pagamento e sem prazo, confirmado pelo Administrador', () => {
    const free = Payment.register(
      input({
        lines: [
          { ...ticketLine, amount: Money.zero(), unitPrice: Money.zero() },
        ],
        origin: PaymentOrigin.MEMBER,
        method: null,
        paidAt: null,
        reference: null,
        reservationExpiresAt: expiresAt,
      }),
      NOW,
    );
    expect(free.reservationExpiresAt).toBeNull();
    expect(free.isAwaitingProof()).toBe(false);
    free.confirm(ADMIN, {}, NO_SEGREGATION, NOW);
    expect(free.status).toBe(PaymentStatus.CONFIRMED);
  });
});

describe('Payment — reembolso e donativo (UC-16)', () => {
  const confirmedTicketPayment = () =>
    paymentFixture({
      lines: [
        {
          type: PaymentLineType.TICKET,
          amount: Money.fromKwanza(10_000),
          activityId: 'act-1',
          activityTitle: 'Feira',
          ticketTypeId: 'tt-1',
          ticketTypeName: 'Banca',
          unitPrice: Money.fromKwanza(10_000),
          quantity: 1,
        },
      ],
      status: PaymentStatus.CONFIRMED,
      confirmation: { at: NOW, byId: 'adm-1', byName: 'Admin Um' },
      receipt: {
        id: 'rc-1',
        number: 'RC 2026/000001',
        status: ReceiptStatus.VALID,
      },
      tickets: [
        {
          id: 't-1',
          number: 'ING 2026/000001',
          ticketTypeId: 'tt-1',
          ticketTypeName: 'Banca',
          price: Money.fromKwanza(10_000),
          status: TicketStatus.ISSUED,
        },
      ],
    });
  const refund = {
    method: PaymentMethod.BANK_TRANSFER,
    date: '2026-11-20',
    reference: 'TRF-REEMB',
    reason: null,
    proof: null,
  };

  it('actividade cancelada → "A reembolsar" → reembolsado (recibo e ingressos)', () => {
    const payment = confirmedTicketPayment();
    payment.requestRefund('Actividade cancelada: chuva', NOW);
    expect(payment.status).toBe(PaymentStatus.TO_REFUND);
    payment.refundTo(ADMIN, refund, NOW);
    expect(payment.status).toBe(PaymentStatus.REFUNDED);
    expect(payment.receipt?.status).toBe(ReceiptStatus.REFUNDED);
    expect(payment.tickets[0].status).toBe(TicketStatus.REFUNDED);
    expect(() => payment.refundTo(ADMIN, refund, NOW)).toThrow(
      PaymentAlreadyProcessedError,
    );
  });

  it('reembolso individual (desistência) exige motivo (regra 3)', () => {
    const payment = confirmedTicketPayment();
    expect(
      fieldErrors(() => payment.refundTo(ADMIN, refund, NOW)),
    ).toHaveProperty('reason');
    payment.refundTo(
      ADMIN,
      { ...refund, reason: 'O comprador desistiu.' },
      NOW,
    );
    expect(payment.status).toBe(PaymentStatus.REFUNDED);
  });

  it('donativo: mantém-se confirmado, ingressos anulados, liberta lugares e já não se anula', () => {
    const payment = confirmedTicketPayment();
    payment.requestRefund('Actividade cancelada', NOW);
    expect(
      fieldErrors(() => payment.convertToDonation(ADMIN, 'ok', NOW)),
    ).toHaveProperty('note');
    payment.convertToDonation(ADMIN, 'Aceitou por telefone a 21/11.', NOW);
    expect(payment.status).toBe(PaymentStatus.CONFIRMED);
    expect(payment.tickets[0].status).toBe(TicketStatus.VOIDED);
    expect(payment.holdsSeats()).toBe(false);
    expect(() =>
      payment.void(
        ADMIN,
        'Motivo suficientemente longo para anular.',
        NO_SEGREGATION,
        NOW,
      ),
    ).toThrow(InvalidPaymentTransitionError);
  });

  it('pagamentos de quotas não se reembolsam', () => {
    const dues = paymentFixture({
      status: PaymentStatus.CONFIRMED,
      lines: [dueLine(1)],
    });
    expect(() =>
      dues.refundTo(
        ADMIN,
        { ...refund, reason: 'Desistência do associado' },
        NOW,
      ),
    ).toThrow(/ingressos/);
  });
});
