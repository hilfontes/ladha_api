import { Inject, Injectable } from '@nestjs/common';
import {
  type ILocationRepository,
  LOCATION_REPOSITORY,
} from '../../../domain/interfaces/location-repository.interface';
import { ProvinceResponseDto } from '../../dtos/province-response.dto';

@Injectable()
export class ListProvincesUseCase {
  constructor(
    @Inject(LOCATION_REPOSITORY)
    private readonly locations: ILocationRepository,
  ) {}

  execute(): Promise<ProvinceResponseDto[]> {
    return this.locations.findAllProvinces();
  }
}
