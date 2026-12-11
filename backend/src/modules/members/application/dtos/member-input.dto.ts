import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  GuardianRelationship,
  InactivationCause,
  ClinicalSeverity,
  MemberCondition,
  MemberOccupation,
  MemberStatus,
} from '../../domain/enums/member-status.enum';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Validação de forma (tipos, tamanhos, formatos). As regras de negócio da ficha
 * (idade, encarregado, consentimento, etc.) estão na entidade Member.
 */
export class GuardianDto {
  @ApiProperty({ example: 'Maria Domingos' })
  @IsString()
  @MaxLength(150)
  @Transform(trim)
  name!: string;

  @ApiProperty({ enum: GuardianRelationship })
  @IsEnum(GuardianRelationship)
  relationship!: GuardianRelationship;

  @ApiProperty({ example: '923000000' })
  @IsString()
  @MaxLength(25)
  phone!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string | null;
}

export class MemberProfileDto {
  @ApiProperty({ example: 'Ana Paula Mendes' })
  @IsString()
  @MaxLength(150)
  @Transform(trim)
  fullName!: string;

  @ApiProperty({ example: '1993-04-30', description: 'AAAA-MM-DD' })
  @Matches(DATE, { message: 'birthDate deve estar no formato AAAA-MM-DD' })
  birthDate!: string;

  @ApiProperty({ example: 'AO', description: 'ISO 3166-1 alfa-2' })
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  nationality!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  idDocumentNumber?: string | null;

  @ApiProperty({ example: 'Bairro Popular, Rua 12, Casa 4' })
  @IsString()
  @MaxLength(250)
  address!: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  provinceId!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  municipalityId!: number;

  @ApiProperty({ example: '923 000 000' })
  @IsString()
  @MaxLength(25)
  phone!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(25)
  phoneAlt?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string | null;

  @ApiProperty({ enum: MemberOccupation })
  @IsEnum(MemberOccupation)
  occupation!: MemberOccupation;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  occupationOther?: string | null;

  @ApiProperty()
  @IsBoolean()
  familyHemophilia!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Nome do familiar / parentesco',
  })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  familyHemophiliaDetails?: string | null;

  @ApiProperty()
  @IsBoolean()
  familySickleCell!: boolean;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  familySickleCellDetails?: string | null;

  @ApiProperty({ enum: MemberCondition, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsEnum(MemberCondition, { each: true })
  conditions!: MemberCondition[];

  @ApiPropertyOptional({
    enum: ClinicalSeverity,
    nullable: true,
    description:
      'Classificação clínica (só para Hemofilia A ou B; ignorada nos outros casos)',
  })
  @IsOptional()
  @IsEnum(ClinicalSeverity)
  clinicalSeverity?: ClinicalSeverity | null;

  @ApiProperty({
    description:
      'O titular (ou representante) autorizou o tratamento dos dados de saúde',
  })
  @IsBoolean()
  healthDataConsent!: boolean;

  @ApiPropertyOptional({ type: GuardianDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => GuardianDto)
  guardian?: GuardianDto | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Observações internas',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

/** UC-01 A1 — migração de ficha em papel. */
export class MemberMigrationDto {
  @ApiPropertyOptional({ description: 'Nº da ficha em papel (único)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  memberNumber?: number;

  @ApiProperty()
  @IsBoolean()
  joiningFeePaid!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    example: '2026-06',
    description: 'AAAA-MM',
  })
  @IsOptional()
  @Matches(MONTH, { message: 'duesPaidThrough deve estar no formato AAAA-MM' })
  duesPaidThrough?: string | null;
}

export class CreateMemberDto extends MemberProfileDto {
  @ApiPropertyOptional({
    example: '2026-11-20',
    description: 'AAAA-MM-DD; por omissão hoje',
  })
  @IsOptional()
  @Matches(DATE)
  admissionDate?: string;

  @ApiPropertyOptional({ type: MemberMigrationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => MemberMigrationDto)
  migration?: MemberMigrationDto;

  @ApiPropertyOptional({
    description:
      'UC-01 A2 — continuar apesar de possíveis duplicados (fica na auditoria)',
  })
  @IsOptional()
  @IsBoolean()
  acknowledgePossibleDuplicates?: boolean;
}

export class UpdateMemberDto extends MemberProfileDto {
  @ApiPropertyOptional({
    description:
      'Só alterável sem pagamentos confirmados (TODO UC-A01: só Super Admin)',
  })
  @IsOptional()
  @Matches(DATE)
  admissionDate?: string;
}

export class ChangeMemberStatusDto {
  @ApiProperty({ enum: MemberStatus })
  @IsEnum(MemberStatus)
  status!: MemberStatus;

  @ApiPropertyOptional({ description: 'AAAA-MM-DD; por omissão hoje' })
  @IsOptional()
  @Matches(DATE)
  effectiveDate?: string;

  @ApiProperty({ minLength: 10, maxLength: 500 })
  @IsString()
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({ enum: InactivationCause })
  @IsOptional()
  @IsEnum(InactivationCause)
  inactivationCause?: InactivationCause;
}

export class DeleteMemberDto {
  @ApiProperty({ minLength: 10 })
  @IsString()
  @MinLength(10, { message: 'Indique o motivo (mínimo 10 caracteres).' })
  @MaxLength(500)
  reason!: string;
}

export class CheckDuplicatesDto {
  @ApiProperty()
  @IsString()
  @MaxLength(150)
  fullName!: string;

  @ApiProperty({ description: 'AAAA-MM-DD' })
  @Matches(DATE)
  birthDate!: string;

  @ApiPropertyOptional({ description: 'Ignorar este associado (edição)' })
  @IsOptional()
  @IsString()
  excludeId?: string;
}
