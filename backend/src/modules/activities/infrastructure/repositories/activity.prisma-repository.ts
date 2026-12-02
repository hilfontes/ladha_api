import { Injectable } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { Money } from '@/shared/domain/value-objects/money.vo';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import { decimalToMoney } from '@/shared/infrastructure/database/prisma-value.mappers';
import { Activity } from '../../domain/entities/activity.entity';
import { ActivityConcurrentChangeError } from '../../domain/errors/activity.errors';
import {
  ActivitySalesStats,
  IActivityRepository,
} from '../../domain/interfaces/activity-repository.interface';
import {
  ACTIVITY_AGGREGATE_INCLUDE,
  ActivityAggregateRow,
  toActivityData,
  toDomainActivity,
  toTicketTypeData,
} from '../mappers/activity.mapper';

/**
 * Pagamentos que ocupam lugar: reservas por confirmar e ingressos emitidos
 * (UC-15 critério 1). Os convertidos em donativo deixam de ocupar.
 */
const SEAT_HOLDING: Prisma.PaymentWhereInput = {
  status: { in: ['PENDING', 'CONFIRMED'] },
  donationAt: null,
};

type Client = Prisma.TransactionClient | PrismaService;

@Injectable()
export class ActivityPrismaRepository implements IActivityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<Activity[]> {
    const rows = await this.prisma.activity.findMany({
      include: ACTIVITY_AGGREGATE_INCLUDE,
      orderBy: [
        { startsAt: { sort: 'asc', nulls: 'last' } },
        { createdAt: 'asc' },
      ],
    });
    return this.toDomain(this.prisma, rows);
  }

  async findById(id: string): Promise<Activity | null> {
    // Ids inválidos (não-UUID) dão "não encontrado", não erro de BD.
    if (!UUID_PATTERN.test(id)) return null;
    const row = await this.prisma.activity.findUnique({
      where: { id },
      include: ACTIVITY_AGGREGATE_INCLUDE,
    });
    if (!row) return null;
    const [activity] = await this.toDomain(this.prisma, [row]);
    return activity;
  }

  async salesStats(ids: string[]): Promise<Map<string, ActivitySalesStats>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<
      { activity_id: string; revenue: Prisma.Decimal | null; buyers: bigint }[]
    >`
      SELECT a.id AS activity_id,
             SUM(p.total) FILTER (WHERE p.status = 'CONFIRMED') AS revenue,
             COUNT(*) FILTER (WHERE p.status IN ('PENDING', 'CONFIRMED') AND p.donation_at IS NULL) AS buyers
      FROM activities a
      JOIN payments p ON EXISTS (
        SELECT 1 FROM payment_lines pl JOIN ticket_types tt ON tt.id = pl.ticket_type_id
        WHERE pl.payment_id = p.id AND tt.activity_id = a.id)
      WHERE a.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      GROUP BY a.id`;
    const stats = new Map<string, ActivitySalesStats>();
    for (const id of ids) {
      stats.set(id, { confirmedRevenue: Money.zero(), buyers: 0 });
    }
    for (const row of rows) {
      stats.set(row.activity_id, {
        confirmedRevenue: row.revenue
          ? decimalToMoney(row.revenue)
          : Money.zero(),
        buyers: Number(row.buyers),
      });
    }
    return stats;
  }

  async create(activity: Activity): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.activity.create({
        data: { id: activity.id, ...toActivityData(activity) },
      });
      const types = toTicketTypeData(activity);
      if (types.length > 0) await tx.ticketType.createMany({ data: types });
    });
  }

  async save(activity: Activity): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Mesmo lock que as vendas (PaymentPrismaRepository.create).
      await tx.$queryRaw`SELECT id FROM activities WHERE id = ${activity.id}::uuid FOR UPDATE`;
      const sold = await this.countSold(
        tx,
        (
          await tx.ticketType.findMany({
            where: { activityId: activity.id },
            select: { id: true },
          })
        ).map((t) => t.id),
      );
      for (const type of activity.ticketTypes) {
        if ((sold.get(type.id) ?? 0) !== type.sold) {
          throw new ActivityConcurrentChangeError();
        }
      }
      await tx.activity.update({
        where: { id: activity.id },
        data: toActivityData(activity),
      });

      const keep = activity.ticketTypes.map((type) => type.id);
      await tx.ticketType.deleteMany({
        where: { activityId: activity.id, id: { notIn: keep } },
      });
      // Nomes temporários: trocar nomes entre tipos não colide com o UNIQUE (activity_id, name).
      for (const id of keep) {
        await tx.ticketType.updateMany({
          where: { id, activityId: activity.id },
          data: { name: `~${id}` },
        });
      }
      for (const data of toTicketTypeData(activity)) {
        const { id, activityId, ...fields } = data;
        await tx.ticketType.upsert({
          where: { id: id! },
          create: { ...fields, id: id!, activityId },
          update: fields,
        });
      }
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.activity.delete({ where: { id } });
  }

  private async toDomain(
    client: Client,
    rows: ActivityAggregateRow[],
  ): Promise<Activity[]> {
    const sold = await this.countSold(
      client,
      rows.flatMap((row) => row.ticketTypes.map((type) => type.id)),
    );
    return rows.map((row) => toDomainActivity(row, sold));
  }

  private async countSold(
    client: Client,
    ticketTypeIds: string[],
  ): Promise<Map<string, number>> {
    if (ticketTypeIds.length === 0) return new Map();
    const groups = await client.paymentLine.groupBy({
      by: ['ticketTypeId'],
      where: { ticketTypeId: { in: ticketTypeIds }, payment: SEAT_HOLDING },
      _sum: { quantity: true },
    });
    return new Map(
      groups.flatMap((group) =>
        group.ticketTypeId
          ? [[group.ticketTypeId, group._sum.quantity ?? 0] as const]
          : [],
      ),
    );
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
