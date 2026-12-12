import { Module } from '@nestjs/common';
import {
  type ISettingsStore,
  SETTINGS_STORE,
} from '@/shared/application/ports/settings-store.port';
import { LocationsModule } from '../locations/locations.module';
import { MEMBER_DOCUMENTS } from './application/ports/member-documents.port';
import { MemberDetailAssembler } from './application/services/member-detail.assembler';
import { MemberIntegrityChecker } from './application/services/member-integrity.checker';
import { ChangeMemberStatusUseCase } from './application/use-cases/change-member-status/change-member-status.use-case';
import { CheckMemberDuplicatesUseCase } from './application/use-cases/check-member-duplicates/check-member-duplicates.use-case';
import { DeleteMemberUseCase } from './application/use-cases/delete-member/delete-member.use-case';
import { ExportMembersUseCase } from './application/use-cases/export-members/export-members.use-case';
import { GetMemberUseCase } from './application/use-cases/get-member/get-member.use-case';
import { GetMemberHistoryUseCase } from './application/use-cases/get-member-history/get-member-history.use-case';
import { GetMyProfileUseCase } from './application/use-cases/get-my-profile/get-my-profile.use-case';
import { ListMembersUseCase } from './application/use-cases/list-members/list-members.use-case';
import {
  GetMemberFileUseCase,
  RemoveMemberFileUseCase,
  UploadMemberFileUseCase,
} from './application/use-cases/member-files/member-files.use-cases';
import { PrintMemberFormUseCase } from './application/use-cases/print-member-form/print-member-form.use-case';
import { RegisterMemberUseCase } from './application/use-cases/register-member/register-member.use-case';
import { UpdateMemberUseCase } from './application/use-cases/update-member/update-member.use-case';
import {
  DUES_POLICY,
  MEMBER_REPOSITORY,
} from './domain/interfaces/member-repository.interface';
import { DuesPolicy } from './domain/value-objects/dues-policy.vo';
import { MemberDocumentsRenderer } from './infrastructure/documents/member-documents.renderer';
import { MemberPrismaRepository } from './infrastructure/repositories/member.prisma-repository';
import { MembersController } from './presentation/controllers/members.controller';
import { PortalProfileController } from './presentation/controllers/portal-profile.controller';

@Module({
  imports: [LocationsModule],
  controllers: [MembersController, PortalProfileController],
  providers: [
    // Use cases (UC-01 a UC-03)
    RegisterMemberUseCase,
    CheckMemberDuplicatesUseCase,
    ListMembersUseCase,
    GetMemberUseCase,
    UpdateMemberUseCase,
    ChangeMemberStatusUseCase,
    DeleteMemberUseCase,
    UploadMemberFileUseCase,
    RemoveMemberFileUseCase,
    GetMemberFileUseCase,
    GetMemberHistoryUseCase,
    ExportMembersUseCase,
    PrintMemberFormUseCase,
    // UC-05 — portal do associado
    GetMyProfileUseCase,
    // Serviços de aplicação
    MemberDetailAssembler,
    MemberIntegrityChecker,
    // Infraestrutura
    { provide: MEMBER_REPOSITORY, useClass: MemberPrismaRepository },
    { provide: MEMBER_DOCUMENTS, useClass: MemberDocumentsRenderer },
    {
      provide: DUES_POLICY,
      inject: [SETTINGS_STORE],
      // UC-06 — dia de vencimento configurável (lido em cada cálculo).
      useFactory: (settings: ISettingsStore) =>
        DuesPolicy.live(() => settings.billing().dueDay),
    },
  ],
  exports: [MEMBER_REPOSITORY, DUES_POLICY],
})
export class MembersModule {}
