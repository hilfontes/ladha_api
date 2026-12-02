import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as QRCode from 'qrcode';
import { EnvironmentVariables } from '@/config/env.validation';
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
import { IReceiptDocuments } from '../../application/ports/receipt-documents.port';
import { PAYMENT_LABELS } from '../../application/payment-labels';
import { Receipt } from '../../domain/entities/receipt.entity';
import { ReceiptListItem } from '../../domain/interfaces/payment-repository.interface';
import { receiptHtml } from './receipt.template';

@Injectable()
export class ReceiptDocumentsRenderer implements IReceiptDocuments {
  private readonly publicAppUrl: string;

  constructor(
    @Inject(PDF_RENDERER) private readonly pdf: IPdfRenderer,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.publicAppUrl = config
      .get('PUBLIC_APP_URL', { infer: true })
      .replace(/\/+$/, '');
  }

  verifyUrl(code: string): string {
    return `${this.publicAppUrl}/verificar-recibo?codigo=${encodeURIComponent(code)}`;
  }

  async renderPdf(receipt: Receipt): Promise<Buffer> {
    const verifyUrl = this.verifyUrl(receipt.verificationCode);
    const qrDataUri = await QRCode.toDataURL(verifyUrl, {
      margin: 1,
      width: 240,
      errorCorrectionLevel: 'M',
    });
    return this.pdf.fromHtml(
      receiptHtml({
        snapshot: receipt.snapshot,
        status: receipt.status,
        statusChangedAt: receipt.statusChangedAt,
        statusReason: receipt.statusReason,
        qrDataUri,
        verifyUrl,
      }),
      { footerText: `${ORGANIZATION.shortName} — Recibo ${receipt.number}` },
    );
  }

  renderListCsv(items: ReceiptListItem[]): Buffer {
    const header = [
      'Nº recibo',
      'Emitido em',
      'Estado',
      'Nº associado',
      'Pagador',
      'Descrição',
      'Método',
      'Referência',
      'Total (Kz)',
      'Confirmado por',
    ];
    const rows = items.map(({ receipt }) => {
      const s = receipt.snapshot;
      return [
        receipt.number,
        formatDateTime(receipt.issuedAt),
        PAYMENT_LABELS.receiptStatus[receipt.status],
        s.payer.memberNumber !== null
          ? formatMemberNumber(s.payer.memberNumber)
          : '',
        s.payer.name,
        s.lines.map((line) => line.description).join(' | '),
        s.payment.methodLabel,
        s.payment.reference ?? '',
        s.total.toFixed(2).replace('.', ','),
        s.confirmedBy,
      ];
    });
    return toCsv(header, rows);
  }
}
