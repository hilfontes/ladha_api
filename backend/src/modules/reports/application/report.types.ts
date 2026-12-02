/** Relatórios do UC-17 (R-01 a R-08). */
export enum ReportCode {
  MEMBERS = 'R-01',
  DUES_MAP = 'R-02',
  ARREARS = 'R-03',
  REVENUE = 'R-04',
  RECEIPTS = 'R-05',
  ACTIVITY_SALES = 'R-06',
  MEMBER_MOVEMENTS = 'R-07',
  REJECTED_VOIDED = 'R-08',
}

/**
 * Tipo de cada coluna (formatação no ecrã, CSV e PDF):
 * - `money` em Kz (número); `date` AAAA-MM-DD; `datetime` ISO;
 * - `dues` = célula do mapa de quotas (PAID, PENDING, OVERDUE, OPEN, PAUSED, NA).
 */
export type ReportColumnKind =
  'text' | 'number' | 'money' | 'date' | 'datetime' | 'dues';

export interface ReportColumn {
  key: string;
  label: string;
  kind: ReportColumnKind;
}

export type ReportCell = string | number | null;
export type ReportRow = Record<string, ReportCell>;

export interface ReportSection {
  /** Ex.: "Totais por tipo", "Compradores". */
  title: string | null;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** Linha de totais (mesmas chaves das colunas). */
  totals: ReportRow | null;
  /** Nº total de linhas (a pré-visualização pode mostrar menos). */
  rowCount: number;
}

export interface AppliedFilter {
  label: string;
  value: string;
}

export interface ReportResult {
  code: ReportCode;
  title: string;
  description: string;
  generatedAt: Date;
  /** Filtros aplicados (aparecem no PDF, UC-17 critério 4). */
  filters: AppliedFilter[];
  /** Indicadores do topo (ex.: "Total confirmado: 1 250 000,00 Kz"). */
  summary: Array<{ label: string; value: ReportCell; kind: ReportColumnKind }>;
  sections: ReportSection[];
  /** Notas (ex.: "Dados de saúde excluídos (RN-09)"). */
  notes: string[];
  /** A4 horizontal no PDF (tabelas largas). */
  landscape: boolean;
}

/** Legenda das células do R-02. */
export const DUES_CELL_LABEL: Record<string, string> = {
  PAID: 'Paga',
  PENDING: 'Por confirmar',
  OVERDUE: 'Em atraso',
  OPEN: 'Por vencer',
  PAUSED: 'Suspensa/inactivo',
  NA: '—',
};

export const DUES_CELL_SYMBOL: Record<string, string> = {
  PAID: '✓',
  PENDING: '…',
  OVERDUE: '✗',
  OPEN: '·',
  PAUSED: '–',
  NA: '',
};

export function section(
  columns: ReportColumn[],
  rows: ReportRow[],
  options: { title?: string | null; totals?: ReportRow | null } = {},
): ReportSection {
  return {
    title: options.title ?? null,
    columns,
    rows,
    totals: options.totals ?? null,
    rowCount: rows.length,
  };
}

/** Soma em Kz sem erros de vírgula flutuante (cêntimos). */
export function sumKz(values: number[]): number {
  return values.reduce((acc, v) => acc + Math.round(v * 100), 0) / 100;
}
