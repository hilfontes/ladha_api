import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiParam,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import {
  type AdminAction,
  AdminUsersUseCases,
} from '../application/admin-users.use-cases';
import {
  AdminUserDto,
  ChangeRoleDto,
} from '../application/dtos/admin-user.dto';
import { Roles } from '@/shared/presentation/decorators/auth.decorators';

const UUID = new ParseUUIDPipe({ version: '4' });
const ACTIONS = [
  'deactivate',
  'reactivate',
  'unlock',
  'force-logout',
  'resend-invite',
  'reset-password',
  'reset-2fa',
] as const;
enum AdminActionParam {
  deactivate = 'deactivate',
  reactivate = 'reactivate',
  unlock = 'unlock',
  'force-logout' = 'force-logout',
  'resend-invite' = 'resend-invite',
  'reset-password' = 'reset-password',
  'reset-2fa' = 'reset-2fa',
}

class AdminActionDto {
  @ApiPropertyOptional({
    description: 'Motivo (obrigatório para desbloquear — UC-A04)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

// TODO(UC-A01): RolesGuard — só o Super Admin (matriz de permissões do UC-19).
@ApiTags('admin-users')
@Roles('SUPER_ADMIN')
@Controller('admin-users')
export class AdminUsersController {
  constructor(private readonly users: AdminUsersUseCases) {}

  @Get()
  @ApiOperation({ summary: 'UC-19 — contas da administração (ECR-32)' })
  list() {
    return this.users.list();
  }

  @Post()
  @ApiOperation({
    summary: 'UC-19 — novo administrador (envia o convite de activação)',
  })
  create(@Body() dto: AdminUserDto, @ReqMeta() meta: RequestMeta) {
    return this.users.create(dto, meta);
  }

  @Put(':id')
  @ApiOperation({
    summary:
      'UC-19 — editar (nome, email, telefone, perfil, ficha de associado)',
  })
  update(
    @Param('id', UUID) id: string,
    @Body() dto: AdminUserDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.update(id, dto, meta);
  }

  @Put(':id/role')
  @ApiOperation({
    summary: 'UC-19 — alterar o perfil (sempre ≥ 1 Super Admin activo)',
  })
  role(
    @Param('id', UUID) id: string,
    @Body() dto: ChangeRoleDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.changeRole(id, dto, meta);
  }

  @Get(':id/history')
  history(@Param('id', UUID) id: string) {
    return this.users.history(id);
  }

  @Post(':id/:action')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'action', enum: ACTIONS })
  @ApiOperation({
    summary:
      'UC-19 passo 5 — desactivar, reactivar, desbloquear, forçar logout, reenviar convite, nova password, repor 2FA',
  })
  act(
    @Param('id', UUID) id: string,
    @Param('action', new ParseEnumPipe(AdminActionParam)) action: AdminAction,
    @Body() body: AdminActionDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.act(id, action, meta, body?.reason);
  }
}
