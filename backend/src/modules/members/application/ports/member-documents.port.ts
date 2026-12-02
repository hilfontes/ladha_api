import { StoredFile } from '@/shared/application/ports/file-storage.port';
import {
  MemberDetailDto,
  MemberListItemDto,
} from '../dtos/member-response.dto';

export interface MemberListDocumentMeta {
  generatedAt: Date;
  /** Filtros aplicados, já em texto legível ("Estado: Activo"). */
  filtersDescription: string[];
  includeHealthData: boolean;
}

/** Linha da exportação: dados da lista + (opcional) ligação à causa. */
export interface MemberExportRow extends MemberListItemDto {
  /** Só preenchido com includeHealthData (RN-09). */
  causeLinks: string[] | null;
}

export interface MemberFormDocument {
  member: MemberDetailDto;
  photo: StoredFile | null;
  generatedAt: Date;
}

/** Documentos dos associados: ficha (PDF, layout da ficha em papel) e lista (CSV/PDF). */
export interface IMemberDocuments {
  renderFormPdf(document: MemberFormDocument): Promise<Buffer>;
  renderListPdf(
    rows: MemberExportRow[],
    meta: MemberListDocumentMeta,
  ): Promise<Buffer>;
  renderListCsv(rows: MemberExportRow[], meta: MemberListDocumentMeta): Buffer;
}

export const MEMBER_DOCUMENTS = Symbol('IMemberDocuments');
