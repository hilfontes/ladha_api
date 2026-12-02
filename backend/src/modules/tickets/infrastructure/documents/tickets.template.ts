import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  escapeHtml as e,
  formatDateTime,
  formatMemberNumber,
  formatPhone,
  ladhaLogoDataUri,
  ORGANIZATION,
} from '@/shared/infrastructure/documents/document-helpers';
import {
  SalesListDocument,
  TicketsDocument,
} from '../../application/ports/ticket-documents.port';

const kz = (value: number) =>
  value === 0 ? 'Gratuito' : Money.fromKwanza(value).format();

const LUANDA = { timeZone: 'Africa/Luanda' } as const;

/** "Sábado, 13 de dezembro de 2026, 19:00–23:30" */
function when(startsAt: Date | null, endsAt: Date | null): string {
  if (!startsAt) return 'Data a anunciar';
  const day = new Intl.DateTimeFormat('pt-AO', {
    ...LUANDA,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(startsAt);
  const time = (d: Date) =>
    new Intl.DateTimeFormat('pt-AO', {
      ...LUANDA,
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  const sameDay =
    endsAt &&
    new Intl.DateTimeFormat('en-CA', LUANDA).format(startsAt) ===
      new Intl.DateTimeFormat('en-CA', LUANDA).format(endsAt);
  const capitalized = day.charAt(0).toUpperCase() + day.slice(1);
  return `${capitalized}, ${time(startsAt)}${sameDay ? `–${time(endsAt)}` : ''}`;
}

export const TICKET_NOTE =
  'Ingresso pessoal e intransmissível sujeito às condições da actividade. Comprovativo de compra — não requer validação à entrada.';

/**
 * ECR-20a — ingressos em A4 (dois por linha, seis por página). Sem QR de
 * check-in: o nº serve apenas de referência (UC-14).
 */
export function ticketsHtml(doc: TicketsDocument): string {
  const logo = ladhaLogoDataUri();
  const { location, city } = doc.activity;
  const place =
    city && !location.toLowerCase().includes(city.toLowerCase())
      ? [location, city].filter(Boolean).join(' — ')
      : location;
  const cards = doc.tickets
    .map(
      (ticket) => `<article class="ticket">
  <div class="stub">
    <img src="${logo}" alt="LADHA">
    <p class="number">${e(ticket.number)}</p>
  </div>
  <div class="body">
    <h2>${e(doc.activity.title)}</h2>
    <p class="when">${e(when(doc.activity.startsAt, doc.activity.endsAt))}</p>
    <p class="where">${e(place)}</p>
    <dl>
      <div><dt>Tipo</dt><dd>${e(ticket.typeName)}</dd></div>
      <div><dt>Preço</dt><dd>${e(kz(ticket.price))}</dd></div>
      <div><dt>Comprador</dt><dd>${e(doc.buyerName)}</dd></div>
      <div><dt>Recibo</dt><dd>${e(doc.receiptNumber ?? '— (gratuito)')}</dd></div>
    </dl>
    <p class="note">${e(TICKET_NOTE)}</p>
  </div>
</article>`,
    )
    .join('');

  return `<!doctype html>
<html lang="pt-AO"><head><meta charset="utf-8"><title>Ingressos — ${e(doc.activity.title)}</title>
<style>
  @page { size: A4; margin: 10mm; }
  body { font-family: Arial, sans-serif; color: #14213d; margin: 0; font-size: 8.5pt; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }
  .ticket { display: flex; border: 1.2px solid #0965b2; border-radius: 3mm; overflow: hidden; height: 66mm; page-break-inside: avoid; }
  .stub { width: 24mm; background: #0965b2; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: space-between; padding: 4mm 2mm; border-right: 1.5px dashed #fff; }
  .stub img { width: 19mm; background: #fff; border-radius: 1.5mm; padding: 1mm; }
  .number { writing-mode: vertical-rl; transform: rotate(180deg); font-weight: bold; font-size: 10pt; letter-spacing: .5px; margin: 0; }
  .body { flex: 1; padding: 4mm; display: flex; flex-direction: column; }
  h2 { font-size: 11pt; margin: 0 0 1.5mm; color: #8e1f54; line-height: 1.2; }
  .when { margin: 0; font-weight: bold; }
  .where { margin: .5mm 0 2.5mm; color: #5b6b84; }
  dl { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5mm 3mm; margin: 0; }
  dt { color: #5b6b84; font-size: 7pt; text-transform: uppercase; }
  dd { margin: 0; font-weight: bold; }
  .note { margin-top: auto; font-size: 6.5pt; color: #5b6b84; border-top: 1px solid #e3e8f1; padding-top: 1.5mm; }
</style></head><body>
<div class="grid">${cards}</div>
</body></html>`;
}

/** ECR-19 — lista de compradores (A4 horizontal). */
export function salesListHtml(doc: SalesListDocument): string {
  const rows = doc.rows
    .map(
      (r) => `<tr>
  <td>${e(r.buyerName)}${r.memberNumber !== null ? `<br><span class="muted">Nº ${formatMemberNumber(r.memberNumber)}</span>` : ''}</td>
  <td class="nowrap">${e(formatPhone(r.phone))}</td>
  <td>${e(r.items)}</td>
  <td class="num">${r.quantity}</td>
  <td>${e(r.stateLabel)}</td>
  <td class="tickets">${e(r.ticketNumbers.join(', '))}</td>
  <td class="check"></td>
</tr>`,
    )
    .join('');
  const total = doc.rows.reduce((sum, r) => sum + r.quantity, 0);
  return `<!doctype html>
<html lang="pt-AO"><head><meta charset="utf-8"><title>Ingressos vendidos — ${e(doc.activityTitle)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: Arial, sans-serif; color: #14213d; font-size: 8.5pt; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0965b2; padding-bottom: 3mm; }
  header img { height: 13mm; }
  h1 { font-size: 14pt; margin: 0; text-align: right; }
  .meta { color: #5b6b84; margin: 3mm 0; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #eef2f8; text-align: left; padding: 2mm; font-size: 8pt; }
  td { padding: 1.6mm 2mm; border-bottom: 1px solid #e3e8f1; vertical-align: top; }
  tr { page-break-inside: avoid; }
  .num { text-align: right; }
  .nowrap { white-space: nowrap; }
  .muted { color: #5b6b84; font-size: 7.5pt; }
  .tickets { font-size: 7.5pt; }
  .check { width: 14mm; border-left: 1px solid #e3e8f1; }
</style></head><body>
<header>
  <img src="${ladhaLogoDataUri()}" alt="${e(ORGANIZATION.shortName)}">
  <div><h1>Ingressos vendidos</h1><div>${e(doc.activityTitle)}</div></div>
</header>
<p class="meta">${e(when(doc.startsAt, null))} · ${e(doc.location)} · ${total} ingressos · gerado em ${e(formatDateTime(doc.generatedAt))} · lista informal (sem validação à entrada)</p>
<table>
  <thead><tr><th>Comprador</th><th>Telefone</th><th>Ingressos</th><th class="num">Qtd.</th><th>Estado</th><th>Nº dos ingressos</th><th>Presença</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="7">Sem compras.</td></tr>'}</tbody>
</table>
</body></html>`;
}
