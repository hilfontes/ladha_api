import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import { Activity } from '@/modules/activities/domain/entities/activity.entity';
import { ActivityConcurrentChangeError } from '@/modules/activities/domain/errors/activity.errors';
import { toActivityData } from '@/modules/activities/infrastructure/mappers/activity.mapper';
import { toPaymentTransitionData } from '@/modules/payments/infrastructure/mappers/payment.mapper';
import { toPrismaPaymentStatus } from '@/modules/payments/infrastructure/mappers/payment-enum.mapper';
import {
  IActivityCancellationRepository,
  PaymentTransition,
} from '../../application/ports/activity-cancellation.port';

@Injectable()
export class ActivityCancellationPrismaRepository implements IActivityCancellationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async cancel(
    activity: Activity,
    transitions: PaymentTransition[],
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Mesmo lock que as vendas: depois disto não entram reservas novas.
      const [row] = await tx.$queryRaw<{ publication: string }[]>`
        SELECT publication::text AS publication FROM activities WHERE id = ${activity.id}::uuid FOR UPDATE`;
      if (!row || row.publication === 'CANCELLED') {
        throw new ActivityConcurrentChangeError();
      }
      // Compras activas que a lista não conhece (venda entretanto)?
      const known = transitions.map((t) => t.payment.id);
      const unknown = await tx.payment.count({
        where: {
          id: { notIn: known },
          status: { in: ['PENDING', 'CONFIRMED'] },
          donationAt: null,
          lines: { some: { ticketType: { activityId: activity.id } } },
        },
      });
      if (unknown > 0) throw new ActivityConcurrentChangeError();

      for (const { payment, expected } of transitions) {
        const updated = await tx.payment.updateMany({
          where: { id: payment.id, status: toPrismaPaymentStatus(expected) },
          data: toPaymentTransitionData(payment),
        });
        if (updated.count === 0) throw new ActivityConcurrentChangeError();
      }
      await tx.activity.update({
        where: { id: activity.id },
        data: toActivityData(activity),
      });
    });
  }
}
