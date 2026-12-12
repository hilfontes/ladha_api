import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PortalMemberGuard } from '@/modules/portal-access/presentation/portal-member.guard';
import { Public } from '@/shared/presentation/decorators/auth.decorators';
import { PortalMemberId } from '@/shared/presentation/decorators/portal-member.decorator';
import { MemberPortalProfileDto } from '../../application/dtos/member-portal-profile.dto';
import { GetMyProfileUseCase } from '../../application/use-cases/get-my-profile/get-my-profile.use-case';

/** Portal do associado — "O meu perfil" (UC-05, ECR-07). */
@ApiTags('portal')
@Controller('portal')
@UseGuards(PortalMemberGuard)
@Public()
export class PortalProfileController {
  constructor(private readonly getMyProfile: GetMyProfileUseCase) {}

  @Get('profile')
  @ApiOperation({
    summary: 'UC-05 — a minha ficha (só leitura, sem observações internas)',
  })
  @ApiOkResponse({ type: MemberPortalProfileDto })
  profile(@PortalMemberId() memberId: string): Promise<MemberPortalProfileDto> {
    return this.getMyProfile.execute(memberId);
  }
}
