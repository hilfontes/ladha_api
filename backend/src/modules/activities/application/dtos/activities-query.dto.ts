import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ActivityCategory,
  ActivityStatus,
} from '../../domain/enums/activity.enums';

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** ECR-17 — filtros da lista (estado, categoria, período). */
export class ListActivitiesQueryDto {
  @ApiPropertyOptional({ enum: ActivityStatus })
  @IsOptional()
  @IsEnum(ActivityStatus)
  status?: ActivityStatus;

  @ApiPropertyOptional({ enum: ActivityCategory })
  @IsOptional()
  @IsEnum(ActivityCategory)
  category?: ActivityCategory;

  @ApiPropertyOptional({ description: 'Começa a partir de (AAAA-MM-DD)' })
  @IsOptional()
  @Matches(CALENDAR_DATE)
  from?: string;

  @ApiPropertyOptional({ description: 'Começa até (AAAA-MM-DD, inclusivo)' })
  @IsOptional()
  @Matches(CALENDAR_DATE)
  to?: string;

  @ApiPropertyOptional({ maxLength: 100, description: 'Título ou local' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(trim)
  search?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

export class FeaturedActivitiesQueryDto {
  @ApiPropertyOptional({ default: 6, minimum: 1, maximum: 12 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  limit: number = 6;
}

export class TicketTypeInputDto {
  @ApiPropertyOptional({
    description: 'Id de um tipo existente (vazio = novo)',
  })
  @IsOptional()
  @IsUUID()
  id?: string | null;

  @ApiProperty({ example: 'Normal', maxLength: 60 })
  @IsString()
  @MaxLength(60)
  name!: string;

  @ApiProperty({ example: 25000, description: 'Kz (0 = gratuito)' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000_000)
  price!: number;

  @ApiPropertyOptional({ nullable: true, type: Number })
  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number | null;

  @ApiProperty()
  @IsBoolean()
  membersOnly!: boolean;

  @ApiProperty()
  @IsBoolean()
  requiresDuesUpToDate!: boolean;

  @ApiProperty()
  @IsBoolean()
  active!: boolean;
}

/** ECR-18 — formulário da actividade. Datas em ISO 8601 (com fuso). */
export class ActivityInputDto {
  @ApiProperty({ maxLength: 120 })
  @IsString()
  @MaxLength(200)
  title!: string;

  @ApiProperty({ enum: ActivityCategory })
  @IsEnum(ActivityCategory)
  category!: ActivityCategory;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(6000)
  description?: string | null;

  @ApiPropertyOptional({ format: 'date-time', nullable: true, type: String })
  @IsOptional()
  @IsISO8601({ strict: true })
  startsAt?: string | null;

  @ApiPropertyOptional({ format: 'date-time', nullable: true, type: String })
  @IsOptional()
  @IsISO8601({ strict: true })
  endsAt?: string | null;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  location?: string | null;

  @ApiPropertyOptional({ maxLength: 120, description: 'Morada / cidade' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  city?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Vazio = sem limite',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number | null;

  @ApiPropertyOptional({
    format: 'date-time',
    nullable: true,
    type: String,
    description: 'Por omissão, o momento da publicação',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  salesStartAt?: string | null;

  @ApiPropertyOptional({
    format: 'date-time',
    nullable: true,
    type: String,
    description: 'Por omissão, o início da actividade',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  salesEndAt?: string | null;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  maxPerPurchase?: number | null;

  @ApiProperty({ default: true })
  @IsBoolean()
  visibleInPortal!: boolean;

  @ApiProperty({ type: TicketTypeInputDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TicketTypeInputDto)
  ticketTypes!: TicketTypeInputDto[];
}

export class CreateActivityDto extends ActivityInputDto {
  @ApiProperty({ description: '"Publicar" em vez de "Guardar rascunho"' })
  @IsBoolean()
  publish!: boolean;

  @ApiPropertyOptional({
    description: 'Na publicação: email aos associados activos (UC-18)',
  })
  @IsOptional()
  @IsBoolean()
  notifyMembers?: boolean;
}

export class PublishActivityDto {
  @ApiPropertyOptional({
    description: 'Email aos associados activos com acesso ao portal (UC-18)',
  })
  @IsOptional()
  @IsBoolean()
  notifyMembers?: boolean;
}

export class ReopenSalesDto {
  @ApiPropertyOptional({
    format: 'date-time',
    description: 'Novo fim das vendas (por omissão, o início da actividade)',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  until?: string | null;
}
