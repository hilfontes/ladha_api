import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { MembersModule } from '../members/members.module';
import { RECEIPT_DOCUMENTS } from './application/ports/receipt-documents.port';
import { BillingService } from './application/services/billing.service';
import { PaymentConfirmer } from './application/services/payment-confirmer';
import { PaymentProofStore } from './application/services/payment-proof.store';
import { ReceiptDraftFactory } from './application/services/receipt-draft.factory';
import {
  GetBillingOverviewUseCase,
  QuotePaymentUseCase,
} from './application/use-cases/billing/billing.use-cases';
import {
  GetMyPaymentUseCase,
  GetPaymentProofUseCase,
  GetPaymentUseCase,
} from './application/use-cases/get-payment/get-payment.use-cases';
import {
  GetPendingCountUseCase,
  ListMyPaymentsUseCase,
  ListPaymentsUseCase,
} from './application/use-cases/list-payments/list-payments.use-case';
import {
  ExportReceiptsUseCase,
  GetReceiptPdfUseCase,
  ListReceiptsUseCase,
  ResendReceiptUseCase,
  VerifyReceiptUseCase,
} from './application/use-cases/receipts/receipt.use-cases';
import { RegisterPaymentUseCase } from './application/use-cases/register-payment/register-payment.use-case';
import {
  ConfirmPaymentsBatchUseCase,
  ConfirmPaymentUseCase,
  RejectPaymentUseCase,
  VoidPaymentUseCase,
} from './application/use-cases/review-payment/review-payment.use-cases';
import {
  CancelPaymentUseCase,
  SubmitPaymentUseCase,
} from './application/use-cases/submit-payment/submit-payment.use-cases';
import {
  BILLING_CATALOG,
  PAYMENT_REPOSITORY,
  RECEIPT_REPOSITORY,
} from './domain/interfaces/payment-repository.interface';
import { billingSettingsProvider } from './infrastructure/config/billing-settings.provider';
import { ReceiptDocumentsRenderer } from './infrastructure/documents/receipt-documents.renderer';
import { BillingCatalogPrismaRepository } from './infrastructure/repositories/billing-catalog.prisma-repository';
import { PaymentPrismaRepository } from './infrastructure/repositories/payment.prisma-repository';
import { ReceiptPrismaRepository } from './infrastructure/repositories/receipt.prisma-repository';
import { PaymentsController } from './presentation/controllers/payments.controller';
import { PortalPaymentsController } from './presentation/controllers/portal-payments.controller';
import {
  PublicReceiptsController,
  ReceiptsController,
} from './presentation/controllers/receipts.controller';

/** Pagamentos (UC-08 a UC-11), recibos (UC-12) e emissão dos ingressos na confirmação. */
@Module({
  imports: [
    MembersModule,
    // Rate limiting só na verificação pública de recibos (UC-12 A3).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }]),
  ],
  controllers: [
    PaymentsController,
    ReceiptsController,
    PublicReceiptsController,
    PortalPaymentsController,
  ],
  providers: [
    // Use cases
    ListPaymentsUseCase,
    ListMyPaymentsUseCase,
    GetPendingCountUseCase,
    GetBillingOverviewUseCase,
    QuotePaymentUseCase,
    RegisterPaymentUseCase,
    SubmitPaymentUseCase,
    CancelPaymentUseCase,
    GetPaymentUseCase,
    GetMyPaymentUseCase,
    GetPaymentProofUseCase,
    ConfirmPaymentUseCase,
    ConfirmPaymentsBatchUseCase,
    RejectPaymentUseCase,
    VoidPaymentUseCase,
    ListReceiptsUseCase,
    ExportReceiptsUseCase,
    GetReceiptPdfUseCase,
    ResendReceiptUseCase,
    VerifyReceiptUseCase,
    // Serviços de aplicação
    BillingService,
    PaymentConfirmer,
    PaymentProofStore,
    ReceiptDraftFactory,
    // Infraestrutura
    billingSettingsProvider,
    { provide: PAYMENT_REPOSITORY, useClass: PaymentPrismaRepository },
    { provide: RECEIPT_REPOSITORY, useClass: ReceiptPrismaRepository },
    { provide: BILLING_CATALOG, useClass: BillingCatalogPrismaRepository },
    { provide: RECEIPT_DOCUMENTS, useClass: ReceiptDocumentsRenderer },
  ],
  exports: [
    PAYMENT_REPOSITORY,
    RECEIPT_REPOSITORY,
    BILLING_CATALOG,
    BillingService,
    PaymentConfirmer,
    PaymentProofStore,
  ],
})
export class PaymentsModule {}
