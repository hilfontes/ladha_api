import {
  Body,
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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PaginatedResponse } from '@/shared/application/pagination';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import { parseJsonBody } from '@/shared/presentation/pipes/parse-json-body';
import { PaymentOrigin } from '../../domain/enums/payment.enums';
import { ListPaymentsQueryDto } from '../../application/dtos/list-payments-query.dto';
import {
  ConfirmPaymentDto,
  ConfirmPaymentsBatchDto,
  QuotePaymentDto,
  RegisterPaymentDto,
  RejectPaymentDto,
  VoidPaymentDto,
} from '../../application/dtos/payment-input.dto';
import {
  BatchConfirmResultDto,
  BillingOverviewDto,
  PaginatedPaymentsResponseDto,
  PaymentDetailDto,
  PaymentQuoteDto,
  PaymentResponseDto,
  PendingCountDto,
  RegisterPaymentResultDto,
} from '../../application/dtos/payment-response.dto';
import { MAX_PROOF_BYTES } from '../../application/services/payment-proof.store';
import {
  GetBillingOverviewUseCase,
  QuotePaymentUseCase,
} from '../../application/use-cases/billing/billing.use-cases';
import {
  GetPaymentProofUseCase,
  GetPaymentUseCase,
} from '../../application/use-cases/get-payment/get-payment.use-cases';
import {
  GetPendingCountUseCase,
  ListPaymentsUseCase,
} from '../../application/use-cases/list-payments/list-payments.use-case';
import { RegisterPaymentUseCase } from '../../application/use-cases/register-payment/register-payment.use-case';
import {
  ConfirmPaymentsBatchUseCase,
  ConfirmPaymentUseCase,
  RejectPaymentUseCase,
  VoidPaymentUseCase,
} from '../../application/use-cases/review-payment/review-payment.use-cases';

const UUID = new ParseUUIDPipe({ version: '4' });

export const PROOF_UPLOAD = FileInterceptor('proof', {
  limits: { fileSize: MAX_PROOF_BYTES, files: 1, fields: 5 },
});

export function multipartBody(dataDescription: string) {
  return ApiBody({
    schema: {
      type: 'object',
      properties: {
        data: { type: 'string', description: dataDescription },
        proof: {
          type: 'string',
          format: 'binary',
          description: 'Comprovativo PDF/JPG/PNG até 5 MB',
        },
      },
      required: ['data'],
    },
  });
}

// TODO(UC-A01): JwtAuthGuard + RolesGuard (Administrador).
@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly listPayments: ListPaymentsUseCase,
    private readonly pendingCount: GetPendingCountUseCase,
    private readonly billingOverview: GetBillingOverviewUseCase,
    private readonly quotePayment: QuotePaymentUseCase,
    private readonly registerPayment: RegisterPaymentUseCase,
    private readonly getPayment: GetPaymentUseCase,
    private readonly getProof: GetPaymentProofUseCase,
    private readonly confirmPayment: ConfirmPaymentUseCase,
    private readonly confirmBatch: ConfirmPaymentsBatchUseCase,
    private readonly rejectPayment: RejectPaymentUseCase,
    private readonly voidPayment: VoidPaymentUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Lista pagamentos com filtros; `status=PENDING&order=oldest` = fila "Por confirmar" (UC-10)',
  })
  @ApiOkResponse({ type: PaginatedPaymentsResponseDto })
  list(
    @Query() query: ListPaymentsQueryDto,
  ): Promise<PaginatedResponse<PaymentResponseDto>> {
    return this.listPayments.execute(query);
  }

  @Get('pending/count')
  @ApiOperation({ summary: 'UC-10 — nº de pagamentos por confirmar (badge)' })
  @ApiOkResponse({ type: PendingCountDto })
  countPending(): Promise<PendingCountDto> {
    return this.pendingCount.execute();
  }

  @Get('billing/:memberId')
  @ApiOperation({
    summary:
      'UC-08 — resumo da conta-corrente do associado e opções de pagamento (ECR-10)',
  })
  @ApiOkResponse({ type: BillingOverviewDto })
  billing(
    @Param('memberId', UUID) memberId: string,
  ): Promise<BillingOverviewDto> {
    return this.billingOverview.execute(memberId, PaymentOrigin.ADMIN);
  }

  @Post('quote')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-08 passo 5 — meses cobertos e valor (calculados no backend)',
  })
  @ApiOkResponse({ type: PaymentQuoteDto })
  quote(@Body() dto: QuotePaymentDto): Promise<PaymentQuoteDto> {
    return this.quotePayment.execute(dto.memberId, dto, PaymentOrigin.ADMIN);
  }

  @Post()
  @UseInterceptors(PROOF_UPLOAD)
  @ApiConsumes('multipart/form-data')
  @multipartBody('JSON de RegisterPaymentDto')
  @ApiOperation({
    summary:
      'UC-08 — Registar pagamento (Pendente) ou "Registar e confirmar" (`confirmNow`)',
  })
  @ApiCreatedResponse({ type: RegisterPaymentResultDto })
  async register(
    @Body('data') data: string,
    @UploadedFile() proof: Express.Multer.File | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    const dto = await parseJsonBody(data, RegisterPaymentDto);
    return this.registerPayment.execute(dto, proof, meta);
  }

  @Post('confirm-batch')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'UC-10 A3 — confirmação em lote (cada pagamento é independente; relatório no fim)',
  })
  @ApiOkResponse({ type: BatchConfirmResultDto })
  confirmMany(
    @Body() dto: ConfirmPaymentsBatchDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<BatchConfirmResultDto> {
    return this.confirmBatch.execute(dto, meta);
  }

  @Get(':id')
  @ApiOperation({ summary: 'UC-10 — detalhe do pagamento (ECR-12a)' })
  @ApiOkResponse({ type: PaymentDetailDto })
  detail(
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PaymentDetailDto> {
    return this.getPayment.execute(id, meta);
  }

  @Get(':id/proof')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Comprovativo do pagamento (storage privado)' })
  async proof(@Param('id', UUID) id: string): Promise<StreamableFile> {
    const file = await this.getProof.execute(id);
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: 'inline',
    });
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'UC-10 — confirmar (emite o recibo na mesma transacção); 409 se outro administrador já o tratou',
  })
  @ApiOkResponse({ type: PaymentResponseDto })
  confirm(
    @Param('id', UUID) id: string,
    @Body() dto: ConfirmPaymentDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    return this.confirmPayment.execute(id, dto, meta);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'UC-10 — rejeitar com motivo (liberta as quotas)' })
  @ApiOkResponse({ type: PaymentResponseDto })
  reject(
    @Param('id', UUID) id: string,
    @Body() dto: RejectPaymentDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    return this.rejectPayment.execute(id, dto, meta);
  }

  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'UC-11 — anular pagamento confirmado (recibo "ANULADO"; quotas reabertas)',
  })
  @ApiOkResponse({ type: PaymentResponseDto })
  void(
    @Param('id', UUID) id: string,
    @Body() dto: VoidPaymentDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    return this.voidPayment.execute(id, dto, meta);
  }
}
