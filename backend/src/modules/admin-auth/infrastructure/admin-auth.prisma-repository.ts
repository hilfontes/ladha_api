import { Injectable } from '@nestjs/common';
import { AdminSessionEndReason, Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';

export type AuthAdminRecord = Prisma.AdminUserGetPayload<object>;
export type AdminSessionRecord = Prisma.AdminSessionGetPayload<object>;
export type SessionWithAdmin = AdminSessionRecord & {
  adminUser: AuthAdminRecord;
};

/** Dados de autenticação dos administradores e as suas sessões (UC-A01/A03). */
@Injectable()
export class AdminAuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByEmail(email: string): Promise<AuthAdminRecord | null> {
    return this.prisma.adminUser.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
  }

  findById(id: string): Promise<AuthAdminRecord | null> {
    return this.prisma.adminUser.findUnique({ where: { id } });
  }

  /** Administradores com isenção do 2FA ainda em vigor. */
  findActiveTwoFactorExemptions(now: Date): Promise<AuthAdminRecord[]> {
    return this.prisma.adminUser.findMany({
      where: { twoFactorExemptUntil: { gt: now } },
    });
  }

  findByInvitationHash(tokenHash: string): Promise<AuthAdminRecord | null> {
    return this.prisma.adminUser.findFirst({
      where: { invitationTokenHash: tokenHash },
    });
  }

  update(
    id: string,
    data: Prisma.AdminUserUpdateInput,
  ): Promise<AuthAdminRecord> {
    return this.prisma.adminUser.update({ where: { id }, data });
  }

  createSession(
    data: Prisma.AdminSessionUncheckedCreateInput,
  ): Promise<AdminSessionRecord> {
    return this.prisma.adminSession.create({ data });
  }

  findSession(id: string): Promise<SessionWithAdmin | null> {
    return this.prisma.adminSession.findUnique({
      where: { id },
      include: { adminUser: true },
    });
  }

  touchSession(id: string, now: Date): Promise<unknown> {
    return this.prisma.adminSession.update({
      where: { id },
      data: { lastSeenAt: now },
    });
  }

  endSession(
    id: string,
    reason: AdminSessionEndReason,
    now: Date,
  ): Promise<unknown> {
    return this.prisma.adminSession.updateMany({
      where: { id, endedAt: null },
      data: { endedAt: now, endReason: reason },
    });
  }

  /** Termina as sessões activas de um administrador (excepto `exceptId`). Devolve quantas. */
  async endActiveSessions(
    adminUserId: string,
    reason: AdminSessionEndReason,
    now: Date,
    exceptId?: string,
  ): Promise<number> {
    const result = await this.prisma.adminSession.updateMany({
      where: {
        adminUserId,
        endedAt: null,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      data: { endedAt: now, endReason: reason },
    });
    return result.count;
  }

  listSessions(
    adminUserId: string,
    take: number,
  ): Promise<AdminSessionRecord[]> {
    return this.prisma.adminSession.findMany({
      where: { adminUserId },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  /** UC-A03 4.1.1 — sessões activas de todos os administradores. */
  activeSessions(): Promise<
    (AdminSessionRecord & {
      adminUser: { fullName: string; email: string; role: string };
    })[]
  > {
    return this.prisma.adminSession.findMany({
      where: { endedAt: null },
      orderBy: { lastSeenAt: 'desc' },
      include: {
        adminUser: { select: { fullName: true, email: true, role: true } },
      },
    });
  }
}
