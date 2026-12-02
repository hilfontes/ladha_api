import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProvinceResponseDto } from '../../application/dtos/province-response.dto';
import { ListProvincesUseCase } from '../../application/use-cases/list-provinces/list-provinces.use-case';

@ApiTags('locations')
@Controller('locations')
export class LocationsController {
  constructor(private readonly listProvinces: ListProvincesUseCase) {}

  @Get('provinces')
  @ApiOperation({
    summary: 'Províncias com os respectivos municípios (tabelas de referência)',
  })
  @ApiOkResponse({ type: ProvinceResponseDto, isArray: true })
  provinces(): Promise<ProvinceResponseDto[]> {
    return this.listProvinces.execute();
  }
}
