import { ApiProperty } from '@nestjs/swagger';
import {
  ActivityCategory,
  ActivityEditMode,
  ActivityStatus,
} from '../../domain/enums/activity.enums';

export class TicketTypeResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Normal' })
  name!: string;

  @ApiProperty({ description: 'Preço em Kz (0 = gratuito)', example: 25000 })
  price!: number;

  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'Vazio = sem limite próprio',
  })
  quantity!: number | null;

  @ApiProperty()
  membersOnly!: boolean;

  @ApiProperty()
  requiresDuesUpToDate!: boolean;

  @ApiProperty()
  active!: boolean;

  @ApiProperty({ description: 'Reservados + emitidos' })
  sold!: number;

  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'Disponíveis (tipo e lotação); null = sem limite',
  })
  remaining!: number | null;
}

/** Resumo da actividade (lista, carrossel, portal). */
export class ActivityResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: ActivityCategory })
  category!: ActivityCategory;

  @ApiProperty({
    description: 'Texto com formatação simples (markdown limitado)',
  })
  description!: string;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  startsAt!: string | null;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  endsAt!: string | null;

  @ApiProperty()
  location!: string;

  @ApiProperty({ description: 'Morada / cidade' })
  city!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    description:
      'Caminho relativo à origem da API (ex.: /uploads/activities/x.jpg)',
  })
  posterUrl!: string | null;

  @ApiProperty({ enum: ActivityStatus })
  status!: ActivityStatus;

  @ApiProperty()
  salesOpen!: boolean;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  salesStartAt!: string | null;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  salesEndAt!: string | null;

  @ApiProperty()
  maxPerPurchase!: number;

  @ApiProperty({ nullable: true, type: Number })
  capacity!: number | null;

  @ApiProperty()
  ticketsSold!: number;

  @ApiProperty({ nullable: true, type: Number })
  ticketsRemaining!: number | null;

  @ApiProperty()
  soldOut!: boolean;

  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'Preço mais baixo em Kz; null quando não há ingressos à venda',
  })
  lowestPrice!: number | null;

  @ApiProperty({ type: TicketTypeResponseDto, isArray: true })
  ticketTypes!: TicketTypeResponseDto[];
}

/** Linha da lista de actividades (ECR-17). */
export class ActivityListItemDto extends ActivityResponseDto {
  @ApiProperty({ description: 'Receita confirmada (Kz)' })
  confirmedRevenue!: number;
}

export class PaginatedActivitiesResponseDto {
  @ApiProperty({ type: ActivityListItemDto, isArray: true })
  items!: ActivityListItemDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  totalPages!: number;
}

export class ActivityCancellationDto {
  @ApiProperty({ format: 'date-time' })
  at!: string;

  @ApiProperty()
  by!: string;

  @ApiProperty()
  reason!: string;
}

export class ActivityPermissionsDto {
  @ApiProperty()
  canEdit!: boolean;

  @ApiProperty()
  canPublish!: boolean;

  @ApiProperty()
  canCloseSales!: boolean;

  @ApiProperty()
  canReopenSales!: boolean;

  @ApiProperty()
  canCancel!: boolean;

  @ApiProperty()
  canDelete!: boolean;

  @ApiProperty({ description: 'UC-14 — vendas abertas' })
  canSell!: boolean;

  @ApiProperty({
    description: 'UC-14 passo 2 — venda à porta com as vendas encerradas',
  })
  canDoorSell!: boolean;
}

export class ActivityHistoryEntryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty()
  action!: string;

  @ApiProperty()
  actorName!: string;

  @ApiProperty({ nullable: true, type: Object })
  details!: Record<string, unknown> | null;
}

/** ECR-19 — detalhe da actividade (separador Dados). */
export class ActivityDetailDto extends ActivityListItemDto {
  @ApiProperty()
  visibleInPortal!: boolean;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  publishedAt!: string | null;

  @ApiProperty({ type: ActivityCancellationDto, nullable: true })
  cancellation!: ActivityCancellationDto | null;

  @ApiProperty({ enum: ActivityEditMode })
  editMode!: ActivityEditMode;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Tipos com vendas: nome, preço e condições fixos',
  })
  lockedTicketTypeIds!: string[];

  @ApiProperty({
    description:
      'Compras que ocupam lugar — notificadas se mudarem as datas ou o local',
  })
  buyers!: number;

  @ApiProperty({ type: ActivityPermissionsDto })
  permissions!: ActivityPermissionsDto;

  @ApiProperty({ type: ActivityHistoryEntryDto, isArray: true })
  history!: ActivityHistoryEntryDto[];
}

export class ActivitySaveResultDto {
  @ApiProperty({ type: ActivityDetailDto })
  activity!: ActivityDetailDto;

  @ApiProperty({
    nullable: true,
    type: String,
    example: '12 compradores serão notificados da alteração.',
  })
  warning!: string | null;
}
