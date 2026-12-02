import { Inject, Injectable } from '@nestjs/common';
import {
  type IPdfRenderer,
  PDF_RENDERER,
} from '@/shared/application/ports/pdf-renderer.port';
import { toCsv } from '@/shared/infrastructure/documents/csv';
import {
  formatDateTime,
  formatMemberNumber,
  ORGANIZATION,
} from '@/shared/infrastructure/documents/document-helpers';
import {
  ITicketDocuments,
  SalesListDocument,
  TicketsDocument,
} from '../../application/ports/ticket-documents.port';
import { salesListHtml, ticketsHtml } from './tickets.template';

@Injectable()
export class TicketDocumentsRenderer implements ITicketDocuments {
  constructor(@Inject(PDF_RENDERER) private readonly pdf: IPdfRenderer) {}

  renderTicketsPdf(doc: TicketsDocument): Promise<Buffer> {
    return this.pdf.fromHtml(ticketsHtml(doc), {
      footerText: `${ORGANIZATION.shortName} — Ingressos · ${doc.activity.title}`,
    });
  }

  renderSalesCsv(doc: SalesListDocument): Buffer {
    const header = [
      'Data da compra',
      'Comprador',
      'Nº associado',
      'Telefone',
      'Ingressos',
      'Quantidade',
      'Total (Kz)',
      'Estado',
      'Nº dos ingressos',
      'Nº recibo',
    ];
    const rows = doc.rows.map((r) => [
      formatDateTime(r.submittedAt),
      r.buyerName,
      r.memberNumber !== null ? formatMemberNumber(r.memberNumber) : '',
      r.phone ?? '',
      r.items,
      String(r.quantity),
      r.total.toFixed(2).replace('.', ','),
      r.stateLabel,
      r.ticketNumbers.join(' | '),
      r.receiptNumber ?? '',
    ]);
    return toCsv(header, rows);
  }

  renderSalesPdf(doc: SalesListDocument): Promise<Buffer> {
    return this.pdf.fromHtml(salesListHtml(doc), {
      landscape: true,
      footerText: `${ORGANIZATION.shortName} — Ingressos vendidos · gerado em ${formatDateTime(doc.generatedAt)}`,
    });
  }
}
