import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  ActivityCategory,
  ActivityEditMode,
  ActivityPublication,
  ActivityStatus,
} from '../enums/activity.enums';
import {
  ActivityNotEditableError,
  InvalidActivityTransitionError,
} from '../errors/activity.errors';
import { Activity, ActivityInput, TicketType } from './activity.entity';

const NOW = new Date('2026-11-22T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

function input(overrides: Partial<ActivityInput> = {}): ActivityInput {
  return {
    title: 'Gala Solidária',
    category: ActivityCategory.FUNDRAISING,
    description: 'Jantar de angariação de fundos.',
    startsAt: at(20),
    endsAt: new Date(at(20).getTime() + 4 * 60 * 60 * 1000),
    location: 'Hotel',
    city: 'Luanda',
    capacity: 100,
    salesStartAt: null,
    salesEndAt: null,
    maxPerPurchase: null,
    visibleInPortal: true,
    ticketTypes: [
      {
        id: 'tt-normal',
        name: 'Normal',
        price: Money.fromKwanza(25_000),
        quantity: null,
        membersOnly: false,
        requiresDuesUpToDate: false,
        active: true,
      },
    ],
    ...overrides,
  };
}

function published(sold = 0, overrides: Partial<ActivityInput> = {}): Activity {
  const activity = Activity.create('act-1', input(overrides), at(-10), true);
  const props = activity as unknown as {
    props: { ticketTypes: TicketType[] };
  };
  props.props.ticketTypes[0].sold = sold;
  return activity;
}

function fieldErrors(fn: () => unknown): Record<string, string[]> {
  try {
    fn();
  } catch (error) {
    if (error instanceof DomainValidationError) return error.fieldErrors;
    throw error;
  }
  throw new Error('expected a validation error');
}

describe('Activity — criar e publicar (UC-13)', () => {
  it('rascunho só exige título e categoria; nunca aparece como publicado', () => {
    const draft = Activity.create(
      'act-1',
      input({
        description: '',
        startsAt: null,
        endsAt: null,
        location: '',
        city: '',
        ticketTypes: [],
      }),
      NOW,
      false,
    );
    expect(draft.statusAt(NOW)).toBe(ActivityStatus.DRAFT);
    expect(draft.isSalesOpenAt(NOW)).toBe(false);
    expect(
      fieldErrors(() =>
        Activity.create('x', input({ title: 'Gala' }), NOW, false),
      ),
    ).toHaveProperty('title');
  });

  it('publicar exige os campos, início futuro e pelo menos um tipo activo', () => {
    const errors = fieldErrors(() =>
      Activity.create(
        'act-1',
        input({ startsAt: at(-1), endsAt: at(-2), ticketTypes: [] }),
        NOW,
        true,
      ),
    );
    expect(errors).toHaveProperty('startsAt');
    expect(errors).toHaveProperty('endsAt');
    expect(errors).toHaveProperty('ticketTypes');
  });

  it('vendas por omissão: da publicação até ao início; máximo por compra 10', () => {
    const activity = Activity.create('act-1', input(), NOW, true);
    expect(activity.publication).toBe(ActivityPublication.PUBLISHED);
    expect(activity.salesStartAt).toEqual(NOW);
    expect(activity.salesEndAt).toEqual(activity.startsAt);
    expect(activity.maxPerPurchase).toBe(10);
    expect(activity.isSalesOpenAt(NOW)).toBe(true);
  });

  it('a soma das quantidades dos tipos não excede a lotação', () => {
    const errors = fieldErrors(() =>
      Activity.create(
        'act-1',
        input({
          capacity: 10,
          ticketTypes: [
            { ...input().ticketTypes[0], quantity: 8 },
            { ...input().ticketTypes[0], id: 'tt-2', name: 'VIP', quantity: 5 },
          ],
        }),
        NOW,
        true,
      ),
    );
    expect(errors.ticketTypes[0]).toMatch(/excede a lotação/);
  });
});

describe('Activity — regras de edição', () => {
  it('publicada com vendas: não muda o título nem o preço de tipos com vendas', () => {
    const activity = published(5);
    expect(activity.editMode(NOW)).toBe(ActivityEditMode.WITH_SALES);
    const errors = fieldErrors(() =>
      activity.update(
        input({
          title: 'Outro título',
          ticketTypes: [
            { ...input().ticketTypes[0], price: Money.fromKwanza(1) },
          ],
        }),
        NOW,
      ),
    );
    expect(errors).toHaveProperty('title');
    expect(errors).toHaveProperty(['ticketTypes.0.price']);
  });

  it('publicada com vendas: muda o local (avisa os compradores) e acrescenta tipos', () => {
    const activity = published(5);
    const result = activity.update(
      input({
        salesStartAt: activity.salesStartAt,
        salesEndAt: activity.salesEndAt,
        location: 'Outro hotel',
        ticketTypes: [
          input().ticketTypes[0],
          {
            id: 'tt-vip',
            name: 'VIP',
            price: Money.fromKwanza(50_000),
            quantity: 10,
            membersOnly: false,
            requiresDuesUpToDate: false,
            active: true,
          },
        ],
      }),
      NOW,
    );
    expect(result.scheduleOrPlaceChanged).toBe(true);
    expect(activity.ticketTypes).toHaveLength(2);
  });

  it('não remove tipos com vendas nem baixa a lotação abaixo dos vendidos', () => {
    const activity = published(5);
    const errors = fieldErrors(() =>
      activity.update(input({ capacity: 3, ticketTypes: [] }), NOW),
    );
    expect(errors.capacity[0]).toMatch(/5 ingressos/);
    expect(errors.ticketTypes[0]).toMatch(/desactive-o/);
  });

  it('vendas encerradas: só descrição, cartaz e local; reabre se ainda não começou', () => {
    const activity = published(5);
    activity.closeSales(NOW);
    const later = new Date(NOW.getTime() + 1000);
    expect(activity.statusAt(later)).toBe(ActivityStatus.SALES_CLOSED);
    expect(activity.editMode(later)).toBe(ActivityEditMode.SALES_CLOSED);
    expect(
      fieldErrors(() =>
        activity.update(
          input({ capacity: 200, salesEndAt: activity.salesEndAt }),
          later,
        ),
      ),
    ).toHaveProperty('capacity');

    activity.reopenSales(later, null);
    expect(activity.salesEndAt).toEqual(activity.startsAt);
    expect(activity.statusAt(later)).toBe(ActivityStatus.PUBLISHED);
  });

  it('esgotada: aparece como vendas encerradas mas pode aumentar a lotação', () => {
    const activity = published(100);
    expect(activity.isSoldOut()).toBe(true);
    expect(activity.statusAt(NOW)).toBe(ActivityStatus.SALES_CLOSED);
    expect(activity.editMode(NOW)).toBe(ActivityEditMode.WITH_SALES);
    activity.update(
      input({
        capacity: 150,
        salesStartAt: activity.salesStartAt,
        salesEndAt: activity.salesEndAt,
      }),
      NOW,
    );
    expect(activity.isSalesOpenAt(NOW)).toBe(true);
  });

  it('realizada ou cancelada: só leitura', () => {
    const activity = published(0);
    activity.cancel('Admin', 'Falta de autorização do espaço.', NOW);
    expect(activity.statusAt(NOW)).toBe(ActivityStatus.CANCELLED);
    expect(() => activity.update(input(), NOW)).toThrow(
      ActivityNotEditableError,
    );
    expect(() =>
      activity.cancel('Admin', 'Outra vez, por engano.', NOW),
    ).toThrow(InvalidActivityTransitionError);
  });
});

describe('Activity — duplicar, eliminar, cancelar', () => {
  it('duplicar cria um rascunho sem datas e sem vendas (critério 4)', () => {
    const copy = published(5).duplicate('act-2', ['tt-new']);
    expect(copy.statusAt(NOW)).toBe(ActivityStatus.DRAFT);
    expect(copy.startsAt).toBeNull();
    expect(copy.salesEndAt).toBeNull();
    expect(copy.ticketsSold()).toBe(0);
    expect(copy.ticketTypes[0].id).toBe('tt-new');
    expect(copy.title).toBe('Gala Solidária (cópia)');
  });

  it('só um rascunho se elimina; o cancelamento exige motivo', () => {
    expect(published(0).canBeDeleted()).toBe(false);
    expect(Activity.create('d', input(), NOW, false).canBeDeleted()).toBe(true);
    expect(
      fieldErrors(() => published(0).cancel('Admin', 'curto', NOW)),
    ).toHaveProperty('reason');
  });
});
