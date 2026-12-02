import { Injectable } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import {
  AdminRole,
  AdminStatus,
  AdminUser,
  AdminUserRuleError,
} from '../domain/admin-user.entity';

type Row = Prisma.AdminUserGetPayload<{
  include: { member: { select: { memberNumber: true; fullName: true } } };
}>;

export interface AdminUserRecord {
  user: AdminUser;
  member: { memberNumber: number; fullName: string } | null;
}

function toDomain(row: Row): AdminUser {
  return AdminUser.restore({
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    role: row.role as AdminRole,
    status: row.status as AdminStatus,
    memberId: row.memberId,
    invitation:
      row.invitationTokenHash && row.invitationExpiresAt
        ? {
            tokenHash: row.invitationTokenHash,
            expiresAt: row.invitationExpiresAt,
          }
        : null,
    invitedAt: row.invitedAt,
    activatedAt: row.activatedAt,
    lastLoginAt: row.lastLoginAt,
    twoFactorEnabled: row.twoFactorEnabled,
    sessionsRevokedAt: row.sessionsRevokedAt,
    createdAt: row.createdAt,
  });
}

function toData(user: AdminUser) {
  const p = user.snapshot;
  return {
    fullName: p.fullName,
    email: p.email,
    phone: p.phone,
    role: p.role,
    status: p.status,
    memberId: p.memberId,
    invitationTokenHash: p.invitation?.tokenHash ?? null,
    invitationExpiresAt: p.invitation?.expiresAt ?? null,
    invitedAt: p.invitedAt,
    activatedAt: p.activatedAt,
    lastLoginAt: p.lastLoginAt,
    twoFactorEnabled: p.twoFactorEnabled,
    sessionsRevokedAt: p.sessionsRevokedAt,
  };
}

const INCLUDE = { member: { select: { memberNumber: true, fullName: true } } };

@Injectable()
export class AdminUserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<AdminUserRecord[]> {
    const rows = await this.prisma.adminUser.findMany({
      include: INCLUDE,
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
    });
    return rows.map((row) => ({ user: toDomain(row), member: row.member }));
  }

  async findById(id: string): Promise<AdminUser | null> {
    const row = await this.prisma.adminUser.findUnique({
      where: { id },
      include: INCLUDE,
    });
    return row ? toDomain(row) : null;
  }

  async create(user: AdminUser): Promise<void> {
    await this.translate(() =>
      this.prisma.adminUser.create({ data: { id: user.id, ...toData(user) } }),
    );
  }

  /**
   * Grava e garante a regra 1 do UC-19 — tem de ficar pelo menos um Super
   * Admin activo. Os Super Admins activos são bloqueados primeiro, por isso
   * duas despromoções em simultâneo não deixam a associação sem nenhum.
   */
  async save(user: AdminUser): Promise<void> {
    await this.translate(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM admin_users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE' FOR UPDATE`;
        await tx.adminUser.update({
          where: { id: user.id },
          data: toData(user),
        });
        const remaining = await tx.adminUser.count({
          where: { role: 'SUPER_ADMIN', status: 'ACTIVE' },
        });
        if (remaining === 0) {
          throw new AdminUserRuleError(
            'Tem de existir sempre pelo menos um Super Admin activo.',
            'LAST_SUPER_ADMIN',
          );
        }
      }),
    );
  }

  private async translate<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const target = JSON.stringify(error.meta ?? {});
        throw new DomainValidationError(
          target.includes('member')
            ? {
                memberId: [
                  'Esta ficha de associado já está ligada a outra conta.',
                ],
              }
            : { email: ['Já existe uma conta com este email.'] },
        );
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new DomainValidationError({
          memberId: ['Ficha de associado desconhecida.'],
        });
      }
      throw error;
    }
  }
}
