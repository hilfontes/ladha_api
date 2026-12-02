import { Inject, Injectable } from '@nestjs/common';
import {
  PaginatedResponse,
  toPaginatedResponse,
} from '@/shared/application/pagination';
import { luandaDayStart, parseCalendarDate } from '@/shared/domain/calendar';
import { PaymentStatus } from '../../../domain/enums/payment.enums';
import {
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '../../../domain/interfaces/payment-repository.interface';
import {
  ListPaymentsQueryDto,
  MyPaymentsQueryDto,
} from '../../dtos/list-payments-query.dto';
import {
  PaymentResponseDto,
  PendingCountDto,
} from '../../dtos/payment-response.dto';
import { PaymentMapper } from '../../mappers/payment.mapper';

const DAY_MS = 24 * 60 * 60 * 1000;

/** "AAAA-MM-DD" (Luanda) → início do dia; `endOfDay` → início do dia seguinte. */
export function dayBoundary(
  value: string | undefined,
  endOfDay = false,
): Date | undefined {
  const date = value ? parseCalendarDate(value) : null;
  if (!date) return undefined;
  const start = luandaDayStart(date);
  return endOfDay ? new Date(start.getTime() + DAY_MS) : start;
}

/** Lista de pagamentos (admin) e fila "Por confirmar" (UC-10, `order=oldest`). */
@Injectable()
export class ListPaymentsUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY)
    private readonly payments: IPaymentRepository,
  ) {}

  async execute(
    query: ListPaymentsQueryDto,
  ): Promise<PaginatedResponse<PaymentResponseDto>> {
    const page = { page: query.page, limit: query.limit };
    const result = await this.payments.findMany({
      ...page,
      status: query.status,
      lineType: query.type,
      method: query.method,
      origin: query.origin,
      search: query.search || undefined,
      memberId: query.memberId,
      activityId: query.activityId,
      awaitingProof: query.awaitingProof,
      submittedFrom: dayBoundary(query.from),
      submittedTo: dayBoundary(query.to, true),
      order: query.order,
    });

    return toPaginatedResponse(
      {
        items: result.items.map((payment) =>
          PaymentMapper.toResponseDto(payment),
        ),
        total: result.total,
      },
      page,
    );
  }
}

/** UC-12 (portal) — "Os meus pagamentos": só os do próprio associado. */
@Injectable()
export class ListMyPaymentsUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY)
    private readonly payments: IPaymentRepository,
  ) {}

  async execute(
    memberId: string,
    query: MyPaymentsQueryDto,
  ): Promise<PaginatedResponse<PaymentResponseDto>> {
    const page = { page: query.page, limit: query.limit };
    const year = query.year;
    const result = await this.payments.findMany({
      ...page,
      memberId,
      status: query.status,
      lineType: query.type,
      submittedFrom: year ? dayBoundary(`${year}-01-01`) : undefined,
      submittedTo: year ? dayBoundary(`${year}-12-31`, true) : undefined,
    });
    return toPaginatedResponse(
      {
        items: result.items.map((payment) =>
          PaymentMapper.toResponseDto(payment),
        ),
        total: result.total,
      },
      page,
    );
  }
}

/** UC-10 passo 1 — badge "Por confirmar" no menu. */
@Injectable()
export class GetPendingCountUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY)
    private readonly payments: IPaymentRepository,
  ) {}

  async execute(): Promise<PendingCountDto> {
    const { count } = await this.payments.summarizeByStatus(
      PaymentStatus.PENDING,
    );
    return { count };
  }
}
