import { Injectable } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import {
  AuditEntry,
  AuditEntryInput,
  AuditResult,
  IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { PageRequest, PageResult } from '@/shared/application/pagination';
import { PrismaService } from '../database/prisma.service';

/**
 * Tabela `audit_logs` append-only: um trigger na BD rejeita UPDATE/DELETE
 * (migração 20261120090000_member_registration).
 */
@Injectable()
export class PrismaAuditTrail implements IAuditTrail {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntryInput): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        action: entry.action,
        result: entry.result ?? 'SUCCESS',
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        actorId: entry.meta.actorId,
        actorName: entry.meta.actorName,
        ipAddress: entry.meta.ipAddress,
        userAgent: entry.meta.userAgent,
        details: (entry.details ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      },
    });
  }

  async findByEntity(
    entityType: string,
    entityId: string,
    page: PageRequest,
  ): Promise<PageResult<AuditEntry>> {
    const where = { entityType, entityId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        skip: (page.page - 1) * page.limit,
        take: page.limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        occurredAt: row.occurredAt,
        action: row.action,
        result: row.result as AuditResult,
        entityType: row.entityType,
        entityId: row.entityId,
        actorName: row.actorName,
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        details:
          row.details &&
          typeof row.details === 'object' &&
          !Array.isArray(row.details)
            ? (row.details as Record<string, unknown>)
            : null,
      })),
      total,
    };
  }
}
