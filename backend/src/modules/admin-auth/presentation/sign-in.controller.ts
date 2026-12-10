import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { RequestMeta } from '@/shared/application/request-meta';
import { Public } from '@/shared/presentation/decorators/auth.decorators';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import { SignInUseCases } from '../application/sign-in.use-cases';

class SignInDto {
  @ApiProperty({
    description: 'Email (administrador ou associado) ou Nº de associado',
  })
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

/** UC-A01 — login único: o perfil (administrador/associado) vem das credenciais. */
@ApiTags('auth')
@Controller('auth')
export class SignInController {
  constructor(private readonly signIn: SignInUseCases) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Login único: devolve profile=admin (com o passo 2FA) ou profile=member (sessão do portal)',
  })
  login(@Body() dto: SignInDto, @ReqMeta() meta: RequestMeta) {
    return this.signIn.signIn(dto.identifier, dto.password, meta);
  }
}
