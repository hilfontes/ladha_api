import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { AdminRole } from '../../domain/admin-user.entity';

/** ECR-32 — novo administrador / editar. */
export class AdminUserDto {
  @ApiProperty({ example: 'Maria Domingos' })
  @IsString()
  @MaxLength(200)
  fullName!: string;

  @ApiProperty({ example: 'maria@ladha.example' })
  @IsString()
  @MaxLength(254)
  email!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string | null;

  @ApiProperty({ enum: AdminRole })
  @IsEnum(AdminRole)
  role!: AdminRole;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Ficha de associado ligada (se a pessoa também for associada)',
  })
  @IsOptional()
  @IsUUID()
  memberId?: string | null;
}

export class ChangeRoleDto {
  @ApiProperty({ enum: AdminRole })
  @IsEnum(AdminRole)
  role!: AdminRole;
}

/** Isenção temporária do 2FA (só o Super Admin). */
export class TwoFactorExemptionDto {
  @ApiProperty({ example: 7, description: 'Duração em dias (1 a 90)' })
  @Type(() => Number)
  @IsInt()
  days!: number;

  @ApiProperty({ example: 'Telemóvel com o autenticador em reparação' })
  @IsString()
  @MaxLength(300)
  reason!: string;

  @ApiPropertyOptional({
    description: 'Obrigatória quando o Super Admin se isenta a si próprio',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;

  @ApiPropertyOptional({
    description:
      'Código actual do autenticador — obrigatório ao isentar-se a si próprio (se tiver o 2FA activo)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  code?: string;
}
