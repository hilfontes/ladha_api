import { Inject, Injectable } from '@nestjs/common';
import {
  type IPdfRenderer,
  PDF_RENDERER,
} from '@/shared/application/ports/pdf-renderer.port';
import { MEMBER_LABELS } from '../../application/member-labels';
import {
  IMemberDocuments,
  MemberExportRow,
  MemberFormDocument,
  MemberListDocumentMeta,
} from '../../application/ports/member-documents.port';
import {
  formatDate,
  formatDateTime,
  formatMemberNumber,
  formatPhone,
  ORGANIZATION,
} from '@/shared/infrastructure/documents/document-helpers';
import { toCsv } from '@/shared/infrastructure/documents/csv';
import { memberFormHtml } from './member-form.template';
import { duesLabel, memberListHtml } from './member-list.template';

@Injectable()
export class MemberDocumentsRenderer implements IMemberDocuments {
  constructor(@Inject(PDF_RENDERER) private readonly pdf: IPdfRenderer) {}

  renderFormPdf(document: MemberFormDocument): Promise<Buffer> {
    return this.pdf.fromHtml(memberFormHtml(document));
  }

  renderListPdf(
    rows: MemberExportRow[],
    meta: MemberListDocumentMeta,
  ): Promise<Buffer> {
    return this.pdf.fromHtml(memberListHtml(rows, meta), {
      landscape: true,
      footerText: `${ORGANIZATION.shortName} — Lista de associados — ${formatDateTime(meta.generatedAt)}`,
    });
  }

  renderListCsv(rows: MemberExportRow[], meta: MemberListDocumentMeta): Buffer {
    const header = [
      'Nº associado',
      'Nome',
      'Telefone',
      'Email',
      'Estado',
      'Situação profissional',
      'Província',
      'Município',
      'Data de admissão',
      'Quotas',
      'Meses em atraso',
      'Último pagamento confirmado',
      ...(meta.includeHealthData ? ['Ligação à causa'] : []),
    ];
    const lines = rows.map((r) => [
      formatMemberNumber(r.memberNumber),
      r.fullName,
      formatPhone(r.phone),
      r.email ?? '',
      MEMBER_LABELS.status[r.status],
      MEMBER_LABELS.occupation[r.occupation],
      r.provinceName,
      r.municipalityName,
      formatDate(r.admissionDate),
      duesLabel(r),
      String(r.dues.overdueMonths),
      r.lastConfirmedPaymentAt
        ? formatDateTime(new Date(r.lastConfirmedPaymentAt))
        : '',
      ...(meta.includeHealthData ? [(r.causeLinks ?? []).join(', ')] : []),
    ]);
    return toCsv(header, lines);
  }
}
