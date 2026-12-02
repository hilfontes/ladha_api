import { IClock } from '@/shared/application/ports/clock.port';
import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  Activity,
  ActivityProps,
} from '../../../domain/entities/activity.entity';
import {
  ActivityCategory,
  ActivityPublication,
  ActivityStatus,
} from '../../../domain/enums/activity.enums';
import { IActivityRepository } from '../../../domain/interfaces/activity-repository.interface';
import { GetFeaturedActivitiesUseCase } from './get-featured-activities.use-case';

const NOW = new Date('2026-11-19T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function activity(
  id: string,
  startsInDays: number,
  overrides: Partial<ActivityProps> = {},
): Activity {
  const startsAt = new Date(NOW.getTime() + startsInDays * DAY);
  return Activity.restore({
    id,
    title: id,
    category: ActivityCategory.SOCIAL,
    description: '',
    startsAt,
    endsAt: new Date(startsAt.getTime() + 4 * 60 * 60 * 1000),
    location: 'Luanda',
    city: 'Luanda',
    posterPath: null,
    capacity: 100,
    salesStartAt: new Date(NOW.getTime() - 30 * DAY),
    salesEndAt: new Date(startsAt.getTime() - DAY),
    maxPerPurchase: 10,
    publication: ActivityPublication.PUBLISHED,
    visibleInPortal: true,
    publishedAt: new Date(NOW.getTime() - 30 * DAY),
    cancellation: null,
    ticketTypes: [
      {
        id: `${id}-t`,
        name: 'Normal',
        price: Money.fromKwanza(1_000),
        quantity: null,
        membersOnly: false,
        requiresDuesUpToDate: false,
        active: true,
        sold: 10,
      },
    ],
    ...overrides,
  });
}

describe('GetFeaturedActivitiesUseCase', () => {
  const repository: jest.Mocked<IActivityRepository> = {
    findAll: jest.fn(),
    findById: jest.fn(),
    salesStats: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  };
  const clock: IClock = { now: () => NOW };
  const useCase = new GetFeaturedActivitiesUseCase(repository, clock);

  it('mostra primeiro as próximas (por data) e depois as realizadas recentes', async () => {
    repository.findAll.mockResolvedValue([
      activity('realizada-ha-10-dias', -10),
      activity('daqui-a-30-dias', 30),
      activity('realizada-ha-90-dias', -90),
      activity('daqui-a-5-dias', 5),
      activity('rascunho', 10, { publication: ActivityPublication.DRAFT }),
      activity('cancelada', 12, { publication: ActivityPublication.CANCELLED }),
      activity('oculta', 15, { visibleInPortal: false }),
    ]);

    const result = await useCase.execute(6);

    expect(result.map((a) => a.id)).toEqual([
      'daqui-a-5-dias',
      'daqui-a-30-dias',
      'realizada-ha-10-dias',
    ]);
    expect(result[2].status).toBe(ActivityStatus.COMPLETED);
  });

  it('respeita o limite', async () => {
    repository.findAll.mockResolvedValue([
      activity('a', 1),
      activity('b', 2),
      activity('c', 3),
    ]);
    expect(await useCase.execute(2)).toHaveLength(2);
  });

  it('marca como esgotada e vendas encerradas quando atinge a lotação', async () => {
    repository.findAll.mockResolvedValue([
      activity('esgotada', 10, { capacity: 10 }),
    ]);
    const [result] = await useCase.execute(6);
    expect(result.soldOut).toBe(true);
    expect(result.status).toBe(ActivityStatus.SALES_CLOSED);
    expect(result.salesOpen).toBe(false);
  });
});
