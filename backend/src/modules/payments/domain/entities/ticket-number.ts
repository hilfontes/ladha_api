/** Nº do ingresso: "ING 2026/000012" (sequência por ano, como os recibos). */
export function formatTicketNumber(year: number, sequence: number): string {
  return `ING ${year}/${String(sequence).padStart(6, '0')}`;
}

/** "Ingressos_ING-2026-000012.pdf" (primeiro ingresso da compra). */
export function ticketsFileName(firstNumber: string): string {
  return `Ingressos_${firstNumber.replace(/[ /]/g, '-')}.pdf`;
}
