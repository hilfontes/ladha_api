import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ALL_METHODS } from '../../domain/settings-rules';

const PERIODICITIES = ['MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;

class MonthlyDueDto {
  @ApiProperty({ example: 2000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  WORKER!: number;

  @ApiProperty({ example: 1000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  STUDENT!: number;

  @ApiProperty({ example: 2000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  OTHER!: number;
}

/** ECR-08a — nova tabela de valores. */
export class FeeTableDto {
  @ApiProperty({ example: '2027-01', description: 'Mês de início (AAAA-MM)' })
  @Matches(/^\d{4}-\d{2}$/)
  validFrom!: string;

  @ApiProperty({ example: 5000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  joiningFee!: number;

  @ApiProperty({ type: MonthlyDueDto })
  @ValidateNested()
  @Type(() => MonthlyDueDto)
  monthlyDue!: MonthlyDueDto;
}

class PeriodicityDto {
  @ApiProperty({ enum: PERIODICITIES })
  @IsIn(PERIODICITIES)
  periodicity!: (typeof PERIODICITIES)[number];

  @ApiPropertyOptional({ description: 'Ignorado: fixo por periodicidade' })
  @IsOptional()
  @IsInt()
  months?: number;

  @ApiProperty()
  @IsBoolean()
  active!: boolean;

  @ApiProperty({ example: 0 })
  @IsNumber({ maxDecimalPlaces: 2 })
  discountPercent!: number;
}

/** ECR-08 — parâmetros de cobrança. */
export class BillingConfigDto {
  @ApiProperty({ example: 10 })
  @IsInt()
  dueDay!: number;

  @ApiProperty({ example: 12 })
  @IsInt()
  maxAdvanceMonths!: number;

  @ApiProperty({ type: PeriodicityDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => PeriodicityDto)
  periodicities!: PeriodicityDto[];

  @ApiProperty({ example: 24 })
  @IsInt()
  customMaxMonths!: number;

  @ApiProperty({ enum: ALL_METHODS, isArray: true })
  @IsArray()
  @IsIn(ALL_METHODS, { each: true })
  activeMethods!: (typeof ALL_METHODS)[number][];

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  multicaixaExpressNumber?: string | null;

  @ApiProperty()
  @IsString()
  @MaxLength(2500)
  paymentInstructions!: string;

  @ApiProperty()
  @IsBoolean()
  chargeJoiningFeeOnReadmission!: boolean;
}

export class BankAccountDto {
  @ApiProperty({ example: 'Banco de demonstração' })
  @IsString()
  @MaxLength(120)
  bank!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  holder!: string;

  @ApiProperty({ example: 'AO06 0000 0000 0000 0000 0000 0' })
  @IsString()
  @MaxLength(40)
  iban!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  accountNumber?: string | null;

  @ApiProperty()
  @IsBoolean()
  active!: boolean;
}

/** ECR-33 — dados da organização. */
export class OrganizationDto {
  @ApiProperty()
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(40)
  shortName!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  nif?: string | null;

  @ApiProperty()
  @IsString()
  @MaxLength(400)
  address!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(150)
  phones!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  fax?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string | null;

  @ApiProperty()
  @IsString()
  @MaxLength(400)
  documentFooter!: string;
}

/** ECR-35 — parâmetros do sistema. */
export class SystemParametersDto {
  @ApiProperty() @IsBoolean() twoFactorAdmins!: boolean;
  @ApiProperty() @IsBoolean() twoFactorMembers!: boolean;
  @ApiProperty() @IsBoolean() segregationOfDuties!: boolean;
  @ApiProperty() @IsInt() inviteValidityHours!: number;
  @ApiProperty() @IsInt() ticketReservationHours!: number;
  @ApiProperty() @IsBoolean() autoConfirmFreeTickets!: boolean;
  @ApiProperty() @IsBoolean() duesRemindersEnabled!: boolean;
  @ApiProperty() @IsInt() duesReminderDaysBefore!: number;
  @ApiProperty() @IsInt() sessionTimeoutMinutes!: number;
  @ApiProperty() @IsInt() maxProofMb!: number;
}

/** ECR-36 — nova versão dos termos. */
export class PublishTermsDto {
  @ApiProperty()
  @IsString()
  @MaxLength(200)
  title!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(60_000)
  content!: string;
}

export class MunicipalityDto {
  @ApiProperty()
  @IsInt()
  provinceId!: number;

  @ApiProperty()
  @IsString()
  @MaxLength(100)
  name!: string;
}

/**
 * ECR-33 — textos do site público. A estrutura de cada secção é validada no
 * domínio (`validateSiteContent`), que só aceita os campos conhecidos.
 */
export class SiteContentDto {
  @ApiProperty({ example: 'Diagnosticar é cuidar!' })
  @IsString()
  @MaxLength(200)
  tagline!: string;

  @ApiProperty({ description: 'title, text, primaryButton, secondaryButton' })
  @IsObject()
  hero!: Record<string, unknown>;

  @ApiProperty({ description: 'Quem somos (menu, título, textos, citação)' })
  @IsObject()
  about!: Record<string, unknown>;

  @ApiProperty({ description: 'Missão, visão e valores (1 a 6 blocos)' })
  @IsObject()
  pillars!: Record<string, unknown>;

  @ApiProperty({ description: 'O que fazemos (1 a 6 blocos + convite)' })
  @IsObject()
  actions!: Record<string, unknown>;

  @ApiProperty({ description: 'As doenças do sangue em números' })
  @IsObject()
  figures!: Record<string, unknown>;

  @ApiProperty({ description: 'Resultados alcançados (números + nota)' })
  @IsObject()
  results!: Record<string, unknown>;

  @ApiProperty({ description: 'Anemia falciforme (razões)' })
  @IsObject()
  focus!: Record<string, unknown>;

  @ApiProperty({ description: 'Programa (eixos, metas e nota)' })
  @IsObject()
  programme!: Record<string, unknown>;

  @ApiProperty({ description: 'Parcerias e redes' })
  @IsObject()
  partners!: Record<string, unknown>;

  @ApiProperty({ description: 'Como ser voluntário (qualidades e botão)' })
  @IsObject()
  volunteer!: Record<string, unknown>;

  @ApiProperty({ description: 'Como apoiar (conta, IBAN e nota)' })
  @IsObject()
  support!: Record<string, unknown>;

  @ApiProperty({ description: 'Estatutos (resumo e ligação para o PDF)' })
  @IsObject()
  statutes!: Record<string, unknown>;

  @ApiProperty({ description: 'Contactos (menu, título, introdução)' })
  @IsObject()
  contacts!: Record<string, unknown>;
}
