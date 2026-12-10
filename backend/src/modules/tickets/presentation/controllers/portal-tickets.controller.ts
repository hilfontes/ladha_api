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
import type { RequestMeta } from '@/shared/application/request-meta';
import {
  PORTAL_MEMBER_HEADER,
  PortalMemberId,
} from '@/shared/presentation/decorators/portal-member.decorator';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import { parseJsonBody } from '@/shared/presentation/pipes/parse-json-body';
import { ActivityResponseDto } from '@/modules/activities/application/dtos/activity-response.dto';
import { RegisterPaymentResultDto } from '@/modules/payments/application/dtos/payment-response.dto';
import {
  multipartBody,
  PROOF_UPLOAD,
} from '@/modules/payments/presentation/controllers/payments.controller';
import { pdfResponse } from '@/modules/payments/presentation/controllers/receipts.controller';
import {
  PortalTicketQuoteDto,
  ReserveTicketsDto,
  SubmitTicketProofDto,
} from '../../application/dtos/ticket-input.dto';
import {
  MyTicketsGroupDto,
  PortalActivityDetailDto,
  ReservationInfoDto,
  TicketQuoteDto,
} from '../../application/dtos/ticket-response.dto';
import { GetTicketsPdfUseCase } from '../../application/use-cases/activity-sales.use-cases';
import {
  GetPortalActivityUseCase,
  GetReservationInfoUseCase,
  ListMyTicketsUseCase,
  ListPortalActivitiesUseCase,
  QuoteMyTicketsUseCase,
  ReserveTicketsUseCase,
  SubmitTicketProofUseCase,
} from '../../application/use-cases/portal-tickets.use-cases';
import { Public } from '@/shared/presentation/decorators/auth.decorators';

const UUID = new ParseUUIDPipe({ version: '4' });

/**
 * Portal do associado — actividades e ingressos (UC-15). Cancelar uma reserva
 * usa `POST /portal/payments/:id/cancel` (UC-15 A2 = UC-09 A1).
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
export class PortalTicketsController {
  constructor(
    private readonly listActivities: ListPortalActivitiesUseCase,
    private readonly getActivity: GetPortalActivityUseCase,
    private readonly quoteTickets: QuoteMyTicketsUseCase,
    private readonly reserveTickets: ReserveTicketsUseCase,
    private readonly reservationInfo: GetReservationInfoUseCase,
    private readonly submitProof: SubmitTicketProofUseCase,
    private readonly listMyTickets: ListMyTicketsUseCase,
    private readonly ticketsPdf: GetTicketsPdfUseCase,
  ) {}

  @Get('activities')
  @ApiOperation({ summary: 'ECR-21 — actividades publicadas, por data' })
  @ApiOkResponse({ type: ActivityResponseDto, isArray: true })
  activities(
    @PortalMemberId() memberId: string,
  ): Promise<ActivityResponseDto[]> {
    return this.listActivities.execute(memberId);
  }

  @Get('activities/:id')
  @ApiOperation({
    summary:
      'ECR-22 — detalhe e tipos de ingresso (com o motivo dos indisponíveis)',
  })
  @ApiOkResponse({ type: PortalActivityDetailDto })
  activity(
    @PortalMemberId() memberId: string,
    @Param('id', UUID) id: string,
  ): Promise<PortalActivityDetailDto> {
    return this.getActivity.execute(memberId, id);
  }

  @Post('tickets/quote')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'UC-15 passo 4 — total calculado no backend' })
  @ApiOkResponse({ type: TicketQuoteDto })
  quote(
    @PortalMemberId() memberId: string,
    @Body() dto: PortalTicketQuoteDto,
  ): Promise<TicketQuoteDto> {
    return this.quoteTickets.execute(memberId, dto);
  }

  @Post('tickets/reservations')
  @ApiOperation({
    summary:
      'UC-15 passo 5 — reservar (Pendente) durante o prazo de reserva; gratuitos sem pagamento',
  })
  @ApiCreatedResponse({ type: RegisterPaymentResultDto })
  reserve(
    @PortalMemberId() memberId: string,
    @Body() dto: ReserveTicketsDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    return this.reserveTickets.execute(memberId, dto, meta);
  }

  @Get('tickets')
  @ApiOperation({ summary: 'ECR-24 — os meus ingressos, por actividade' })
  @ApiOkResponse({ type: MyTicketsGroupDto, isArray: true })
  myTickets(@PortalMemberId() memberId: string): Promise<MyTicketsGroupDto[]> {
    return this.listMyTickets.execute(memberId);
  }

  @Get('tickets/:paymentId/payment-info')
  @ApiOperation({ summary: 'ECR-23 — instruções e coordenadas de pagamento' })
  @ApiOkResponse({ type: ReservationInfoDto })
  info(
    @PortalMemberId() memberId: string,
    @Param('paymentId', UUID) paymentId: string,
  ): Promise<ReservationInfoDto> {
    return this.reservationInfo.execute(memberId, paymentId);
  }

  @Post('tickets/:paymentId/proof')
  @UseInterceptors(PROOF_UPLOAD)
  @ApiConsumes('multipart/form-data')
  @multipartBody('JSON de SubmitTicketProofDto')
  @ApiOperation({
    summary: 'UC-15 passo 6 — comprovativo da reserva (antes de expirar)',
  })
  @ApiOkResponse({ type: RegisterPaymentResultDto })
  async proof(
    @PortalMemberId() memberId: string,
    @Param('paymentId', UUID) paymentId: string,
    @Body('data') data: string,
    @UploadedFile() proof: Express.Multer.File | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<RegisterPaymentResultDto> {
    const dto = await parseJsonBody(data, SubmitTicketProofDto);
    return this.submitProof.execute(memberId, paymentId, dto, proof, meta);
  }

  @Get('tickets/:paymentId/pdf')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'UC-15 passo 8 — PDF dos meus ingressos (só se emitidos)',
  })
  async pdf(
    @PortalMemberId() memberId: string,
    @Param('paymentId', UUID) paymentId: string,
    @Query('download') download: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    const file = await this.ticketsPdf.execute(
      paymentId,
      { ...meta, actorId: memberId, actorName: 'Associado (portal)' },
      memberId,
    );
    return pdfResponse(file, download === '1');
  }
}
