import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '@/config/env.validation';
import {
  type ISettingsStore,
  SETTINGS_STORE,
} from '@/shared/application/ports/settings-store.port';
import { ActivitiesModule } from '../activities/activities.module';
import { MembersModule } from '../members/members.module';
import { PaymentsModule } from '../payments/payments.module';
import { ACTIVITY_CANCELLATION_REPOSITORY } from './application/ports/activity-cancellation.port';
import { TICKET_DOCUMENTS } from './application/ports/ticket-documents.port';
import {
  TICKET_SETTINGS,
  TicketSalesService,
  TicketSettings,
} from './application/services/ticket-sales.service';
import {
  ExportActivitySalesUseCase,
  GetActivitySalesUseCase,
  GetCancellationImpactUseCase,
  GetFinancialSummaryUseCase,
  GetTicketsPdfUseCase,
} from './application/use-cases/activity-sales.use-cases';
import {
  CancelActivityUseCase,
  ConvertToDonationUseCase,
  GetRefundProofUseCase,
  RefundPaymentUseCase,
} from './application/use-cases/cancellation.use-cases';
import { ExpireReservationsUseCase } from './application/use-cases/expire-reservations.use-case';
import {
  GetPortalActivityUseCase,
  GetReservationInfoUseCase,
  ListMyTicketsUseCase,
  ListPortalActivitiesUseCase,
  QuoteMyTicketsUseCase,
  ReserveTicketsUseCase,
  SubmitTicketProofUseCase,
} from './application/use-cases/portal-tickets.use-cases';
import {
  FindExternalBuyersUseCase,
  GetSaleOptionsUseCase,
  QuoteTicketsUseCase,
  SellTicketsUseCase,
} from './application/use-cases/sales.use-cases';
import { TicketDocumentsRenderer } from './infrastructure/documents/ticket-documents.renderer';
import { ReservationExpiryJob } from './infrastructure/jobs/reservation-expiry.job';
import { ActivityCancellationPrismaRepository } from './infrastructure/repositories/activity-cancellation.prisma-repository';
import { PortalTicketsController } from './presentation/controllers/portal-tickets.controller';
import { TicketsController } from './presentation/controllers/tickets.controller';

/**
 * Venda (UC-14) e compra (UC-15) de ingressos, cancelamento de actividades e
 * reembolsos (UC-16). Os ingressos são emitidos na confirmação do pagamento
 * (PaymentsModule), na mesma transacção do recibo.
 */
@Module({
  imports: [MembersModule, PaymentsModule, ActivitiesModule],
  controllers: [TicketsController, PortalTicketsController],
  providers: [
    GetSaleOptionsUseCase,
    QuoteTicketsUseCase,
    SellTicketsUseCase,
    FindExternalBuyersUseCase,
    GetActivitySalesUseCase,
    ExportActivitySalesUseCase,
    GetFinancialSummaryUseCase,
    GetCancellationImpactUseCase,
    GetTicketsPdfUseCase,
    CancelActivityUseCase,
    RefundPaymentUseCase,
    ConvertToDonationUseCase,
    GetRefundProofUseCase,
    ListPortalActivitiesUseCase,
    GetPortalActivityUseCase,
    QuoteMyTicketsUseCase,
    ReserveTicketsUseCase,
    GetReservationInfoUseCase,
    SubmitTicketProofUseCase,
    ListMyTicketsUseCase,
    ExpireReservationsUseCase,
    TicketSalesService,
    ReservationExpiryJob,
    {
      provide: TICKET_SETTINGS,
      inject: [ConfigService, SETTINGS_STORE],
      // Prazo da reserva e gratuitos: parâmetros do sistema (UC-19), lidos em cada uso.
      useFactory: (
        config: ConfigService<EnvironmentVariables, true>,
        store: ISettingsStore,
      ): TicketSettings => ({
        get reservationHours() {
          return store.system().ticketReservationHours;
        },
        get autoConfirmFree() {
          return store.system().autoConfirmFreeTickets;
        },
        expiryIntervalMinutes: config.get(
          'RESERVATION_EXPIRY_INTERVAL_MINUTES',
          { infer: true },
        ),
      }),
    },
    {
      provide: ACTIVITY_CANCELLATION_REPOSITORY,
      useClass: ActivityCancellationPrismaRepository,
    },
    { provide: TICKET_DOCUMENTS, useClass: TicketDocumentsRenderer },
  ],
  exports: [
    ExpireReservationsUseCase,
    GetActivitySalesUseCase,
    GetFinancialSummaryUseCase,
  ],
})
export class TicketsModule {}
