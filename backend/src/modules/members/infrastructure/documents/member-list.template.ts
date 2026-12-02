import { MEMBER_LABELS } from '../../application/member-labels';
import {
  MemberExportRow,
  MemberListDocumentMeta,
} from '../../application/ports/member-documents.port';
import {
  escapeHtml as e,
  formatDate,
  formatDateTime,
  formatMemberNumber,
  formatPhone,
  ladhaLogoDataUri,
  ORGANIZATION,
} from '@/shared/infrastructure/documents/document-helpers';

export function duesLabel(row: MemberExportRow): string {
  if (row.dues.overdueMonths > 0) {
    return `Em atraso · ${row.dues.overdueMonths} ${row.dues.overdueMonths === 1 ? 'mês' : 'meses'}`;
  }
  if (row.dues.joiningFeeOverdue) return 'Jóia por pagar';
  return 'Em dia';
}

/** Lista de associados (R-01) em A4 horizontal. */
export function memberListHtml(
  rows: MemberExportRow[],
  meta: MemberListDocumentMeta,
): string {
  const healthColumn = meta.includeHealthData;
  const body = rows
    .map(
      (r) => `<tr>
        <td class="num">${formatMemberNumber(r.memberNumber)}</td>
        <td>${e(r.fullName)}</td>
        <td class="nowrap">${e(formatPhone(r.phone))}</td>
        <td>${e(r.email ?? '')}</td>
        <td>${e(MEMBER_LABELS.status[r.status])}</td>
        <td>${e(MEMBER_LABELS.occupation[r.occupation])}</td>
        <td>${e(r.provinceName)} / ${e(r.municipalityName)}</td>
        <td class="nowrap">${e(formatDate(r.admissionDate))}</td>
        <td class="nowrap ${r.dues.isUpToDate ? '' : 'late'}">${e(duesLabel(r))}</td>
        ${healthColumn ? `<td>${e((r.causeLinks ?? []).join(', '))}</td>` : ''}
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="pt-AO"><head><meta charset="utf-8"><title>Lista de associados</title>
<style>
  body { font-family: Arial, sans-serif; color: #14213d; font-size: 8.5pt; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0965b2; padding-bottom: 3mm; }
  header img { height: 14mm; }
  h1 { font-size: 15pt; margin: 0; text-align: right; }
  .meta { color: #5b6b84; margin: 3mm 0; }
  .meta li { display: inline; margin-right: 4mm; }
  .warning { color: #8e1f54; font-weight: bold; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #eef2f8; text-align: left; padding: 2mm; font-size: 8pt; }
  td { padding: 1.6mm 2mm; border-bottom: 1px solid #e3e8f1; vertical-align: top; }
  tr { page-break-inside: avoid; }
  .num { font-family: 'Courier New', monospace; }
  .nowrap { white-space: nowrap; }
  .late { color: #b41527; font-weight: bold; }
  thead { display: table-header-group; }
</style></head>
<body>
  <header>
    <img src="${ladhaLogoDataUri()}" alt="LADHA">
    <div><h1>Lista de associados</h1><div>${e(ORGANIZATION.name)}</div></div>
  </header>
  <ul class="meta">
    <li><strong>${rows.length}</strong> associado(s)</li>
    <li>Gerado em ${e(formatDateTime(meta.generatedAt))}</li>
    ${meta.filtersDescription.map((f) => `<li>${e(f)}</li>`).join('')}
    ${meta.includeHealthData ? '<li class="warning">Contém dados de saúde — confidencial (RN-09)</li>' : ''}
  </ul>
  <table>
    <thead><tr>
      <th>Nº</th><th>Nome</th><th>Telefone</th><th>Email</th><th>Estado</th><th>Situação prof.</th>
      <th>Província / Município</th><th>Admissão</th><th>Quotas</th>${healthColumn ? '<th>Ligação à causa</th>' : ''}
    </tr></thead>
    <tbody>${body || `<tr><td colspan="${healthColumn ? 10 : 9}">Nenhum associado com estes filtros.</td></tr>`}</tbody>
  </table>
</body></html>`;
}
