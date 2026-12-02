import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import {
  PaginatedResponse,
  toPaginatedResponse,
} from '@/shared/application/pagination';
import { HistoryQueryDto } from '../../dtos/member-query.dto';
import { AuditEntryDto } from '../../dtos/member-response.dto';
import { MemberDetailAssembler } from '../../services/member-detail.assembler';
import { MEMBER_ENTITY } from '../../member-audit';

/** UC-02/UC-03 — separador "Histórico": auditoria filtrada ao associado. */
@Injectable()
export class GetMemberHistoryUseCase {
  constructor(
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    private readonly detail: MemberDetailAssembler,
  ) {}

  async execute(
    id: string,
    query: HistoryQueryDto,
  ): Promise<PaginatedResponse<AuditEntryDto>> {
    await this.detail.load(id); // 404 se não existir
    const page = { page: query.page, limit: query.limit };
    const result = await this.audit.findByEntity(MEMBER_ENTITY, id, page);
    return toPaginatedResponse(
      {
        items: result.items.map((entry) => ({
          id: entry.id,
          occurredAt: entry.occurredAt.toISOString(),
          action: entry.action,
          actorName: entry.actorName,
          ipAddress: entry.ipAddress,
          details: entry.details,
        })),
        total: result.total,
      },
      page,
    );
  }
}
