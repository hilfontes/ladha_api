import { Inject, Injectable } from '@nestjs/common';
import { PaginatedResponse } from '@/shared/application/pagination';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { luandaDayStart, parseCalendarDate } from '@/shared/domain/calendar';
import { normalizeForSearch } from '@/shared/domain/text';
import {
  ACTIVITY_REPOSITORY,
  type IActivityRepository,
} from '../../../domain/interfaces/activity-repository.interface';
import { ListActivitiesQueryDto } from '../../dtos/activities-query.dto';
import { ActivityListItemDto } from '../../dtos/activity-response.dto';
import { ActivityMapper } from '../../mappers/activity.mapper';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * ECR-17 — lista de actividades (admin). O estado é derivado das datas e da
 * lotação, por isso os filtros e a paginação são feitos em memória (a LADHA
 * tem dezenas de actividades, não milhares).
 */
@Injectable()
export class ListActivitiesUseCase {
  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    private readonly activities: IActivityRepository,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(
    query: ListActivitiesQueryDto,
  ): Promise<PaginatedResponse<ActivityListItemDto>> {
    const now = this.clock.now();
    const fromDay = query.from ? parseCalendarDate(query.from) : null;
    const toDay = query.to ? parseCalendarDate(query.to) : null;
    const from = fromDay ? luandaDayStart(fromDay) : null;
    const to = toDay
      ? new Date(luandaDayStart(toDay).getTime() + DAY_MS)
      : null;
    const search = query.search ? normalizeForSearch(query.search) : null;

    // Mais recentes primeiro: as próximas e os rascunhos no topo.
    const all = (await this.activities.findAll()).reverse();
    const filtered = all.filter((activity) => {
      if (query.status && activity.statusAt(now) !== query.status) return false;
      if (query.category && activity.category !== query.category) return false;
      if (from && (!activity.startsAt || activity.startsAt < from))
        return false;
      if (to && (!activity.startsAt || activity.startsAt >= to)) return false;
      if (
        search &&
        !normalizeForSearch(
          `${activity.title} ${activity.location} ${activity.city}`,
        ).includes(search)
      ) {
        return false;
      }
      return true;
    });

    const start = (query.page - 1) * query.limit;
    const page = filtered.slice(start, start + query.limit);
    const stats = await this.activities.salesStats(page.map((a) => a.id));
    return {
      items: page.map((activity) =>
        ActivityMapper.toListItemDto(activity, now, stats.get(activity.id)),
      ),
      total: filtered.length,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(filtered.length / query.limit)),
    };
  }
}
