import {
  ClinicalSeverity as PrismaClinicalSeverity,
  GuardianRelationship as PrismaGuardianRelationship,
  InactivationCause as PrismaInactivationCause,
  MemberCondition as PrismaMemberCondition,
  MemberOccupation as PrismaMemberOccupation,
  MemberStatus as PrismaMemberStatus,
} from '@/generated/prisma/client';
import {
  ClinicalSeverity,
  GuardianRelationship,
  InactivationCause,
  MemberCondition,
  MemberOccupation,
  MemberStatus,
} from '../../domain/enums/member-status.enum';

/**
 * Os valores dos enums são iguais nos dois lados; os mapas explícitos garantem
 * que o compilador avisa se um dos lados ganhar um valor novo.
 */
const STATUS: Record<PrismaMemberStatus, MemberStatus> = {
  ACTIVE: MemberStatus.ACTIVE,
  SUSPENDED: MemberStatus.SUSPENDED,
  INACTIVE: MemberStatus.INACTIVE,
};
const OCCUPATION: Record<PrismaMemberOccupation, MemberOccupation> = {
  WORKER: MemberOccupation.WORKER,
  STUDENT: MemberOccupation.STUDENT,
  OTHER: MemberOccupation.OTHER,
};
const CONDITION: Record<PrismaMemberCondition, MemberCondition> = {
  HEMOPHILIA_A: MemberCondition.HEMOPHILIA_A,
  HEMOPHILIA_B: MemberCondition.HEMOPHILIA_B,
  SICKLE_CELL: MemberCondition.SICKLE_CELL,
  VON_WILLEBRAND: MemberCondition.VON_WILLEBRAND,
};
const SEVERITY: Record<PrismaClinicalSeverity, ClinicalSeverity> = {
  SEVERE: ClinicalSeverity.SEVERE,
  MODERATE: ClinicalSeverity.MODERATE,
  MILD: ClinicalSeverity.MILD,
};
const RELATIONSHIP: Record<PrismaGuardianRelationship, GuardianRelationship> = {
  FATHER: GuardianRelationship.FATHER,
  MOTHER: GuardianRelationship.MOTHER,
  TUTOR: GuardianRelationship.TUTOR,
  OTHER: GuardianRelationship.OTHER,
};
const CAUSE: Record<PrismaInactivationCause, InactivationCause> = {
  WITHDRAWAL: InactivationCause.WITHDRAWAL,
  DEATH: InactivationCause.DEATH,
  EXCLUSION: InactivationCause.EXCLUSION,
  OTHER: InactivationCause.OTHER,
};

function invert<K extends string, V extends string>(
  map: Record<K, V>,
): Record<V, K> {
  return Object.fromEntries(
    Object.entries(map).map(([k, v]) => [v, k]),
  ) as Record<V, K>;
}

const STATUS_TO_PRISMA = invert(STATUS);
const OCCUPATION_TO_PRISMA = invert(OCCUPATION);
const CONDITION_TO_PRISMA = invert(CONDITION);
const SEVERITY_TO_PRISMA = invert(SEVERITY);
const RELATIONSHIP_TO_PRISMA = invert(RELATIONSHIP);
const CAUSE_TO_PRISMA = invert(CAUSE);

export const toDomainMemberStatus = (v: PrismaMemberStatus) => STATUS[v];
export const toPrismaMemberStatus = (v: MemberStatus) => STATUS_TO_PRISMA[v];
export const toDomainMemberOccupation = (v: PrismaMemberOccupation) =>
  OCCUPATION[v];
export const toPrismaMemberOccupation = (v: MemberOccupation) =>
  OCCUPATION_TO_PRISMA[v];
export const toDomainMemberCondition = (v: PrismaMemberCondition) =>
  CONDITION[v];
export const toPrismaMemberCondition = (v: MemberCondition) =>
  CONDITION_TO_PRISMA[v];
export const toDomainClinicalSeverity = (v: PrismaClinicalSeverity) =>
  SEVERITY[v];
export const toPrismaClinicalSeverity = (v: ClinicalSeverity) =>
  SEVERITY_TO_PRISMA[v];
export const toDomainGuardianRelationship = (v: PrismaGuardianRelationship) =>
  RELATIONSHIP[v];
export const toPrismaGuardianRelationship = (v: GuardianRelationship) =>
  RELATIONSHIP_TO_PRISMA[v];
export const toDomainInactivationCause = (v: PrismaInactivationCause) =>
  CAUSE[v];
export const toPrismaInactivationCause = (v: InactivationCause) =>
  CAUSE_TO_PRISMA[v];
