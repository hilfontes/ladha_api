import { Injectable } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/shared/infrastructure/database/prisma.service';

const MEMBER_FIELDS = {
  id: true,
  memberNumber: true,
  fullName: true,
  status: true,
  email: true,
  guardianEmail: true,
  birthDate: true,
  phone: true,
} satisfies Prisma.MemberSelect;

export type AccessMember = Prisma.MemberGetPayload<{
  select: typeof MEMBER_FIELDS;
}>;
export type MemberAccountRecord = Prisma.MemberAccountGetPayload<object>;
export type AccountWithMember = MemberAccountRecord & { member: AccessMember };

/** Acesso a dados das contas do portal (UC-04). */
@Injectable()
export class MemberAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  findMember(memberId: string): Promise<AccessMember | null> {
    return this.prisma.member.findUnique({
      where: { id: memberId },
      select: MEMBER_FIELDS,
    });
  }

  findByMemberId(memberId: string): Promise<MemberAccountRecord | null> {
    return this.prisma.memberAccount.findUnique({ where: { memberId } });
  }

  findByTokenHash(tokenHash: string): Promise<AccountWithMember | null> {
    return this.prisma.memberAccount.findUnique({
      where: { invitationTokenHash: tokenHash },
      include: { member: { select: MEMBER_FIELDS } },
    });
  }

  /** Login por email (da conta ou da ficha) ou pelo Nº de associado. */
  findForLogin(
    identifier: { email: string } | { memberNumber: number },
  ): Promise<AccountWithMember | null> {
    const where: Prisma.MemberAccountWhereInput =
      'email' in identifier
        ? {
            OR: [
              { email: { equals: identifier.email, mode: 'insensitive' } },
              {
                member: {
                  email: { equals: identifier.email, mode: 'insensitive' },
                },
              },
            ],
          }
        : { member: { memberNumber: identifier.memberNumber } };
    return this.prisma.memberAccount.findFirst({
      where,
      include: { member: { select: MEMBER_FIELDS } },
    });
  }

  create(
    data: Prisma.MemberAccountUncheckedCreateInput,
  ): Promise<MemberAccountRecord> {
    return this.prisma.memberAccount.create({ data });
  }

  update(
    id: string,
    data: Prisma.MemberAccountUpdateInput,
  ): Promise<MemberAccountRecord> {
    return this.prisma.memberAccount.update({ where: { id }, data });
  }

  /** Última versão publicada dos Termos e Política de Privacidade (UC-19). */
  latestTerms(): Promise<{
    version: number;
    title: string;
    content: string;
  } | null> {
    return this.prisma.termsVersion.findFirst({
      orderBy: { version: 'desc' },
      select: { version: true, title: true, content: true },
    });
  }
}
