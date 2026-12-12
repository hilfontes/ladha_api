import { Injectable } from '@nestjs/common';
import { MemberPortalProfileDto } from '../../dtos/member-portal-profile.dto';
import { MemberDetailAssembler } from '../../services/member-detail.assembler';

/** UC-05 — "O meu perfil" (só leitura) para o associado com sessão no portal. */
@Injectable()
export class GetMyProfileUseCase {
  constructor(private readonly detail: MemberDetailAssembler) {}

  async execute(memberId: string): Promise<MemberPortalProfileDto> {
    const m = await this.detail.loadDetail(memberId);
    // Lista fechada (sem `notes`, `statusHistory`, `permissions`, …).
    return {
      memberNumber: m.memberNumber,
      fullName: m.fullName,
      birthDate: m.birthDate,
      nationality: m.nationality,
      idDocumentNumber: m.idDocumentNumber,
      address: m.address,
      provinceName: m.provinceName,
      municipalityName: m.municipalityName,
      phone: m.phone,
      phoneAlt: m.phoneAlt,
      email: m.email,
      occupation: m.occupation,
      occupationOther: m.occupationOther,
      familyHemophilia: m.familyHemophilia,
      familySickleCell: m.familySickleCell,
      conditions: m.conditions,
      clinicalSeverity: m.clinicalSeverity,
      guardian: m.guardian,
      admissionDate: m.admissionDate,
      status: m.status,
    };
  }
}
