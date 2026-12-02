import { Injectable } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { PageResult } from '@/shared/application/pagination';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import { Receipt } from '../../domain/entities/receipt.entity';
import {
  IReceiptRepository,
  ReceiptListItem,
  ReceiptSearchCriteria,
} from '../../domain/interfaces/payment-repository.interface';
import {
  PAYMENT_AGGREGATE_INCLUDE,
  toDomainPayment,
  toDomainReceipt,
} from '../mappers/payment.mapper';
import {
  toPrismaPaymentLineType,
  toPrismaPaymentMethod,
  toPrismaReceiptStatus,
} from '../mappers/payment-enum.mapper';

const RECEIPT_INCLUDE = {
  payment: { include: PAYMENT_AGGREGATE_INCLUDE },
} satisfies Prisma.ReceiptInclude;

type ReceiptWithPayment = Prisma.ReceiptGetPayload<{
  include: typeof RECEIPT_INCLUDE;
}>;

function toListItem(row: ReceiptWithPayment): ReceiptListItem {
  return {
    receipt: toDomainReceipt(row),
    payment: toDomainPayment(row.payment),
  };
}

@Injectable()
export class ReceiptPrismaRepository implements IReceiptRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<ReceiptListItem | null> {
    const row = await this.prisma.receipt.findUnique({
      where: { id },
      include: RECEIPT_INCLUDE,
    });
    return row ? toListItem(row) : null;
  }

  async findByVerificationCode(code: string): Promise<Receipt | null> {
    const row = await this.prisma.receipt.findUnique({
      where: { verificationCode: code },
    });
    return row ? toDomainReceipt(row) : null;
  }

  async findMany(
    criteria: ReceiptSearchCriteria,
  ): Promise<PageResult<ReceiptListItem>> {
    const where = buildWhere(criteria);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.receipt.findMany({
        where,
        include: RECEIPT_INCLUDE,
        orderBy: [{ issuedAt: 'desc' }, { id: 'asc' }],
        skip: (criteria.page - 1) * criteria.limit,
        take: criteria.limit,
      }),
      this.prisma.receipt.count({ where }),
    ]);
    return { items: rows.map(toListItem), total };
  }

  async findAllMatching(
    criteria: Omit<ReceiptSearchCriteria, 'page' | 'limit'>,
  ): Promise<ReceiptListItem[]> {
    const rows = await this.prisma.receipt.findMany({
      where: buildWhere(criteria),
      include: RECEIPT_INCLUDE,
      orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toListItem);
  }
}

function buildWhere(
  criteria: Omit<ReceiptSearchCriteria, 'page' | 'limit'>,
): Prisma.ReceiptWhereInput {
  const and: Prisma.ReceiptWhereInput[] = [];
  if (criteria.issuedFrom || criteria.issuedTo) {
    and.push({
      issuedAt: {
        ...(criteria.issuedFrom ? { gte: criteria.issuedFrom } : {}),
        ...(criteria.issuedTo ? { lt: criteria.issuedTo } : {}),
      },
    });
  }
  if (criteria.status)
    and.push({ status: toPrismaReceiptStatus(criteria.status) });
  if (criteria.memberId) and.push({ payment: { memberId: criteria.memberId } });
  if (criteria.method) {
    and.push({ payment: { method: toPrismaPaymentMethod(criteria.method) } });
  }
  if (criteria.lineType) {
    and.push({
      payment: {
        lines: { some: { type: toPrismaPaymentLineType(criteria.lineType) } },
      },
    });
  }
  if (criteria.search) {
    const contains = {
      contains: criteria.search,
      mode: 'insensitive' as const,
    };
    const or: Prisma.ReceiptWhereInput[] = [
      { number: contains },
      { payment: { payerName: contains } },
    ];
    if (/^\d{1,9}$/.test(criteria.search)) {
      or.push({ payment: { payerMemberNumber: Number(criteria.search) } });
    }
    and.push({ OR: or });
  }
  return { AND: and };
}
