import { ApiProperty } from '@nestjs/swagger';

export class MunicipalityResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty({ example: 'Kilamba Kiaxi' })
  name!: string;
}

export class ProvinceResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty({ example: 'Luanda' })
  name!: string;

  @ApiProperty({ type: MunicipalityResponseDto, isArray: true })
  municipalities!: MunicipalityResponseDto[];
}
