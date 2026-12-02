import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import { RequestMeta } from '@/shared/application/request-meta';
import {
  type ILocationRepository,
  LOCATION_REPOSITORY,
} from '@/modules/locations/domain/interfaces/location-repository.interface';
import { REPORT_CATALOG, ReportBuilders } from './builders/report-builders';
import { ReportExportQueryDto, ReportQueryDto } from './dtos/report-query.dto';
import {
  ReportCatalogDto,
  ReportResponseDto,
} from './dtos/report-response.dto';
import {
  type IReportDocuments,
  REPORT_DOCUMENTS,
} from './ports/report-documents.port';
import {
  type IReportsReadRepository,
  REPORTS_READ_REPOSITORY,
} from './ports/reports-read.port';
import { ReportCode } from './report.types';

/** Linhas por secção na pré-visualização (a exportação leva todas). */
export const PREVIEW_ROWS = 300;
const REPORT_ENTITY = 'REPORT';

export interface ReportFile {
  content: Buffer;
  contentType: string;
  filename: string;
}

/** ECR-29 — catálogo e opções dos filtros. */
@Injectable()
export class GetReportCatalogUseCase {
  constructor(
    @Inject(REPORTS_READ_REPOSITORY)
    private readonly read: IReportsReadRepository,
    @Inject(LOCATION_REPOSITORY)
    private readonly locations: ILocationRepository,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(): Promise<ReportCatalogDto> {
    const [provinces, accounts, activities] = await Promise.all([
      this.locations.findAllProvinces(),
      this.read.bankAccounts(),
      this.read.activityTitles(),
    ]);
    const year = new Date(
      this.clock.now().getTime() + 3600_000,
    ).getUTCFullYear();
    return {
      reports: Object.values(ReportCode).map((code) => ({
        code,
        ...REPORT_CATALOG[code],
      })),
      provinces: provinces.map((p) => ({ id: String(p.id), label: p.name })),
      bankAccounts: accounts.map((a) => ({ id: a.id, label: a.label })),
      activities: activities.map((a) => ({ id: a.id, label: a.title })),
      years: Array.from({ length: 6 }, (_, i) => year + 1 - i),
    };
  }
}

/** ECR-29 — pré-visualização no ecrã (secções cortadas a 300 linhas). */
@Injectable()
export class PreviewReportUseCase {
  constructor(private readonly builders: ReportBuilders) {}

  async execute(
    code: ReportCode,
    query: ReportQueryDto,
  ): Promise<ReportResponseDto> {
    const report = await this.builders.build(code, query);
    const truncated = report.sections.some((s) => s.rows.length > PREVIEW_ROWS);
    return {
      ...report,
      generatedAt: report.generatedAt.toISOString(),
      sections: report.sections.map((s) => ({
        ...s,
        rows: s.rows.slice(0, PREVIEW_ROWS),
      })),
      truncated,
    };
  }
}

/** UC-17 — exportação CSV/PDF; cada exportação fica na auditoria. */
@Injectable()
export class ExportReportUseCase {
  constructor(
    private readonly builders: ReportBuilders,
    @Inject(REPORT_DOCUMENTS) private readonly documents: IReportDocuments,
    @Inject(AUDIT_TRAIL) private readonly audit: IAuditTrail,
  ) {}

  async execute(
    code: ReportCode,
    query: ReportExportQueryDto,
    meta: RequestMeta,
  ): Promise<ReportFile> {
    const format = query.format ?? 'pdf';
    const report = await this.builders.build(code, query);
    const stamp = report.generatedAt.toISOString().slice(0, 10);
    const file: ReportFile =
      format === 'csv'
        ? {
            content: this.documents.renderCsv(report),
            contentType: 'text/csv; charset=utf-8',
            filename: `${code}_${stamp}.csv`,
          }
        : {
            content: await this.documents.renderPdf(report),
            contentType: 'application/pdf',
            filename: `${code}_${stamp}.pdf`,
          };
    await this.audit.record({
      action: 'REPORT_EXPORTED',
      entityType: REPORT_ENTITY,
      entityId: code,
      meta,
      details: {
        report: report.title,
        format,
        filters: report.filters,
        rows: report.sections.reduce((sum, s) => sum + s.rowCount, 0),
      },
    });
    return file;
  }
}
