import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import {
  ActivatePortalAccessDto,
  MemberLoginDto,
} from '../application/dtos/portal-access.dto';
import { PortalAccessUseCases } from '../application/portal-access.use-cases';
import { Public } from '@/shared/presentation/decorators/auth.decorators';

/** Quem faz os pedidos públicos (antes de existir sessão). */
const PUBLIC_ACTOR = 'Associado (portal)';

/**
 * UC-04 (ECR-06) e login do associado (UC-A01). Pedidos feitos pelo servidor
 * do frontend, que guarda o token numa cookie httpOnly.
 */
@ApiTags('portal-auth')
@Public()
@Controller('portal-auth')
export class PortalAuthController {
  constructor(private readonly access: PortalAccessUseCases) {}

  @Get('activation')
  @ApiOperation({ summary: 'UC-04 passo 7 — validar a ligação de activação' })
  @ApiQuery({ name: 'token' })
  activation(@Query('token') token: string) {
    return this.access.activationInfo(String(token ?? ''));
  }

  @Post('activate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-04 passos 8–10 — definir a password e aceitar os termos',
  })
  activate(@Body() dto: ActivatePortalAccessDto, @ReqMeta() meta: RequestMeta) {
    return this.access.activate(dto, { ...meta, actorName: PUBLIC_ACTOR });
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-A01 — login do associado (email ou Nº + password)',
  })
  login(@Body() dto: MemberLoginDto, @ReqMeta() meta: RequestMeta) {
    return this.access.login(dto.identifier, dto.password, {
      ...meta,
      actorName: PUBLIC_ACTOR,
    });
  }
}
