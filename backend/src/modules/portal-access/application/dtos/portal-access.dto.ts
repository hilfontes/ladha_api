import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RevokePortalAccessDto {
  @ApiProperty({
    description: 'Motivo da revogação (UC-04 A3)',
    maxLength: 300,
  })
  @IsString()
  @MinLength(3, { message: 'Indique o motivo (pelo menos 3 caracteres).' })
  @MaxLength(300)
  reason!: string;
}

export class ActivatePortalAccessDto {
  @ApiProperty({ description: 'Token da ligação de activação' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  token!: string;

  @ApiProperty({
    description:
      '8+ caracteres, uma maiúscula, um número e um caractere especial',
  })
  @IsString()
  @MaxLength(128)
  password!: string;

  @ApiProperty({
    description: 'Aceitação dos Termos e da Política de Privacidade',
  })
  @IsBoolean()
  acceptTerms!: boolean;
}

export class MemberLoginDto {
  @ApiProperty({ description: 'Email ou Nº de associado' })
  @IsString()
  @IsNotEmpty({ message: 'Indique o email ou o Nº de associado.' })
  @MaxLength(254)
  identifier!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Indique a password.' })
  @MaxLength(128)
  password!: string;
}
