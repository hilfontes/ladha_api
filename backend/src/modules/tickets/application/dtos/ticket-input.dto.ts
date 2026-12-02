import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaymentMethod } from '@/modules/payments/domain/enums/payment.enums';

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class TicketItemDto {
  @ApiProperty()
  @IsUUID()
  ticketTypeId!: string;

  @ApiProperty({ minimum: 0, maximum: 100 })
  @IsInt()
  @Min(0)
  @Max(100)
  quantity!: number;
}

/** UC-14 passo 3 — comprador externo (não cria conta, critério 3). */
export class ExternalBuyerDto {
  @ApiProperty({ example: 'Maria Domingos', maxLength: 150 })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  @Transform(trim)
  name!: string;

  @ApiProperty({ example: '923 000 000' })
  @IsString()
  @MaxLength(30)
  phone!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  @Transform(trim)
  email?: string | null;
}

export class QuoteTicketsDto {
  @ApiProperty()
  @IsUUID()
  activityId!: string;

  @ApiProperty({ type: TicketItemDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TicketItemDto)
  items!: TicketItemDto[];

  @ApiPropertyOptional({ description: 'Comprador associado (vazio = externo)' })
  @IsOptional()
  @IsUUID()
  memberId?: string | null;

  @ApiPropertyOptional({
    description: 'UC-14 passo 2 — venda à porta com as vendas encerradas',
  })
  @IsOptional()
  @IsBoolean()
  doorSale?: boolean;
}

/** UC-14 — Vender ingressos (multipart: `data` = este JSON, `proof` = ficheiro). */
export class SellTicketsDto extends QuoteTicketsDto {
  @ApiPropertyOptional({
    type: ExternalBuyerDto,
    description: 'Sem `memberId`',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ExternalBuyerDto)
  buyer?: ExternalBuyerDto | null;

  @ApiPropertyOptional({
    enum: PaymentMethod,
    nullable: true,
    description: 'Vazio só nos ingressos gratuitos (total 0)',
  })
  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod | null;

  @ApiPropertyOptional({ example: '2026-11-22', nullable: true, type: String })
  @IsOptional()
  @Matches(CALENDAR_DATE)
  paidAt?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsUUID()
  destinationAccountId?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @ApiPropertyOptional({
    description: 'Total mostrado ao utilizador (409 se o cálculo mudou)',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  expectedTotal?: number;

  @ApiProperty({ description: '"Registar e confirmar" (RN-12)' })
  @IsBoolean()
  confirmNow!: boolean;
}

export class PortalTicketQuoteDto {
  @ApiProperty()
  @IsUUID()
  activityId!: string;

  @ApiProperty({ type: TicketItemDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TicketItemDto)
  items!: TicketItemDto[];
}

/** UC-15 passo 4 — "Comprar": reserva os ingressos. */
export class ReserveTicketsDto extends PortalTicketQuoteDto {
  @ApiPropertyOptional({
    description: 'Total mostrado ao associado (409 se o cálculo mudou)',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  expectedTotal?: number;
}

/** UC-15 passo 6 — comprovativo da reserva (multipart: `data` + `proof`). */
export class SubmitTicketProofDto {
  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @ApiProperty({ example: '2026-11-22' })
  @Matches(CALENDAR_DATE)
  paidAt!: string;

  @ApiProperty({ maxLength: 100 })
  @IsString()
  @MaxLength(100)
  reference!: string;

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

/** UC-16 — ECR-25 "Cancelar actividade". */
export class CancelActivityDto {
  @ApiProperty({ description: 'Comunicado aos compradores', maxLength: 500 })
  @IsString()
  @MaxLength(600)
  reason!: string;

  @ApiPropertyOptional({
    description: 'Confirmação com a password (TODO UC-A01: ainda não validada)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;
}

/** UC-16 — ECR-26a "Registar reembolso" (multipart: `data` + `proof` opcional). */
export class RefundPaymentDto {
  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @ApiProperty({ example: '2026-11-22', description: 'Data do reembolso' })
  @Matches(CALENDAR_DATE)
  date!: string;

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Obrigatório no reembolso individual (desistência)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  reason?: string | null;
}

/** UC-16 — "Converter em donativo" (com a concordância do comprador). */
export class ConvertToDonationDto {
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @MaxLength(600)
  note!: string;
}

export class SalesExportQueryDto {
  @ApiProperty({ enum: ['csv', 'pdf'] })
  @IsIn(['csv', 'pdf'])
  format!: 'csv' | 'pdf';
}

export class ExternalBuyersQueryDto {
  @ApiProperty({ description: 'Telefone (ou o início)', example: '923' })
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  phone!: string;
}

export class SaleOptionsQueryDto {
  @ApiPropertyOptional({ description: 'Comprador associado' })
  @IsOptional()
  @IsUUID()
  memberId?: string;

  @ApiPropertyOptional({ description: 'Venda à porta' })
  @IsOptional()
  @Transform(
    ({ value }: { value: unknown }) => value === 'true' || value === true,
  )
  @IsBoolean()
  doorSale?: boolean;
}
