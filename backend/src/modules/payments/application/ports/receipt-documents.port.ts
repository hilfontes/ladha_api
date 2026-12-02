import { Receipt } from '../../domain/entities/receipt.entity';
import { ReceiptListItem } from '../../domain/interfaces/payment-repository.interface';

/** Documentos dos recibos (UC-12): PDF a partir do snapshot e lista em CSV. */
export interface IReceiptDocuments {
  renderPdf(receipt: Receipt): Promise<Buffer>;
  renderListCsv(items: ReceiptListItem[]): Buffer;
  /** Página pública de verificação (UC-12 A3) para o código indicado. */
  verifyUrl(code: string): string;
}

export const RECEIPT_DOCUMENTS = Symbol('IReceiptDocuments');
