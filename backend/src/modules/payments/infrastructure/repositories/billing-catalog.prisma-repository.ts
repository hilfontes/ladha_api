import { Injectable } from '@nestjs/common';
import { MemberOccupation } from '@/modules/members/domain/enums/member-status.enum';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import {
  dateToYearMonth,
  decimalToMoney,
} from '@/shared/infrastructure/database/prisma-value.mappers';
import { IBillingCatalog } from '../../domain/interfaces/payment-repository.interface';
import { BankAccountInfo } from '../../domain/value-objects/billing-settings';
import { FeeSchedule } from '../../domain/value-objects/fee-schedule';

/** Tabelas de valores e contas bancárias (UC-06), lidas da base de dados. */
@Injectable()
export class BillingCatalogPrismaRepository implements IBillingCatalog {
  constructor(private readonly prisma: PrismaService) {}

  async feeSchedule(): Promise<FeeSchedule> {
    const rows = await this.prisma.feeTable.findMany();
    return new FeeSchedule(
      rows.map((row) => ({
        validFrom: dateToYearMonth(row.validFrom),
        joiningFee: decimalToMoney(row.joiningFee),
        monthlyDue: {
          [MemberOccupation.WORKER]: decimalToMoney(row.monthlyDueWorker),
          [MemberOccupation.STUDENT]: decimalToMoney(row.monthlyDueStudent),
          [MemberOccupation.OTHER]: decimalToMoney(row.monthlyDueOther),
        },
      })),
    );
  }

  async bankAccounts(
    options: { activeOnly?: boolean } = {},
  ): Promise<BankAccountInfo[]> {
    const rows = await this.prisma.bankAccount.findMany({
      where: options.activeOnly ? { active: true } : {},
      orderBy: { position: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      bank: row.bank,
      holder: row.holder,
      iban: row.iban,
      accountNumber: row.accountNumber,
      active: row.active,
    }));
  }
}
