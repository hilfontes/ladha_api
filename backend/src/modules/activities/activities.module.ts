import { Module } from '@nestjs/common';
import { POSTER_STORAGE } from './application/ports/poster-storage.port';
import { ActivityDetailLoader } from './application/services/activity-detail.loader';
import { GetActivityUseCase } from './application/use-cases/get-activity/get-activity.use-case';
import { GetFeaturedActivitiesUseCase } from './application/use-cases/get-featured-activities/get-featured-activities.use-case';
import { GetPublicCarouselUseCase } from './application/use-cases/get-featured-activities/get-public-carousel.use-case';
import { ListActivitiesUseCase } from './application/use-cases/list-activities/list-activities.use-case';
import {
  ChangeActivityPosterUseCase,
  CloseSalesUseCase,
  CreateActivityUseCase,
  DeleteActivityUseCase,
  DuplicateActivityUseCase,
  PublishActivityUseCase,
  ReopenSalesUseCase,
  UpdateActivityUseCase,
} from './application/use-cases/manage-activity/manage-activity.use-cases';
import { ACTIVITY_REPOSITORY } from './domain/interfaces/activity-repository.interface';
import { ActivityPrismaRepository } from './infrastructure/repositories/activity.prisma-repository';
import { PublicPosterStorage } from './infrastructure/storage/public-poster-storage';
import { ActivitiesController } from './presentation/controllers/activities.controller';

/** Actividades e tipos de ingresso (UC-13). Vendas e cancelamento: TicketsModule. */
@Module({
  controllers: [ActivitiesController],
  providers: [
    ListActivitiesUseCase,
    GetFeaturedActivitiesUseCase,
    GetPublicCarouselUseCase,
    GetActivityUseCase,
    CreateActivityUseCase,
    UpdateActivityUseCase,
    PublishActivityUseCase,
    CloseSalesUseCase,
    ReopenSalesUseCase,
    DuplicateActivityUseCase,
    DeleteActivityUseCase,
    ChangeActivityPosterUseCase,
    ActivityDetailLoader,
    { provide: ACTIVITY_REPOSITORY, useClass: ActivityPrismaRepository },
    { provide: POSTER_STORAGE, useClass: PublicPosterStorage },
  ],
  exports: [ACTIVITY_REPOSITORY, ActivityDetailLoader],
})
export class ActivitiesModule {}
