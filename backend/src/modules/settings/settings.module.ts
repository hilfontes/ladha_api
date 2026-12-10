import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module';
import {
  BillingSettingsUseCases,
  OrganizationUseCases,
  ReferenceTablesUseCases,
  SiteContentUseCases,
  SystemParametersUseCases,
  TermsUseCases,
} from './application/settings.use-cases';
import { SettingsAdminRepository } from './infrastructure/settings-admin.prisma-repository';
import { SettingsController } from './presentation/settings.controller';

/** Configurações: Jóia e Quotas (UC-06), organização, parâmetros, termos e tabelas (UC-19). */
@Module({
  imports: [MembersModule],
  controllers: [SettingsController],
  providers: [
    BillingSettingsUseCases,
    OrganizationUseCases,
    SystemParametersUseCases,
    TermsUseCases,
    ReferenceTablesUseCases,
    SiteContentUseCases,
    SettingsAdminRepository,
  ],
})
export class SettingsModule {}
