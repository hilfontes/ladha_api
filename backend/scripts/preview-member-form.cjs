/**
 * Diagnóstico (desenvolvimento): imagem da ficha de associado, para rever o
 * layout do PDF. Requer `npm run build` e a API a correr.
 *   node scripts/preview-member-form.cjs <nº associado> <saída.png>
 */
const puppeteer = require('puppeteer');
const { memberFormHtml } = require('../dist/modules/members/infrastructure/documents/member-form.template');

const API = process.env.API_URL ?? 'http://localhost:4000';

(async () => {
  const [number, out] = process.argv.slice(2);
  const list = await (await fetch(`${API}/api/v1/members?search=${number.padStart(6, '0')}&limit=1`)).json();
  const id = list.data.items[0].id;
  const detail = (await (await fetch(`${API}/api/v1/members/${id}`)).json()).data;
  const html = memberFormHtml({ member: detail, photo: null, generatedAt: new Date() });
  const browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  await page.setViewport({ width: 794, height: 1123 });
  await page.setContent(html);
  await page.screenshot({ path: out, fullPage: true });
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
