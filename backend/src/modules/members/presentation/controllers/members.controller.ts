import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { PaginatedResponse } from '@/shared/application/pagination';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import {
  ChangeMemberStatusDto,
  CheckDuplicatesDto,
  CreateMemberDto,
  DeleteMemberDto,
  UpdateMemberDto,
} from '../../application/dtos/member-input.dto';
import {
  ExportMembersQueryDto,
  HistoryQueryDto,
  ListMembersQueryDto,
} from '../../application/dtos/member-query.dto';
import {
  AuditEntryDto,
  DuplicateMatchDto,
  MemberDetailDto,
  MemberListItemDto,
  PaginatedAuditEntriesDto,
  PaginatedMembersResponseDto,
} from '../../application/dtos/member-response.dto';
import { ChangeMemberStatusUseCase } from '../../application/use-cases/change-member-status/change-member-status.use-case';
import { CheckMemberDuplicatesUseCase } from '../../application/use-cases/check-member-duplicates/check-member-duplicates.use-case';
import { DeleteMemberUseCase } from '../../application/use-cases/delete-member/delete-member.use-case';
import { ExportMembersUseCase } from '../../application/use-cases/export-members/export-members.use-case';
import { GetMemberUseCase } from '../../application/use-cases/get-member/get-member.use-case';
import { GetMemberHistoryUseCase } from '../../application/use-cases/get-member-history/get-member-history.use-case';
import { ListMembersUseCase } from '../../application/use-cases/list-members/list-members.use-case';
import {
  GetMemberFileUseCase,
  MAX_SIGNED_FORM_BYTES,
  RemoveMemberFileUseCase,
  UploadMemberFileUseCase,
} from '../../application/use-cases/member-files/member-files.use-cases';
import { PrintMemberFormUseCase } from '../../application/use-cases/print-member-form/print-member-form.use-case';
import { RegisterMemberUseCase } from '../../application/use-cases/register-member/register-member.use-case';
import { UpdateMemberUseCase } from '../../application/use-cases/update-member/update-member.use-case';
import { MemberFileKind } from '../../domain/errors/member.errors';
import { Roles } from '@/shared/presentation/decorators/auth.decorators';

const FILE_UPLOAD = FileInterceptor('file', {
  // Limite máximo do transporte; cada tipo de ficheiro tem o seu limite no use case.
  limits: { fileSize: MAX_SIGNED_FORM_BYTES, files: 1 },
});
const FILE_BODY = {
  schema: {
    type: 'object',
    properties: { file: { type: 'string', format: 'binary' } },
    required: ['file'],
  },
};
const UUID = new ParseUUIDPipe({ version: '4' });

// TODO(UC-A01): JwtAuthGuard + RolesGuard (Administrador; eliminar e data de admissão: Super Admin).
@ApiTags('members')
@Controller('members')
export class MembersController {
  constructor(
    private readonly listMembers: ListMembersUseCase,
    private readonly registerMember: RegisterMemberUseCase,
    private readonly checkDuplicates: CheckMemberDuplicatesUseCase,
    private readonly getMember: GetMemberUseCase,
    private readonly updateMember: UpdateMemberUseCase,
    private readonly changeStatus: ChangeMemberStatusUseCase,
    private readonly deleteMember: DeleteMemberUseCase,
    private readonly uploadFile: UploadMemberFileUseCase,
    private readonly removeFile: RemoveMemberFileUseCase,
    private readonly getFile: GetMemberFileUseCase,
    private readonly getHistory: GetMemberHistoryUseCase,
    private readonly exportMembers: ExportMembersUseCase,
    private readonly printForm: PrintMemberFormUseCase,
  ) {}

  // ─── UC-02: lista, pesquisa, exportação ───────────────────────────────────

  @Get()
  @ApiOperation({
    summary: 'UC-02 — Lista e pesquisa de associados (filtros e paginação)',
  })
  @ApiOkResponse({ type: PaginatedMembersResponseDto })
  list(
    @Query() query: ListMembersQueryDto,
  ): Promise<PaginatedResponse<MemberListItemDto>> {
    return this.listMembers.execute(query);
  }

  @Get('export')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'UC-02 A1 — Exportar a lista filtrada (CSV ou PDF); dados de saúde só com motivo',
  })
  @ApiProduces('text/csv', 'application/pdf')
  async export(
    @Query() query: ExportMembersQueryDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    const file = await this.exportMembers.execute(query, meta);
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: `attachment; filename="${file.filename}"`,
    });
  }

  // ─── UC-01: registo ───────────────────────────────────────────────────────

  @Post()
  @ApiOperation({ summary: 'UC-01 — Registar associado (ficha de associado)' })
  @ApiCreatedResponse({ type: MemberDetailDto })
  @ApiConflictResponse({
    description: 'Email/BI/nº já usados ou possível duplicado (A2)',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Regras da ficha (erros por campo)',
  })
  create(
    @Body() dto: CreateMemberDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    return this.registerMember.execute(dto, meta);
  }

  @Post('duplicates')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'UC-01 A2 — Possíveis duplicados (mesmo nome e data de nascimento)',
  })
  @ApiOkResponse({ type: DuplicateMatchDto, isArray: true })
  duplicates(@Body() dto: CheckDuplicatesDto): Promise<DuplicateMatchDto[]> {
    return this.checkDuplicates.execute(dto);
  }

  // ─── UC-02/UC-03: detalhe, edição, estado, eliminação ─────────────────────

  @Get(':id')
  @ApiOperation({ summary: 'UC-02 — Detalhe do associado' })
  @ApiOkResponse({ type: MemberDetailDto })
  @ApiNotFoundResponse()
  findOne(@Param('id', UUID) id: string): Promise<MemberDetailDto> {
    return this.getMember.execute(id);
  }

  @Put(':id')
  @ApiOperation({
    summary: 'UC-03 — Editar a ficha (auditoria com valores antes/depois)',
  })
  @ApiOkResponse({ type: MemberDetailDto })
  update(
    @Param('id', UUID) id: string,
    @Body() dto: UpdateMemberDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    return this.updateMember.execute(id, dto, meta);
  }

  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-03 — Alterar estado (suspender, inactivar, reactivar)',
  })
  @ApiOkResponse({ type: MemberDetailDto })
  @ApiConflictResponse({
    description: 'Pagamentos por confirmar ao inactivar (A1)',
  })
  status(
    @Param('id', UUID) id: string,
    @Body() dto: ChangeMemberStatusDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    return this.changeStatus.execute(id, dto, meta);
  }

  @Roles('SUPER_ADMIN')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'UC-03 A4 — Eliminar associado criado por erro (< 24 h, sem pagamentos)',
  })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'Fora das 24 h ou com pagamentos' })
  remove(
    @Param('id', UUID) id: string,
    @Body() dto: DeleteMemberDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.deleteMember.execute(id, dto, meta);
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'Histórico de alterações (auditoria do associado)' })
  @ApiOkResponse({ type: PaginatedAuditEntriesDto })
  history(
    @Param('id', UUID) id: string,
    @Query() query: HistoryQueryDto,
  ): Promise<PaginatedResponse<AuditEntryDto>> {
    return this.getHistory.execute(id, query);
  }

  @Get(':id/form.pdf')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'UC-02 A2 — Ficha de associado em PDF (layout da ficha em papel)',
  })
  @ApiProduces('application/pdf')
  async form(
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    const file = await this.printForm.execute(id, meta);
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: `inline; filename="${file.filename}"`,
    });
  }

  // ─── Ficheiros privados: fotografia e ficha assinada ──────────────────────

  @Put(':id/photo')
  @UseInterceptors(FILE_UPLOAD)
  @ApiConsumes('multipart/form-data')
  @ApiBody(FILE_BODY)
  @ApiOperation({
    summary: 'Fotografia (JPG/PNG até 2 MB; redimensionada para 400×400)',
  })
  @ApiOkResponse({ type: MemberDetailDto })
  uploadPhoto(
    @Param('id', UUID) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    return this.uploadFile.execute(id, 'photo', file, meta);
  }

  @Put(':id/signed-form')
  @UseInterceptors(FILE_UPLOAD)
  @ApiConsumes('multipart/form-data')
  @ApiBody(FILE_BODY)
  @ApiOperation({
    summary: 'Ficha assinada digitalizada (PDF/JPG/PNG até 5 MB)',
  })
  @ApiOkResponse({ type: MemberDetailDto })
  uploadSignedForm(
    @Param('id', UUID) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    return this.uploadFile.execute(id, 'signed-form', file, meta);
  }

  @Get(':id/photo')
  @Header('Cache-Control', 'private, no-store')
  @ApiProduces('image/jpeg')
  @ApiOperation({ summary: 'Fotografia do associado' })
  photo(@Param('id', UUID) id: string): Promise<StreamableFile> {
    return this.streamFile(id, 'photo', 'inline');
  }

  @Get(':id/signed-form')
  @Header('Cache-Control', 'private, no-store')
  @ApiProduces('application/pdf', 'image/jpeg', 'image/png')
  @ApiOperation({ summary: 'Ficha assinada digitalizada' })
  signedForm(@Param('id', UUID) id: string): Promise<StreamableFile> {
    return this.streamFile(id, 'signed-form', 'inline');
  }

  @Delete(':id/photo')
  @ApiOperation({ summary: 'Remover a fotografia' })
  @ApiOkResponse({ type: MemberDetailDto })
  removePhoto(
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    return this.removeFile.execute(id, 'photo', meta);
  }

  @Delete(':id/signed-form')
  @ApiOperation({ summary: 'Remover a ficha assinada' })
  @ApiOkResponse({ type: MemberDetailDto })
  removeSignedForm(
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MemberDetailDto> {
    return this.removeFile.execute(id, 'signed-form', meta);
  }

  private async streamFile(
    id: string,
    kind: MemberFileKind,
    disposition: 'inline' | 'attachment',
  ): Promise<StreamableFile> {
    const file = await this.getFile.execute(id, kind);
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition,
    });
  }
}
