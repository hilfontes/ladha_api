import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { MemberFiltersDto } from '@/modules/members/application/dtos/member-query.dto';
import { MemberStatus } from '@/modules/members/domain/enums/member-status.enum';
import {
  PaymentLineType,
  PaymentMethod,
  ReceiptStatus,
} from '@/modules/payments/domain/enums/payment.enums';

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const MEMBER_MOVEMENTS = [
  'ADMISSION',
  'SUSPENSION',
  'INACTIVATION',
  'REACTIVATION',
] as const;
export type MemberMovement = (typeof MEMBER_MOVEMENTS)[number];

/**
 * Filtros de todos os relatórios (cada um usa os seus; ver o catálogo em
 * GET /reports). R-01 herda os filtros do UC-02 (`MemberFiltersDto`).
 */
export class ReportQueryDto extends MemberFiltersDto {
  @ApiPropertyOptional({
    description: 'Período: desde (AAAA-MM-DD, Luanda) — R-04, R-05, R-07, R-08',
  })
  @IsOptional()
  @Matches(CALENDAR_DATE)
  from?: string;

  @ApiPropertyOptional({ description: 'Período: até (AAAA-MM-DD, inclusivo)' })
  @IsOptional()
  @Matches(CALENDAR_DATE)
  to?: string;

  @ApiPropertyOptional({ description: 'R-02 — ano do mapa de quotas' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;

  @ApiPropertyOptional({
    enum: MemberStatus,
    description: 'R-02 — estado do associado',
  })
  @IsOptional()
  @IsEnum(MemberStatus)
  memberStatus?: MemberStatus;

  @ApiPropertyOptional({
    description: 'R-03 — mínimo de meses em atraso',
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(600)
  minMonths?: number;

  @ApiPropertyOptional({
    enum: PaymentLineType,
    description: 'R-04 — tipo (linhas)',
  })
  @IsOptional()
  @IsEnum(PaymentLineType)
  type?: PaymentLineType;

  @ApiPropertyOptional({ enum: PaymentMethod, description: 'R-04 — método' })
  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;

  @ApiPropertyOptional({ description: 'R-04 — conta de destino' })
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional({
    enum: ReceiptStatus,
    description: 'R-05 — estado do recibo',
  })
  @IsOptional()
  @IsEnum(ReceiptStatus)
  receiptStatus?: ReceiptStatus;

  @ApiPropertyOptional({ description: 'R-06 — actividade (obrigatório)' })
  @IsOptional()
  @IsUUID()
  activityId?: string;

  @ApiPropertyOptional({
    enum: MEMBER_MOVEMENTS,
    description: 'R-07 — tipo de movimento',
  })
  @IsOptional()
  @IsIn(MEMBER_MOVEMENTS)
  movement?: MemberMovement;
}

export class ReportExportQueryDto extends ReportQueryDto {
  @ApiPropertyOptional({ enum: ['csv', 'pdf'], default: 'pdf' })
  @IsOptional()
  @IsIn(['csv', 'pdf'])
  format?: 'csv' | 'pdf';
}
