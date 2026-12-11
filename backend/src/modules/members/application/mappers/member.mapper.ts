import { formatCalendarDate } from '@/shared/domain/calendar';
import {
  Member,
  MemberStatusChange,
} from '../../domain/entities/member.entity';
import { MemberRecord } from '../../domain/interfaces/member-repository.interface';
import { DuesPolicy } from '../../domain/value-objects/dues-policy.vo';
import {
  DuplicateMatchDto,
  MemberDetailDto,
  MemberDuesDto,
  MemberListItemDto,
  MemberStatusChangeDto,
} from '../dtos/member-response.dto';

export interface MemberDetailContext {
  now: Date;
  policy: DuesPolicy;
  hasPayments: boolean;
  hasConfirmedPayments: boolean;
  pendingPayments: number;
}

export const MemberMapper = {
  toDues(member: Member, now: Date, policy: DuesPolicy): MemberDuesDto {
    const dues = member.duesSituation(now, policy);
    return {
      overdueMonths: dues.overdueMonths,
      pendingMonths: dues.pendingMonths,
      joiningFee: dues.joiningFee,
      joiningFeePaid: dues.joiningFeePaid,
      joiningFeeOverdue: dues.joiningFeeOverdue,
      isUpToDate: dues.isUpToDate,
      paidThrough: dues.paidThrough?.toString() ?? null,
    };
  },

  toListItem(
    record: MemberRecord,
    now: Date,
    policy: DuesPolicy,
  ): MemberListItemDto {
    const { member } = record;
    const p = member.profile;
    return {
      id: member.id,
      memberNumber: member.memberNumber,
      fullName: p.fullName,
      phone: p.phone.value,
      email: p.email?.value ?? null,
      status: member.status,
      occupation: p.occupation,
      provinceName: record.provinceName,
      municipalityName: record.municipalityName,
      admissionDate: formatCalendarDate(member.admissionDate),
      hasPhoto: member.photoPath !== null,
      dues: MemberMapper.toDues(member, now, policy),
      lastConfirmedPaymentAt:
        record.lastConfirmedPaymentAt?.toISOString() ?? null,
    };
  },

  toDetail(record: MemberRecord, ctx: MemberDetailContext): MemberDetailDto {
    const { member } = record;
    const p = member.profile;
    return {
      ...MemberMapper.toListItem(record, ctx.now, ctx.policy),
      birthDate: formatCalendarDate(p.birthDate),
      age: member.age(ctx.now),
      isMinor: member.isMinor(ctx.now),
      nationality: p.nationality,
      idDocumentNumber: p.idDocumentNumber,
      address: p.address,
      provinceId: p.provinceId,
      municipalityId: p.municipalityId,
      phoneAlt: p.phoneAlt?.value ?? null,
      occupationOther: p.occupationOther,
      familyHemophilia: p.familyHemophilia,
      familyHemophiliaDetails: p.familyHemophiliaDetails,
      familySickleCell: p.familySickleCell,
      familySickleCellDetails: p.familySickleCellDetails,
      conditions: [...p.conditions],
      clinicalSeverity: p.clinicalSeverity,
      isFriend: member.isFriend(),
      healthDataConsentAt: p.healthDataConsentAt?.toISOString() ?? null,
      guardian: p.guardian
        ? {
            name: p.guardian.name,
            relationship: p.guardian.relationship,
            phone: p.guardian.phone.value,
            email: p.guardian.email?.value ?? null,
          }
        : null,
      notes: p.notes,
      hasSignedForm: member.signedFormPath !== null,
      legacyJoiningFeePaid: member.legacyJoiningFeePaid,
      legacyDuesPaidThrough: member.legacyDuesPaidThrough?.toString() ?? null,
      statusHistory: [...member.statusHistory]
        .reverse()
        .map((change) => MemberMapper.toStatusChange(change)),
      pendingPayments: ctx.pendingPayments,
      permissions: {
        canDelete: member.canBeDeleted(ctx.now, ctx.hasPayments),
        canEditAdmissionDate: !ctx.hasConfirmedPayments,
        allowedStatusTransitions: member.allowedStatusTransitions(),
      },
      createdAt: member.createdAt.toISOString(),
    };
  },

  toStatusChange(change: MemberStatusChange): MemberStatusChangeDto {
    return {
      id: change.id,
      from: change.from,
      to: change.to,
      effectiveDate: formatCalendarDate(change.effectiveDate),
      reason: change.reason,
      inactivationCause: change.inactivationCause,
      changedBy: change.changedBy,
      createdAt: change.createdAt.toISOString(),
    };
  },

  toDuplicateMatch(member: Member): DuplicateMatchDto {
    return {
      id: member.id,
      memberNumber: member.memberNumber,
      fullName: member.fullName,
      birthDate: formatCalendarDate(member.profile.birthDate),
      status: member.status,
    };
  },
};
