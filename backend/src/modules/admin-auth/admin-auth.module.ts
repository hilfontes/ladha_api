import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AdminAuthUseCases } from './application/admin-auth.use-cases';
import { AdminAuthRepository } from './infrastructure/admin-auth.prisma-repository';
import { AdminTokens } from './infrastructure/admin-tokens';
import { TotpService } from './infrastructure/totp';
import { AdminAuthController } from './presentation/admin-auth.controller';
import { AdminAuthGuard } from './presentation/admin-auth.guard';

/**
 * Autenticação dos administradores (UC-A01 a UC-A04). O AdminAuthGuard é
 * global: todas as rotas exigem sessão, excepto as marcadas com @Public().
 */
@Global()
@Module({
  controllers: [AdminAuthController],
  providers: [
    AdminAuthUseCases,
    AdminAuthRepository,
    AdminTokens,
    TotpService,
    { provide: APP_GUARD, useClass: AdminAuthGuard },
  ],
  exports: [AdminAuthRepository],
})
export class AdminAuthModule {}
