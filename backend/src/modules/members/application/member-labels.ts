import {
  ClinicalSeverity,
  GuardianRelationship,
  InactivationCause,
  MemberCauseLink,
  MemberCondition,
  MemberDuesStatus,
  MemberOccupation,
  MemberStatus,
} from '../domain/enums/member-status.enum';

/** Textos em português para documentos gerados pelo servidor (PDF/CSV). */
export const MEMBER_LABELS = {
  status: {
    [MemberStatus.ACTIVE]: 'Activo',
    [MemberStatus.SUSPENDED]: 'Suspenso',
    [MemberStatus.INACTIVE]: 'Inactivo',
  } satisfies Record<MemberStatus, string>,
  occupation: {
    [MemberOccupation.WORKER]: 'Trabalhador',
    [MemberOccupation.STUDENT]: 'Estudante',
    [MemberOccupation.OTHER]: 'Outro',
  } satisfies Record<MemberOccupation, string>,
  condition: {
    [MemberCondition.HEMOPHILIA_A]: 'Hemofilia A',
    [MemberCondition.HEMOPHILIA_B]: 'Hemofilia B',
    [MemberCondition.SICKLE_CELL]: 'Drepanocitose',
    [MemberCondition.VON_WILLEBRAND]: 'Doença de Von Willebrand',
  } satisfies Record<MemberCondition, string>,
  clinicalSeverity: {
    [ClinicalSeverity.SEVERE]: 'Grave',
    [ClinicalSeverity.MODERATE]: 'Moderada',
    [ClinicalSeverity.MILD]: 'Ligeira',
  } satisfies Record<ClinicalSeverity, string>,
  causeLink: {
    [MemberCauseLink.HEMOPHILIA_A]: 'Hemofilia A',
    [MemberCauseLink.HEMOPHILIA_B]: 'Hemofilia B',
    [MemberCauseLink.SICKLE_CELL]: 'Drepanocitose',
    [MemberCauseLink.VON_WILLEBRAND]: 'Doença de Von Willebrand',
    [MemberCauseLink.FAMILY_HEMOPHILIA]: 'Familiar de hemofílico',
    [MemberCauseLink.FAMILY_SICKLE_CELL]: 'Familiar de drepanocitose',
    [MemberCauseLink.FRIEND]: 'Amigo da LADHA',
  } satisfies Record<MemberCauseLink, string>,
  duesStatus: {
    [MemberDuesStatus.UP_TO_DATE]: 'Em dia',
    [MemberDuesStatus.IN_ARREARS]: 'Em atraso',
    [MemberDuesStatus.JOINING_FEE_DUE]: 'Jóia por pagar',
  } satisfies Record<MemberDuesStatus, string>,
  guardianRelationship: {
    [GuardianRelationship.FATHER]: 'Pai',
    [GuardianRelationship.MOTHER]: 'Mãe',
    [GuardianRelationship.TUTOR]: 'Tutor',
    [GuardianRelationship.OTHER]: 'Outro',
  } satisfies Record<GuardianRelationship, string>,
  inactivationCause: {
    [InactivationCause.WITHDRAWAL]: 'Desistência',
    [InactivationCause.DEATH]: 'Falecimento',
    [InactivationCause.EXCLUSION]: 'Exclusão',
    [InactivationCause.OTHER]: 'Outra',
  } satisfies Record<InactivationCause, string>,
};
