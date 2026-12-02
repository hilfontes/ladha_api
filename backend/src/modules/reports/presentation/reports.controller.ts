import {
  Controller,
  Get,
  Header,
  Param,
  ParseEnumPipe,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import {
  ReportExportQueryDto,
  ReportQueryDto,
} from '../application/dtos/report-query.dto';
import {
  ReportCatalogDto,
  ReportResponseDto,
} from '../application/dtos/report-response.dto';
import { ReportCode } from '../application/report.types';
import {
  ExportReportUseCase,
  GetReportCatalogUseCase,
  PreviewReportUseCase,
} from '../application/reports.use-cases';

const CODE = new ParseEnumPipe(ReportCode);

// TODO(UC-A01): JwtAuthGuard + RolesGuard (Administrador).
@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly catalog: GetReportCatalogUseCase,
    private readonly preview: PreviewReportUseCase,
    private readonly exporter: ExportReportUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'UC-17 — catálogo dos relatórios R-01 a R-08 e opções dos filtros',
  })
  @ApiOkResponse({ type: ReportCatalogDto })
  list(): Promise<ReportCatalogDto> {
    return this.catalog.execute();
  }

  @Get(':code')
  @ApiParam({ name: 'code', enum: ReportCode })
  @ApiOperation({
    summary: 'UC-17 — pré-visualização no ecrã (até 300 linhas por secção)',
  })
  @ApiOkResponse({ type: ReportResponseDto })
  show(
    @Param('code', CODE) code: ReportCode,
    @Query() query: ReportQueryDto,
  ): Promise<ReportResponseDto> {
    return this.preview.execute(code, query);
  }

  @Get(':code/export')
  @Header('Cache-Control', 'private, no-store')
  @ApiParam({ name: 'code', enum: ReportCode })
  @ApiProduces('application/pdf', 'text/csv')
  @ApiOperation({ summary: 'UC-17 — exportação CSV/PDF (auditada)' })
  async export(
    @Param('code', CODE) code: ReportCode,
    @Query() query: ReportExportQueryDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    const file = await this.exporter.execute(code, query, meta);
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: `attachment; filename="${file.filename}"`,
    });
  }
}
