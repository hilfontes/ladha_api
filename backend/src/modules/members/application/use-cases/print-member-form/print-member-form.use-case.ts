import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import {
  FILE_STORAGE,
  type IFileStorage,
} from '@/shared/application/ports/file-storage.port';
import { RequestMeta } from '@/shared/application/request-meta';
import {
  type IMemberDocuments,
  MEMBER_DOCUMENTS,
} from '../../ports/member-documents.port';
import { MemberDetailAssembler } from '../../services/member-detail.assembler';
import { ExportedFile } from '../export-members/export-members.use-case';
import { MEMBER_ENTITY } from '../../member-audit';

/** UC-02 A2 — PDF da ficha com o layout da ficha em papel. */
@Injectable()
export class PrintMemberFormUseCase {
  constructor(
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    @Inject(MEMBER_DOCUMENTS) private readonly documents: IMemberDocuments,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly detail: MemberDetailAssembler,
  ) {}

  async execute(id: string, meta: RequestMeta): Promise<ExportedFile> {
    const record = await this.detail.load(id);
    const member = await this.detail.toDetail(record);
    const photo = record.member.photoPath
      ? await this.storage.get(record.member.photoPath)
      : null;

    const content = await this.documents.renderFormPdf({
      member,
      photo,
      generatedAt: this.clock.now(),
    });
    await this.audit.record({
      action: 'MEMBER_FORM_PRINTED',
      entityType: MEMBER_ENTITY,
      entityId: id,
      meta,
    });
    return {
      filename: `ficha-associado-${String(member.memberNumber).padStart(6, '0')}.pdf`,
      contentType: 'application/pdf',
      content,
    };
  }
}
