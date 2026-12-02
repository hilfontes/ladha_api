import 'dotenv/config';

/**
 * Base de dados dos testes e2e: TEST_DATABASE_URL, ou a de desenvolvimento com
 * o nome trocado para `<nome>_test`. Os testes NUNCA usam a base de dados de
 * desenvolvimento (escrevem dados e voltam a correr o seed).
 */
export function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL não definido.');
  const url = new URL(base);
  url.pathname = `${url.pathname}_test`; // /ladha → /ladha_test
  return url.toString();
}
