/** Excel em português usa ";" como separador; o BOM garante os acentos. */
const CSV_SEPARATOR = ';';
const UTF8_BOM = '﻿';

/**
 * Escapa a célula e neutraliza "CSV injection" (fórmulas que começam por
 * = + - @ são executadas pelo Excel). Os telefones (+244 …) ficam intactos.
 */
export function csvCell(value: string): string {
  const isPhone = /^\+\d[\d ]*$/.test(value);
  const safe = !isPhone && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(header: string[], rows: string[][]): Buffer {
  const csv = [header, ...rows]
    .map((cells) => cells.map(csvCell).join(CSV_SEPARATOR))
    .join('\r\n');
  return Buffer.from(UTF8_BOM + csv + '\r\n', 'utf8');
}
