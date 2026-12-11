import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  ClinicalSeverity,
  MemberCauseLink,
  MemberDuesStatus,
  MemberOccupation,
  MemberStatus,
} from '../../domain/enums/member-status.enum';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Filtros da lista de associados (UC-02). */
export class MemberFiltersDto {
  @ApiPropertyOptional({
    description: 'Nº, nome (sem acentos), email, telefone ou BI',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;

  @ApiPropertyOptional({ enum: MemberStatus })
  @IsOptional()
  @IsEnum(MemberStatus)
  status?: MemberStatus;

  @ApiPropertyOptional({ enum: MemberDuesStatus })
  @IsOptional()
  @IsEnum(MemberDuesStatus)
  duesStatus?: MemberDuesStatus;

  @ApiPropertyOptional({ enum: MemberOccupation })
  @IsOptional()
  @IsEnum(MemberOccupation)
  occupation?: MemberOccupation;

  @ApiPropertyOptional({ enum: MemberCauseLink })
  @IsOptional()
  @IsEnum(MemberCauseLink)
  causeLink?: MemberCauseLink;

  @ApiPropertyOptional({
    enum: ClinicalSeverity,
    description: 'Classificação clínica (doentes hemofílicos)',
  })
  @IsOptional()
  @IsEnum(ClinicalSeverity)
  clinicalSeverity?: ClinicalSeverity;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  provinceId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  municipalityId?: number;

  @ApiPropertyOptional({ description: 'AAAA-MM-DD (inclusive)' })
  @IsOptional()
  @Matches(DATE)
  admittedFrom?: string;

  @ApiPropertyOptional({ description: 'AAAA-MM-DD (inclusive)' })
  @IsOptional()
  @Matches(DATE)
  admittedTo?: string;
}

export class ListMembersQueryDto extends MemberFiltersDto {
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

/** UC-02 A1 — exportação (CSV/PDF) com os filtros aplicados. */
export class ExportMembersQueryDto extends MemberFiltersDto {
  @ApiPropertyOptional({ enum: ['csv', 'pdf'], default: 'csv' })
  @IsOptional()
  @IsIn(['csv', 'pdf'])
  format: 'csv' | 'pdf' = 'csv';

  @ApiPropertyOptional({
    description: 'Incluir ligação à causa / patologia (RN-09). Exige motivo.',
    default: false,
  })
  @IsOptional()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  @IsBoolean()
  includeHealthData: boolean = false;

  @ApiPropertyOptional({
    description: 'Obrigatório com includeHealthData (mín. 10 caracteres)',
  })
  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(300)
  reason?: string;
}

export class HistoryQueryDto {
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
