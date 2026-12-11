import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import {
  PaginatedResponse,
  toPaginatedResponse,
} from '@/shared/application/pagination';
import { parseCalendarDate } from '@/shared/domain/calendar';
import { Member } from '../../../domain/entities/member.entity';
import { MemberDuesStatus } from '../../../domain/enums/member-status.enum';
import {
  DUES_POLICY,
  type IMemberRepository,
  MEMBER_REPOSITORY,
  MemberRecord,
  MemberSearchCriteria,
} from '../../../domain/interfaces/member-repository.interface';
import { DuesPolicy } from '../../../domain/value-objects/dues-policy.vo';
import {
  ListMembersQueryDto,
  MemberFiltersDto,
} from '../../dtos/member-query.dto';
import { MemberListItemDto } from '../../dtos/member-response.dto';
import { MemberMapper } from '../../mappers/member.mapper';

/** UC-02 — Consultar e Pesquisar Associados. */
@Injectable()
export class ListMembersUseCase {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(DUES_POLICY) private readonly policy: DuesPolicy,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(
    query: ListMembersQueryDto,
  ): Promise<PaginatedResponse<MemberListItemDto>> {
    const now = this.clock.now();
    const page = { page: query.page, limit: query.limit };
    const criteria = toSearchCriteria(query);

    let result: { items: MemberRecord[]; total: number };
    if (query.duesStatus) {
      // A situação de quotas é calculada no domínio (calendário de Luanda,
      // suspensões), por isso filtra-se e pagina-se aqui.
      const all = (await this.members.findAllMatching(criteria)).filter(
        (record) =>
          matchesDuesStatus(record.member, query.duesStatus!, now, this.policy),
      );
      const start = (page.page - 1) * page.limit;
      result = {
        items: all.slice(start, start + page.limit),
        total: all.length,
      };
    } else {
      result = await this.members.findPage(criteria, page);
    }

    return toPaginatedResponse(
      {
        items: result.items.map((record) =>
          MemberMapper.toListItem(record, now, this.policy),
        ),
        total: result.total,
      },
      page,
    );
  }
}

export function toSearchCriteria(
  filters: MemberFiltersDto,
): MemberSearchCriteria {
  return {
    search: filters.search || undefined,
    status: filters.status,
    occupation: filters.occupation,
    causeLink: filters.causeLink,
    clinicalSeverity: filters.clinicalSeverity,
    provinceId: filters.provinceId,
    municipalityId: filters.municipalityId,
    admittedFrom: filters.admittedFrom
      ? (parseCalendarDate(filters.admittedFrom) ?? undefined)
      : undefined,
    admittedTo: filters.admittedTo
      ? (parseCalendarDate(filters.admittedTo) ?? undefined)
      : undefined,
  };
}

export function matchesDuesStatus(
  member: Member,
  status: MemberDuesStatus,
  now: Date,
  policy: DuesPolicy,
): boolean {
  const dues = member.duesSituation(now, policy);
  switch (status) {
    case MemberDuesStatus.UP_TO_DATE:
      return dues.isUpToDate;
    case MemberDuesStatus.IN_ARREARS:
      return dues.overdueMonths > 0;
    case MemberDuesStatus.JOINING_FEE_DUE:
      return !dues.joiningFeePaid;
  }
}
