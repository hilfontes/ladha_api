import {
  ActivityCategory,
  ActivityStatus,
} from '../domain/enums/activity.enums';

export const ACTIVITY_ENTITY = 'ACTIVITY';

/** Textos em português (documentos, CSV, auditoria). */
export const ACTIVITY_LABELS = {
  status: {
    [ActivityStatus.DRAFT]: 'Rascunho',
    [ActivityStatus.PUBLISHED]: 'Publicada',
    [ActivityStatus.SALES_CLOSED]: 'Vendas encerradas',
    [ActivityStatus.COMPLETED]: 'Realizada',
    [ActivityStatus.CANCELLED]: 'Cancelada',
  } satisfies Record<ActivityStatus, string>,
  category: {
    [ActivityCategory.FUNDRAISING]: 'Angariação de fundos',
    [ActivityCategory.TRAINING]: 'Palestra/Formação',
    [ActivityCategory.SOCIAL]: 'Convívio',
    [ActivityCategory.AWARENESS]: 'Campanha de sensibilização',
    [ActivityCategory.SPORTS]: 'Desportiva',
    [ActivityCategory.OTHER]: 'Outra',
  } satisfies Record<ActivityCategory, string>,
};
