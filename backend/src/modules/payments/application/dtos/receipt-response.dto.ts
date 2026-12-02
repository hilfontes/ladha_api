import { ApiProperty } from '@nestjs/swagger';
import {
  PaymentLineType,
  PaymentMethod,
  ReceiptStatus,
} from '../../domain/enums/payment.enums';
import { PaymentPayerDto } from './payment-response.dto';

export class ReceiptListItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'RC 2026/000045' })
  number!: string;

  @ApiProperty({ format: 'date-time' })
  issuedAt!: string;

  @ApiProperty({ enum: ReceiptStatus })
  status!: ReceiptStatus;

  @ApiProperty()
  paymentId!: string;

  @ApiProperty({ type: PaymentPayerDto })
  payer!: PaymentPayerDto;

  @ApiProperty({ example: 'Jóia + Quotas Jan–Mar/2026' })
  description!: string;

  @ApiProperty({ enum: PaymentLineType, isArray: true })
  lineTypes!: PaymentLineType[];

  @ApiProperty({ enum: PaymentMethod })
  method!: PaymentMethod;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  confirmedBy!: string;
}

export class PaginatedReceiptsResponseDto {
  @ApiProperty({ type: ReceiptListItemDto, isArray: true })
  items!: ReceiptListItemDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  totalPages!: number;
}

/** UC-12 A3 — só o mínimo: sem dados pessoais além das iniciais. */
export class ReceiptVerificationDto {
  @ApiProperty({ example: 'RC 2026/000045' })
  number!: string;

  @ApiProperty({ example: '2026-11-18' })
  issuedOn!: string;

  @ApiProperty()
  total!: number;

  @ApiProperty({ enum: ReceiptStatus })
  status!: ReceiptStatus;

  @ApiProperty({ example: 'A. P. M.' })
  payerInitials!: string;
}
