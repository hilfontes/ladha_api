import { Inject, Injectable, Logger } from '@nestjs/common';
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
import { cleanText } from '@/shared/domain/text';
import {
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '../../../domain/interfaces/member-repository.interface';
import { DeleteMemberDto } from '../../dtos/member-input.dto';
import { MemberDetailAssembler } from '../../services/member-detail.assembler';
import { MEMBER_ENTITY } from '../../member-audit';

/**
 * UC-03 A4 — eliminar um associado criado por erro (< 24 h, sem pagamentos).
 * A auditoria guarda a ficha completa e o motivo.
 * TODO(UC-A01): restringir ao perfil Super Admin.
 */
@Injectable()
export class DeleteMemberUseCase {
  private readonly logger = new Logger(DeleteMemberUseCase.name);

  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly detail: MemberDetailAssembler,
  ) {}

  async execute(
    id: string,
    dto: DeleteMemberDto,
    meta: RequestMeta,
  ): Promise<void> {
    const { member } = await this.detail.load(id);
    const hasPayments = (await this.members.countPayments(id)) > 0;
    member.assertCanBeDeleted(this.clock.now(), hasPayments);

    await this.members.delete(id);
    await this.audit.record({
      action: 'MEMBER_DELETED',
      entityType: MEMBER_ENTITY,
      entityId: id,
      meta,
      details: { reason: cleanText(dto.reason), fields: member.snapshot() },
    });

    // Os ficheiros apagam-se depois: uma falha aqui não deve repor o associado.
    for (const path of [member.photoPath, member.signedFormPath]) {
      if (!path) continue;
      await this.storage
        .delete(path)
        .catch((error: unknown) =>
          this.logger.warn(`Could not delete file ${path}: ${String(error)}`),
        );
    }
  }
}
