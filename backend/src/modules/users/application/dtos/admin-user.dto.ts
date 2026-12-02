import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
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
