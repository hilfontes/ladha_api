import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import { RevokePortalAccessDto } from '../application/dtos/portal-access.dto';
import { PortalAccessUseCases } from '../application/portal-access.use-cases';

const UUID = new ParseUUIDPipe({ version: '4' });

/** UC-04 — separador "Acesso" no detalhe do associado (ECR-05). */
// TODO(UC-A01): RolesGuard (Administrador).
@ApiTags('members')
@ApiParam({ name: 'id', description: 'Id da ficha do associado' })
@Controller('members/:id/portal-access')
export class MemberPortalAccessController {
  constructor(private readonly access: PortalAccessUseCases) {}

  @Get()
  @ApiOperation({ summary: 'UC-04 — estado do acesso ao portal' })
  status(@Param('id', UUID) id: string) {
    return this.access.status(id);
  }

  @Post('invite')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'UC-04 — criar acesso / reenviar convite (devolve a ligação de activação)',
  })
  invite(@Param('id', UUID) id: string, @ReqMeta() meta: RequestMeta) {
    return this.access.invite(id, meta);
  }

  @Post('revoke')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-04 A3 — revogar o acesso e terminar as sessões',
  })
  revoke(
    @Param('id', UUID) id: string,
    @Body() dto: RevokePortalAccessDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.access.revoke(id, dto.reason, meta);
  }
}
