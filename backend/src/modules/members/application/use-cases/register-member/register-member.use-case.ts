import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { formatCalendarDate, luandaToday } from '@/shared/domain/calendar';
import { normalizeForSearch } from '@/shared/domain/text';
import { Member } from '../../../domain/entities/member.entity';
import {
  MemberNumberInUseError,
  PossibleDuplicateMemberError,
} from '../../../domain/errors/member.errors';
import {
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '../../../domain/interfaces/member-repository.interface';
import { CreateMemberDto } from '../../dtos/member-input.dto';
import { MemberDetailDto } from '../../dtos/member-response.dto';
import { toProfileInput } from '../../mappers/member-input.mapper';
import { MemberMapper } from '../../mappers/member.mapper';
import { MemberDetailAssembler } from '../../services/member-detail.assembler';
import { MEMBER_ENTITY } from '../../member-audit';
import { MemberIntegrityChecker } from '../../services/member-integrity.checker';

/** UC-01 — Registar Associado (Ficha de Associado). */
@Injectable()
export class RegisterMemberUseCase {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly integrity: MemberIntegrityChecker,
    private readonly detail: MemberDetailAssembler,
  ) {}

  async execute(
    dto: CreateMemberDto,
    meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    const now = this.clock.now();
    await this.integrity.assertValid(dto);

    const manualNumber = dto.migration?.memberNumber;
    if (
      manualNumber !== undefined &&
      (await this.members.isMemberNumberTaken(manualNumber))
    ) {
      throw new MemberNumberInUseError(manualNumber);
    }

    // 1. Regras da ficha (lança DomainValidationError com os erros por campo).
    const member = Member.register(
      {
        id: randomUUID(),
        memberNumber: manualNumber,
        profile: toProfileInput(dto),
        admissionDate:
          dto.admissionDate ?? formatCalendarDate(luandaToday(now)),
        legacy: dto.migration
          ? {
              joiningFeePaid: dto.migration.joiningFeePaid,
              duesPaidThrough: dto.migration.duesPaidThrough ?? null,
            }
          : undefined,
      },
      now,
    );

    // 2. UC-01 A2 — possíveis duplicados (mesmo nome e data de nascimento).
    const duplicates = await this.members.findByNameAndBirthDate(
      normalizeForSearch(member.fullName),
      member.profile.birthDate,
    );
    if (duplicates.length > 0 && !dto.acknowledgePossibleDuplicates) {
      throw new PossibleDuplicateMemberError(
        duplicates.map((d) => MemberMapper.toDuplicateMatch(d)),
      );
    }

    // 3. Nº sequencial só depois de tudo validado (sem buracos na numeração).
    if (!member.hasMemberNumber()) {
      member.assignMemberNumber(await this.members.nextMemberNumber());
    }
    await this.members.create(member);

    // 4. Auditoria (UC-A05).
    await this.audit.record({
      action: 'MEMBER_CREATED',
      entityType: MEMBER_ENTITY,
      entityId: member.id,
      meta,
      details: {
        memberNumber: member.memberNumber,
        migration: Boolean(dto.migration),
        fields: member.snapshot(),
      },
    });
    if (duplicates.length > 0) {
      await this.audit.record({
        action: 'MEMBER_DUPLICATE_WARNING_IGNORED',
        entityType: MEMBER_ENTITY,
        entityId: member.id,
        meta,
        details: {
          duplicates: duplicates.map((d) => ({
            id: d.id,
            memberNumber: d.memberNumber,
          })),
        },
      });
    }
    // TODO(UC-04): criar acesso ao portal e enviar o convite, se houver email.

    return this.detail.loadDetail(member.id);
  }
}
