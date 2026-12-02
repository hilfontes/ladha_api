import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';
import {
  DUES_POLICY,
  type IMemberRepository,
  MEMBER_REPOSITORY,
  MemberRecord,
} from '../../domain/interfaces/member-repository.interface';
import { MemberNotFoundError } from '../../domain/errors/member.errors';
import { DuesPolicy } from '../../domain/value-objects/dues-policy.vo';
import { MemberDetailDto } from '../dtos/member-response.dto';
import { MemberMapper } from '../mappers/member.mapper';

/** Monta o detalhe do associado (UC-02) com as permissões que dependem dos pagamentos. */
@Injectable()
export class MemberDetailAssembler {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(DUES_POLICY) private readonly policy: DuesPolicy,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async load(id: string): Promise<MemberRecord> {
    const record = await this.members.findById(id);
    if (!record) throw new MemberNotFoundError(id);
    return record;
  }

  async toDetail(record: MemberRecord): Promise<MemberDetailDto> {
    const id = record.member.id;
    const [total, confirmed, pending] = await Promise.all([
      this.members.countPayments(id),
      this.members.countPayments(id, [PaymentStatus.CONFIRMED]),
      this.members.countPayments(id, [PaymentStatus.PENDING]),
    ]);
    return MemberMapper.toDetail(record, {
      now: this.clock.now(),
      policy: this.policy,
      hasPayments: total > 0,
      hasConfirmedPayments: confirmed > 0,
      pendingPayments: pending,
    });
  }

  async loadDetail(id: string): Promise<MemberDetailDto> {
    return this.toDetail(await this.load(id));
  }
}
