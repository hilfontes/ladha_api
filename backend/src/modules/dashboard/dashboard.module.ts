import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module';
import { PaymentsModule } from '../payments/payments.module';
import { GetDashboardSummaryUseCase } from './application/use-cases/get-dashboard-summary/get-dashboard-summary.use-case';
import { DashboardController } from './presentation/controllers/dashboard.controller';

@Module({
  imports: [MembersModule, PaymentsModule],
  controllers: [DashboardController],
  providers: [GetDashboardSummaryUseCase],
})
export class DashboardModule {}
