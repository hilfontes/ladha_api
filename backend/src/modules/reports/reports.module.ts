import { Module } from '@nestjs/common';
import { ActivitiesModule } from '../activities/activities.module';
import { LocationsModule } from '../locations/locations.module';
import { MembersModule } from '../members/members.module';
import { PaymentsModule } from '../payments/payments.module';
import { TicketsModule } from '../tickets/tickets.module';
import { ReportBuilders } from './application/builders/report-builders';
import { REPORT_DOCUMENTS } from './application/ports/report-documents.port';
import { REPORTS_READ_REPOSITORY } from './application/ports/reports-read.port';
import {
  ExportReportUseCase,
  GetReportCatalogUseCase,
  PreviewReportUseCase,
} from './application/reports.use-cases';
import { ReportDocumentsRenderer } from './infrastructure/documents/report-documents.renderer';
import { ReportsReadPrismaRepository } from './infrastructure/repositories/reports-read.prisma-repository';
import { ReportsController } from './presentation/reports.controller';

/** Relatórios R-01 a R-08 (UC-17): pré-visualização, CSV e PDF. Só leitura. */
@Module({
  imports: [
    MembersModule,
    PaymentsModule,
    ActivitiesModule,
    TicketsModule,
    LocationsModule,
  ],
  controllers: [ReportsController],
  providers: [
    ReportBuilders,
    GetReportCatalogUseCase,
    PreviewReportUseCase,
    ExportReportUseCase,
    { provide: REPORTS_READ_REPOSITORY, useClass: ReportsReadPrismaRepository },
    { provide: REPORT_DOCUMENTS, useClass: ReportDocumentsRenderer },
  ],
})
export class ReportsModule {}
