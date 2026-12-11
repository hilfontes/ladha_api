import { PaymentStatus } from '@/modules/payments/domain/enums/payment.enums';
import { PageRequest, PageResult } from '@/shared/application/pagination';
import { Member, MemberStatusChange } from '../entities/member.entity';
import {
  ClinicalSeverity,
  MemberCauseLink,
  MemberOccupation,
  MemberStatus,
} from '../enums/member-status.enum';

export interface MemberSearchCriteria {
  /** Nº, nome, email, telefone ou BI (sem acentos, sem maiúsculas). */
  search?: string;
  status?: MemberStatus;
  occupation?: MemberOccupation;
  causeLink?: MemberCauseLink;
  /** Classificação clínica (só existe para hemofílicos). */
  clinicalSeverity?: ClinicalSeverity;
  provinceId?: number;
  municipalityId?: number;
  /** Datas de calendário, inclusivas. */
  admittedFrom?: Date;
  admittedTo?: Date;
}

/** Associado + dados de leitura que não pertencem à entidade. */
export interface MemberRecord {
  member: Member;
  provinceName: string;
  municipalityName: string;
  lastConfirmedPaymentAt: Date | null;
}

export interface IMemberRepository {
  findByStatus(status: MemberStatus): Promise<Member[]>;
  countAdmittedBetween(from: Date, to: Date): Promise<number>;

  findById(id: string): Promise<MemberRecord | null>;
  /** Ordenado por nº de associado descendente. */
  findPage(
    criteria: MemberSearchCriteria,
    page: PageRequest,
  ): Promise<PageResult<MemberRecord>>;
  /** Sem paginação — exportações e filtros calculados (situação de quotas). */
  findAllMatching(criteria: MemberSearchCriteria): Promise<MemberRecord[]>;

  /** UC-01 A2: mesmo nome (normalizado) e data de nascimento. */
  findByNameAndBirthDate(
    nameNormalized: string,
    birthDate: Date,
    excludeId?: string,
  ): Promise<Member[]>;
  isEmailTaken(email: string, excludeId?: string): Promise<boolean>;
  isIdDocumentTaken(
    idDocumentNumber: string,
    excludeId?: string,
  ): Promise<boolean>;
  isMemberNumberTaken(memberNumber: number): Promise<boolean>;
  /** Próximo valor da sequência do nº de associado. */
  nextMemberNumber(): Promise<number>;

  create(member: Member): Promise<void>;
  /** Ficha, data de admissão e caminhos dos ficheiros. */
  update(member: Member): Promise<void>;
  /** Estado do associado + registo no histórico, na mesma transacção. */
  addStatusChange(member: Member, change: MemberStatusChange): Promise<void>;
  delete(id: string): Promise<void>;

  /** Nº de pagamentos do associado (opcionalmente só nestes estados). */
  countPayments(memberId: string, statuses?: PaymentStatus[]): Promise<number>;
}

export const MEMBER_REPOSITORY = Symbol('IMemberRepository');
export const DUES_POLICY = Symbol('DuesPolicy');
