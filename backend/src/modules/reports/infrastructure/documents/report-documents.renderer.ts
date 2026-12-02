import { Inject, Injectable } from '@nestjs/common';
import {
  type IPdfRenderer,
  PDF_RENDERER,
} from '@/shared/application/ports/pdf-renderer.port';
import { csvCell } from '@/shared/infrastructure/documents/csv';
import {
  formatDateTime,
  ORGANIZATION,
} from '@/shared/infrastructure/documents/document-helpers';
import { IReportDocuments } from '../../application/ports/report-documents.port';
import { ReportResult } from '../../application/report.types';
import { formatCell, reportHtml } from './report.template';

const SEPARATOR = ';';
const BOM = '﻿';

@Injectable()
export class ReportDocumentsRenderer implements IReportDocuments {
  constructor(@Inject(PDF_RENDERER) private readonly pdf: IPdfRenderer) {}

  renderPdf(report: ReportResult): Promise<Buffer> {
    return this.pdf.fromHtml(reportHtml(report), {
      landscape: report.landscape,
      footerText: `${ORGANIZATION.shortName} — ${report.title} · gerado em ${formatDateTime(report.generatedAt)}`,
    });
  }

  /** CSV (";" e BOM, como as outras exportações): cabeçalho com filtros, depois cada secção. */
  renderCsv(report: ReportResult): Buffer {
    const lines: string[][] = [
      [report.title],
      [`Gerado em ${formatDateTime(report.generatedAt)}`],
      ...report.filters.map((f) => [`${f.label}: ${f.value}`]),
    ];
    for (const s of report.sections) {
      lines.push([]);
      if (s.title) lines.push([s.title]);
      lines.push(s.columns.map((c) => c.label));
      for (const row of s.rows) {
        lines.push(
          s.columns.map((c) => formatCell(row[c.key] ?? null, c.kind, 'csv')),
        );
      }
      if (s.totals) {
        lines.push(
          s.columns.map((c) =>
            formatCell(
              s.totals?.[c.key] ?? null,
              c.kind === 'dues' ? 'money' : c.kind,
              'csv',
            ),
          ),
        );
      }
    }
    const csv = lines
      .map((cells) => cells.map(csvCell).join(SEPARATOR))
      .join('\r\n');
    return Buffer.from(BOM + csv + '\r\n', 'utf8');
  }
}
