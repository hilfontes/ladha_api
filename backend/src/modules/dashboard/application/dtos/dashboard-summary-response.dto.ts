import { ApiProperty } from '@nestjs/swagger';

export class AmountTrendDto {
  @ApiProperty({ description: 'Valor do período corrente em Kz' })
  current!: number;

  @ApiProperty({ description: 'Valor do período anterior em Kz' })
  previous!: number;
}

export class MembersKpiDto {
  @ApiProperty()
  active!: number;

  @ApiProperty({ description: 'Admissões no mês corrente' })
  newThisMonth!: number;

  @ApiProperty({ description: 'Activos em dia com quotas e jóia' })
  upToDate!: number;

  @ApiProperty({ description: 'Activos com quotas em atraso ou jóia vencida' })
  inArrears!: number;

  @ApiProperty({ description: 'upToDate / active (0 a 1)', example: 0.72 })
  upToDateRate!: number;
}

export class PendingPaymentsKpiDto {
  @ApiProperty()
  count!: number;

  @ApiProperty({ description: 'Valor total pendente em Kz' })
  total!: number;
}

export class DashboardSummaryResponseDto {
  @ApiProperty({ type: MembersKpiDto })
  members!: MembersKpiDto;

  @ApiProperty({ type: PendingPaymentsKpiDto })
  pendingPayments!: PendingPaymentsKpiDto;

  @ApiProperty({
    type: AmountTrendDto,
    description: 'Receita confirmada no mês corrente vs. mês anterior',
  })
  confirmedRevenue!: AmountTrendDto;

  @ApiProperty({ format: 'date-time' })
  generatedAt!: string;
}
