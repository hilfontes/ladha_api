import { Module } from '@nestjs/common';
import { AdminUsersUseCases } from './application/admin-users.use-cases';
import { AdminUserRepository } from './infrastructure/admin-user.prisma-repository';
import { AdminUsersController } from './presentation/admin-users.controller';

/** Contas da administração (UC-19). Login, 2FA e sessões: UC-A01 a UC-A04 (por fazer). */
@Module({
  controllers: [AdminUsersController],
  providers: [AdminUsersUseCases, AdminUserRepository],
})
export class UsersModule {}
