import { MemberProfileInput } from '../../domain/entities/member.entity';
import { MemberProfileDto } from '../dtos/member-input.dto';

/** DTO validado na fronteira → dados da ficha para o domínio. */
export function toProfileInput(dto: MemberProfileDto): MemberProfileInput {
  return {
    fullName: dto.fullName,
    birthDate: dto.birthDate,
    nationality: dto.nationality,
    idDocumentNumber: dto.idDocumentNumber ?? null,
    address: dto.address,
    provinceId: dto.provinceId,
    municipalityId: dto.municipalityId,
    phone: dto.phone,
    phoneAlt: dto.phoneAlt ?? null,
    email: dto.email ?? null,
    occupation: dto.occupation,
    occupationOther: dto.occupationOther ?? null,
    familyHemophilia: dto.familyHemophilia,
    familyHemophiliaDetails: dto.familyHemophiliaDetails ?? null,
    familySickleCell: dto.familySickleCell,
    familySickleCellDetails: dto.familySickleCellDetails ?? null,
    conditions: dto.conditions,
    clinicalSeverity: dto.clinicalSeverity ?? null,
    healthDataConsent: dto.healthDataConsent,
    guardian: dto.guardian
      ? {
          name: dto.guardian.name,
          relationship: dto.guardian.relationship,
          phone: dto.guardian.phone,
          email: dto.guardian.email ?? null,
        }
      : null,
    notes: dto.notes ?? null,
  };
}

/** Valores usados nas verificações de unicidade (mesma normalização do domínio). */
export function normalizedEmail(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim().toLowerCase();
  return trimmed ? trimmed : null;
}

export function normalizedIdDocument(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.replace(/\s+/g, ' ').trim().toUpperCase();
  return trimmed ? trimmed : null;
}
