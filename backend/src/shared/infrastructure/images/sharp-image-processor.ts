import { Injectable } from '@nestjs/common';
import sharp from 'sharp';
import {
  IImageProcessor,
  ImageFormat,
} from '@/shared/application/ports/image-processor.port';

@Injectable()
export class SharpImageProcessor implements IImageProcessor {
  async detectFormat(content: Buffer): Promise<ImageFormat | null> {
    try {
      const { format } = await sharp(content).metadata();
      if (format === 'jpeg' || format === 'png' || format === 'webp')
        return format;
      return format ? 'other' : null;
    } catch {
      // Conteúdo que não é imagem.
      return null;
    }
  }

  toSquareJpeg(content: Buffer, size: number): Promise<Buffer> {
    return sharp(content)
      .rotate() // respeita a orientação EXIF das fotos tiradas no telemóvel
      .resize(size, size, { fit: 'cover', position: 'attention' })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
  }
}
