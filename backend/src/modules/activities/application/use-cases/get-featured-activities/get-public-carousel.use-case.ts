import { Injectable } from '@nestjs/common';
import { PublicActivityDto } from '../../dtos/public-activity.dto';
import { GetFeaturedActivitiesUseCase } from './get-featured-activities.use-case';

/** Máximo de actividades no carrossel do site público. */
export const PUBLIC_CAROUSEL_MAX = 6;

/**
 * Carrossel do site público: as mesmas actividades em destaque do dashboard
 * (próximas por data, depois as realizadas há menos de 60 dias; sem rascunhos,
 * canceladas nem ocultas do portal), só as que têm cartaz e só com dados
 * públicos. Uma actividade nova publicada com cartaz entra automaticamente.
 */
@Injectable()
export class GetPublicCarouselUseCase {
  constructor(private readonly featured: GetFeaturedActivitiesUseCase) {}

  async execute(): Promise<PublicActivityDto[]> {
    const activities = await this.featured.execute(Number.MAX_SAFE_INTEGER);
    return activities
      .filter((a) => a.posterUrl !== null)
      .slice(0, PUBLIC_CAROUSEL_MAX)
      .map((a) => ({
        id: a.id,
        title: a.title,
        category: a.category,
        description: a.description,
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        location: a.location,
        city: a.city,
        posterUrl: a.posterUrl!,
        status: a.status,
      }));
  }
}
