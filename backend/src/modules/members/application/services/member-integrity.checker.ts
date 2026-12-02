import { Inject, Injectable } from '@nestjs/common';
import {
  type ILocationRepository,
  LOCATION_REPOSITORY,
} from '@/modules/locations/domain/interfaces/location-repository.interface';
import {
  InvalidMunicipalityError,
  MemberEmailInUseError,
  MemberIdDocumentInUseError,
} from '../../domain/errors/member.errors';
import {
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '../../domain/interfaces/member-repository.interface';
import { MemberProfileDto } from '../dtos/member-input.dto';
import {
  normalizedEmail,
  normalizedIdDocument,
} from '../mappers/member-input.mapper';

/**
 * Regras que dependem de outros registos (UC-01/UC-03): email e BI únicos,
 * município da província escolhida. A BD também garante a unicidade.
 */
@Injectable()
export class MemberIntegrityChecker {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(LOCATION_REPOSITORY)
    private readonly locations: ILocationRepository,
  ) {}

  async assertValid(dto: MemberProfileDto, excludeId?: string): Promise<void> {
    const email = normalizedEmail(dto.email);
    if (email && (await this.members.isEmailTaken(email, excludeId))) {
      throw new MemberEmailInUseError();
    }
    const idDocument = normalizedIdDocument(dto.idDocumentNumber);
    if (
      idDocument &&
      (await this.members.isIdDocumentTaken(idDocument, excludeId))
    ) {
      throw new MemberIdDocumentInUseError();
    }
    const municipality = await this.locations.findMunicipality(
      dto.municipalityId,
    );
    if (!municipality || municipality.provinceId !== dto.provinceId) {
      throw new InvalidMunicipalityError();
    }
  }
}
