import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  Activity,
  ActivityProps,
  TicketType,
} from '@/modules/activities/domain/entities/activity.entity';
import {
  ActivityCategory,
  ActivityPublication,
} from '@/modules/activities/domain/enums/activity.enums';
import { MemberStatus } from '@/modules/members/domain/enums/member-status.enum';
import { quoteTickets, TicketBuyer, ticketIneligibility } from './ticket-quote';

const NOW = new Date('2026-11-22T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function type(overrides: Partial<TicketType> = {}): TicketType {
  return {
    id: 'tt-normal',
    name: 'Normal',
    price: Money.fromKwanza(5_000),
    quantity: null,
    membersOnly: false,
    requiresDuesUpToDate: false,
    active: true,
    sold: 0,
    ...overrides,
  };
}

function activity(overrides: Partial<ActivityProps> = {}): Activity {
  return Activity.restore({
    id: 'act-1',
    title: 'Caminhada',
    category: ActivityCategory.SPORTS,
    description: '',
    startsAt: new Date(NOW.getTime() + 30 * DAY),
    endsAt: new Date(NOW.getTime() + 30 * DAY + 4 * 3600_000),
    location: 'Marginal',
    city: 'Luanda',
    posterPath: null,
    capacity: 50,
    salesStartAt: new Date(NOW.getTime() - DAY),
    salesEndAt: new Date(NOW.getTime() + 29 * DAY),
    maxPerPurchase: 5,
    publication: ActivityPublication.PUBLISHED,
    visibleInPortal: true,
    publishedAt: new Date(NOW.getTime() - DAY),
    cancellation: null,
    ticketTypes: [
      type(),
      type({
        id: 'tt-assoc',
        name: 'Associado',
        price: Money.fromKwanza(2_000),
        membersOnly: true,
        requiresDuesUpToDate: true,
        quantity: 10,
        sold: 8,
      }),
    ],
    ...overrides,
  });
}

const EXTERNAL: TicketBuyer = { kind: 'EXTERNAL' };
const member = (
  duesUpToDate: boolean,
  status = MemberStatus.ACTIVE,
): TicketBuyer => ({
  kind: 'MEMBER',
  memberId: 'mbr-1',
  status,
  duesUpToDate,
});

function errorsOf(fn: () => unknown): Record<string, string[]> {
  try {
    fn();
  } catch (error) {
    if (error instanceof DomainValidationError) return error.fieldErrors;
    throw error;
  }
  throw new Error('expected a validation error');
}

describe('quoteTickets (UC-14 passos 4–5, UC-15 passo 4)', () => {
  it('calcula o total por tipo (preço × quantidade)', () => {
    const quote = quoteTickets(
      activity(),
      [
        { ticketTypeId: 'tt-normal', quantity: 2 },
        { ticketTypeId: 'tt-assoc', quantity: 1 },
      ],
      member(true),
      NOW,
      { doorSale: false },
    );
    expect(quote.count).toBe(3);
    expect(quote.total.toKwanza()).toBe(12_000);
    expect(quote.lines[0]).toMatchObject({
      quantity: 2,
      ticketTypeName: 'Normal',
    });
  });

  it('mostra o motivo dos tipos a que o comprador não tem direito', () => {
    const assoc = activity().ticketType('tt-assoc')!;
    expect(ticketIneligibility(assoc, EXTERNAL)).toBe(
      'Exclusivo para associados.',
    );
    expect(ticketIneligibility(assoc, member(false))).toBe(
      'Requer quotas em dia.',
    );
    expect(
      ticketIneligibility(assoc, member(true, MemberStatus.SUSPENDED)),
    ).toBe('Exclusivo para associados activos.');
    expect(
      errorsOf(() =>
        quoteTickets(
          activity(),
          [{ ticketTypeId: 'tt-assoc', quantity: 1 }],
          EXTERNAL,
          NOW,
          {
            doorSale: false,
          },
        ),
      ),
    ).toEqual({ 'items.tt-assoc': ['Exclusivo para associados.'] });
  });

  it('respeita a disponibilidade do tipo, a lotação e o máximo por compra', () => {
    expect(
      errorsOf(() =>
        quoteTickets(
          activity(),
          [{ ticketTypeId: 'tt-assoc', quantity: 3 }],
          member(true),
          NOW,
          {
            doorSale: false,
          },
        ),
      )['items.tt-assoc'][0],
    ).toMatch(/Restam apenas 2/);
    expect(
      errorsOf(() =>
        quoteTickets(
          activity(),
          [{ ticketTypeId: 'tt-normal', quantity: 6 }],
          EXTERNAL,
          NOW,
          {
            doorSale: false,
          },
        ),
      ).items[0],
    ).toMatch(/Máximo de 5/);
  });

  it('com as vendas encerradas só se vende à porta (Administrador)', () => {
    const closed = activity({ salesEndAt: new Date(NOW.getTime() - 1000) });
    const items = [{ ticketTypeId: 'tt-normal', quantity: 1 }];
    expect(
      errorsOf(() =>
        quoteTickets(closed, items, EXTERNAL, NOW, { doorSale: false }),
      ).items[0],
    ).toMatch(/não estão abertas/);
    expect(
      quoteTickets(closed, items, EXTERNAL, NOW, { doorSale: true }).count,
    ).toBe(1);
  });
});
