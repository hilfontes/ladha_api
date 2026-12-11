import { Injectable } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { PageRequest, PageResult } from '@/shared/application/pagination';
import { normalizeForSearch } from '@/shared/domain/text';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';
import { toPrismaPaymentStatus } from '@/modules/payments/infrastructure/mappers/payment-enum.mapper';
import {
  Member,
  MemberStatusChange,
} from '../../domain/entities/member.entity';
import {
  MemberCauseLink,
  MemberCondition,
  MemberStatus,
} from '../../domain/enums/member-status.enum';
import {
  MemberEmailInUseError,
  MemberIdDocumentInUseError,
  MemberNotFoundError,
  MemberNumberInUseError,
} from '../../domain/errors/member.errors';
import {
  IMemberRepository,
  MemberRecord,
  MemberSearchCriteria,
} from '../../domain/interfaces/member-repository.interface';
import {
  toPrismaClinicalSeverity,
  toPrismaMemberCondition,
  toPrismaMemberOccupation,
  toPrismaMemberStatus,
} from '../mappers/member-enum.mapper';
import {
  MEMBER_AGGREGATE_INCLUDE,
  MemberAggregateRow,
  MemberPaymentSummaryRow,
  toDomainMember,
  toMemberWriteData,
  toStatusChangeData,
} from '../mappers/member.mapper';

interface PaymentSummaryQueryRow {
  member_id: string;
  paid_months: Date[];
  pending_months: Date[];
  joining_fee_paid: boolean;
  joining_fee_pending: boolean;
  last_confirmed_at: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class MemberPrismaRepository implements IMemberRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ─── Leitura ──────────────────────────────────────────────────────────────

  async findByStatus(status: MemberStatus): Promise<Member[]> {
    const rows = await this.prisma.member.findMany({
      where: { status: toPrismaMemberStatus(status) },
      include: MEMBER_AGGREGATE_INCLUDE,
      orderBy: { memberNumber: 'asc' },
    });
    return (await this.toRecords(rows)).map((record) => record.member);
  }

  countAdmittedBetween(from: Date, to: Date): Promise<number> {
    return this.prisma.member.count({
      where: { admissionDate: { gte: from, lt: to } },
    });
  }

  async findById(id: string): Promise<MemberRecord | null> {
    const row = await this.prisma.member.findUnique({
      where: { id },
      include: MEMBER_AGGREGATE_INCLUDE,
    });
    if (!row) return null;
    const [record] = await this.toRecords([row]);
    return record;
  }

  async findPage(
    criteria: MemberSearchCriteria,
    page: PageRequest,
  ): Promise<PageResult<MemberRecord>> {
    const where = buildWhere(criteria);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.member.findMany({
        where,
        include: MEMBER_AGGREGATE_INCLUDE,
        orderBy: { memberNumber: 'desc' },
        skip: (page.page - 1) * page.limit,
        take: page.limit,
      }),
      this.prisma.member.count({ where }),
    ]);
    return { items: await this.toRecords(rows), total };
  }

  async findAllMatching(
    criteria: MemberSearchCriteria,
  ): Promise<MemberRecord[]> {
    const rows = await this.prisma.member.findMany({
      where: buildWhere(criteria),
      include: MEMBER_AGGREGATE_INCLUDE,
      orderBy: { memberNumber: 'desc' },
    });
    return this.toRecords(rows);
  }

  async findByNameAndBirthDate(
    nameNormalized: string,
    birthDate: Date,
    excludeId?: string,
  ): Promise<Member[]> {
    const rows = await this.prisma.member.findMany({
      where: {
        nameNormalized,
        birthDate,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      include: MEMBER_AGGREGATE_INCLUDE,
      orderBy: { memberNumber: 'asc' },
    });
    return (await this.toRecords(rows)).map((record) => record.member);
  }

  async isEmailTaken(email: string, excludeId?: string): Promise<boolean> {
    const count = await this.prisma.member.count({
      where: { email, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    return count > 0;
  }

  async isIdDocumentTaken(
    idDocumentNumber: string,
    excludeId?: string,
  ): Promise<boolean> {
    const count = await this.prisma.member.count({
      where: {
        idDocumentNumber,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    return count > 0;
  }

  async isMemberNumberTaken(memberNumber: number): Promise<boolean> {
    return (await this.prisma.member.count({ where: { memberNumber } })) > 0;
  }

  async nextMemberNumber(): Promise<number> {
    const [row] = await this.prisma.$queryRaw<{ next: bigint }[]>`
      SELECT nextval(pg_get_serial_sequence('members', 'member_number')) AS next`;
    return Number(row.next);
  }

  // ─── Escrita ──────────────────────────────────────────────────────────────

  async create(member: Member): Promise<void> {
    try {
      await this.prisma.$transaction([
        this.prisma.member.create({ data: toMemberWriteData(member) }),
        // UC-01 A1: com nºs manuais (migração), a sequência continua a partir
        // do maior nº existente — e nunca recua (nºs nunca são reutilizados).
        this.prisma.$executeRaw`
          SELECT setval(
            pg_get_serial_sequence('members', 'member_number'),
            GREATEST(
              (SELECT MAX(member_number) FROM members),
              (SELECT last_value FROM members_member_number_seq)
            )
          )`,
      ]);
    } catch (error) {
      throw translateUniqueViolation(error, member.memberNumber);
    }
  }

  async update(member: Member): Promise<void> {
    const {
      id: _id,
      memberNumber: _number,
      createdAt: _createdAt,
      ...data
    } = toMemberWriteData(member);
    try {
      await this.prisma.member.update({ where: { id: member.id }, data });
    } catch (error) {
      if (isPrismaError(error, 'P2025'))
        throw new MemberNotFoundError(member.id);
      throw translateUniqueViolation(error, member.memberNumber);
    }
  }

  async addStatusChange(
    member: Member,
    change: MemberStatusChange,
  ): Promise<void> {
    try {
      await this.prisma.$transaction([
        this.prisma.member.update({
          where: { id: member.id },
          data: { status: toPrismaMemberStatus(member.status) },
        }),
        this.prisma.memberStatusChange.create({
          data: toStatusChangeData(member.id, change),
        }),
      ]);
    } catch (error) {
      if (isPrismaError(error, 'P2025'))
        throw new MemberNotFoundError(member.id);
      throw error;
    }
  }

  async delete(id: string): Promise<void> {
    try {
      await this.prisma.member.delete({ where: { id } });
    } catch (error) {
      if (isPrismaError(error, 'P2025')) throw new MemberNotFoundError(id);
      throw error;
    }
  }

  // ─── Auxiliares ───────────────────────────────────────────────────────────

  private async toRecords(rows: MemberAggregateRow[]): Promise<MemberRecord[]> {
    const summaries = await this.findPaymentSummaries(
      rows.map((row) => row.id),
    );
    return rows.map((row) => {
      const summary = summaries.get(row.id);
      return {
        member: toDomainMember(row, summary),
        provinceName: row.province.name,
        municipalityName: row.municipality.name,
        lastConfirmedPaymentAt: summary?.lastConfirmedAt ?? null,
      };
    });
  }

  /**
   * Uma consulta agregada para todos os associados pedidos: meses de quota e
   * jóia cobertos por pagamentos confirmados ou pendentes (RN-03) e data do
   * último pagamento confirmado.
   */
  private async findPaymentSummaries(
    memberIds: string[],
  ): Promise<Map<string, MemberPaymentSummaryRow>> {
    if (memberIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<PaymentSummaryQueryRow[]>`
      SELECT p.member_id,
             COALESCE(ARRAY_AGG(l.period_month) FILTER (WHERE l.type = 'MONTHLY_DUE' AND p.status = 'CONFIRMED'), '{}') AS paid_months,
             COALESCE(ARRAY_AGG(l.period_month) FILTER (WHERE l.type = 'MONTHLY_DUE' AND p.status = 'PENDING'), '{}')   AS pending_months,
             COALESCE(BOOL_OR(l.type = 'JOINING_FEE' AND p.status = 'CONFIRMED'), false)                                AS joining_fee_paid,
             COALESCE(BOOL_OR(l.type = 'JOINING_FEE' AND p.status = 'PENDING'), false)                                  AS joining_fee_pending,
             MAX(p.confirmed_at) FILTER (WHERE p.status = 'CONFIRMED')                                                 AS last_confirmed_at
        FROM payments p
        JOIN payment_lines l ON l.payment_id = p.id
       WHERE p.status IN ('CONFIRMED', 'PENDING')
         AND p.member_id = ANY(${memberIds}::uuid[])
       GROUP BY p.member_id`;
    return new Map(
      rows.map((row) => [
        row.member_id,
        {
          paidMonths: row.paid_months,
          pendingMonths: row.pending_months,
          joiningFeePaid: row.joining_fee_paid,
          joiningFeePending: row.joining_fee_pending,
          lastConfirmedAt: row.last_confirmed_at,
        },
      ]),
    );
  }

  countPayments(memberId: string, statuses?: PaymentStatus[]): Promise<number> {
    return this.prisma.payment.count({
      where: {
        memberId,
        ...(statuses
          ? { status: { in: statuses.map(toPrismaPaymentStatus) } }
          : {}),
      },
    });
  }
}

// ─── Filtros (UC-02) ────────────────────────────────────────────────────────

function buildWhere(criteria: MemberSearchCriteria): Prisma.MemberWhereInput {
  const and: Prisma.MemberWhereInput[] = [];

  if (criteria.search) {
    // Telefones/nºs escritos com espaços ("923 000 101") pesquisam-se só pelos dígitos.
    const isNumeric = /^[\d\s+]+$/.test(criteria.search);
    const term = isNumeric
      ? criteria.search.replace(/\D/g, '')
      : normalizeForSearch(criteria.search);
    if (term) and.push({ searchText: { contains: term } });
  }
  if (criteria.status)
    and.push({ status: toPrismaMemberStatus(criteria.status) });
  if (criteria.occupation) {
    and.push({ occupation: toPrismaMemberOccupation(criteria.occupation) });
  }
  if (criteria.provinceId) and.push({ provinceId: criteria.provinceId });
  if (criteria.municipalityId)
    and.push({ municipalityId: criteria.municipalityId });
  if (criteria.admittedFrom)
    and.push({ admissionDate: { gte: criteria.admittedFrom } });
  if (criteria.admittedTo) {
    and.push({
      admissionDate: { lt: new Date(criteria.admittedTo.getTime() + DAY_MS) },
    });
  }
  if (criteria.causeLink) and.push(causeLinkWhere(criteria.causeLink));
  if (criteria.clinicalSeverity) {
    and.push({
      clinicalSeverity: toPrismaClinicalSeverity(criteria.clinicalSeverity),
    });
  }

  return { AND: and };
}

const CAUSE_LINK_CONDITION: Partial<Record<MemberCauseLink, MemberCondition>> =
  {
    [MemberCauseLink.HEMOPHILIA_A]: MemberCondition.HEMOPHILIA_A,
    [MemberCauseLink.HEMOPHILIA_B]: MemberCondition.HEMOPHILIA_B,
    [MemberCauseLink.SICKLE_CELL]: MemberCondition.SICKLE_CELL,
    [MemberCauseLink.VON_WILLEBRAND]: MemberCondition.VON_WILLEBRAND,
  };

function causeLinkWhere(link: MemberCauseLink): Prisma.MemberWhereInput {
  switch (link) {
    case MemberCauseLink.FAMILY_HEMOPHILIA:
      return { familyHemophilia: true };
    case MemberCauseLink.FAMILY_SICKLE_CELL:
      return { familySickleCell: true };
    case MemberCauseLink.FRIEND:
      return {
        familyHemophilia: false,
        familySickleCell: false,
        conditions: { isEmpty: true },
      };
    default:
      return {
        conditions: {
          has: toPrismaMemberCondition(CAUSE_LINK_CONDITION[link]!),
        },
      };
  }
}

// ─── Erros do Prisma → erros de domínio ─────────────────────────────────────

function isPrismaError(error: unknown, code: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === code
  );
}

/** Campos da restrição de unicidade violada (formato clássico e driver adapter). */
function uniqueViolationFields(
  error: Prisma.PrismaClientKnownRequestError,
): string[] {
  const meta = error.meta as
    | {
        target?: string | string[];
        driverAdapterError?: { cause?: { constraint?: { fields?: string[] } } };
      }
    | undefined;
  const target =
    meta?.target ?? meta?.driverAdapterError?.cause?.constraint?.fields ?? [];
  return (Array.isArray(target) ? target : [target]).map((field) =>
    field.replace(/"/g, ''),
  );
}

function translateUniqueViolation(
  error: unknown,
  memberNumber: number,
): unknown {
  if (!isPrismaError(error, 'P2002')) return error;
  const fields = uniqueViolationFields(
    error as Prisma.PrismaClientKnownRequestError,
  );
  if (fields.some((f) => f === 'email' || f.endsWith('email_key'))) {
    return new MemberEmailInUseError();
  }
  if (
    fields.some(
      (f) => f.includes('id_document_number') || f === 'idDocumentNumber',
    )
  ) {
    return new MemberIdDocumentInUseError();
  }
  if (fields.some((f) => f.includes('member_number') || f === 'memberNumber')) {
    return new MemberNumberInUseError(memberNumber);
  }
  return error;
}
