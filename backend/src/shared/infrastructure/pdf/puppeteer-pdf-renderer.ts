import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import puppeteer, { Browser } from 'puppeteer';
import {
  IPdfRenderer,
  PdfOptions,
} from '@/shared/application/ports/pdf-renderer.port';

/**
 * HTML → PDF com um Chrome headless partilhado (arranca no primeiro pedido e
 * é reutilizado). O HTML é sempre gerado pelo servidor, a partir de templates
 * que escapam os dados.
 */
@Injectable()
export class PuppeteerPdfRenderer implements IPdfRenderer, OnModuleDestroy {
  private readonly logger = new Logger(PuppeteerPdfRenderer.name);
  private browser: Promise<Browser> | null = null;

  async fromHtml(html: string, options: PdfOptions = {}): Promise<Buffer> {
    const browser = await this.getBrowser();
    const page = await browser.newPage();
    try {
      // Sem rede: tudo o que o template precisa (imagens, estilos) vem embutido.
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        if (request.url().startsWith('data:')) void request.continue();
        else void request.abort();
      });
      await page.setContent(html, { waitUntil: 'load' });
      const pdf = await page.pdf({
        format: 'A4',
        landscape: options.landscape ?? false,
        printBackground: true,
        margin: { top: '14mm', bottom: '16mm', left: '12mm', right: '12mm' },
        displayHeaderFooter: Boolean(options.footerText),
        headerTemplate: '<span></span>',
        footerTemplate: options.footerText
          ? `<div style="width:100%;font-size:8px;color:#5b6b84;padding:0 12mm;display:flex;justify-content:space-between;font-family:Arial,sans-serif">
               <span>${escapeHtml(options.footerText)}</span>
               <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span>
             </div>`
          : '<span></span>',
      });
      return Buffer.from(pdf);
    } finally {
      await page.close();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.browser) return;
    const browser = await this.browser;
    await browser.close();
  }

  private getBrowser(): Promise<Browser> {
    if (!this.browser) {
      this.browser = puppeteer
        .launch({
          headless: true,
          args: ['--no-sandbox', '--disable-dev-shm-usage'],
        })
        .catch((error: unknown) => {
          this.browser = null;
          this.logger.error(
            'Could not start Chrome for PDF rendering',
            error as Error,
          );
          throw error;
        });
    }
    return this.browser;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
