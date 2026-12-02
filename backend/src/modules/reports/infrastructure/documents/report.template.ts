import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  escapeHtml as e,
  formatDateTime,
  ladhaLogoDataUri,
  ORGANIZATION,
} from '@/shared/infrastructure/documents/document-helpers';
import {
  DUES_CELL_LABEL,
  DUES_CELL_SYMBOL,
  ReportCell,
  ReportColumnKind,
  ReportResult,
} from '../../application/report.types';

/** Formatação de uma célula para leitura humana (PDF e CSV). */
export function formatCell(
  value: ReportCell,
  kind: ReportColumnKind,
  target: 'pdf' | 'csv',
): string {
  if (value === null || value === '') return '';
  switch (kind) {
    case 'money':
      return target === 'csv'
        ? Number(value).toFixed(2).replace('.', ',')
        : Money.fromKwanza(Number(value)).format();
    case 'number':
      return String(value);
    case 'date': {
      const [y, m, d] = String(value).slice(0, 10).split('-');
      return `${d}/${m}/${y}`;
    }
    case 'datetime':
      return formatDateTime(new Date(String(value)));
    case 'dues':
      return target === 'csv'
        ? (DUES_CELL_LABEL[String(value)] ?? String(value))
        : (DUES_CELL_SYMBOL[String(value)] ?? '');
    default:
      return String(value);
  }
}

const NUMERIC: ReportColumnKind[] = ['money', 'number'];

/**
 * PDF de um relatório (UC-17 critério 4): cabeçalho LADHA, data de geração,
 * filtros aplicados e paginação (no rodapé, pelo renderizador).
 */
export function reportHtml(report: ReportResult): string {
  const summary = report.summary
    .map(
      (s) =>
        `<div class="kpi"><span>${e(s.label)}</span><strong>${e(formatCell(s.value, s.kind, 'pdf'))}</strong></div>`,
    )
    .join('');
  const filters = report.filters.length
    ? report.filters
        .map((f) => `<li><span>${e(f.label)}:</span> ${e(f.value)}</li>`)
        .join('')
    : '<li>Sem filtros</li>';
  const sections = report.sections
    .map((s) => {
      const head = s.columns
        .map(
          (c) =>
            `<th class="${NUMERIC.includes(c.kind) ? 'num' : ''}${c.kind === 'dues' ? ' cell' : ''}">${e(c.label)}</th>`,
        )
        .join('');
      const body = s.rows
        .map(
          (row) =>
            `<tr>${s.columns
              .map((c) => {
                const raw = row[c.key] ?? null;
                const cls = [
                  NUMERIC.includes(c.kind) ? 'num' : '',
                  c.kind === 'dues' ? `cell dues-${String(raw ?? '')}` : '',
                ].join(' ');
                return `<td class="${cls}">${e(formatCell(raw, c.kind, 'pdf'))}</td>`;
              })
              .join('')}</tr>`,
        )
        .join('');
      const totals = s.totals
        ? `<tfoot><tr>${s.columns
            .map(
              (c) =>
                `<td class="${NUMERIC.includes(c.kind) || c.kind === 'dues' ? 'num' : ''}">${e(
                  formatCell(
                    s.totals?.[c.key] ?? null,
                    c.kind === 'dues' ? 'money' : c.kind,
                    'pdf',
                  ),
                )}</td>`,
            )
            .join('')}</tr></tfoot>`
        : '';
      return `<section>
  ${s.title ? `<h2>${e(s.title)} <small>(${s.rowCount})</small></h2>` : ''}
  <table><thead><tr>${head}</tr></thead>
  <tbody>${body || `<tr><td colspan="${s.columns.length}" class="empty">Sem registos.</td></tr>`}</tbody>${totals}</table>
</section>`;
    })
    .join('');
  const notes = report.notes.map((n) => `<p class="note">${e(n)}</p>`).join('');

  return `<!doctype html>
<html lang="pt-AO"><head><meta charset="utf-8"><title>${e(report.title)}</title>
<style>
  body { font-family: Arial, sans-serif; color: #14213d; font-size: 8pt; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0965b2; padding-bottom: 3mm; }
  header img { height: 13mm; }
  header .title { text-align: right; }
  h1 { font-size: 14pt; margin: 0; }
  .generated { color: #5b6b84; }
  .filters { margin: 3mm 0; padding: 0; list-style: none; color: #14213d; }
  .filters li { display: inline-block; margin-right: 5mm; }
  .filters span { color: #5b6b84; }
  .kpis { display: flex; flex-wrap: wrap; gap: 2.5mm; margin: 2mm 0 4mm; }
  .kpi { border: 1px solid #e3e8f1; border-radius: 2mm; padding: 2mm 3mm; min-width: 32mm; }
  .kpi span { display: block; color: #5b6b84; font-size: 7pt; }
  .kpi strong { font-size: 10pt; }
  h2 { font-size: 10pt; margin: 5mm 0 2mm; color: #8e1f54; }
  h2 small { color: #5b6b84; font-weight: normal; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  th { background: #eef2f8; text-align: left; padding: 1.6mm 1.8mm; font-size: 7.5pt; }
  td { padding: 1.3mm 1.8mm; border-bottom: 1px solid #e3e8f1; vertical-align: top; }
  tfoot td { font-weight: bold; border-top: 1.5px solid #14213d; border-bottom: none; background: #f7f9fc; }
  tr { page-break-inside: avoid; }
  .num { text-align: right; white-space: nowrap; }
  .cell { text-align: center; width: 7mm; padding-left: .5mm; padding-right: .5mm; }
  .dues-PAID { color: #1b7f4c; font-weight: bold; }
  .dues-OVERDUE { color: #b41527; font-weight: bold; background: #fdf0f1; }
  .dues-PENDING { color: #b26b00; }
  .dues-PAUSED, .dues-OPEN { color: #8a96ab; }
  .empty { color: #5b6b84; text-align: center; padding: 4mm; }
  .note { color: #5b6b84; font-size: 7pt; margin: 2mm 0 0; }
</style></head><body>
<header>
  <img src="${ladhaLogoDataUri()}" alt="${e(ORGANIZATION.shortName)}">
  <div class="title"><h1>${e(report.title)}</h1><div class="generated">${e(ORGANIZATION.name)} · gerado em ${e(formatDateTime(report.generatedAt))}</div></div>
</header>
<ul class="filters">${filters}</ul>
${summary ? `<div class="kpis">${summary}</div>` : ''}
${sections}
${notes}
</body></html>`;
}
