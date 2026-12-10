import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { PaginatedResponse } from '@/shared/application/pagination';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import {
  ListReceiptsQueryDto,
  ReceiptFiltersDto,
} from '../../application/dtos/list-payments-query.dto';
import {
  PaginatedReceiptsResponseDto,
  ReceiptListItemDto,
  ReceiptVerificationDto,
} from '../../application/dtos/receipt-response.dto';
import {
  ExportReceiptsUseCase,
  GetReceiptPdfUseCase,
  ListReceiptsUseCase,
  ReceiptFile,
  ResendReceiptUseCase,
  VerifyReceiptUseCase,
} from '../../application/use-cases/receipts/receipt.use-cases';
import { Public } from '@/shared/presentation/decorators/auth.decorators';

const UUID = new ParseUUIDPipe({ version: '4' });

/** `?download=1` → anexo (Descarregar); senão inline (Ver/Imprimir). */
export function pdfResponse(
  file: ReceiptFile,
  download: boolean,
): StreamableFile {
  return new StreamableFile(file.content, {
    type: file.contentType,
    disposition: `${download ? 'attachment' : 'inline'}; filename="${file.filename}"`,
  });
}

// TODO(UC-A01): JwtAuthGuard + RolesGuard (Administrador).
@ApiTags('receipts')
@Controller('receipts')
export class ReceiptsController {
  constructor(
    private readonly listReceipts: ListReceiptsUseCase,
    private readonly exportReceipts: ExportReceiptsUseCase,
    private readonly getPdf: GetReceiptPdfUseCase,
    private readonly resendReceipt: ResendReceiptUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'UC-12 — lista de recibos emitidos (ECR-15)' })
  @ApiOkResponse({ type: PaginatedReceiptsResponseDto })
  list(
    @Query() query: ListReceiptsQueryDto,
  ): Promise<PaginatedResponse<ReceiptListItemDto>> {
    return this.listReceipts.execute(query);
  }

  @Get('export')
  @Header('Cache-Control', 'private, no-store')
  @ApiProduces('text/csv')
  @ApiOperation({ summary: 'UC-12 — exportar a lista filtrada em CSV' })
  async export(
    @Query() filters: ReceiptFiltersDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    const file = await this.exportReceipts.execute(filters, meta);
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: `attachment; filename="${file.filename}"`,
    });
  }

  @Get(':id/pdf')
  @Header('Cache-Control', 'private, no-store')
  @ApiProduces('application/pdf')
  @ApiOperation({
    summary: 'UC-12 — PDF do recibo (snapshot; marca de água se anulado)',
  })
  async pdf(
    @Param('id', UUID) id: string,
    @Query('download') download: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    return pdfResponse(await this.getPdf.execute(id, meta), download === '1');
  }

  @Post(':id/resend')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'UC-12 — reenviar a ligação do recibo ao pagador' })
  @ApiNoContentResponse()
  async resend(
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.resendReceipt.execute(id, meta);
  }
}

/** UC-12 A3 — verificação pública de autenticidade (sem sessão, com rate limiting). */
@ApiTags('public')
@Public()
@Controller('public/receipts')
@UseGuards(ThrottlerGuard)
export class PublicReceiptsController {
  constructor(private readonly verifyReceipt: VerifyReceiptUseCase) {}

  @Get('verify/:code')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Verificar um recibo pelo código: nº, data, total, estado e iniciais do pagador',
  })
  @ApiOkResponse({ type: ReceiptVerificationDto })
  verify(@Param('code') code: string): Promise<ReceiptVerificationDto> {
    return this.verifyReceipt.execute(code);
  }
}
