import { Module } from '@nestjs/common';
import { ListProvincesUseCase } from './application/use-cases/list-provinces/list-provinces.use-case';
import { LOCATION_REPOSITORY } from './domain/interfaces/location-repository.interface';
import { LocationPrismaRepository } from './infrastructure/repositories/location.prisma-repository';
import { LocationsController } from './presentation/controllers/locations.controller';

@Module({
  controllers: [LocationsController],
  providers: [
    ListProvincesUseCase,
    { provide: LOCATION_REPOSITORY, useClass: LocationPrismaRepository },
  ],
  exports: [LOCATION_REPOSITORY],
})
export class LocationsModule {}
