import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { ActivityStatus } from '../../../domain/enums/activity.enums';
import {
  ACTIVITY_REPOSITORY,
  type IActivityRepository,
} from '../../../domain/interfaces/activity-repository.interface';
import { ActivityResponseDto } from '../../dtos/activity-response.dto';
import { ActivityMapper } from '../../mappers/activity.mapper';

/** Actividades realizadas há menos do que isto ainda aparecem em destaque. */
const RECENTLY_COMPLETED_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Actividades para o carrossel do dashboard: primeiro as próximas (por data),
 * depois as realizadas recentemente (da mais recente para a mais antiga).
 * Rascunhos, canceladas e actividades ocultas do portal ficam de fora.
 */
@Injectable()
export class GetFeaturedActivitiesUseCase {
  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    private readonly activities: IActivityRepository,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(limit: number): Promise<ActivityResponseDto[]> {
    const now = this.clock.now();
    const recentLimit = new Date(
      now.getTime() - RECENTLY_COMPLETED_DAYS * DAY_MS,
    );
    const all = (await this.activities.findAll()).filter(
      (a) => a.visibleInPortal,
    );

    const upcoming = all
      .filter((a) => {
        const status = a.statusAt(now);
        return (
          status === ActivityStatus.PUBLISHED ||
          status === ActivityStatus.SALES_CLOSED
        );
      })
      .sort((a, b) => a.startsAt!.getTime() - b.startsAt!.getTime());

    const recentlyCompleted = all
      .filter(
        (a) =>
          a.statusAt(now) === ActivityStatus.COMPLETED &&
          a.endsAt !== null &&
          a.endsAt >= recentLimit,
      )
      .sort((a, b) => b.endsAt!.getTime() - a.endsAt!.getTime());

    return [...upcoming, ...recentlyCompleted]
      .slice(0, limit)
      .map((activity) => ActivityMapper.toResponseDto(activity, now));
  }
}
