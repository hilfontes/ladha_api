export interface PdfOptions {
  landscape?: boolean;
  /** Texto no rodapé de cada página (ex.: data de geração). */
  footerText?: string;
}

/** HTML → PDF (A4). Implementado com Puppeteer (spec UC-A05 / NFR 4). */
export interface IPdfRenderer {
  fromHtml(html: string, options?: PdfOptions): Promise<Buffer>;
}

export const PDF_RENDERER = Symbol('IPdfRenderer');
