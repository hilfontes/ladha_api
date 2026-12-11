import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { cleanText } from '@/shared/domain/text';
import {
  type ILocationRepository,
  LOCATION_REPOSITORY,
} from '@/modules/locations/domain/interfaces/location-repository.interface';
import { Member } from '../../../domain/entities/member.entity';
import { MemberCauseLink } from '../../../domain/enums/member-status.enum';
import {
  DUES_POLICY,
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '../../../domain/interfaces/member-repository.interface';
import { DuesPolicy } from '../../../domain/value-objects/dues-policy.vo';
import { ExportMembersQueryDto } from '../../dtos/member-query.dto';
import { MemberMapper } from '../../mappers/member.mapper';
import { MEMBER_LABELS } from '../../member-labels';
import {
  type IMemberDocuments,
  MEMBER_DOCUMENTS,
  MemberExportRow,
} from '../../ports/member-documents.port';
import {
  matchesDuesStatus,
  toSearchCriteria,
} from '../list-members/list-members.use-case';
import { MEMBER_ENTITY } from '../../member-audit';

export interface ExportedFile {
  filename: string;
  contentType: string;
  content: Buffer;
}

/**
 * UC-02 A1 — exportar a lista (CSV/PDF) com os filtros aplicados. Os dados de
 * saúde ficam de fora por omissão (RN-09); incluí-los exige um motivo, que
 * fica na auditoria.
 */
@Injectable()
export class ExportMembersUseCase {
  constructor(
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
    @Inject(LOCATION_REPOSITORY)
    private readonly locations: ILocationRepository,
    @Inject(MEMBER_DOCUMENTS) private readonly documents: IMemberDocuments,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
    @Inject(DUES_POLICY) private readonly policy: DuesPolicy,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(
    query: ExportMembersQueryDto,
    meta: RequestMeta,
  ): Promise<ExportedFile> {
    const reason = cleanText(query.reason);
    if (query.includeHealthData && (!reason || reason.length < 10)) {
      throw new DomainValidationError({
        reason: [
          'Indique o motivo para incluir dados de saúde (mínimo 10 caracteres).',
        ],
      });
    }

    const now = this.clock.now();
    let records = await this.members.findAllMatching(toSearchCriteria(query));
    if (query.duesStatus) {
      records = records.filter((r) =>
        matchesDuesStatus(r.member, query.duesStatus!, now, this.policy),
      );
    }
    const rows: MemberExportRow[] = records.map((record) => ({
      ...MemberMapper.toListItem(record, now, this.policy),
      causeLinks: query.includeHealthData
        ? causeLinkLabels(record.member)
        : null,
    }));

    const docMeta = {
      generatedAt: now,
      filtersDescription: await this.describeFilters(query),
      includeHealthData: query.includeHealthData,
    };
    const stamp = now.toISOString().slice(0, 10);
    const file: ExportedFile =
      query.format === 'pdf'
        ? {
            filename: `associados-${stamp}.pdf`,
            contentType: 'application/pdf',
            content: await this.documents.renderListPdf(rows, docMeta),
          }
        : {
            filename: `associados-${stamp}.csv`,
            contentType: 'text/csv; charset=utf-8',
            content: this.documents.renderListCsv(rows, docMeta),
          };

    await this.audit.record({
      action: 'MEMBER_LIST_EXPORTED',
      entityType: MEMBER_ENTITY,
      entityId: null,
      meta,
      details: {
        format: query.format,
        count: rows.length,
        includeHealthData: query.includeHealthData,
        reason,
        filters: docMeta.filtersDescription,
      },
    });
    return file;
  }

  private async describeFilters(
    query: ExportMembersQueryDto,
  ): Promise<string[]> {
    const lines: string[] = [];
    if (query.search) lines.push(`Pesquisa: "${query.search}"`);
    if (query.status)
      lines.push(`Estado: ${MEMBER_LABELS.status[query.status]}`);
    if (query.duesStatus)
      lines.push(`Quotas: ${MEMBER_LABELS.duesStatus[query.duesStatus]}`);
    if (query.occupation) {
      lines.push(
        `Situação profissional: ${MEMBER_LABELS.occupation[query.occupation]}`,
      );
    }
    if (query.causeLink) {
      lines.push(
        `Ligação à causa: ${MEMBER_LABELS.causeLink[query.causeLink]}`,
      );
    }
    if (query.clinicalSeverity) {
      lines.push(
        `Classificação clínica: ${MEMBER_LABELS.clinicalSeverity[query.clinicalSeverity]}`,
      );
    }
    if (query.provinceId || query.municipalityId) {
      const provinces = await this.locations.findAllProvinces();
      const province = provinces.find((p) => p.id === query.provinceId);
      const municipality = provinces
        .flatMap((p) => p.municipalities)
        .find((m) => m.id === query.municipalityId);
      if (province) lines.push(`Província: ${province.name}`);
      if (municipality) lines.push(`Município: ${municipality.name}`);
    }
    if (query.admittedFrom || query.admittedTo) {
      lines.push(
        `Admissão: ${query.admittedFrom ?? '…'} a ${query.admittedTo ?? '…'}`,
      );
    }
    return lines;
  }
}

function causeLinkLabels(member: Member): string[] {
  const p = member.profile;
  const labels: string[] = p.conditions.map((c) => MEMBER_LABELS.condition[c]);
  if (p.clinicalSeverity) {
    labels.push(
      `Classificação clínica: ${MEMBER_LABELS.clinicalSeverity[p.clinicalSeverity]}`,
    );
  }
  if (p.familyHemophilia)
    labels.push(MEMBER_LABELS.causeLink[MemberCauseLink.FAMILY_HEMOPHILIA]);
  if (p.familySickleCell)
    labels.push(MEMBER_LABELS.causeLink[MemberCauseLink.FAMILY_SICKLE_CELL]);
  return labels.length > 0
    ? labels
    : [MEMBER_LABELS.causeLink[MemberCauseLink.FRIEND]];
}
