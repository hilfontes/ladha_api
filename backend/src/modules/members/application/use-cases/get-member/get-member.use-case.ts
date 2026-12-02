import { Injectable } from '@nestjs/common';
import { MemberDetailDto } from '../../dtos/member-response.dto';
import { MemberDetailAssembler } from '../../services/member-detail.assembler';

/** UC-02 — Detalhe do Associado. */
@Injectable()
export class GetMemberUseCase {
  constructor(private readonly detail: MemberDetailAssembler) {}

  execute(id: string): Promise<MemberDetailDto> {
    return this.detail.loadDetail(id);
  }
}
