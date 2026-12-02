/** Estado efectivo da actividade (spec README §7.4, UC-13). */
export enum ActivityStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  SALES_CLOSED = 'SALES_CLOSED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

/**
 * Estado guardado. Os restantes (vendas encerradas, realizada) derivam das
 * datas e da lotação — ver `Activity.statusAt()`.
 */
export enum ActivityPublication {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  CANCELLED = 'CANCELLED',
}

export enum ActivityCategory {
  FUNDRAISING = 'FUNDRAISING',
  TRAINING = 'TRAINING',
  SOCIAL = 'SOCIAL',
  AWARENESS = 'AWARENESS',
  SPORTS = 'SPORTS',
  OTHER = 'OTHER',
}

/** O que se pode editar (UC-13 "Regras de Edição"). */
export enum ActivityEditMode {
  /** Rascunho ou publicada sem vendas: tudo. */
  FULL = 'FULL',
  /** Publicada com vendas: descrição, cartaz, local, datas, fim das vendas, lotação, novos tipos. */
  WITH_SALES = 'WITH_SALES',
  /** Vendas encerradas: descrição, cartaz e local (pode reabrir as vendas). */
  SALES_CLOSED = 'SALES_CLOSED',
  /** Realizada ou cancelada. */
  READ_ONLY = 'READ_ONLY',
}
