import { Money } from '@/shared/domain/value-objects/money.vo';
import { Payment, PaymentProps } from '../domain/entities/payment.entity';
import {
  PaymentMethod,
  PaymentOrigin,
  PaymentStatus,
} from '../domain/enums/payment.enums';

/** Pagamento pendente de quotas do associado "mbr-1", com overrides. */
export function paymentFixture(overrides: Partial<PaymentProps> = {}): Payment {
  return Payment.restore({
    id: 'pay-1',
    payer: {
      memberId: 'mbr-1',
      memberNumber: 101,
      name: 'Ana Paula Mendes',
      phone: '+244923000101',
      email: null,
    },
    lines: [],
    method: PaymentMethod.BANK_TRANSFER,
    reference: 'TRF-1',
    destinationAccountId: 'acc-1',
    origin: PaymentOrigin.MEMBER,
    status: PaymentStatus.PENDING,
    periodicity: null,
    discount: Money.zero(),
    paidAt: new Date('2026-11-18T00:00:00Z'),
    notes: null,
    proof: null,
    possibleDuplicate: false,
    resubmissionOfId: null,
    submittedAt: new Date('2026-11-18T09:00:00Z'),
    registeredBy: { id: 'adm-1', name: 'Admin Um' },
    confirmation: null,
    rejection: null,
    cancelledAt: null,
    voiding: null,
    reservationExpiresAt: null,
    expiredAt: null,
    refundRequest: null,
    refund: null,
    donation: null,
    receipt: null,
    tickets: [],
    ...overrides,
  });
}
