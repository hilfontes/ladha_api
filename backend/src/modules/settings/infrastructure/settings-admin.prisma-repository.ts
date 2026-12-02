import { Injectable } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { yearMonthToDate } from '@/shared/infrastructure/database/prisma-value.mappers';
import { BankAccountInput, FeeTableInput } from '../domain/settings-rules';

export interface FeeTableRecord {
  id: string;
  validFrom: YearMonth;
  joiningFee: number;
  monthlyDue: { WORKER: number; STUDENT: number; OTHER: number };
  createdAt: Date;
  createdByName: string;
}

export interface BankAccountRecord extends BankAccountInput {
  id: string;
  position: number;
  /** Pagamentos que usam a conta (não se apaga, só se desactiva). */
  payments: number;
}

export interface TermsRecord {
  id: string;
  version: number;
  title: string;
  content: string;
  publishedAt: Date;
  publishedByName: string;
}

const n = (v: Prisma.Decimal) => Number(v.toString());

/** Escrita das configurações com tabelas próprias (UC-06, UC-19). */
@Injectable()
export class SettingsAdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  async feeTables(): Promise<FeeTableRecord[]> {
    const rows = await this.prisma.feeTable.findMany({
      orderBy: { validFrom: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      validFrom: YearMonth.of(
        r.validFrom.getUTCFullYear(),
        r.validFrom.getUTCMonth() + 1,
      ),
      joiningFee: n(r.joiningFee),
      monthlyDue: {
        WORKER: n(r.monthlyDueWorker),
        STUDENT: n(r.monthlyDueStudent),
        OTHER: n(r.monthlyDueOther),
      },
      createdAt: r.createdAt,
      createdByName: r.createdByName,
    }));
  }

  async createFeeTable(
    month: YearMonth,
    input: FeeTableInput,
    byName: string,
  ): Promise<string> {
    try {
      const row = await this.prisma.feeTable.create({
        data: {
          validFrom: yearMonthToDate(month),
          joiningFee: input.joiningFee,
          monthlyDueWorker: input.monthlyDue.WORKER,
          monthlyDueStudent: input.monthlyDue.STUDENT,
          monthlyDueOther: input.monthlyDue.OTHER,
          createdByName: byName,
        },
      });
      return row.id;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new DomainValidationError({
          validFrom: [
            'Já existe uma tabela com início neste mês. Elimine-a primeiro (só as futuras se eliminam).',
          ],
        });
      }
      throw error;
    }
  }

  async deleteFeeTable(id: string): Promise<void> {
    await this.prisma.feeTable.delete({ where: { id } });
  }

  async bankAccounts(): Promise<BankAccountRecord[]> {
    const rows = await this.prisma.bankAccount.findMany({
      orderBy: { position: 'asc' },
      include: { _count: { select: { payments: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      position: r.position,
      bank: r.bank,
      holder: r.holder,
      iban: r.iban,
      accountNumber: r.accountNumber,
      active: r.active,
      payments: r._count.payments,
    }));
  }

  async saveBankAccount(
    id: string | null,
    input: BankAccountInput,
  ): Promise<string> {
    try {
      if (id) {
        await this.prisma.bankAccount.update({ where: { id }, data: input });
        return id;
      }
      const max = await this.prisma.bankAccount.aggregate({
        _max: { position: true },
      });
      const row = await this.prisma.bankAccount.create({
        data: { ...input, position: (max._max.position ?? -1) + 1 },
      });
      return row.id;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new DomainValidationError({
          iban: ['Já existe uma conta com este IBAN.'],
        });
      }
      throw error;
    }
  }

  async terms(): Promise<TermsRecord[]> {
    return this.prisma.termsVersion.findMany({ orderBy: { version: 'desc' } });
  }

  async publishTerms(
    title: string,
    content: string,
    byName: string,
    now: Date,
  ): Promise<TermsRecord> {
    return this.prisma.$transaction(async (tx) => {
      // Lock: duas publicações em simultâneo não recebem o mesmo nº de versão.
      await tx.$executeRaw`LOCK TABLE terms_versions IN SHARE ROW EXCLUSIVE MODE`;
      const last = await tx.termsVersion.aggregate({ _max: { version: true } });
      return tx.termsVersion.create({
        data: {
          version: (last._max.version ?? 0) + 1,
          title,
          content,
          publishedAt: now,
          publishedByName: byName,
        },
      });
    });
  }

  async provinces() {
    return this.prisma.province.findMany({
      orderBy: { name: 'asc' },
      include: {
        municipalities: {
          orderBy: { name: 'asc' },
          include: { _count: { select: { members: true } } },
        },
      },
    });
  }

  async saveMunicipality(
    id: number | null,
    provinceId: number,
    name: string,
  ): Promise<number> {
    try {
      if (id) {
        const row = await this.prisma.municipality.update({
          where: { id },
          data: { name },
        });
        return row.id;
      }
      const row = await this.prisma.municipality.create({
        data: { provinceId, name },
      });
      return row.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          throw new DomainValidationError({
            name: ['Já existe um município com este nome nesta província.'],
          });
        }
        if (error.code === 'P2003' || error.code === 'P2025') {
          throw new DomainValidationError({
            provinceId: ['Província ou município desconhecido.'],
          });
        }
      }
      throw error;
    }
  }
}
