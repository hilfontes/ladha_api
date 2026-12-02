import { ApiProperty } from '@nestjs/swagger';
import {
  ActivityDetailDto,
  ActivityResponseDto,
} from '@/modules/activities/application/dtos/activity-response.dto';
import {
  BankAccountDto,
  PaymentLineDto,
  PaymentResponseDto,
} from '@/modules/payments/application/dtos/payment-response.dto';
import {
  PaymentMethod,
  PaymentOrigin,
  PaymentStatus,
} from '@/modules/payments/domain/enums/payment.enums';
import { TicketPurchaseState } from '../ticket-purchase-state';

export class TicketQuoteDto {
  @ApiProperty({ type: PaymentLineDto, isArray: true })
  lines!: PaymentLineDto[];

  @ApiProperty({ description: 'Nº de ingressos' })
  count!: number;

  @ApiProperty({ description: 'Total em Kz' })
  total!: number;
}

/** Tipo de ingresso com a disponibilidade e as condições para este comprador. */
export class TicketTypeOptionDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  price!: number;

  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'null = sem limite',
  })
  remaining!: number | null;

  @ApiProperty()
  membersOnly!: boolean;

  @ApiProperty()
  requiresDuesUpToDate!: boolean;

  @ApiProperty({ description: 'Pode ser escolhido por este comprador' })
  available!: boolean;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'Requer quotas em dia.',
  })
  unavailableReason!: string | null;
}

export class TicketBuyerSummaryDto {
  @ApiProperty()
  memberId!: string;

  @ApiProperty()
  memberNumber!: number;

  @ApiProperty()
  fullName!: string;

  @ApiProperty()
  phone!: string;

  @ApiProperty()
  status!: string;

  @ApiProperty()
  duesUpToDate!: boolean;
}

/** ECR-20 — tudo o que o formulário "Vender ingressos" precisa. */
export class SaleOptionsDto {
  @ApiProperty({ type: ActivityResponseDto })
  activity!: ActivityResponseDto;

  @ApiProperty({ description: 'Venda à porta (vendas encerradas)' })
  doorSale!: boolean;

  @ApiProperty({ nullable: true, type: String })
  cannotSellReason!: string | null;

  @ApiProperty({ type: TicketTypeOptionDto, isArray: true })
  ticketTypes!: TicketTypeOptionDto[];

  @ApiProperty({ type: TicketBuyerSummaryDto, nullable: true })
  buyer!: TicketBuyerSummaryDto | null;

  @ApiProperty({ enum: PaymentMethod, isArray: true })
  methods!: PaymentMethod[];

  @ApiProperty({ type: BankAccountDto, isArray: true })
  bankAccounts!: BankAccountDto[];

  @ApiProperty()
  canConfirmImmediately!: boolean;

  @ApiProperty()
  maxProofBytes!: number;
}

export class ExternalBuyerSuggestionDto {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  phone!: string;

  @ApiProperty({ nullable: true, type: String })
  email!: string | null;
}

// ─── Portal ─────────────────────────────────────────────────────────────────

export class MyPendingPurchaseDto {
  @ApiProperty()
  paymentId!: string;

  @ApiProperty()
  awaitingProof!: boolean;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  expiresAt!: string | null;

  @ApiProperty()
  count!: number;
}

/** ECR-22 — detalhe da actividade e selecção de ingressos. */
export class PortalActivityDetailDto {
  @ApiProperty({ type: ActivityResponseDto })
  activity!: ActivityResponseDto;

  @ApiProperty({ type: TicketTypeOptionDto, isArray: true })
  ticketTypes!: TicketTypeOptionDto[];

  @ApiProperty()
  canBuy!: boolean;

  @ApiProperty({ nullable: true, type: String })
  cannotBuyReason!: string | null;

  @ApiProperty({ description: 'Prazo da reserva (horas)' })
  reservationHours!: number;

  @ApiProperty({ type: MyPendingPurchaseDto, isArray: true })
  myPending!: MyPendingPurchaseDto[];
}

/** ECR-23 — pagamento da reserva: instruções e coordenadas. */
export class ReservationInfoDto {
  @ApiProperty({ type: PaymentResponseDto })
  payment!: PaymentResponseDto;

  @ApiProperty({ type: ActivityResponseDto, nullable: true })
  activity!: ActivityResponseDto | null;

  @ApiProperty({ type: BankAccountDto, isArray: true })
  bankAccounts!: BankAccountDto[];

  @ApiProperty({ enum: PaymentMethod, isArray: true })
  methods!: PaymentMethod[];

  @ApiProperty({ nullable: true, type: String })
  multicaixaExpressNumber!: string | null;

  @ApiProperty()
  paymentInstructions!: string;

  @ApiProperty({ example: 'LADHA-ACT3F2A1B-000045' })
  suggestedReference!: string;

  @ApiProperty()
  maxProofBytes!: number;

  @ApiProperty({ description: 'Data do pagamento: no máximo N dias' })
  maxAgeDays!: number;
}

export class MyTicketPurchaseDto {
  @ApiProperty({ type: PaymentResponseDto })
  payment!: PaymentResponseDto;

  @ApiProperty({ enum: TicketPurchaseState })
  state!: TicketPurchaseState;

  @ApiProperty({ example: 'Reservado — aguarda comprovativo' })
  stateLabel!: string;
}

/** ECR-24 — "Os meus ingressos", agrupados por actividade. */
export class MyTicketsGroupDto {
  @ApiProperty({ type: ActivityResponseDto })
  activity!: ActivityResponseDto;

  @ApiProperty({ type: MyTicketPurchaseDto, isArray: true })
  purchases!: MyTicketPurchaseDto[];
}

// ─── Detalhe da actividade (admin) ─────────────────────────────────────────

export class ActivitySaleRowDto {
  @ApiProperty()
  paymentId!: string;

  @ApiProperty({ format: 'date-time' })
  submittedAt!: string;

  @ApiProperty()
  buyerName!: string;

  @ApiProperty({ nullable: true, type: Number })
  memberNumber!: number | null;

  @ApiProperty({ nullable: true, type: String })
  memberId!: string | null;

  @ApiProperty({ nullable: true, type: String })
  phone!: string | null;

  @ApiProperty({ enum: PaymentOrigin })
  origin!: PaymentOrigin;

  @ApiProperty({ example: '2× Normal, 1× Criança' })
  items!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty({ enum: PaymentStatus })
  status!: PaymentStatus;

  @ApiProperty({ enum: TicketPurchaseState })
  state!: TicketPurchaseState;

  @ApiProperty()
  stateLabel!: string;

  @ApiProperty({ type: String, isArray: true })
  ticketNumbers!: string[];

  @ApiProperty({ nullable: true, type: String })
  receiptNumber!: string | null;
}

/** ECR-19 — separador "Ingressos vendidos" (lista de presenças informal). */
export class ActivitySalesDto {
  @ApiProperty({ type: ActivitySaleRowDto, isArray: true })
  rows!: ActivitySaleRowDto[];

  @ApiProperty({ description: 'Ingressos emitidos' })
  issued!: number;

  @ApiProperty({ description: 'Ingressos reservados / por confirmar' })
  pending!: number;
}

export class FinancialSummaryRowDto {
  @ApiProperty()
  ticketTypeName!: string;

  @ApiProperty()
  pendingQuantity!: number;

  @ApiProperty()
  confirmedQuantity!: number;

  @ApiProperty()
  pendingAmount!: number;

  @ApiProperty()
  confirmedAmount!: number;

  @ApiProperty({ description: 'A reembolsar (actividade cancelada)' })
  toRefundAmount!: number;

  @ApiProperty()
  refundedAmount!: number;

  @ApiProperty()
  donationAmount!: number;
}

/** ECR-19 — separador "Resumo financeiro" (UC-16 critério 3). */
export class FinancialSummaryDto {
  @ApiProperty({ type: FinancialSummaryRowDto, isArray: true })
  rows!: FinancialSummaryRowDto[];

  @ApiProperty({ type: FinancialSummaryRowDto })
  totals!: FinancialSummaryRowDto;
}

/** UC-16 passo 2 — "N ingressos emitidos (X Kz confirmados) e M reservas pendentes." */
export class CancellationImpactDto {
  @ApiProperty()
  issuedTickets!: number;

  @ApiProperty()
  confirmedPurchases!: number;

  @ApiProperty()
  confirmedAmount!: number;

  @ApiProperty({ description: 'Compras pendentes (reservas e por confirmar)' })
  pendingPurchases!: number;

  @ApiProperty()
  pendingTickets!: number;
}

export class CancelActivityResultDto {
  @ApiProperty({ type: ActivityDetailDto })
  activity!: ActivityDetailDto;

  @ApiProperty({
    description: 'Pagamentos pendentes rejeitados automaticamente',
  })
  rejected!: number;

  @ApiProperty({ description: 'Compras passadas à lista de reembolsos' })
  toRefund!: number;
}
