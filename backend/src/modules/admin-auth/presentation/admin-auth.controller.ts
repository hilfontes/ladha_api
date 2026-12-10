import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { RequestMeta } from '@/shared/application/request-meta';
import {
  type AuthenticatedAdmin,
  CurrentAdmin,
  Public,
  Roles,
} from '@/shared/presentation/decorators/auth.decorators';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import { AdminAuthUseCases } from '../application/admin-auth.use-cases';

class AdminLoginDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Indique o email.' })
  @MaxLength(254)
  email!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Indique a password.' })
  @MaxLength(128)
  password!: string;
}

class SecondFactorDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  challengeToken!: string;

  @ApiProperty({
    description: 'Código de 6 dígitos da aplicação autenticadora',
  })
  @IsString()
  @IsNotEmpty({ message: 'Indique o código.' })
  @MaxLength(10)
  code!: string;
}

class ActivateDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  token!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(128)
  password!: string;
}

class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Indique a password actual.' })
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(128)
  newPassword!: string;
}

/** UC-A01 a UC-A03 — autenticação e sessões dos administradores. */
@ApiTags('auth')
@Controller('auth/admin')
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthUseCases) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-A01 — email + password (pode pedir o 2FA a seguir)',
  })
  login(@Body() dto: AdminLoginDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.login(dto.email, dto.password, meta);
  }

  @Public()
  @Post('2fa')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-A01 — código OTP (e onboarding do autenticador)',
  })
  secondFactor(@Body() dto: SecondFactorDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.verifySecondFactor(dto.challengeToken, dto.code, meta);
  }

  @Public()
  @Get('activation')
  @ApiQuery({ name: 'token' })
  @ApiOperation({
    summary:
      'UC-19/UC-A02 — validar a ligação de activação ou de nova password',
  })
  activation(@Query('token') token: string) {
    return this.auth.activationInfo(String(token ?? ''));
  }

  @Public()
  @Post('activate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'UC-19/UC-A02 — definir a password' })
  activate(@Body() dto: ActivateDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.activate(dto.token, dto.password, meta);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'UC-A03 — terminar a sessão' })
  async logout(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.auth.logout(admin, meta);
  }

  @Get('me')
  @ApiOperation({ summary: 'Administrador com sessão' })
  me(@CurrentAdmin() admin: AuthenticatedAdmin) {
    return this.auth.me(admin);
  }

  @Post('ping')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'UC-A03 — "Manter sessão activa" (renova a inactividade)',
  })
  ping(@CurrentAdmin() _admin: AuthenticatedAdmin) {
    // O AdminAuthGuard já actualizou a última actividade da sessão.
  }

  @Put('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Alterar a própria password (termina as outras sessões)',
  })
  async changePassword(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: ChangePasswordDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.auth.changePassword(
      admin,
      dto.currentPassword,
      dto.newPassword,
      meta,
    );
  }

  @Get('sessions')
  @ApiOperation({ summary: 'UC-A03 3.1 — as minhas sessões' })
  sessions(@CurrentAdmin() admin: AuthenticatedAdmin) {
    return this.auth.mySessions(admin);
  }

  @Roles('SUPER_ADMIN')
  @Get('sessions/active')
  @ApiOperation({
    summary: 'UC-A03 4.1.1 — sessões activas de todos os administradores',
  })
  activeSessions() {
    return this.auth.activeSessions();
  }

  @Roles('SUPER_ADMIN')
  @Post('sessions/:id/end')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'UC-A03 4.1.2 — forçar o fim de uma sessão' })
  async endSession(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.auth.endSession(id, meta);
  }
}
