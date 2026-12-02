import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PaymentLineType,
  PaymentMethod,
  PaymentOrigin,
  PaymentPeriodicity,
  PaymentRejectionReason,
  PaymentStatus,
  ReceiptStatus,
  TicketStatus,
} from '../../domain/enums/payment.enums';

export class PaymentPayerDto {
  @ApiProperty({ nullable: true, type: String })
  memberId!: string | null;

  @ApiProperty({ nullable: true, type: Number, example: 103 })
  memberNumber!: number | null;

  @ApiProperty({ example: 'Ana Paula Mendes' })
  name!: string;

  @ApiProperty({ nullable: true, type: String })
  phone!: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Comprador externo (UC-14)',
  })
  email!: string | null;
}

export class PaymentLineDto {
  @ApiProperty({ enum: PaymentLineType })
  type!: PaymentLineType;

  @ApiProperty({ example: 'Quota mensal — Jan/2026' })
  description!: string;

  @ApiProperty({ description: 'Valor em Kz', example: 2000 })
  amount!: number;

  @ApiPropertyOptional({ example: '2026-01', description: 'Só quotas' })
  period?: string;

  @ApiPropertyOptional({ description: 'Só ingressos' })
  activityId?: string;

  @ApiPropertyOptional({ description: 'Só ingressos' })
  ticketTypeId?: string;

  @ApiPropertyOptional({ example: 'Normal', description: 'Só ingressos' })
  ticketTypeName?: string;

  @ApiPropertyOptional({ example: 2, description: 'Só ingressos' })
  quantity?: number;

  @ApiPropertyOptional({ example: 25000, description: 'Só ingressos' })
  unitPrice?: number;
}

export class IssuedTicketDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'ING 2026/000012' })
  number!: string;

  @ApiProperty()
  ticketTypeId!: string;

  @ApiProperty({ example: 'Normal' })
  ticketTypeName!: string;

  @ApiProperty({ example: 25000 })
  price!: number;

  @ApiProperty({ enum: TicketStatus })
  status!: TicketStatus;
}

export class PaymentActivityRefDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;
}

export class PaymentRefundRequestDto {
  @ApiProperty({ format: 'date-time' })
  at!: string;

  @ApiProperty()
  reason!: string;
}

export class PaymentRefundDto {
  @ApiProperty({ format: 'date-time' })
  at!: string;

  @ApiProperty()
  by!: string;

  @ApiProperty({ enum: PaymentMethod })
  method!: PaymentMethod;

  @ApiProperty({ example: '2026-11-20', description: 'Data do reembolso' })
  date!: string;

  @ApiProperty({ nullable: true, type: String })
  reference!: string | null;

  @ApiProperty({ nullable: true, type: String })
  reason!: string | null;

  @ApiProperty()
  hasProof!: boolean;
}

export class PaymentDonationDto {
  @ApiProperty({ format: 'date-time' })
  at!: string;

  @ApiProperty()
  by!: string;

  @ApiProperty()
  note!: string;
}

export class PaymentReceiptRefDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'RC 2026/000045' })
  number!: string;

  @ApiProperty({ enum: ReceiptStatus })
  status!: ReceiptStatus;
}

export class PaymentRejectionDto {
  @ApiProperty({ format: 'date-time' })
  at!: string;

  @ApiProperty()
  by!: string;

  @ApiProperty({ enum: PaymentRejectionReason })
  reason!: PaymentRejectionReason;

  @ApiProperty()
  details!: string;
}

export class PaymentVoidingDto {
  @ApiProperty({ format: 'date-time' })
  at!: string;

  @ApiProperty()
  by!: string;

  @ApiProperty()
  reason!: string;
}

export class PaymentResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: PaymentPayerDto })
  payer!: PaymentPayerDto;

  @ApiProperty({ example: 'Jóia + Quotas Jan–Mar/2026' })
  description!: string;

  @ApiProperty({ enum: PaymentLineType, isArray: true })
  lineTypes!: PaymentLineType[];

  @ApiProperty({ type: PaymentLineDto, isArray: true })
  lines!: PaymentLineDto[];

  @ApiProperty({ description: 'Soma das linhas (Kz)' })
  subtotal!: number;

  @ApiProperty({ description: 'Desconto da periodicidade (Kz)' })
  discount!: number;

  @ApiProperty({ description: 'Total em Kz', example: 11000 })
  total!: number;

  @ApiProperty({ enum: PaymentPeriodicity, nullable: true })
  periodicity!: PaymentPeriodicity | null;

  @ApiProperty({
    enum: PaymentMethod,
    nullable: true,
    description: 'Nulo numa reserva sem comprovativo ou num pedido gratuito',
  })
  method!: PaymentMethod | null;

  @ApiProperty({ nullable: true, type: String })
  reference!: string | null;

  @ApiProperty({ nullable: true, type: String })
  destinationAccountId!: string | null;

  @ApiProperty({ enum: PaymentOrigin })
  origin!: PaymentOrigin;

  @ApiProperty({ enum: PaymentStatus })
  status!: PaymentStatus;

  @ApiProperty({
    example: '2026-11-18',
    nullable: true,
    type: String,
    description: 'Data do pagamento (nula enquanto não há pagamento)',
  })
  paidAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  submittedAt!: string;

  @ApiProperty({ example: 'Administrador (sem sessão)' })
  registeredBy!: string;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  confirmedAt!: string | null;

  @ApiProperty({ nullable: true, type: String })
  confirmedBy!: string | null;

  @ApiProperty({ type: PaymentRejectionDto, nullable: true })
  rejection!: PaymentRejectionDto | null;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  cancelledAt!: string | null;

  @ApiProperty({ type: PaymentVoidingDto, nullable: true })
  voiding!: PaymentVoidingDto | null;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'RC 2026/000045',
    description: 'Só preenchido depois da confirmação (RN-02)',
  })
  receiptNumber!: string | null;

  @ApiProperty({ type: PaymentReceiptRefDto, nullable: true })
  receipt!: PaymentReceiptRefDto | null;

  @ApiProperty()
  hasProof!: boolean;

  @ApiProperty({ nullable: true, type: String })
  notes!: string | null;

  @ApiProperty()
  possibleDuplicate!: boolean;

  @ApiProperty({ nullable: true, type: String })
  resubmissionOfId!: string | null;

  @ApiProperty({
    type: PaymentActivityRefDto,
    nullable: true,
    description: 'Actividade (compras de ingressos)',
  })
  activity!: PaymentActivityRefDto | null;

  @ApiProperty({
    type: IssuedTicketDto,
    isArray: true,
    description: 'Ingressos emitidos (só depois da confirmação)',
  })
  tickets!: IssuedTicketDto[];

  @ApiProperty({
    description: 'UC-15 — reserva à espera do comprovativo do associado',
  })
  awaitingProof!: boolean;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  reservationExpiresAt!: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  expiredAt!: string | null;

  @ApiProperty({ type: PaymentRefundRequestDto, nullable: true })
  refundRequest!: PaymentRefundRequestDto | null;

  @ApiProperty({ type: PaymentRefundDto, nullable: true })
  refund!: PaymentRefundDto | null;

  @ApiProperty({ type: PaymentDonationDto, nullable: true })
  donation!: PaymentDonationDto | null;
}

export class PaginatedPaymentsResponseDto {
  @ApiProperty({ type: PaymentResponseDto, isArray: true })
  items!: PaymentResponseDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  totalPages!: number;
}

export class BankAccountDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'BAI' })
  bank!: string;

  @ApiProperty()
  holder!: string;

  @ApiProperty({ example: 'AO06 0040 0000 1234 5678 1012 3' })
  iban!: string;

  @ApiProperty({ nullable: true, type: String })
  accountNumber!: string | null;
}

export class PayerDuesDto {
  @ApiProperty()
  overdueMonths!: number;

  @ApiProperty()
  pendingMonths!: number;

  @ApiProperty({ enum: ['PAID', 'PENDING', 'DUE'] })
  joiningFee!: 'PAID' | 'PENDING' | 'DUE';

  @ApiProperty()
  isUpToDate!: boolean;

  @ApiProperty({ nullable: true, type: String, example: '2026-10' })
  paidThrough!: string | null;
}

export class PaymentPermissionsDto {
  @ApiProperty()
  canConfirm!: boolean;

  @ApiProperty()
  canReject!: boolean;

  @ApiProperty()
  canVoid!: boolean;

  @ApiProperty({
    description: 'UC-16 — registar reembolso / converter em donativo',
  })
  canRefund!: boolean;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Porque é que as acções estão bloqueadas (RN-11/RN-12)',
  })
  blockedReason!: string | null;
}

export class PaymentHistoryEntryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ example: 'PAYMENT_CONFIRMED' })
  action!: string;

  @ApiProperty()
  actorName!: string;

  @ApiProperty({ nullable: true, type: Object })
  details!: Record<string, unknown> | null;
}

/** ECR-12a — detalhe do pagamento. */
export class PaymentDetailDto extends PaymentResponseDto {
  @ApiProperty({ type: PayerDuesDto, nullable: true })
  payerDues!: PayerDuesDto | null;

  @ApiProperty({ type: BankAccountDto, nullable: true })
  destinationAccount!: BankAccountDto | null;

  @ApiProperty({
    type: BankAccountDto,
    isArray: true,
    description:
      'Contas activas da LADHA (correcção da conta de destino ao confirmar)',
  })
  bankAccounts!: BankAccountDto[];

  @ApiProperty({ nullable: true, type: String, example: 'application/pdf' })
  proofContentType!: string | null;

  @ApiProperty({ type: PaymentPermissionsDto })
  permissions!: PaymentPermissionsDto;

  @ApiProperty({ type: PaymentHistoryEntryDto, isArray: true })
  history!: PaymentHistoryEntryDto[];
}

export class QuoteLineDto extends PaymentLineDto {}

/** Resultado do cálculo (UC-08 passo 5 / UC-09 passo 4). */
export class PaymentQuoteDto {
  @ApiProperty({ type: [String], example: ['2026-01', '2026-02', '2026-03'] })
  months!: string[];

  @ApiProperty({ nullable: true, type: String, example: 'Quotas Jan–Mar/2026' })
  periodLabel!: string | null;

  @ApiProperty({ type: QuoteLineDto, isArray: true })
  lines!: QuoteLineDto[];

  @ApiProperty()
  subtotal!: number;

  @ApiProperty()
  discountPercent!: number;

  @ApiProperty()
  discount!: number;

  @ApiProperty()
  total!: number;
}

export class PeriodicityOptionDto {
  @ApiProperty({ enum: PaymentPeriodicity })
  periodicity!: PaymentPeriodicity;

  @ApiProperty({ nullable: true, type: Number })
  months!: number | null;

  @ApiProperty()
  discountPercent!: number;
}

export class PendingPaymentRefDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ format: 'date-time' })
  submittedAt!: string;

  @ApiProperty({ enum: PaymentOrigin })
  origin!: PaymentOrigin;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  total!: number;
}

export class BillingPayerDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  memberNumber!: number;

  @ApiProperty()
  fullName!: string;

  @ApiProperty()
  phone!: string;

  @ApiProperty({ enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE'] })
  status!: string;

  @ApiProperty({ enum: ['WORKER', 'STUDENT', 'OTHER'] })
  occupation!: string;
}

/**
 * Resumo da conta-corrente e opções de pagamento (ECR-10 / ECR-11): o que
 * está por pagar, o que está pendente e os parâmetros de UC-06.
 */
export class BillingOverviewDto {
  @ApiProperty({ type: BillingPayerDto })
  payer!: BillingPayerDto;

  @ApiProperty({ type: PayerDuesDto })
  dues!: PayerDuesDto;

  @ApiProperty({
    description: 'Pode pagar quotas agora (estado do associado)',
  })
  canPay!: boolean;

  @ApiProperty({ nullable: true, type: String })
  cannotPayReason!: string | null;

  @ApiProperty({ nullable: true, type: String, example: '2026-04' })
  nextOpenMonth!: string | null;

  @ApiProperty({ example: '2027-11' })
  lastPayableMonth!: string;

  @ApiProperty({ description: 'Valor da jóia em vigor (Kz)' })
  joiningFeeAmount!: number;

  @ApiProperty({ description: 'Quota mensal em vigor para o associado (Kz)' })
  monthlyDueAmount!: number;

  @ApiProperty({ type: PendingPaymentRefDto, isArray: true })
  pendingPayments!: PendingPaymentRefDto[];

  @ApiProperty({ type: PeriodicityOptionDto, isArray: true })
  periodicities!: PeriodicityOptionDto[];

  @ApiProperty({ nullable: true, type: Number })
  customMaxMonths!: number | null;

  @ApiProperty({ enum: PaymentMethod, isArray: true })
  methods!: PaymentMethod[];

  @ApiProperty({ type: BankAccountDto, isArray: true })
  bankAccounts!: BankAccountDto[];

  @ApiProperty({ nullable: true, type: String })
  multicaixaExpressNumber!: string | null;

  @ApiProperty()
  paymentInstructions!: string;

  @ApiProperty({ example: 'LADHA-000101' })
  suggestedReference!: string;

  @ApiProperty({
    description: '"Registar e confirmar" disponível (RN-11/RN-12)',
  })
  canConfirmImmediately!: boolean;

  @ApiProperty()
  maxProofBytes!: number;
}

export class RegisterPaymentResultDto {
  @ApiProperty({ type: PaymentResponseDto })
  payment!: PaymentResponseDto;

  @ApiProperty({
    nullable: true,
    type: String,
    description:
      'Aviso de possível duplicado (UC-09 A5) ou falha da confirmação',
  })
  warning!: string | null;
}

export class BatchConfirmItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  ok!: boolean;

  @ApiProperty({ nullable: true, type: String })
  receiptNumber!: string | null;

  @ApiProperty({ nullable: true, type: String })
  error!: string | null;
}

export class BatchConfirmResultDto {
  @ApiProperty({ type: BatchConfirmItemDto, isArray: true })
  results!: BatchConfirmItemDto[];

  @ApiProperty()
  confirmed!: number;

  @ApiProperty()
  failed!: number;
}

export class PendingCountDto {
  @ApiProperty()
  count!: number;
}
