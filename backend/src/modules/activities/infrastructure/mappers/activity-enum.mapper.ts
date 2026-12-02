import {
  ActivityCategory as PrismaActivityCategory,
  ActivityPublication as PrismaActivityPublication,
} from '@/generated/prisma/client';
import {
  ActivityCategory,
  ActivityPublication,
} from '../../domain/enums/activity.enums';

const CATEGORY_TO_DOMAIN: Record<PrismaActivityCategory, ActivityCategory> = {
  FUNDRAISING: ActivityCategory.FUNDRAISING,
  TRAINING: ActivityCategory.TRAINING,
  SOCIAL: ActivityCategory.SOCIAL,
  AWARENESS: ActivityCategory.AWARENESS,
  SPORTS: ActivityCategory.SPORTS,
  OTHER: ActivityCategory.OTHER,
};

const PUBLICATION_TO_DOMAIN: Record<
  PrismaActivityPublication,
  ActivityPublication
> = {
  DRAFT: ActivityPublication.DRAFT,
  PUBLISHED: ActivityPublication.PUBLISHED,
  CANCELLED: ActivityPublication.CANCELLED,
};

export const toDomainActivityCategory = (
  category: PrismaActivityCategory,
): ActivityCategory => CATEGORY_TO_DOMAIN[category];

export const toDomainActivityPublication = (
  publication: PrismaActivityPublication,
): ActivityPublication => PUBLICATION_TO_DOMAIN[publication];

const CATEGORY_TO_PRISMA: Record<ActivityCategory, PrismaActivityCategory> = {
  [ActivityCategory.FUNDRAISING]: 'FUNDRAISING',
  [ActivityCategory.TRAINING]: 'TRAINING',
  [ActivityCategory.SOCIAL]: 'SOCIAL',
  [ActivityCategory.AWARENESS]: 'AWARENESS',
  [ActivityCategory.SPORTS]: 'SPORTS',
  [ActivityCategory.OTHER]: 'OTHER',
};

const PUBLICATION_TO_PRISMA: Record<
  ActivityPublication,
  PrismaActivityPublication
> = {
  [ActivityPublication.DRAFT]: 'DRAFT',
  [ActivityPublication.PUBLISHED]: 'PUBLISHED',
  [ActivityPublication.CANCELLED]: 'CANCELLED',
};

export const toPrismaActivityCategory = (
  category: ActivityCategory,
): PrismaActivityCategory => CATEGORY_TO_PRISMA[category];

export const toPrismaActivityPublication = (
  publication: ActivityPublication,
): PrismaActivityPublication => PUBLICATION_TO_PRISMA[publication];
