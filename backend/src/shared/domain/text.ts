/**
 * Texto para pesquisa: sem acentos, minúsculas e espaços simples.
 * "João  Paulo" → "joao paulo" (UC-02: "Joao" encontra "João").
 */
export function normalizeForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Remove espaços a mais; devolve null para texto vazio. */
export function cleanText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return cleaned === '' ? null : cleaned;
}
