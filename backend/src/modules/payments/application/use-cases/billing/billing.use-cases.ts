import { Injectable } from '@nestjs/common';
import { PaymentOrigin } from '../../../domain/enums/payment.enums';
import { PaymentSelectionDto } from '../../dtos/payment-input.dto';
import {
  BillingOverviewDto,
  PaymentQuoteDto,
} from '../../dtos/payment-response.dto';
import { PaymentMapper } from '../../mappers/payment.mapper';
import { BillingService } from '../../services/billing.service';

/** ECR-10 / ECR-11 — resumo da conta-corrente e opções de pagamento. */
@Injectable()
export class GetBillingOverviewUseCase {
  constructor(private readonly billing: BillingService) {}

  async execute(
    memberId: string,
    origin: PaymentOrigin,
  ): Promise<BillingOverviewDto> {
    const member = await this.billing.loadMember(memberId);
    return this.billing.overview(member, origin);
  }
}

/** UC-08 passo 5 / UC-09 passo 4 — cálculo dos meses e do valor (sempre no backend). */
@Injectable()
export class QuotePaymentUseCase {
  constructor(private readonly billing: BillingService) {}

  async execute(
    memberId: string,
    selection: PaymentSelectionDto,
    origin: PaymentOrigin,
  ): Promise<PaymentQuoteDto> {
    const member = await this.billing.loadMember(memberId);
    const quote = await this.billing.quote(member, {
      includeJoiningFee: selection.includeJoiningFee,
      periodicity: selection.periodicity ?? null,
      customMonths: selection.customMonths ?? null,
      origin,
    });
    return PaymentMapper.toQuoteDto(quote);
  }
}
