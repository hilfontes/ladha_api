import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  PaymentMethod,
  PaymentPeriodicity,
  PaymentRejectionReason,
} from '../../domain/enums/payment.enums';

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** O que pagar (UC-08 passo 4 / UC-09 passo 3). */
export class PaymentSelectionDto {
  @ApiProperty({ description: 'Incluir a jóia (só se estiver por pagar)' })
  @IsBoolean()
  includeJoiningFee!: boolean;

  @ApiPropertyOptional({
    enum: PaymentPeriodicity,
    nullable: true,
    description: 'Nulo = só a jóia',
  })
  @IsOptional()
  @IsEnum(PaymentPeriodicity)
  periodicity?: PaymentPeriodicity | null;

  @ApiPropertyOptional({ description: 'Só com CUSTOM (1–24 meses)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24)
  customMonths?: number | null;
}

export class QuotePaymentDto extends PaymentSelectionDto {
  @ApiProperty()
  @IsUUID()
  memberId!: string;
}

/** UC-08 — campo `data` (JSON) do multipart; o comprovativo vai no campo `proof`. */
export class RegisterPaymentDto extends QuotePaymentDto {
  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @ApiProperty({ example: '2026-11-18' })
  @IsString()
  @Matches(CALENDAR_DATE, { message: 'paidAt must be YYYY-MM-DD' })
  paidAt!: string;

  @ApiPropertyOptional({ maxLength: 100, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(trim)
  reference?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  destinationAccountId?: string | null;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  expectedTotal?: number;

  @ApiPropertyOptional({
    description: '"Registar e confirmar" (só sem segregação de funções, RN-12)',
  })
  @IsOptional()
  @IsBoolean()
  confirmNow?: boolean;
}

/** UC-09 — campo `data` (JSON) do multipart; comprovativo obrigatório em `proof`. */
export class SubmitPaymentDto extends PaymentSelectionDto {
  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @ApiProperty({ example: '2026-11-18' })
  @IsString()
  @Matches(CALENDAR_DATE, { message: 'paidAt must be YYYY-MM-DD' })
  paidAt!: string;

  @ApiProperty({ maxLength: 100 })
  @IsString()
  @MaxLength(100)
  @Transform(trim)
  reference!: string;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  expectedTotal?: number;

  @ApiPropertyOptional({
    description: 'UC-09 A2: pagamento rejeitado que esta submissão corrige',
  })
  @IsOptional()
  @IsUUID()
  resubmissionOf?: string;
}

/** UC-10 passo 6.1 — correcções antes de confirmar (ficam na auditoria). */
export class ConfirmPaymentDto {
  @ApiPropertyOptional({ example: '2026-11-18' })
  @IsOptional()
  @IsString()
  @Matches(CALENDAR_DATE, { message: 'paidAt must be YYYY-MM-DD' })
  paidAt?: string;

  @ApiPropertyOptional({ maxLength: 100, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(trim)
  reference?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  destinationAccountId?: string | null;
}

/** UC-10 A3 — confirmação em lote. */
export class ConfirmPaymentsBatchDto {
  @ApiProperty({ type: [String] })
  @IsUUID('4', { each: true })
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  ids!: string[];
}

export class RejectPaymentDto {
  @ApiProperty({ enum: PaymentRejectionReason })
  @IsEnum(PaymentRejectionReason)
  reason!: PaymentRejectionReason;

  @ApiProperty({ maxLength: 500 })
  @IsString()
  @MaxLength(500)
  details!: string;
}

/** UC-11 — motivo (mín. 20 caracteres). */
export class VoidPaymentDto {
  @ApiProperty({ minLength: 20, maxLength: 500 })
  @IsString()
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({
    description:
      'Re-autenticação (UC-11 passo 3). TODO(UC-A01): obrigatória quando existir sessão.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;
}
