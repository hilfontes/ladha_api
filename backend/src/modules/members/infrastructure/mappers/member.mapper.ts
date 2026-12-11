import type { Prisma } from '@/generated/prisma/client';
import { normalizeForSearch } from '@/shared/domain/text';
import { Email } from '@/shared/domain/value-objects/email.vo';
import { PhoneNumber } from '@/shared/domain/value-objects/phone-number.vo';
import {
  dateToYearMonth,
  yearMonthToDate,
} from '@/shared/infrastructure/database/prisma-value.mappers';
import {
  Member,
  MemberStatusChange,
  NO_PAYMENT_COVERAGE,
  PaymentCoverage,
} from '../../domain/entities/member.entity';
import {
  toDomainGuardianRelationship,
  toDomainInactivationCause,
  toDomainClinicalSeverity,
  toDomainMemberCondition,
  toDomainMemberOccupation,
  toDomainMemberStatus,
  toPrismaGuardianRelationship,
  toPrismaInactivationCause,
  toPrismaClinicalSeverity,
  toPrismaMemberCondition,
  toPrismaMemberOccupation,
  toPrismaMemberStatus,
} from './member-enum.mapper';

export const MEMBER_AGGREGATE_INCLUDE = {
  province: { select: { name: true } },
  municipality: { select: { name: true } },
  statusChanges: { orderBy: [{ effectiveDate: 'asc' }, { createdAt: 'asc' }] },
} satisfies Prisma.MemberInclude;

export type MemberAggregateRow = Prisma.MemberGetPayload<{
  include: typeof MEMBER_AGGREGATE_INCLUDE;
}>;

/** Agregação dos pagamentos confirmados de um associado. */
export interface MemberPaymentSummaryRow {
  paidMonths: Date[];
  pendingMonths: Date[];
  joiningFeePaid: boolean;
  joiningFeePending: boolean;
  lastConfirmedAt: Date | null;
}

function toCoverage(
  payments: MemberPaymentSummaryRow | undefined,
): PaymentCoverage {
  if (!payments) return NO_PAYMENT_COVERAGE;
  return {
    joiningFee: payments.joiningFeePaid
      ? 'PAID'
      : payments.joiningFeePending
        ? 'PENDING'
        : null,
    paidMonths: payments.paidMonths.map(dateToYearMonth),
    pendingMonths: payments.pendingMonths.map(dateToYearMonth),
  };
}

export function toDomainMember(
  row: MemberAggregateRow,
  payments: MemberPaymentSummaryRow | undefined,
): Member {
  return Member.restore({
    id: row.id,
    memberNumber: row.memberNumber,
    profile: {
      fullName: row.fullName,
      birthDate: row.birthDate,
      nationality: row.nationality,
      idDocumentNumber: row.idDocumentNumber,
      address: row.address,
      provinceId: row.provinceId,
      municipalityId: row.municipalityId,
      phone: PhoneNumber.restore(row.phone),
      phoneAlt: row.phoneAlt ? PhoneNumber.restore(row.phoneAlt) : null,
      email: row.email ? Email.restore(row.email) : null,
      occupation: toDomainMemberOccupation(row.occupation),
      occupationOther: row.occupationOther,
      familyHemophilia: row.familyHemophilia,
      familyHemophiliaDetails: row.familyHemophiliaDetails,
      familySickleCell: row.familySickleCell,
      familySickleCellDetails: row.familySickleCellDetails,
      conditions: row.conditions.map(toDomainMemberCondition),
      clinicalSeverity: row.clinicalSeverity
        ? toDomainClinicalSeverity(row.clinicalSeverity)
        : null,
      healthDataConsentAt: row.healthDataConsentAt,
      guardian:
        row.guardianName && row.guardianRelationship && row.guardianPhone
          ? {
              name: row.guardianName,
              relationship: toDomainGuardianRelationship(
                row.guardianRelationship,
              ),
              phone: PhoneNumber.restore(row.guardianPhone),
              email: row.guardianEmail
                ? Email.restore(row.guardianEmail)
                : null,
            }
          : null,
      notes: row.notes,
    },
    status: toDomainMemberStatus(row.status),
    admissionDate: row.admissionDate,
    photoPath: row.photoPath,
    signedFormPath: row.signedFormPath,
    legacyJoiningFeePaid: row.legacyJoiningFeePaid,
    legacyDuesPaidThrough: row.legacyDuesPaidThrough
      ? dateToYearMonth(row.legacyDuesPaidThrough)
      : null,
    coverage: toCoverage(payments),
    statusHistory: row.statusChanges.map((change): MemberStatusChange => ({
      id: change.id,
      from: toDomainMemberStatus(change.fromStatus),
      to: toDomainMemberStatus(change.toStatus),
      effectiveDate: change.effectiveDate,
      reason: change.reason,
      inactivationCause: change.inactivationCause
        ? toDomainInactivationCause(change.inactivationCause)
        : null,
      changedBy: change.changedBy,
      createdAt: change.createdAt,
    })),
    createdAt: row.createdAt,
  });
}

/** Colunas escritas a partir da entidade (criação e actualização). */
export function toMemberWriteData(
  member: Member,
): Prisma.MemberUncheckedCreateInput {
  const p = member.profile;
  return {
    id: member.id,
    memberNumber: member.memberNumber,
    fullName: p.fullName,
    birthDate: p.birthDate,
    nationality: p.nationality,
    idDocumentNumber: p.idDocumentNumber,
    photoPath: member.photoPath,
    address: p.address,
    provinceId: p.provinceId,
    municipalityId: p.municipalityId,
    phone: p.phone.value,
    phoneAlt: p.phoneAlt?.value ?? null,
    email: p.email?.value ?? null,
    occupation: toPrismaMemberOccupation(p.occupation),
    occupationOther: p.occupationOther,
    familyHemophilia: p.familyHemophilia,
    familyHemophiliaDetails: p.familyHemophiliaDetails,
    familySickleCell: p.familySickleCell,
    familySickleCellDetails: p.familySickleCellDetails,
    conditions: p.conditions.map(toPrismaMemberCondition),
    clinicalSeverity: p.clinicalSeverity
      ? toPrismaClinicalSeverity(p.clinicalSeverity)
      : null,
    healthDataConsentAt: p.healthDataConsentAt,
    signedFormPath: member.signedFormPath,
    guardianName: p.guardian?.name ?? null,
    guardianRelationship: p.guardian
      ? toPrismaGuardianRelationship(p.guardian.relationship)
      : null,
    guardianPhone: p.guardian?.phone.value ?? null,
    guardianEmail: p.guardian?.email?.value ?? null,
    status: toPrismaMemberStatus(member.status),
    admissionDate: member.admissionDate,
    notes: p.notes,
    legacyJoiningFeePaid: member.legacyJoiningFeePaid,
    legacyDuesPaidThrough: member.legacyDuesPaidThrough
      ? yearMonthToDate(member.legacyDuesPaidThrough)
      : null,
    nameNormalized: normalizeForSearch(p.fullName),
    searchText: buildSearchText(member),
    createdAt: member.createdAt,
  };
}

export function toStatusChangeData(
  memberId: string,
  change: MemberStatusChange,
): Prisma.MemberStatusChangeUncheckedCreateInput {
  return {
    id: change.id,
    memberId,
    fromStatus: toPrismaMemberStatus(change.from),
    toStatus: toPrismaMemberStatus(change.to),
    effectiveDate: change.effectiveDate,
    reason: change.reason,
    inactivationCause: change.inactivationCause
      ? toPrismaInactivationCause(change.inactivationCause)
      : null,
    changedBy: change.changedBy,
    createdAt: change.createdAt,
  };
}

/**
 * Texto de pesquisa livre (UC-02): nome, nº (com e sem zeros), email,
 * telefones (internacional e local) e BI — sem acentos e em minúsculas.
 */
function buildSearchText(member: Member): string {
  const p = member.profile;
  const phones = [p.phone, p.phoneAlt]
    .filter((phone): phone is PhoneNumber => phone !== null)
    .flatMap((phone) => [phone.digits(), phone.digits().replace(/^244/, '')]);
  return normalizeForSearch(
    [
      p.fullName,
      String(member.memberNumber).padStart(6, '0'),
      p.email?.value,
      ...phones,
      p.idDocumentNumber,
    ]
      .filter(Boolean)
      .join(' '),
  );
}
