import { Global, Module } from '@nestjs/common';
import { PortalAccessUseCases } from './application/portal-access.use-cases';
import { MemberAccountRepository } from './infrastructure/member-account.prisma-repository';
import { MemberSessionTokens } from './infrastructure/member-session-tokens';
import { ScryptPasswordHasher } from './infrastructure/scrypt-password-hasher';
import { MemberPortalAccessController } from './presentation/member-portal-access.controller';
import { PortalAuthController } from './presentation/portal-auth.controller';
import { PortalMemberGuard } from './presentation/portal-member.guard';

/**
 * Acesso do associado ao portal (UC-04) e login do associado (UC-A01).
 * Global: o PortalMemberGuard é usado pelos controladores do portal noutros módulos.
 */
@Global()
@Module({
  controllers: [MemberPortalAccessController, PortalAuthController],
  providers: [
    PortalAccessUseCases,
    MemberAccountRepository,
    ScryptPasswordHasher,
    MemberSessionTokens,
    PortalMemberGuard,
  ],
  exports: [MemberSessionTokens, PortalMemberGuard],
})
export class PortalAccessModule {}
