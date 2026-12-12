import { ApiProperty } from '@nestjs/swagger';
import {
  ActivityCategory,
  ActivityStatus,
} from '../../domain/enums/activity.enums';

/**
 * Actividade no carrossel do site público: só dados públicos (sem lotação,
 * vendas nem ingressos). Sempre com cartaz.
 */
export class PublicActivityDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: ActivityCategory })
  category!: ActivityCategory;

  @ApiProperty({ description: 'Texto com formatação simples' })
  description!: string;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  startsAt!: string | null;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  endsAt!: string | null;

  @ApiProperty()
  location!: string;

  @ApiProperty()
  city!: string;

  @ApiProperty({ example: '/uploads/activities/x.jpg' })
  posterUrl!: string;

  @ApiProperty({
    enum: ActivityStatus,
    description: 'Próxima/em curso (PUBLISHED, SALES_CLOSED) ou COMPLETED',
  })
  status!: ActivityStatus;
}
