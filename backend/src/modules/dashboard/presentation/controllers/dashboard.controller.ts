import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DashboardSummaryResponseDto } from '../../application/dtos/dashboard-summary-response.dto';
import { GetDashboardSummaryUseCase } from '../../application/use-cases/get-dashboard-summary/get-dashboard-summary.use-case';

// TODO(UC-A01): proteger com JwtAuthGuard + RolesGuard (Administrador) quando o módulo auth existir.
@ApiTags('dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly getSummary: GetDashboardSummaryUseCase) {}

  @Get('summary')
  @ApiOperation({
    summary: 'Indicadores do dashboard do Administrador (UC-17)',
  })
  @ApiOkResponse({ type: DashboardSummaryResponseDto })
  summary(): Promise<DashboardSummaryResponseDto> {
    return this.getSummary.execute();
  }
}
