import { Inject, Injectable } from '@nestjs/common';
import { parseCalendarDate } from '@/shared/domain/calendar';
import { normalizeForSearch } from '@/shared/domain/text';
import {
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '../../../domain/interfaces/member-repository.interface';
import { CheckDuplicatesDto } from '../../dtos/member-input.dto';
import { DuplicateMatchDto } from '../../dtos/member-response.dto';
import { MemberMapper } from '../../mappers/member.mapper';

/** UC-01 passo 5 — aviso antecipado de possíveis duplicados no formulário. */
@Injectable()
export class CheckMemberDuplicatesUseCase {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
  ) {}

  async execute(dto: CheckDuplicatesDto): Promise<DuplicateMatchDto[]> {
    const birthDate = parseCalendarDate(dto.birthDate);
    const name = normalizeForSearch(dto.fullName);
    if (!birthDate || name.length < 3) return [];
    const matches = await this.members.findByNameAndBirthDate(
      name,
      birthDate,
      dto.excludeId,
    );
    return matches.map((member) => MemberMapper.toDuplicateMatch(member));
  }
}
