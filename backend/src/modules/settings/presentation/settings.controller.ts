import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import {
  BankAccountDto,
  BillingConfigDto,
  FeeTableDto,
  MunicipalityDto,
  OrganizationDto,
  PublishTermsDto,
  SiteContentDto,
  SystemParametersDto,
} from '../application/dtos/settings-input.dto';
import {
  BillingSettingsUseCases,
  OrganizationUseCases,
  ReferenceTablesUseCases,
  SiteContentUseCases,
  SystemParametersUseCases,
  TermsUseCases,
} from '../application/settings.use-cases';
import {
  Public,
  Roles,
} from '@/shared/presentation/decorators/auth.decorators';

const UUID = new ParseUUIDPipe({ version: '4' });

/**
 * Configurações (UC-06, UC-19).
 * TODO(UC-A01): RolesGuard — Super Admin altera; o Administrador só consulta
 * a Jóia e Quotas; o resto é só do Super Admin (matriz de permissões do UC-19).
 */
@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly billing: BillingSettingsUseCases,
    private readonly organization: OrganizationUseCases,
    private readonly system: SystemParametersUseCases,
    private readonly terms: TermsUseCases,
    private readonly reference: ReferenceTablesUseCases,
    private readonly site: SiteContentUseCases,
  ) {}

  // ─── UC-06 — Jóia e Quotas (ECR-08) ──────────────────────────────────

  @Get('billing')
  @ApiOperation({
    summary: 'UC-06 — tabela em vigor, histórico, parâmetros e contas',
  })
  getBilling() {
    return this.billing.get();
  }

  @Roles('SUPER_ADMIN')
  @Put('billing')
  @ApiOperation({
    summary:
      'UC-06 — vencimento, antecipação, periodicidades, métodos, instruções',
  })
  updateBilling(@Body() dto: BillingConfigDto, @ReqMeta() meta: RequestMeta) {
    return this.billing.updateConfig(dto, meta);
  }

  @Roles('SUPER_ADMIN')
  @Post('billing/fee-tables/preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-06 passo 4 — impacto da nova tabela (associados afectados)',
  })
  previewFeeTable(@Body() dto: FeeTableDto) {
    return this.billing.preview(dto);
  }

  @Roles('SUPER_ADMIN')
  @Post('billing/fee-tables')
  @ApiOperation({
    summary:
      'UC-06 — nova tabela de valores (vigência no mês corrente ou futuro)',
  })
  createFeeTable(@Body() dto: FeeTableDto, @ReqMeta() meta: RequestMeta) {
    return this.billing.createFeeTable(dto, meta);
  }

  @Roles('SUPER_ADMIN')
  @Delete('billing/fee-tables/:id')
  @ApiOperation({
    summary: 'UC-06 — eliminar uma tabela futura (ainda sem vigência)',
  })
  deleteFeeTable(@Param('id', UUID) id: string, @ReqMeta() meta: RequestMeta) {
    return this.billing.deleteFeeTable(id, meta);
  }

  @Roles('SUPER_ADMIN')
  @Post('billing/bank-accounts')
  @ApiOperation({ summary: 'UC-06 — nova conta da LADHA (IBAN validado)' })
  createAccount(@Body() dto: BankAccountDto, @ReqMeta() meta: RequestMeta) {
    return this.billing.saveBankAccount(null, dto, meta);
  }

  @Roles('SUPER_ADMIN')
  @Put('billing/bank-accounts/:id')
  @ApiOperation({
    summary: 'UC-06 — alterar ou desactivar uma conta (nunca se apaga)',
  })
  updateAccount(
    @Param('id', UUID) id: string,
    @Body() dto: BankAccountDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.billing.saveBankAccount(id, dto, meta);
  }

  // ─── UC-19 — Organização (ECR-33) ────────────────────────────────────

  @Public()
  @Get('organization')
  getOrganization() {
    return this.organization.get();
  }

  @Roles('SUPER_ADMIN')
  @Put('organization')
  @ApiOperation({
    summary: 'UC-19 — dados da organização (não alteram recibos já emitidos)',
  })
  updateOrganization(
    @Body() dto: OrganizationDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.organization.update(dto, meta);
  }

  @Get('organization/logo')
  @Header('Cache-Control', 'private, no-store')
  async getLogo(): Promise<StreamableFile> {
    const file = await this.organization.logo();
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: 'inline',
    });
  }

  @Roles('SUPER_ADMIN')
  @Post('organization/logo')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('logo', {
      limits: { fileSize: 2 * 1024 * 1024, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'UC-19 — logótipo dos documentos (PNG/SVG até 1 MB)',
  })
  setLogo(
    @UploadedFile() logo: Express.Multer.File | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.organization.setLogo(logo ?? null, meta);
  }

  @Roles('SUPER_ADMIN')
  @Delete('organization/logo')
  removeLogo(@ReqMeta() meta: RequestMeta) {
    return this.organization.setLogo(null, meta);
  }

  // ─── UC-19 — Textos do site público (ECR-33) ─────────────────────────

  @Public()
  @Get('site')
  @ApiOperation({ summary: 'UC-19 — textos e menu do site público' })
  getSite() {
    return this.site.get();
  }

  @Roles('SUPER_ADMIN')
  @Put('site')
  @ApiOperation({
    summary: 'UC-19 — alterar os textos e os nomes do menu do site público',
  })
  updateSite(@Body() dto: SiteContentDto, @ReqMeta() meta: RequestMeta) {
    return this.site.update(dto, meta);
  }

  // ─── UC-19 — Parâmetros do sistema (ECR-35) ──────────────────────────

  @Get('system')
  getSystem() {
    return this.system.get();
  }

  @Roles('SUPER_ADMIN')
  @Put('system')
  @ApiOperation({
    summary:
      'UC-19 — parâmetros (2FA, segregação, prazos, sessão, comprovativo)',
  })
  updateSystem(@Body() dto: SystemParametersDto, @ReqMeta() meta: RequestMeta) {
    return this.system.update(dto, meta);
  }

  // ─── UC-19 — Termos e Privacidade (ECR-36) ───────────────────────────

  @Get('terms')
  getTerms() {
    return this.terms.list();
  }

  @Roles('SUPER_ADMIN')
  @Post('terms')
  @ApiOperation({
    summary: 'UC-19 — publicar uma nova versão (as anteriores não mudam)',
  })
  publishTerms(@Body() dto: PublishTermsDto, @ReqMeta() meta: RequestMeta) {
    return this.terms.publish(dto, meta);
  }

  // ─── UC-19 — Tabelas de referência (ECR-34) ──────────────────────────

  @Get('reference')
  getReference() {
    return this.reference.get();
  }

  @Roles('SUPER_ADMIN')
  @Post('reference/municipalities')
  addMunicipality(@Body() dto: MunicipalityDto, @ReqMeta() meta: RequestMeta) {
    return this.reference.saveMunicipality(null, dto, meta);
  }

  @Roles('SUPER_ADMIN')
  @Put('reference/municipalities/:id')
  renameMunicipality(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: MunicipalityDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.reference.saveMunicipality(id, dto, meta);
  }
}
