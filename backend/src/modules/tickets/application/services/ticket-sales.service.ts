import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { Activity } from '@/modules/activities/domain/entities/activity.entity';
import { ActivityDetailLoader } from '@/modules/activities/application/services/activity-detail.loader';
import { Member } from '@/modules/members/domain/entities/member.entity';
import { DUES_POLICY } from '@/modules/members/domain/interfaces/member-repository.interface';
import { DuesPolicy } from '@/modules/members/domain/value-objects/dues-policy.vo';
import { BillingService } from '@/modules/payments/application/services/billing.service';
import {
  QuoteOptions,
  TicketBuyer,
  TicketQuote,
  TicketRequestItem,
  quoteTickets,
  ticketIneligibility,
} from '../../domain/services/ticket-quote';
import {
  TicketBuyerSummaryDto,
  TicketQuoteDto,
  TicketTypeOptionDto,
} from '../dtos/ticket-response.dto';
import { toLineDto } from '@/modules/payments/application/mappers/payment.mapper';

/** Configuração das vendas de ingressos (UC-15, UC-19). */
export interface TicketSettings {
  reservationHours: number;
  autoConfirmFree: boolean;
  expiryIntervalMinutes: number;
}

export const TICKET_SETTINGS = Symbol('TicketSettings');

export interface LoadedBuyer {
  buyer: TicketBuyer;
  member: Member | null;
}

/** Actividade + comprador + cálculo (UC-14 e UC-15). */
@Injectable()
export class TicketSalesService {
  constructor(
    private readonly activities: ActivityDetailLoader,
    private readonly billing: BillingService,
    @Inject(DUES_POLICY) private readonly policy: DuesPolicy,
    @Inject(CLOCK) private readonly clock: IClock,
    @Inject(TICKET_SETTINGS) readonly settings: TicketSettings,
  ) {}

  now(): Date {
    return this.clock.now();
  }

  loadActivity(id: string): Promise<Activity> {
    return this.activities.load(id);
  }

  async loadBuyer(memberId: string | null | undefined): Promise<LoadedBuyer> {
    if (!memberId) return { buyer: { kind: 'EXTERNAL' }, member: null };
    const member = await this.billing.loadMember(memberId);
    return { buyer: this.buyerOf(member), member };
  }

  buyerOf(member: Member): TicketBuyer {
    return {
      kind: 'MEMBER',
      memberId: member.id,
      status: member.status,
      duesUpToDate: member.duesSituation(this.clock.now(), this.policy)
        .isUpToDate,
    };
  }

  quote(
    activity: Activity,
    items: readonly TicketRequestItem[],
    buyer: TicketBuyer,
    options: QuoteOptions,
  ): TicketQuote {
    return quoteTickets(activity, items, buyer, this.clock.now(), options);
  }

  typeOptions(activity: Activity, buyer: TicketBuyer): TicketTypeOptionDto[] {
    return activity.ticketTypes
      .filter((type) => type.active)
      .map((type) => {
        const remaining = activity.remainingFor(type);
        const reason =
          ticketIneligibility(type, buyer) ??
          (remaining === 0 ? 'Esgotado.' : null);
        return {
          id: type.id,
          name: type.name,
          price: type.price.toKwanza(),
          remaining,
          membersOnly: type.membersOnly,
          requiresDuesUpToDate: type.requiresDuesUpToDate,
          available: reason === null,
          unavailableReason: reason,
        };
      });
  }

  buyerSummary(
    member: Member | null,
    buyer: TicketBuyer,
  ): TicketBuyerSummaryDto | null {
    if (!member || buyer.kind !== 'MEMBER') return null;
    return {
      memberId: member.id,
      memberNumber: member.memberNumber,
      fullName: member.fullName,
      phone: member.profile.phone.value,
      status: member.status,
      duesUpToDate: buyer.duesUpToDate,
    };
  }

  static toQuoteDto(quote: TicketQuote): TicketQuoteDto {
    return {
      lines: quote.lines.map(toLineDto),
      count: quote.count,
      total: quote.total.toKwanza(),
    };
  }
}
