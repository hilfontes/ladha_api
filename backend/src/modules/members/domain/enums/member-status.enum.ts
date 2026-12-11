/** Ciclo de vida do associado (spec README §7.1, UC-03). */
export enum MemberStatus {
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  INACTIVE = 'INACTIVE',
}

/** Situação profissional da ficha de associado (UC-01, secção C). */
export enum MemberOccupation {
  WORKER = 'WORKER',
  STUDENT = 'STUDENT',
  OTHER = 'OTHER',
}

/** Doença hematológica do próprio (UC-01, secção D). Dado de saúde (RN-09). */
export enum MemberCondition {
  HEMOPHILIA_A = 'HEMOPHILIA_A',
  HEMOPHILIA_B = 'HEMOPHILIA_B',
  SICKLE_CELL = 'SICKLE_CELL',
  VON_WILLEBRAND = 'VON_WILLEBRAND',
}

/** Classificação clínica do doente hemofílico (UC-01, secção D). Dado de saúde (RN-09). */
export enum ClinicalSeverity {
  SEVERE = 'SEVERE',
  MODERATE = 'MODERATE',
  MILD = 'MILD',
}

/** Parentesco do encarregado de educação (UC-01, secção E). */
export enum GuardianRelationship {
  FATHER = 'FATHER',
  MOTHER = 'MOTHER',
  TUTOR = 'TUTOR',
  OTHER = 'OTHER',
}

/** Causa da inactivação (UC-03). */
export enum InactivationCause {
  WITHDRAWAL = 'WITHDRAWAL',
  DEATH = 'DEATH',
  EXCLUSION = 'EXCLUSION',
  OTHER = 'OTHER',
}

/** Filtro "Ligação à causa" da lista de associados (UC-02). */
export enum MemberCauseLink {
  HEMOPHILIA_A = 'HEMOPHILIA_A',
  HEMOPHILIA_B = 'HEMOPHILIA_B',
  SICKLE_CELL = 'SICKLE_CELL',
  VON_WILLEBRAND = 'VON_WILLEBRAND',
  FAMILY_HEMOPHILIA = 'FAMILY_HEMOPHILIA',
  FAMILY_SICKLE_CELL = 'FAMILY_SICKLE_CELL',
  /** Nenhuma ligação marcada → "Amigo da LADHA". */
  FRIEND = 'FRIEND',
}

/** Filtro "Situação de quotas" (UC-02). */
export enum MemberDuesStatus {
  UP_TO_DATE = 'UP_TO_DATE',
  IN_ARREARS = 'IN_ARREARS',
  JOINING_FEE_DUE = 'JOINING_FEE_DUE',
}
