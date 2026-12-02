import type { Prisma } from '@/generated/prisma/client';
import {
  decimalToMoney,
  moneyToDecimal,
} from '@/shared/infrastructure/database/prisma-value.mappers';
import { Activity } from '../../domain/entities/activity.entity';
import {
  toDomainActivityCategory,
  toDomainActivityPublication,
  toPrismaActivityCategory,
  toPrismaActivityPublication,
} from './activity-enum.mapper';

export const ACTIVITY_AGGREGATE_INCLUDE = {
  ticketTypes: { orderBy: { position: 'asc' } },
} satisfies Prisma.ActivityInclude;

export type ActivityAggregateRow = Prisma.ActivityGetPayload<{
  include: typeof ACTIVITY_AGGREGATE_INCLUDE;
}>;

/**
 * @param soldByTicketType ingressos reservados + emitidos por tipo, calculados
 *   a partir dos pagamentos (não há contador guardado que possa divergir).
 */
export function toDomainActivity(
  row: ActivityAggregateRow,
  soldByTicketType: ReadonlyMap<string, number>,
): Activity {
  return Activity.restore({
    id: row.id,
    title: row.title,
    category: toDomainActivityCategory(row.category),
    description: row.description,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    location: row.location,
    city: row.city,
    posterPath: row.posterPath,
    capacity: row.capacity,
    salesStartAt: row.salesStartAt,
    salesEndAt: row.salesEndAt,
    maxPerPurchase: row.maxPerPurchase,
    publication: toDomainActivityPublication(row.publication),
    visibleInPortal: row.visibleInPortal,
    publishedAt: row.publishedAt,
    cancellation:
      row.cancelledAt && row.cancellationReason
        ? {
            at: row.cancelledAt,
            byName: row.cancelledByName ?? '',
            reason: row.cancellationReason,
          }
        : null,
    ticketTypes: row.ticketTypes.map((type) => ({
      id: type.id,
      name: type.name,
      price: decimalToMoney(type.price),
      quantity: type.quantity,
      membersOnly: type.membersOnly,
      requiresDuesUpToDate: type.requiresDuesUpToDate,
      active: type.active,
      sold: soldByTicketType.get(type.id) ?? 0,
    })),
  });
}

/** Colunas da actividade (sem os tipos de ingresso). */
export function toActivityData(
  activity: Activity,
): Omit<Prisma.ActivityUncheckedCreateInput, 'id' | 'ticketTypes'> {
  return {
    title: activity.title,
    category: toPrismaActivityCategory(activity.category),
    description: activity.description,
    startsAt: activity.startsAt,
    endsAt: activity.endsAt,
    location: activity.location,
    city: activity.city,
    posterPath: activity.posterPath,
    capacity: activity.capacity,
    salesStartAt: activity.salesStartAt,
    salesEndAt: activity.salesEndAt,
    maxPerPurchase: activity.maxPerPurchase,
    publication: toPrismaActivityPublication(activity.publication),
    visibleInPortal: activity.visibleInPortal,
    publishedAt: activity.publishedAt,
    cancelledAt: activity.cancellation?.at ?? null,
    cancelledByName: activity.cancellation?.byName ?? null,
    cancellationReason: activity.cancellation?.reason ?? null,
  };
}

export function toTicketTypeData(
  activity: Activity,
): Prisma.TicketTypeCreateManyInput[] {
  return activity.ticketTypes.map((type, position) => ({
    id: type.id,
    activityId: activity.id,
    position,
    name: type.name,
    price: moneyToDecimal(type.price),
    quantity: type.quantity,
    membersOnly: type.membersOnly,
    requiresDuesUpToDate: type.requiresDuesUpToDate,
    active: type.active,
  }));
}
