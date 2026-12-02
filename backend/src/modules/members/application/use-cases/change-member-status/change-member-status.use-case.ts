import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { formatCalendarDate, luandaToday } from '@/shared/domain/calendar';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';
import { MemberStatus } from '../../../domain/enums/member-status.enum';
import { MemberHasPendingPaymentsError } from '../../../domain/errors/member.errors';
import {
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '../../../domain/interfaces/member-repository.interface';
import { ChangeMemberStatusDto } from '../../dtos/member-input.dto';
import { MemberDetailDto } from '../../dtos/member-response.dto';
import { MemberDetailAssembler } from '../../services/member-detail.assembler';
import { MEMBER_ENTITY } from '../../member-audit';

/** UC-03 — Alterar Estado (suspender, inactivar, reactivar). */
@Injectable()
export class ChangeMemberStatusUseCase {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly detail: MemberDetailAssembler,
  ) {}

  async execute(
    id: string,
    dto: ChangeMemberStatusDto,
    meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    const now = this.clock.now();
    const { member } = await this.detail.load(id);

    // UC-03 A1 — não se inactiva com pagamentos por confirmar.
    if (dto.status === MemberStatus.INACTIVE) {
      const pending = await this.members.countPayments(id, [
        PaymentStatus.PENDING,
      ]);
      if (pending > 0) throw new MemberHasPendingPaymentsError(pending);
    }

    const change = member.changeStatus(
      {
        changeId: randomUUID(),
        to: dto.status,
        effectiveDate:
          dto.effectiveDate ?? formatCalendarDate(luandaToday(now)),
        reason: dto.reason,
        inactivationCause: dto.inactivationCause ?? null,
        changedBy: meta.actorName,
      },
      now,
    );
    await this.members.addStatusChange(member, change);

    await this.audit.record({
      action: 'MEMBER_STATUS_CHANGED',
      entityType: MEMBER_ENTITY,
      entityId: id,
      meta,
      details: {
        from: change.from,
        to: change.to,
        effectiveDate: formatCalendarDate(change.effectiveDate),
        reason: change.reason,
        inactivationCause: change.inactivationCause,
      },
    });
    // TODO(UC-18): notificar o associado (excepto se a causa for falecimento).
    // TODO(UC-04): inactivo → desactivar a conta do portal e terminar sessões.
    // TODO(UC-07): ao inactivar, opção de isentar as quotas em aberto (hoje: mantêm-se como dívida).

    return this.detail.loadDetail(id);
  }
}
