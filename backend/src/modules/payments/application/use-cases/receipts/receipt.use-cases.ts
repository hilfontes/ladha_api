import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import {
  FILE_STORAGE,
  type IFileStorage,
} from '@/shared/application/ports/file-storage.port';
import {
  type INotifier,
  NOTIFIER,
} from '@/shared/application/ports/notifier.port';
import {
  PaginatedResponse,
  toPaginatedResponse,
} from '@/shared/application/pagination';
import { RequestMeta } from '@/shared/application/request-meta';
import { formatCalendarDate, luandaToday } from '@/shared/domain/calendar';
import { Receipt } from '../../../domain/entities/receipt.entity';
import { ReceiptNotFoundError } from '../../../domain/errors/payment.errors';
import {
  type IReceiptRepository,
  RECEIPT_REPOSITORY,
  ReceiptSearchCriteria,
} from '../../../domain/interfaces/payment-repository.interface';
import {
  ListReceiptsQueryDto,
  ReceiptFiltersDto,
} from '../../dtos/list-payments-query.dto';
import {
  ReceiptListItemDto,
  ReceiptVerificationDto,
} from '../../dtos/receipt-response.dto';
import { PaymentMapper } from '../../mappers/payment.mapper';
import {
  type IReceiptDocuments,
  RECEIPT_DOCUMENTS,
} from '../../ports/receipt-documents.port';
import { RECEIPT_ENTITY } from '../../payment-labels';
import { dayBoundary } from '../list-payments/list-payments.use-case';

export interface ReceiptFile {
  content: Buffer;
  contentType: string;
  filename: string;
}

function toCriteria(
  filters: ReceiptFiltersDto,
): Omit<ReceiptSearchCriteria, 'page' | 'limit'> {
  return {
    issuedFrom: dayBoundary(filters.from),
    issuedTo: dayBoundary(filters.to, true),
    memberId: filters.memberId,
    lineType: filters.type,
    status: filters.status,
    method: filters.method,
    search: filters.search || undefined,
  };
}

/** ECR-15 — lista de recibos emitidos (admin). */
@Injectable()
export class ListReceiptsUseCase {
  constructor(
    @Inject(RECEIPT_REPOSITORY) private readonly receipts: IReceiptRepository,
  ) {}

  async execute(
    query: ListReceiptsQueryDto,
  ): Promise<PaginatedResponse<ReceiptListItemDto>> {
    const page = { page: query.page, limit: query.limit };
    const result = await this.receipts.findMany({
      ...toCriteria(query),
      ...page,
    });
    return toPaginatedResponse(
      {
        items: result.items.map(({ receipt, payment }) =>
          PaymentMapper.toReceiptListItem(receipt, payment),
        ),
        total: result.total,
      },
      page,
    );
  }
}

/** ECR-15 — exportação CSV da lista filtrada (auditada). */
@Injectable()
export class ExportReceiptsUseCase {
  constructor(
    @Inject(RECEIPT_REPOSITORY) private readonly receipts: IReceiptRepository,
    @Inject(RECEIPT_DOCUMENTS) private readonly documents: IReceiptDocuments,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(
    filters: ReceiptFiltersDto,
    meta: RequestMeta,
  ): Promise<ReceiptFile> {
    const items = await this.receipts.findAllMatching(toCriteria(filters));
    await this.audit.record({
      action: 'RECEIPT_LIST_EXPORTED',
      entityType: RECEIPT_ENTITY,
      meta,
      details: { filters: { ...filters }, count: items.length },
    });
    const day = formatCalendarDate(luandaToday(this.clock.now()));
    return {
      content: this.documents.renderListCsv(items),
      contentType: 'text/csv; charset=utf-8',
      filename: `recibos-ladha-${day}.csv`,
    };
  }
}

/**
 * UC-12 — PDF do recibo. Gerado a partir do snapshot na primeira vez que é
 * pedido e guardado em cache no storage (uma versão por estado: a anulação
 * gera a versão com a marca de água). Downloads auditados; acessos negados
 * também (A1/A2).
 */
@Injectable()
export class GetReceiptPdfUseCase {
  private readonly logger = new Logger(GetReceiptPdfUseCase.name);

  constructor(
    @Inject(RECEIPT_REPOSITORY) private readonly receipts: IReceiptRepository,
    @Inject(RECEIPT_DOCUMENTS) private readonly documents: IReceiptDocuments,
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
  ) {}

  /** `ownerMemberId`: no portal, só os recibos do próprio associado. */
  async execute(
    id: string,
    meta: RequestMeta,
    ownerMemberId?: string,
  ): Promise<ReceiptFile> {
    const found = await this.receipts.findById(id);
    if (
      !found ||
      (ownerMemberId !== undefined &&
        found.payment.payer.memberId !== ownerMemberId)
    ) {
      await this.audit.record({
        action: 'RECEIPT_ACCESS_DENIED',
        entityType: RECEIPT_ENTITY,
        entityId: id,
        meta,
        result: 'FAILED',
        details: { suspicious: true, portal: ownerMemberId !== undefined },
      });
      throw new ReceiptNotFoundError();
    }
    const { receipt } = found;
    const content = await this.pdfOf(receipt);
    await this.audit.record({
      action: 'RECEIPT_DOWNLOADED',
      entityType: RECEIPT_ENTITY,
      entityId: id,
      meta,
      details: { number: receipt.number, status: receipt.status },
    });
    return {
      content,
      contentType: 'application/pdf',
      filename: receipt.fileName,
    };
  }

  private async pdfOf(receipt: Receipt): Promise<Buffer> {
    // Uma versão por estado/marca (anulado, reembolsado, donativo).
    const version = receipt.statusChangedAt?.getTime() ?? 0;
    const key = `receipts/${receipt.id}/${receipt.status.toLowerCase()}-${version}.pdf`;
    const cached = await this.storage.get(key);
    if (cached) return cached.content;
    const pdf = await this.documents.renderPdf(receipt);
    await this.storage
      .put(key, pdf, 'application/pdf')
      .catch((error: unknown) =>
        this.logger.warn(`Could not cache ${key}: ${String(error)}`),
      );
    return pdf;
  }
}

/** UC-12 — reenviar a ligação do recibo ao pagador (UC-18). */
@Injectable()
export class ResendReceiptUseCase {
  constructor(
    @Inject(RECEIPT_REPOSITORY) private readonly receipts: IReceiptRepository,
    @Inject(NOTIFIER) private readonly notifier: INotifier,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
  ) {}

  async execute(id: string, meta: RequestMeta): Promise<void> {
    const found = await this.receipts.findById(id);
    if (!found) throw new ReceiptNotFoundError();
    await this.notifier.notify({
      type: 'RECEIPT_RESENT',
      paymentId: found.payment.id,
      receiptId: id,
    });
    await this.audit.record({
      action: 'RECEIPT_RESENT',
      entityType: RECEIPT_ENTITY,
      entityId: id,
      meta,
      details: { number: found.receipt.number },
    });
  }
}

/**
 * UC-12 A3 — verificação pública: só nº, data, total, estado e iniciais do
 * pagador. Com rate limiting no controller.
 */
@Injectable()
export class VerifyReceiptUseCase {
  constructor(
    @Inject(RECEIPT_REPOSITORY) private readonly receipts: IReceiptRepository,
  ) {}

  async execute(code: string): Promise<ReceiptVerificationDto> {
    const normalized = Receipt.normalizeCode(code);
    if (!/^[A-Z0-9]{8}$/.test(normalized)) throw new ReceiptNotFoundError();
    const receipt = await this.receipts.findByVerificationCode(normalized);
    if (!receipt) throw new ReceiptNotFoundError();
    return {
      number: receipt.number,
      issuedOn: formatCalendarDate(luandaToday(receipt.issuedAt)),
      total: receipt.snapshot.total,
      status: receipt.status,
      payerInitials: receipt.payerInitials(),
    };
  }
}
