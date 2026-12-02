import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  FILE_STORAGE,
  type IFileStorage,
  StoredFile,
} from '@/shared/application/ports/file-storage.port';
import {
  IMAGE_PROCESSOR,
  type IImageProcessor,
} from '@/shared/application/ports/image-processor.port';
import { PaymentProof } from '../../domain/entities/payment.entity';
import {
  BILLING_SETTINGS,
  type BillingSettings,
} from '../../domain/value-objects/billing-settings';
import {
  InvalidPaymentProofError,
  PaymentProofNotFoundError,
} from '../../domain/errors/payment.errors';

/** Limite técnico do upload (o limite em vigor é o parâmetro do UC-19, até 20 MB). */
export const MAX_PROOF_BYTES = 20 * 1024 * 1024;
const PDF_MAGIC = Buffer.from('%PDF-');

export interface UploadedProof {
  buffer: Buffer;
  size: number;
}

/**
 * Comprovativos no storage privado. O tipo é detectado pelo conteúdo real
 * (nunca pela extensão ou pelo MIME enviado pelo cliente).
 */
@Injectable()
export class PaymentProofStore {
  private readonly logger = new Logger(PaymentProofStore.name);

  constructor(
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    @Inject(IMAGE_PROCESSOR) private readonly images: IImageProcessor,
    @Inject(BILLING_SETTINGS) private readonly settings: BillingSettings,
  ) {}

  async save(paymentId: string, file: UploadedProof): Promise<PaymentProof> {
    if (file.size === 0) {
      throw new InvalidPaymentProofError(
        'O ficheiro do comprovativo está vazio.',
      );
    }
    const limit = this.settings.maxProofBytes;
    if (file.size > limit) {
      throw new InvalidPaymentProofError(
        `O comprovativo não pode ter mais de ${Math.round(limit / 1024 / 1024)} MB.`,
      );
    }
    const kind = await this.detect(file.buffer);
    const path = `payments/${paymentId}/proof-${randomUUID()}.${kind.extension}`;
    await this.storage.put(path, file.buffer, kind.contentType);
    return { path, contentType: kind.contentType };
  }

  /** Limpeza quando a gravação do pagamento falha (não deixa ficheiros órfãos). */
  async discard(proof: PaymentProof | null): Promise<void> {
    if (!proof) return;
    await this.storage
      .delete(proof.path)
      .catch((error: unknown) =>
        this.logger.warn(
          `Could not delete proof ${proof.path}: ${String(error)}`,
        ),
      );
  }

  async read(proof: PaymentProof | null): Promise<StoredFile> {
    if (!proof) throw new PaymentProofNotFoundError();
    const file = await this.storage.get(proof.path);
    if (!file) throw new PaymentProofNotFoundError();
    return file;
  }

  private async detect(
    content: Buffer,
  ): Promise<{ contentType: string; extension: string }> {
    if (content.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      return { contentType: 'application/pdf', extension: 'pdf' };
    }
    const format = await this.images.detectFormat(content);
    if (format === 'jpeg')
      return { contentType: 'image/jpeg', extension: 'jpg' };
    if (format === 'png') return { contentType: 'image/png', extension: 'png' };
    throw new InvalidPaymentProofError(
      'O comprovativo tem de ser PDF, JPG ou PNG.',
    );
  }
}
