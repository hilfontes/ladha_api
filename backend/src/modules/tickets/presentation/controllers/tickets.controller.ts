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
import {
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import { parseJsonBody } from '@/shared/presentation/pipes/parse-json-body';
import {
  PaymentResponseDto,
  RegisterPaymentResultDto,
} from '@/modules/payments/application/dtos/payment-response.dto';
import {
  multipartBody,
  PROOF_UPLOAD,
} from '@/modules/payments/presentation/controllers/payments.controller';
import { pdfResponse } from '@/modules/payments/presentation/controllers/receipts.controller';
import {
  CancelActivityDto,
  ConvertToDonationDto,
  ExternalBuyersQueryDto,
  QuoteTicketsDto,
  RefundPaymentDto,
  SaleOptionsQueryDto,
  SalesExportQueryDto,
  SellTicketsDto,
} from '../../application/dtos/ticket-input.dto';
import {
  ActivitySalesDto,
  CancelActivityResultDto,
  CancellationImpactDto,
  ExternalBuyerSuggestionDto,
  FinancialSummaryDto,
  SaleOptionsDto,
  TicketQuoteDto,
} from '../../application/dtos/ticket-response.dto';
import {
  ExportActivitySalesUseCase,
  GetActivitySalesUseCase,
  GetCancellationImpactUseCase,
  GetFinancialSummaryUseCase,
  GetTicketsPdfUseCase,
} from '../../application/use-cases/activity-sales.use-cases';
import {
  CancelActivityUseCase,
  ConvertToDonationUseCase,
  GetRefundProofUseCase,
  RefundPaymentUseCase,
} from '../../application/use-cases/cancellation.use-cases';
import {
  FindExternalBuyersUseCase,
  GetSaleOptionsUseCase,
  QuoteTicketsUseCase,
  SellTicketsUseCase,
} from '../../application/use-cases/sales.use-cases';

const UUID = new ParseUUIDPipe({ version: '4' });

// TODO(UC-A01): JwtAuthGuard + RolesGuard (Administrador).
@ApiTags('tickets')
@Controller()
export class TicketsController {
  constructor(
    private readonly saleOptions: GetSaleOptionsUseCase,
    private readonly quoteTickets: QuoteTicketsUseCase,
    private readonly sellTickets: SellTicketsUseCase,
    private readonly externalBuyers: FindExternalBuyersUseCase,
    private readonly activitySales: GetActivitySalesUseCase,
    private readonly exportSales: ExportActivitySalesUseCase,
    private readonly financialSummary: GetFinancialSummaryUseCase,
    private readonly cancellationImpact: GetCancellationImpactUseCase,
    private readonly cancelActivity: CancelActivityUseCase,
    private readonly refundPayment: RefundPaymentUseCase,
    private readonly convertToDonation: ConvertToDonationUseCase,
    private readonly refundProof: GetRefundProofUseCase,
    private readonly ticketsPdf: GetTicketsPdfUseCase,
  ) {}

  // ─── UC-14 — Vender ingressos ──────────────────────────────────────────

  @Get('activities/:id/sale-options')
  @ApiTags('activities')
  @ApiOperation({
    summary:
      'UC-14 — tipos com disponibilidade e condições para o comprador, métodos e contas (ECR-20)',
  })
  @ApiOkResponse({ type: SaleOptionsDto })
  options(
    @Param('id', UUID) id: string,
    @Query() query: SaleOptionsQueryDto,
  ): Promise<SaleOptionsDto> {
    return this.saleOptions.execute(id, query);
  }

  @Post('tickets/quote')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'UC-14 passos 4–5 — validar e calcular o total' })
  @ApiOkResponse({ type: TicketQuoteDto })
  quote(@Body() dto: QuoteTicketsDto): Promise<TicketQuoteDto> {
    return this.quoteTickets.execute(dto);
  }

  @Post('tickets/sales')
  @UseInterceptors(PROOF_UPLOAD)
  @ApiConsumes('multipart/form-data')
  @multipartBody('JSON de SellTicketsDto')
  @ApiOperation({
    summary:
      'UC-14 — registar a venda (lugares reservados, sem expiração) ou "Registar e confirmar"',
  })
  @ApiCreatedResponse({ type: RegisterPaymentResultDto })
  async sell(
    @Body('data') data: string,
    @UploadedFile() proof: Express.Multer.File | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    const dto = await parseJsonBody(data, SellTicketsDto);
    return this.sellTickets.execute(dto, proof, meta);
  }

  @Get('tickets/buyers')
  @ApiOperation({
    summary: 'UC-14 A1 — compradores externos já registados com este telefone',
  })
  @ApiOkResponse({ type: ExternalBuyerSuggestionDto, isArray: true })
  buyers(
    @Query() query: ExternalBuyersQueryDto,
  ): Promise<ExternalBuyerSuggestionDto[]> {
    return this.externalBuyers.execute(query.phone);
  }

  @Get('payments/:id/tickets/pdf')
  @Header('Cache-Control', 'private, no-store')
  @ApiTags('payments')
  @ApiOperation({
    summary: 'UC-14 passo 9 — PDF dos ingressos (só depois da confirmação)',
  })
  async pdf(
    @Param('id', UUID) id: string,
    @Query('download') download: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    return pdfResponse(
      await this.ticketsPdf.execute(id, meta),
      download === '1',
    );
  }

  // ─── UC-13 — Detalhe: ingressos vendidos e resumo financeiro ─────────

  @Get('activities/:id/sales')
  @ApiTags('activities')
  @ApiOperation({
    summary: 'ECR-19 — ingressos vendidos (lista de compradores)',
  })
  @ApiOkResponse({ type: ActivitySalesDto })
  sales(@Param('id', UUID) id: string): Promise<ActivitySalesDto> {
    return this.activitySales.execute(id);
  }

  @Get('activities/:id/sales/export')
  @Header('Cache-Control', 'private, no-store')
  @ApiTags('activities')
  @ApiOperation({
    summary: 'ECR-19 — exportar a lista de compradores (CSV/PDF)',
  })
  async export(
    @Param('id', UUID) id: string,
    @Query() query: SalesExportQueryDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    const file = await this.exportSales.execute(id, query.format, meta);
    return pdfResponse(file, true);
  }

  @Get('activities/:id/financial-summary')
  @ApiTags('activities')
  @ApiOperation({
    summary:
      'ECR-19 — resumo financeiro por tipo (pendente, confirmado, reembolsado, donativo)',
  })
  @ApiOkResponse({ type: FinancialSummaryDto })
  summary(@Param('id', UUID) id: string): Promise<FinancialSummaryDto> {
    return this.financialSummary.execute(id);
  }

  // ─── UC-16 — Cancelamento e reembolsos ─────────────────────────────────

  @Get('activities/:id/cancellation-impact')
  @ApiTags('activities')
  @ApiOperation({
    summary: 'UC-16 passo 2 — ingressos emitidos, valor confirmado e reservas',
  })
  @ApiOkResponse({ type: CancellationImpactDto })
  impact(@Param('id', UUID) id: string): Promise<CancellationImpactDto> {
    return this.cancellationImpact.execute(id);
  }

  @Post('activities/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiTags('activities')
  @ApiOperation({
    summary:
      'UC-16 — cancelar: rejeita os pendentes e passa os confirmados a "A reembolsar"',
  })
  @ApiOkResponse({ type: CancelActivityResultDto })
  cancel(
    @Param('id', UUID) id: string,
    @Body() dto: CancelActivityDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<CancelActivityResultDto> {
    return this.cancelActivity.execute(id, dto, meta);
  }

  @Post('payments/:id/refund')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(PROOF_UPLOAD)
  @ApiConsumes('multipart/form-data')
  @multipartBody('JSON de RefundPaymentDto')
  @ApiTags('payments')
  @ApiOperation({
    summary:
      'UC-16 — registar reembolso (valor total; recibo "REEMBOLSADO", ingressos reembolsados)',
  })
  @ApiOkResponse({ type: PaymentResponseDto })
  async refund(
    @Param('id', UUID) id: string,
    @Body('data') data: string,
    @UploadedFile() proof: Express.Multer.File | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    const dto = await parseJsonBody(data, RefundPaymentDto);
    return this.refundPayment.execute(id, dto, proof, meta);
  }

  @Get('payments/:id/refund/proof')
  @Header('Cache-Control', 'private, no-store')
  @ApiTags('payments')
  @ApiOperation({ summary: 'UC-16 — comprovativo do reembolso' })
  async refundProofFile(
    @Param('id', UUID) id: string,
  ): Promise<StreamableFile> {
    const file = await this.refundProof.execute(id);
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: 'inline',
    });
  }

  @Post('payments/:id/donation')
  @HttpCode(HttpStatus.OK)
  @ApiTags('payments')
  @ApiOperation({
    summary:
      'UC-16 — converter em donativo (com a concordância do comprador; ingressos anulados)',
  })
  @ApiOkResponse({ type: PaymentResponseDto })
  donation(
    @Param('id', UUID) id: string,
    @Body() dto: ConvertToDonationDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    return this.convertToDonation.execute(id, dto, meta);
  }
}
