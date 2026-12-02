import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { Activity } from '../../domain/entities/activity.entity';
import { ActivityNotFoundError } from '../../domain/errors/activity.errors';
import {
  ACTIVITY_REPOSITORY,
  type IActivityRepository,
} from '../../domain/interfaces/activity-repository.interface';
import { ACTIVITY_ENTITY } from '../activity-labels';
import { ActivityDetailDto } from '../dtos/activity-response.dto';
import { ActivityMapper } from '../mappers/activity.mapper';

const HISTORY_LIMIT = 50;

/** Carrega a actividade e monta o ECR-19 (estatísticas, permissões, histórico). */
@Injectable()
export class ActivityDetailLoader {
  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    private readonly activities: IActivityRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async load(id: string): Promise<Activity> {
    const activity = await this.activities.findById(id);
    if (!activity) throw new ActivityNotFoundError(id);
    return activity;
  }

  async detail(id: string): Promise<ActivityDetailDto> {
    const activity = await this.load(id);
    const [stats, history] = await Promise.all([
      this.activities.salesStats([id]),
      this.audit.findByEntity(ACTIVITY_ENTITY, id, {
        page: 1,
        limit: HISTORY_LIMIT,
      }),
    ]);
    return ActivityMapper.toDetailDto(
      activity,
      this.clock.now(),
      stats.get(id)!,
      history.items,
    );
  }

  async buyers(id: string): Promise<number> {
    return (await this.activities.salesStats([id])).get(id)?.buyers ?? 0;
  }
}
