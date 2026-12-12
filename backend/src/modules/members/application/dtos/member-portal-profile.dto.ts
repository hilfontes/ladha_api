import { ApiProperty } from '@nestjs/swagger';
import {
  ClinicalSeverity,
  MemberCondition,
  MemberOccupation,
  MemberStatus,
} from '../../domain/enums/member-status.enum';
import { GuardianResponseDto } from './member-response.dto';

/**
 * UC-05 (ECR-07) — "O meu perfil": a ficha do próprio associado, só de leitura.
 * Lista fechada de campos: nunca inclui as observações internas, o histórico
 * de estados nem dados administrativos (critério 1 do UC-05). Os dados de saúde
 * podem ser vistos pelo próprio associado (RN-09).
 */
export class MemberPortalProfileDto {
  @ApiProperty()
  memberNumber!: number;

  @ApiProperty()
  fullName!: string;

  @ApiProperty({ format: 'date' })
  birthDate!: string;

  @ApiProperty({ description: 'ISO 3166-1 alfa-2' })
  nationality!: string;

  @ApiProperty({ nullable: true, type: String })
  idDocumentNumber!: string | null;

  @ApiProperty()
  address!: string;

  @ApiProperty()
  provinceName!: string;

  @ApiProperty()
  municipalityName!: string;

  @ApiProperty()
  phone!: string;

  @ApiProperty({ nullable: true, type: String })
  phoneAlt!: string | null;

  @ApiProperty({ nullable: true, type: String })
  email!: string | null;

  @ApiProperty({ enum: MemberOccupation })
  occupation!: MemberOccupation;

  @ApiProperty({ nullable: true, type: String })
  occupationOther!: string | null;

  @ApiProperty()
  familyHemophilia!: boolean;

  @ApiProperty()
  familySickleCell!: boolean;

  @ApiProperty({ enum: MemberCondition, isArray: true })
  conditions!: MemberCondition[];

  @ApiProperty({
    enum: ClinicalSeverity,
    nullable: true,
    description: 'Só para Hemofilia A ou B',
  })
  clinicalSeverity!: ClinicalSeverity | null;

  @ApiProperty({ type: GuardianResponseDto, nullable: true })
  guardian!: GuardianResponseDto | null;

  @ApiProperty({ format: 'date' })
  admissionDate!: string;

  @ApiProperty({ enum: MemberStatus })
  status!: MemberStatus;
}
