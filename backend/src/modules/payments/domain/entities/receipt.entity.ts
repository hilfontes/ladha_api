import { PaymentMethod, ReceiptStatus } from '../enums/payment.enums';

/**
 * Conteúdo do recibo no momento da emissão (UC-12 passo 3). Imutável: as
 * alterações posteriores à ficha ou às configurações não mudam o recibo.
 */
export interface ReceiptSnapshot {
  number: string;
  issuedAt: string;
  organization: {
    name: string;
    shortName: string;
    address: string;
    contacts: string;
    nif: string | null;
    email: string | null;
  };
  payer: { memberNumber: number | null; name: string; phone: string | null };
  lines: Array<{ description: string; amount: number }>;
  subtotal: number;
  discount: number;
  /** Ex.: "Desconto anual (5%)". */
  discountLabel: string | null;
  total: number;
  totalInWords: string;
  payment: {
    method: PaymentMethod;
    methodLabel: string;
    /** AAAA-MM-DD */
    paidAt: string;
    reference: string | null;
    destinationAccount: string | null;
  };
  confirmedBy: string;
  confirmedAt: string;
  verificationCode: string;
}

/** Snapshot sem o nº (atribuído pelo repositório dentro da transacção). */
export type ReceiptSnapshotDraft = Omit<ReceiptSnapshot, 'number'>;

export interface ReceiptDraft {
  /** Ano civil da confirmação (numeração por ano). */
  year: number;
  issuedAt: Date;
  verificationCode: string;
  snapshot: ReceiptSnapshotDraft;
}

export interface ReceiptProps {
  id: string;
  paymentId: string;
  number: string;
  year: number;
  sequence: number;
  issuedAt: Date;
  verificationCode: string;
  snapshot: ReceiptSnapshot;
  status: ReceiptStatus;
  statusChangedAt: Date | null;
  statusReason: string | null;
}

/** Menção no recibo de uma compra convertida em donativo (UC-16, Q-14). */
export const DONATION_RECEIPT_NOTE = 'Valor convertido em donativo';

/** Alfabeto do código de verificação: sem 0/O, 1/I/L (leitura humana). */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export class Receipt {
  private constructor(private readonly props: ReceiptProps) {}

  static restore(props: ReceiptProps): Receipt {
    return new Receipt(props);
  }

  /** "RC 2026/000045" */
  static formatNumber(year: number, sequence: number): string {
    return `RC ${year}/${String(sequence).padStart(6, '0')}`;
  }

  /** Código de 8 caracteres a partir de bytes aleatórios. */
  static verificationCodeFrom(randomBytes: Uint8Array): string {
    if (randomBytes.length < 8) throw new RangeError('Need 8 random bytes');
    return Array.from(randomBytes.subarray(0, 8))
      .map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length])
      .join('');
  }

  static normalizeCode(code: string): string {
    return code.replace(/[\s-]/g, '').toUpperCase();
  }

  get id(): string {
    return this.props.id;
  }
  get paymentId(): string {
    return this.props.paymentId;
  }
  get number(): string {
    return this.props.number;
  }
  get issuedAt(): Date {
    return this.props.issuedAt;
  }
  get verificationCode(): string {
    return this.props.verificationCode;
  }
  get snapshot(): ReceiptSnapshot {
    return this.props.snapshot;
  }
  get status(): ReceiptStatus {
    return this.props.status;
  }
  get statusChangedAt(): Date | null {
    return this.props.statusChangedAt;
  }
  get statusReason(): string | null {
    return this.props.statusReason;
  }

  /** "Recibo_RC-2026-000045.pdf" */
  get fileName(): string {
    return `Recibo_${this.props.number.replace(/[ /]/g, '-')}.pdf`;
  }

  /** Iniciais do pagador para a verificação pública ("A. P. M."). */
  payerInitials(): string {
    return this.props.snapshot.payer.name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => `${part.charAt(0).toUpperCase()}.`)
      .join(' ');
  }
}
