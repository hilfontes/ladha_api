import { Injectable } from '@nestjs/common';
import { ActivityDetailDto } from '../../dtos/activity-response.dto';
import { ActivityDetailLoader } from '../../services/activity-detail.loader';

/** ECR-19 — detalhe da actividade (admin). */
@Injectable()
export class GetActivityUseCase {
  constructor(private readonly loader: ActivityDetailLoader) {}

  execute(id: string): Promise<ActivityDetailDto> {
    return this.loader.detail(id);
  }
}
