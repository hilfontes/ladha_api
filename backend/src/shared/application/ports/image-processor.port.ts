export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'other';

export interface IImageProcessor {
  /** Formato real do conteúdo (não confia na extensão nem no MIME do cliente). */
  detectFormat(content: Buffer): Promise<ImageFormat | null>;
  /** Recorte central quadrado, redimensionado, em JPEG (fotografia da ficha). */
  toSquareJpeg(content: Buffer, size: number): Promise<Buffer>;
}

export const IMAGE_PROCESSOR = Symbol('IImageProcessor');
