import { ApiProperty } from '@nestjs/swagger';
import {
  GuardianRelationship,
  InactivationCause,
  ClinicalSeverity,
  MemberCondition,
  MemberOccupation,
  MemberStatus,
} from '../../domain/enums/member-status.enum';

export class MemberDuesDto {
  @ApiProperty({
    description: 'Quotas vencidas por pagar (excluindo suspensões)',
  })
  overdueMonths!: number;

  @ApiProperty({
    description: 'Meses incluídos em pagamentos por confirmar (não são dívida)',
  })
  pendingMonths!: number;

  @ApiProperty({ enum: ['PAID', 'PENDING', 'DUE'] })
  joiningFee!: 'PAID' | 'PENDING' | 'DUE';

  @ApiProperty()
  joiningFeePaid!: boolean;

  @ApiProperty({ description: 'Jóia por pagar há mais de 30 dias' })
  joiningFeeOverdue!: boolean;

  @ApiProperty()
  isUpToDate!: boolean;

  @ApiProperty({
    nullable: true,
    type: String,
    example: '2026-11',
    description: 'AAAA-MM',
  })
  paidThrough!: string | null;
}

export class MemberListItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 101 })
  memberNumber!: number;

  @ApiProperty()
  fullName!: string;

  @ApiProperty({ example: '+244923000101' })
  phone!: string;

  @ApiProperty({ nullable: true, type: String })
  email!: string | null;

  @ApiProperty({ enum: MemberStatus })
  status!: MemberStatus;

  @ApiProperty({ enum: MemberOccupation })
  occupation!: MemberOccupation;

  @ApiProperty()
  provinceName!: string;

  @ApiProperty()
  municipalityName!: string;

  @ApiProperty({ example: '2026-11-20' })
  admissionDate!: string;

  @ApiProperty()
  hasPhoto!: boolean;

  @ApiProperty({ type: MemberDuesDto })
  dues!: MemberDuesDto;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  lastConfirmedPaymentAt!: string | null;
}

export class MemberStatusChangeDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: MemberStatus })
  from!: MemberStatus;

  @ApiProperty({ enum: MemberStatus })
  to!: MemberStatus;

  @ApiProperty({ example: '2026-11-20' })
  effectiveDate!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ enum: InactivationCause, nullable: true })
  inactivationCause!: InactivationCause | null;

  @ApiProperty()
  changedBy!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class GuardianResponseDto {
  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: GuardianRelationship })
  relationship!: GuardianRelationship;

  @ApiProperty()
  phone!: string;

  @ApiProperty({ nullable: true, type: String })
  email!: string | null;
}

export class MemberPermissionsDto {
  @ApiProperty({ description: 'UC-03 A4: criado há < 24 h e sem pagamentos' })
  canDelete!: boolean;

  @ApiProperty({ description: 'Sem pagamentos confirmados' })
  canEditAdmissionDate!: boolean;

  @ApiProperty({ enum: MemberStatus, isArray: true })
  allowedStatusTransitions!: MemberStatus[];
}

export class MemberDetailDto extends MemberListItemDto {
  @ApiProperty({ example: '1993-04-30' })
  birthDate!: string;

  @ApiProperty()
  age!: number;

  @ApiProperty()
  isMinor!: boolean;

  @ApiProperty({ example: 'AO' })
  nationality!: string;

  @ApiProperty({ nullable: true, type: String })
  idDocumentNumber!: string | null;

  @ApiProperty()
  address!: string;

  @ApiProperty()
  provinceId!: number;

  @ApiProperty()
  municipalityId!: number;

  @ApiProperty({ nullable: true, type: String })
  phoneAlt!: string | null;

  @ApiProperty({ nullable: true, type: String })
  occupationOther!: string | null;

  @ApiProperty()
  familyHemophilia!: boolean;

  @ApiProperty({ nullable: true, type: String })
  familyHemophiliaDetails!: string | null;

  @ApiProperty()
  familySickleCell!: boolean;

  @ApiProperty({ nullable: true, type: String })
  familySickleCellDetails!: string | null;

  @ApiProperty({ enum: MemberCondition, isArray: true })
  conditions!: MemberCondition[];

  @ApiProperty({ enum: ClinicalSeverity, nullable: true })
  clinicalSeverity!: ClinicalSeverity | null;

  @ApiProperty({
    description: '"Amigo da LADHA": nenhuma ligação à causa marcada',
  })
  isFriend!: boolean;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  healthDataConsentAt!: string | null;

  @ApiProperty({ type: GuardianResponseDto, nullable: true })
  guardian!: GuardianResponseDto | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Interno — nunca visível ao associado',
  })
  notes!: string | null;

  @ApiProperty()
  hasSignedForm!: boolean;

  @ApiProperty()
  legacyJoiningFeePaid!: boolean;

  @ApiProperty({ nullable: true, type: String, example: '2026-06' })
  legacyDuesPaidThrough!: string | null;

  @ApiProperty({ type: MemberStatusChangeDto, isArray: true })
  statusHistory!: MemberStatusChangeDto[];

  @ApiProperty({
    description: 'Pagamentos por confirmar (bloqueiam a inactivação)',
  })
  pendingPayments!: number;

  @ApiProperty({ type: MemberPermissionsDto })
  permissions!: MemberPermissionsDto;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class PaginatedMembersResponseDto {
  @ApiProperty({ type: MemberListItemDto, isArray: true })
  items!: MemberListItemDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  totalPages!: number;
}

export class DuplicateMatchDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  memberNumber!: number;

  @ApiProperty()
  fullName!: string;

  @ApiProperty({ example: '1993-04-30' })
  birthDate!: string;

  @ApiProperty({ enum: MemberStatus })
  status!: MemberStatus;
}

export class AuditEntryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ example: 'MEMBER_UPDATED' })
  action!: string;

  @ApiProperty()
  actorName!: string;

  @ApiProperty({ nullable: true, type: String })
  ipAddress!: string | null;

  @ApiProperty({ nullable: true, type: Object })
  details!: Record<string, unknown> | null;
}

export class PaginatedAuditEntriesDto {
  @ApiProperty({ type: AuditEntryDto, isArray: true })
  items!: AuditEntryDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  totalPages!: number;
}
