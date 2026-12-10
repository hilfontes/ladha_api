import { PortalMemberGuard } from '@/modules/portal-access/presentation/portal-member.guard';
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
  UseGuards,
} from '@nestjs/common';
import {
  ApiConsumes,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PaginatedResponse } from '@/shared/application/pagination';
import type { RequestMeta } from '@/shared/application/request-meta';
import {
  PORTAL_MEMBER_HEADER,
  PortalMemberId,
} from '@/shared/presentation/decorators/portal-member.decorator';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import { parseJsonBody } from '@/shared/presentation/pipes/parse-json-body';
import { PaymentOrigin } from '../../domain/enums/payment.enums';
import { MyPaymentsQueryDto } from '../../application/dtos/list-payments-query.dto';
import {
  PaymentSelectionDto,
  SubmitPaymentDto,
} from '../../application/dtos/payment-input.dto';
import {
  BillingOverviewDto,
  PaginatedPaymentsResponseDto,
  PaymentQuoteDto,
  PaymentResponseDto,
  RegisterPaymentResultDto,
} from '../../application/dtos/payment-response.dto';
import {
  GetBillingOverviewUseCase,
  QuotePaymentUseCase,
} from '../../application/use-cases/billing/billing.use-cases';
import {
  GetMyPaymentUseCase,
  GetPaymentProofUseCase,
} from '../../application/use-cases/get-payment/get-payment.use-cases';
import { ListMyPaymentsUseCase } from '../../application/use-cases/list-payments/list-payments.use-case';
import { GetReceiptPdfUseCase } from '../../application/use-cases/receipts/receipt.use-cases';
import {
  CancelPaymentUseCase,
  SubmitPaymentUseCase,
} from '../../application/use-cases/submit-payment/submit-payment.use-cases';
import { multipartBody, PROOF_UPLOAD } from './payments.controller';
import { pdfResponse } from './receipts.controller';
import { Public } from '@/shared/presentation/decorators/auth.decorators';

const UUID = new ParseUUIDPipe({ version: '4' });

/**
 * Portal do associado — pagamentos (UC-09) e recibos (UC-12). Cada rota só
 * vê os dados do próprio associado (verificação no servidor, NFR 6).
 * TODO(UC-A01/UC-04): identidade pela sessão; hoje vem de um cabeçalho de demonstração.
 */
@ApiTags('portal')
@ApiHeader({
  name: PORTAL_MEMBER_HEADER,
  required: true,
  description: 'Id da ficha do associado (modo de demonstração, sem sessão)',
})
@UseGuards(PortalMemberGuard)
@Public()
@Controller('portal')
export class PortalPaymentsController {
  constructor(
    private readonly billingOverview: GetBillingOverviewUseCase,
    private readonly quotePayment: QuotePaymentUseCase,
    private readonly submitPayment: SubmitPaymentUseCase,
    private readonly cancelPayment: CancelPaymentUseCase,
    private readonly listMyPayments: ListMyPaymentsUseCase,
    private readonly getMyPayment: GetMyPaymentUseCase,
    private readonly getProof: GetPaymentProofUseCase,
    private readonly getReceiptPdf: GetReceiptPdfUseCase,
  ) {}

  @Get('billing')
  @ApiOperation({
    summary: 'UC-09 — situação das quotas, instruções e opções de pagamento',
  })
  @ApiOkResponse({ type: BillingOverviewDto })
  billing(@PortalMemberId() memberId: string): Promise<BillingOverviewDto> {
    return this.billingOverview.execute(memberId, PaymentOrigin.MEMBER);
  }

  @Post('payments/quote')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'UC-09 passo 4 — resumo calculado (meses, valor)' })
  @ApiOkResponse({ type: PaymentQuoteDto })
  quote(
    @PortalMemberId() memberId: string,
    @Body() dto: PaymentSelectionDto,
  ): Promise<PaymentQuoteDto> {
    return this.quotePayment.execute(memberId, dto, PaymentOrigin.MEMBER);
  }

  @Post('payments')
  @UseInterceptors(PROOF_UPLOAD)
  @ApiConsumes('multipart/form-data')
  @multipartBody('JSON de SubmitPaymentDto')
  @ApiOperation({
    summary:
      'UC-09 — submeter pagamento para confirmação (comprovativo obrigatório)',
  })
  @ApiCreatedResponse({ type: RegisterPaymentResultDto })
  async submit(
    @PortalMemberId() memberId: string,
    @Body('data') data: string,
    @UploadedFile() proof: Express.Multer.File | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    const dto = await parseJsonBody(data, SubmitPaymentDto);
    return this.submitPayment.execute(memberId, dto, proof, meta);
  }

  @Get('payments')
  @ApiOperation({ summary: 'UC-12 — os meus pagamentos (ECR-14)' })
  @ApiOkResponse({ type: PaginatedPaymentsResponseDto })
  list(
    @PortalMemberId() memberId: string,
    @Query() query: MyPaymentsQueryDto,
  ): Promise<PaginatedResponse<PaymentResponseDto>> {
    return this.listMyPayments.execute(memberId, query);
  }

  @Get('payments/:id')
  @ApiOkResponse({ type: PaymentResponseDto })
  detail(
    @PortalMemberId() memberId: string,
    @Param('id', UUID) id: string,
  ): Promise<PaymentResponseDto> {
    return this.getMyPayment.execute(memberId, id);
  }

  @Post('payments/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'UC-09 A1 — cancelar uma submissão pendente' })
  @ApiOkResponse({ type: PaymentResponseDto })
  cancel(
    @PortalMemberId() memberId: string,
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    return this.cancelPayment.execute(memberId, id, meta);
  }

  @Get('payments/:id/proof')
  @Header('Cache-Control', 'private, no-store')
  async proof(
    @PortalMemberId() memberId: string,
    @Param('id', UUID) id: string,
  ): Promise<StreamableFile> {
    const file = await this.getProof.execute(id, memberId);
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: 'inline',
    });
  }

  @Get('receipts/:id/pdf')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'UC-12 — recibo do próprio associado (404 + auditoria para os outros)',
  })
  async receipt(
    @PortalMemberId() memberId: string,
    @Param('id', UUID) id: string,
    @Query('download') download: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    const file = await this.getReceiptPdf.execute(
      id,
      { ...meta, actorId: memberId, actorName: 'Associado (portal)' },
      memberId,
    );
    return pdfResponse(file, download === '1');
  }
}
