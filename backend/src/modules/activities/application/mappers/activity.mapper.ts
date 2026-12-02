import { AuditEntry } from '@/shared/application/ports/audit-trail.port';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { Activity } from '../../domain/entities/activity.entity';
import {
  ActivityEditMode,
  ActivityStatus,
} from '../../domain/enums/activity.enums';
import { ActivitySalesStats } from '../../domain/interfaces/activity-repository.interface';
import {
  ActivityDetailDto,
  ActivityListItemDto,
  ActivityResponseDto,
} from '../dtos/activity-response.dto';

/** Prefixo público dos ficheiros servidos pela API (ServeStaticModule). */
export const UPLOADS_PUBLIC_PREFIX = '/uploads';

const NO_STATS: ActivitySalesStats = {
  confirmedRevenue: Money.zero(),
  buyers: 0,
};

export const ActivityMapper = {
  toResponseDto(activity: Activity, now: Date): ActivityResponseDto {
    return {
      id: activity.id,
      title: activity.title,
      category: activity.category,
      description: activity.description,
      startsAt: activity.startsAt?.toISOString() ?? null,
      endsAt: activity.endsAt?.toISOString() ?? null,
      location: activity.location,
      city: activity.city,
      posterUrl: activity.posterPath
        ? `${UPLOADS_PUBLIC_PREFIX}/${activity.posterPath}`
        : null,
      status: activity.statusAt(now),
      salesOpen: activity.isSalesOpenAt(now),
      salesStartAt: activity.salesStartAt?.toISOString() ?? null,
      salesEndAt: activity.salesEndAt?.toISOString() ?? null,
      maxPerPurchase: activity.maxPerPurchase,
      capacity: activity.capacity,
      ticketsSold: activity.ticketsSold(),
      ticketsRemaining: activity.ticketsRemaining(),
      soldOut: activity.isSoldOut(),
      lowestPrice: activity.lowestPrice()?.toKwanza() ?? null,
      ticketTypes: activity.ticketTypes.map((type) => ({
        id: type.id,
        name: type.name,
        price: type.price.toKwanza(),
        quantity: type.quantity,
        membersOnly: type.membersOnly,
        requiresDuesUpToDate: type.requiresDuesUpToDate,
        active: type.active,
        sold: type.sold,
        remaining: activity.remainingFor(type),
      })),
    };
  },

  toListItemDto(
    activity: Activity,
    now: Date,
    stats: ActivitySalesStats = NO_STATS,
  ): ActivityListItemDto {
    return {
      ...ActivityMapper.toResponseDto(activity, now),
      confirmedRevenue: stats.confirmedRevenue.toKwanza(),
    };
  },

  toDetailDto(
    activity: Activity,
    now: Date,
    stats: ActivitySalesStats,
    history: AuditEntry[],
  ): ActivityDetailDto {
    const mode = activity.editMode(now);
    const status = activity.statusAt(now);
    const canSell = activity.isSalesOpenAt(now);
    return {
      ...ActivityMapper.toListItemDto(activity, now, stats),
      visibleInPortal: activity.visibleInPortal,
      publishedAt: activity.publishedAt?.toISOString() ?? null,
      cancellation: activity.cancellation
        ? {
            at: activity.cancellation.at.toISOString(),
            by: activity.cancellation.byName,
            reason: activity.cancellation.reason,
          }
        : null,
      editMode: mode,
      lockedTicketTypeIds: activity.lockedTicketTypeIds(),
      buyers: stats.buyers,
      permissions: {
        canEdit: mode !== ActivityEditMode.READ_ONLY,
        canPublish: status === ActivityStatus.DRAFT,
        canCloseSales: activity.canCloseSales(now),
        canReopenSales: activity.canReopenSales(now),
        canCancel: activity.canBeCancelled(now),
        canDelete: activity.canBeDeleted(),
        canSell,
        // TODO(UC-A01): só o Super Admin vende à porta.
        canDoorSell: !canSell && activity.canSellAt(now, { doorSale: true }),
      },
      history: history.map((entry) => ({
        id: entry.id,
        occurredAt: entry.occurredAt.toISOString(),
        action: entry.action,
        actorName: entry.actorName,
        details: entry.details,
      })),
    };
  },
};
