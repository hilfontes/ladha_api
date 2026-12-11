import { Email } from '@/shared/domain/value-objects/email.vo';
import { PhoneNumber } from '@/shared/domain/value-objects/phone-number.vo';
import {
  Member,
  MemberProfile,
  MemberProfileInput,
  MemberProps,
  NO_PAYMENT_COVERAGE,
} from '../domain/entities/member.entity';
import {
  MemberOccupation,
  MemberStatus,
} from '../domain/enums/member-status.enum';

/** Ficha válida (adulto, sem dados de saúde) para testes. */
export function profileInput(
  overrides: Partial<MemberProfileInput> = {},
): MemberProfileInput {
  return {
    fullName: 'Ana Paula Mendes',
    birthDate: '1993-04-30',
    nationality: 'AO',
    idDocumentNumber: null,
    address: 'Bairro Popular, Rua 12, Casa 4',
    provinceId: 1,
    municipalityId: 10,
    phone: '923 000 101',
    phoneAlt: null,
    email: 'ana@exemplo.ao',
    occupation: MemberOccupation.WORKER,
    occupationOther: null,
    familyHemophilia: false,
    familyHemophiliaDetails: null,
    familySickleCell: false,
    familySickleCellDetails: null,
    conditions: [],
    healthDataConsent: false,
    guardian: null,
    notes: null,
    ...overrides,
  };
}

function profile(overrides: Partial<MemberProfile> = {}): MemberProfile {
  return {
    fullName: 'Associado Teste',
    birthDate: new Date('1990-01-01T00:00:00Z'),
    nationality: 'AO',
    idDocumentNumber: null,
    address: 'Rua 1',
    provinceId: 1,
    municipalityId: 10,
    phone: PhoneNumber.create('923000000'),
    phoneAlt: null,
    email: Email.create('teste@exemplo.ao'),
    occupation: MemberOccupation.WORKER,
    occupationOther: null,
    familyHemophilia: false,
    familyHemophiliaDetails: null,
    familySickleCell: false,
    familySickleCellDetails: null,
    conditions: [],
    clinicalSeverity: null,
    healthDataConsentAt: null,
    guardian: null,
    notes: null,
    ...overrides,
  };
}

/** Associado persistido (estado arbitrário) para testes de regras. */
export function memberFixture(
  overrides: Partial<Omit<MemberProps, 'profile'>> & {
    profile?: Partial<MemberProfile>;
  } = {},
): Member {
  const { profile: profileOverrides, ...rest } = overrides;
  return Member.restore({
    id: 'mbr-1',
    memberNumber: 101,
    profile: profile(profileOverrides),
    status: MemberStatus.ACTIVE,
    admissionDate: new Date('2026-01-15T00:00:00Z'),
    photoPath: null,
    signedFormPath: null,
    legacyJoiningFeePaid: true,
    legacyDuesPaidThrough: null,
    coverage: NO_PAYMENT_COVERAGE,
    statusHistory: [],
    createdAt: new Date('2026-01-15T09:00:00Z'),
    ...rest,
  });
}
