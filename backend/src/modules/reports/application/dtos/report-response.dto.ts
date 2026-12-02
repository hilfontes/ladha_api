import { ApiProperty } from '@nestjs/swagger';
import { ReportCode } from '../report.types';

export class ReportCatalogItemDto {
  @ApiProperty({ enum: ReportCode })
  code!: ReportCode;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Filtros que o relatório aceita',
  })
  filters!: string[];
}

export class ReportOptionDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  label!: string;
}

export class ReportCatalogDto {
  @ApiProperty({ type: ReportCatalogItemDto, isArray: true })
  reports!: ReportCatalogItemDto[];

  @ApiProperty({ type: ReportOptionDto, isArray: true })
  provinces!: ReportOptionDto[];

  @ApiProperty({ type: ReportOptionDto, isArray: true })
  bankAccounts!: ReportOptionDto[];

  @ApiProperty({ type: ReportOptionDto, isArray: true })
  activities!: ReportOptionDto[];

  @ApiProperty({ type: Number, isArray: true })
  years!: number[];
}

export class ReportColumnDto {
  @ApiProperty()
  key!: string;

  @ApiProperty()
  label!: string;

  @ApiProperty({
    enum: ['text', 'number', 'money', 'date', 'datetime', 'dues'],
  })
  kind!: string;
}

export class ReportSectionDto {
  @ApiProperty({ nullable: true, type: String })
  title!: string | null;

  @ApiProperty({ type: ReportColumnDto, isArray: true })
  columns!: ReportColumnDto[];

  @ApiProperty({ type: Object, isArray: true })
  rows!: Record<string, string | number | null>[];

  @ApiProperty({ type: Object, nullable: true })
  totals!: Record<string, string | number | null> | null;

  @ApiProperty({
    description: 'Nº total de linhas (a pré-visualização mostra no máximo 300)',
  })
  rowCount!: number;
}

/** Pré-visualização no ecrã (ECR-29). */
export class ReportResponseDto {
  @ApiProperty({ enum: ReportCode })
  code!: ReportCode;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ format: 'date-time' })
  generatedAt!: string;

  @ApiProperty({ type: Object, isArray: true })
  filters!: Array<{ label: string; value: string }>;

  @ApiProperty({ type: Object, isArray: true })
  summary!: Array<{
    label: string;
    value: string | number | null;
    kind: string;
  }>;

  @ApiProperty({ type: ReportSectionDto, isArray: true })
  sections!: ReportSectionDto[];

  @ApiProperty({ type: String, isArray: true })
  notes!: string[];

  @ApiProperty()
  truncated!: boolean;
}
