import {
  escapeHtml as e,
  formatDate,
  formatDateTime,
  formatMemberNumber,
  formatPhone,
  ladhaLogoDataUri,
} from '@/shared/infrastructure/documents/document-helpers';
import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  DONATION_RECEIPT_NOTE,
  ReceiptSnapshot,
} from '../../domain/entities/receipt.entity';
import { ReceiptStatus } from '../../domain/enums/payment.enums';

export interface ReceiptDocument {
  snapshot: ReceiptSnapshot;
  status: ReceiptStatus;
  statusChangedAt: Date | null;
  statusReason: string | null;
  /** QR code (data URI) que abre a página pública de verificação. */
  qrDataUri: string;
  verifyUrl: string;
}

const kz = (value: number) => Money.fromKwanza(value).format();

const WATERMARK: Partial<Record<ReceiptStatus, string>> = {
  [ReceiptStatus.VOIDED]: 'ANULADO',
  [ReceiptStatus.REFUNDED]: 'REEMBOLSADO',
};

/**
 * Recibo (ECR-15a) em HTML para A4, gerado só a partir do snapshot imutável
 * (UC-12 critério 3). O layout é de uma coluna e lê-se também num telemóvel.
 */
export function receiptHtml(doc: ReceiptDocument): string {
  const s = doc.snapshot;
  const org = s.organization;
  const watermark = WATERMARK[doc.status];
  const orgLines = [
    org.address,
    org.contacts,
    org.email,
    org.nif ? `NIF ${org.nif}` : null,
  ]
    .filter(Boolean)
    .map((line) => `<div>${e(line)}</div>`)
    .join('');

  const payerRows = [
    s.payer.memberNumber !== null
      ? ['Nº de associado', formatMemberNumber(s.payer.memberNumber)]
      : null,
    ['Nome', s.payer.name],
    s.payer.phone ? ['Telefone', formatPhone(s.payer.phone)] : null,
  ]
    .filter((row): row is string[] => row !== null)
    .map(([k, v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`)
    .join('');

  const lineRows = s.lines
    .map(
      (line) =>
        `<tr><td>${e(line.description)}</td><td class="num">${e(kz(line.amount))}</td></tr>`,
    )
    .join('');

  const paymentRows = [
    ['Método', s.payment.methodLabel],
    ['Data do pagamento', formatDate(s.payment.paidAt)],
    s.payment.reference ? ['Referência', s.payment.reference] : null,
    s.payment.destinationAccount
      ? ['Conta de destino', s.payment.destinationAccount]
      : null,
  ]
    .filter((row): row is string[] => row !== null)
    .map(([k, v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`)
    .join('');

  const statusNote = receiptStatusNote(doc);

  return `<!doctype html>
<html lang="pt-AO"><head><meta charset="utf-8"><title>Recibo ${e(s.number)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1d2433; font-size: 10.5pt; margin: 0; }
  .page { position: relative; max-width: 180mm; margin: 0 auto; }
  header { display: flex; gap: 6mm; align-items: center; border-bottom: 3px solid #0965B2; padding-bottom: 4mm; }
  header img { height: 20mm; }
  header .org { flex: 1; font-size: 8.5pt; color: #3c4658; line-height: 1.45; }
  header .org .name { font-size: 11pt; font-weight: bold; color: #63123B; margin-bottom: 1mm; }
  .title { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 2mm; margin: 6mm 0 4mm; }
  .title h1 { margin: 0; font-size: 17pt; letter-spacing: .5px; }
  .title h1 span { color: #0965B2; }
  .title .date { color: #3c4658; }
  h2 { font-size: 9pt; text-transform: uppercase; letter-spacing: .8px; color: #8E1F54; margin: 6mm 0 2mm; }
  table { width: 100%; border-collapse: collapse; }
  .kv th { text-align: left; font-weight: normal; color: #5b6578; width: 40mm; padding: 1.2mm 0; vertical-align: top; }
  .kv td { padding: 1.2mm 0; font-weight: bold; }
  .lines th { text-align: left; font-size: 8.5pt; color: #5b6578; border-bottom: 1px solid #c8ced8; padding: 1.5mm 0; }
  .lines td { padding: 1.8mm 0; border-bottom: 1px solid #eceff3; }
  .num { text-align: right; white-space: nowrap; }
  .totals { margin-top: 2mm; }
  .totals td { padding: 1mm 0; }
  .totals .grand td { font-size: 13pt; font-weight: bold; border-top: 2px solid #1d2433; padding-top: 2mm; }
  .words { margin-top: 2mm; font-style: italic; color: #3c4658; }
  .confirm { margin-top: 6mm; padding: 3mm 4mm; background: #eef5fc; border-left: 3px solid #0965B2; }
  .verify { display: flex; gap: 5mm; align-items: center; margin-top: 6mm; }
  .verify img { width: 28mm; height: 28mm; }
  .verify .code { font-family: 'Courier New', monospace; font-size: 15pt; font-weight: bold; letter-spacing: 2px; }
  .verify .url { font-size: 8pt; color: #5b6578; word-break: break-all; }
  footer { margin-top: 10mm; padding-top: 3mm; border-top: 1px solid #c8ced8; font-size: 7.5pt; color: #5b6578; line-height: 1.4; }
  .watermark { position: fixed; top: 38%; left: 0; right: 0; text-align: center; transform: rotate(-28deg);
               font-size: 76pt; font-weight: bold; color: rgba(180, 21, 39, .16); letter-spacing: 8px; pointer-events: none; }
  .status-note { margin-top: 4mm; padding: 3mm 4mm; border: 1.5px solid #B41527; color: #B41527; border-radius: 1.5mm; }
  .status-note.donation { border-color: #0965B2; color: #0965B2; }
</style></head>
<body><div class="page">
  ${watermark ? `<div class="watermark">${e(watermark)}</div>` : ''}
  <header>
    <img src="${ladhaLogoDataUri()}" alt="LADHA">
    <div class="org"><div class="name">${e(org.name)}</div>${orgLines}</div>
  </header>

  <div class="title">
    <h1>RECIBO Nº <span>${e(s.number)}</span></h1>
    <div class="date">Emitido em ${e(formatDateTime(new Date(s.issuedAt)))}</div>
  </div>
  ${statusNote}

  <h2>Pagador</h2>
  <table class="kv">${payerRows}</table>

  <h2>Descrição</h2>
  <table class="lines">
    <thead><tr><th>Descrição</th><th class="num">Valor</th></tr></thead>
    <tbody>${lineRows}</tbody>
  </table>
  <table class="totals">
    <tr><td>Subtotal</td><td class="num">${e(kz(s.subtotal))}</td></tr>
    ${s.discount > 0 ? `<tr><td>${e(s.discountLabel ?? 'Desconto')}</td><td class="num">−${e(kz(s.discount))}</td></tr>` : ''}
    <tr class="grand"><td>Total</td><td class="num">${e(kz(s.total))}</td></tr>
  </table>
  <div class="words">${e(s.totalInWords)}</div>

  <h2>Pagamento</h2>
  <table class="kv">${paymentRows}</table>

  <div class="confirm">Pagamento confirmado por <strong>${e(s.confirmedBy)}</strong> em ${e(formatDateTime(new Date(s.confirmedAt)))}</div>

  <div class="verify">
    <img src="${doc.qrDataUri}" alt="QR de verificação">
    <div>
      <div>Código de verificação</div>
      <div class="code">${e(s.verificationCode)}</div>
      <div class="url">Verifique a autenticidade em ${e(doc.verifyUrl)}</div>
    </div>
  </div>

  <footer>
    Documento processado por computador.<br>
    ${e(org.name)} — ${e(org.address)}
  </footer>
</div></body></html>`;
}

/** Marca do estado: "ANULADO em …", "REEMBOLSADO em DD/MM/AAAA" ou o donativo (UC-16). */
function receiptStatusNote(doc: ReceiptDocument): string {
  const at = doc.statusChangedAt;
  if (!at) return '';
  if (doc.status === ReceiptStatus.VOIDED) {
    return `<div class="status-note"><strong>ANULADO</strong> em ${e(formatDateTime(at))}${doc.statusReason ? ` — ${e(doc.statusReason)}` : ''}</div>`;
  }
  if (doc.status === ReceiptStatus.REFUNDED) {
    return `<div class="status-note"><strong>REEMBOLSADO em ${e(formatLuandaDay(at))}</strong>${doc.statusReason ? ` — ${e(doc.statusReason)}` : ''}</div>`;
  }
  if (doc.statusReason === DONATION_RECEIPT_NOTE) {
    return `<div class="status-note donation"><strong>${e(DONATION_RECEIPT_NOTE)}</strong>, com a concordância do comprador, em ${e(formatLuandaDay(at))}.</div>`;
  }
  return '';
}

function formatLuandaDay(date: Date): string {
  return new Intl.DateTimeFormat('pt-AO', {
    timeZone: 'Africa/Luanda',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}
