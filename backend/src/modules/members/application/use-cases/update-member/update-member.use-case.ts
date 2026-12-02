import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';
import { FieldChange } from '../../../domain/entities/member.entity';
import {
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '../../../domain/interfaces/member-repository.interface';
import { UpdateMemberDto } from '../../dtos/member-input.dto';
import { MemberDetailDto } from '../../dtos/member-response.dto';
import { toProfileInput } from '../../mappers/member-input.mapper';
import { MemberDetailAssembler } from '../../services/member-detail.assembler';
import { MemberIntegrityChecker } from '../../services/member-integrity.checker';
import { MEMBER_ENTITY } from '../../member-audit';

/** UC-03 — Editar Ficha. A auditoria guarda os valores antes/depois. */
@Injectable()
export class UpdateMemberUseCase {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly integrity: MemberIntegrityChecker,
    private readonly detail: MemberDetailAssembler,
  ) {}

  async execute(
    id: string,
    dto: UpdateMemberDto,
    meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    const now = this.clock.now();
    const { member } = await this.detail.load(id);
    await this.integrity.assertValid(dto, id);

    const changes: FieldChange[] = member.updateProfile(
      toProfileInput(dto),
      now,
    );

    if (dto.admissionDate) {
      const confirmed = await this.members.countPayments(id, [
        PaymentStatus.CONFIRMED,
      ]);
      const change = member.changeAdmissionDate(
        dto.admissionDate,
        now,
        confirmed > 0,
      );
      if (change) changes.push(change);
    }

    if (changes.length > 0) {
      await this.members.update(member);
      await this.audit.record({
        action: 'MEMBER_UPDATED',
        entityType: MEMBER_ENTITY,
        entityId: id,
        meta,
        details: { changes },
      });
      // TODO(UC-18/UC-04 A3): se o email mudou, notificar o email antigo e o novo.
    }

    return this.detail.loadDetail(id);
  }
}
