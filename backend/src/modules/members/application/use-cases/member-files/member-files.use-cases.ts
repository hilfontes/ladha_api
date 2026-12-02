import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import {
  FILE_STORAGE,
  type IFileStorage,
  StoredFile,
} from '@/shared/application/ports/file-storage.port';
import {
  IMAGE_PROCESSOR,
  type IImageProcessor,
} from '@/shared/application/ports/image-processor.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { Member } from '../../../domain/entities/member.entity';
import {
  InvalidMemberFileError,
  MemberFileKind,
  MemberFileNotFoundError,
} from '../../../domain/errors/member.errors';
import {
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '../../../domain/interfaces/member-repository.interface';
import { MemberDetailDto } from '../../dtos/member-response.dto';
import { MemberDetailAssembler } from '../../services/member-detail.assembler';
import { MEMBER_ENTITY } from '../../member-audit';

export interface UploadedFile {
  buffer: Buffer;
  size: number;
}

/** UC-01: fotografia JPG/PNG até 2 MB; ficha assinada PDF/JPG/PNG até 5 MB. */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_SIGNED_FORM_BYTES = 5 * 1024 * 1024;
const PHOTO_SIZE_PX = 400;
const PDF_MAGIC = Buffer.from('%PDF-');

function currentPath(member: Member, kind: MemberFileKind): string | null {
  return kind === 'photo' ? member.photoPath : member.signedFormPath;
}

function setPath(
  member: Member,
  kind: MemberFileKind,
  path: string | null,
): void {
  if (kind === 'photo') member.setPhotoPath(path);
  else member.setSignedFormPath(path);
}

const AUDIT_ACTION: Record<
  MemberFileKind,
  { updated: string; removed: string }
> = {
  photo: { updated: 'MEMBER_PHOTO_UPDATED', removed: 'MEMBER_PHOTO_REMOVED' },
  'signed-form': {
    updated: 'MEMBER_SIGNED_FORM_UPDATED',
    removed: 'MEMBER_SIGNED_FORM_REMOVED',
  },
};

/** Carrega a fotografia ou a ficha assinada (validadas pelo conteúdo real). */
@Injectable()
export class UploadMemberFileUseCase {
  private readonly logger = new Logger(UploadMemberFileUseCase.name);

  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    @Inject(IMAGE_PROCESSOR) private readonly images: IImageProcessor,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    private readonly detail: MemberDetailAssembler,
  ) {}

  async execute(
    id: string,
    kind: MemberFileKind,
    file: UploadedFile | undefined,
    meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    if (!file || file.size === 0)
      throw new InvalidMemberFileError('Escolha um ficheiro.');
    const { member } = await this.detail.load(id);

    const stored =
      kind === 'photo'
        ? await this.preparePhoto(file)
        : await this.prepareSignedForm(file);
    const path = `members/${id}/${kind}-${randomUUID()}.${stored.extension}`;
    await this.storage.put(path, stored.content, stored.contentType);

    const previous = currentPath(member, kind);
    setPath(member, kind, path);
    await this.members.update(member);
    if (previous) {
      await this.storage
        .delete(previous)
        .catch((error: unknown) =>
          this.logger.warn(
            `Could not delete file ${previous}: ${String(error)}`,
          ),
        );
    }

    await this.audit.record({
      action: AUDIT_ACTION[kind].updated,
      entityType: MEMBER_ENTITY,
      entityId: id,
      meta,
      details: {
        bytes: stored.content.length,
        contentType: stored.contentType,
      },
    });
    return this.detail.loadDetail(id);
  }

  private async preparePhoto(file: UploadedFile) {
    if (file.size > MAX_PHOTO_BYTES) {
      throw new InvalidMemberFileError(
        'A fotografia não pode ter mais de 2 MB.',
      );
    }
    const format = await this.images.detectFormat(file.buffer);
    if (format !== 'jpeg' && format !== 'png') {
      throw new InvalidMemberFileError('A fotografia tem de ser JPG ou PNG.');
    }
    // Redimensionada no servidor (UC-01 critério 7); EXIF/metadados removidos.
    const content = await this.images.toSquareJpeg(file.buffer, PHOTO_SIZE_PX);
    return { content, contentType: 'image/jpeg', extension: 'jpg' };
  }

  private async prepareSignedForm(file: UploadedFile) {
    if (file.size > MAX_SIGNED_FORM_BYTES) {
      throw new InvalidMemberFileError(
        'A ficha assinada não pode ter mais de 5 MB.',
      );
    }
    if (file.buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      return {
        content: file.buffer,
        contentType: 'application/pdf',
        extension: 'pdf',
      };
    }
    const format = await this.images.detectFormat(file.buffer);
    if (format === 'jpeg')
      return {
        content: file.buffer,
        contentType: 'image/jpeg',
        extension: 'jpg',
      };
    if (format === 'png')
      return {
        content: file.buffer,
        contentType: 'image/png',
        extension: 'png',
      };
    throw new InvalidMemberFileError(
      'A ficha assinada tem de ser PDF, JPG ou PNG.',
    );
  }
}

@Injectable()
export class RemoveMemberFileUseCase {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    private readonly detail: MemberDetailAssembler,
  ) {}

  async execute(
    id: string,
    kind: MemberFileKind,
    meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    const { member } = await this.detail.load(id);
    const path = currentPath(member, kind);
    if (!path) throw new MemberFileNotFoundError(kind);

    setPath(member, kind, null);
    await this.members.update(member);
    await this.storage.delete(path);
    await this.audit.record({
      action: AUDIT_ACTION[kind].removed,
      entityType: MEMBER_ENTITY,
      entityId: id,
      meta,
    });
    return this.detail.loadDetail(id);
  }
}

@Injectable()
export class GetMemberFileUseCase {
  constructor(
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    private readonly detail: MemberDetailAssembler,
  ) {}

  async execute(id: string, kind: MemberFileKind): Promise<StoredFile> {
    const { member } = await this.detail.load(id);
    const path = currentPath(member, kind);
    const file = path ? await this.storage.get(path) : null;
    if (!file) throw new MemberFileNotFoundError(kind);
    return file;
  }
}
