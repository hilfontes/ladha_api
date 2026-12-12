import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PaginatedResponse } from '@/shared/application/pagination';
import type { RequestMeta } from '@/shared/application/request-meta';
import { ReqMeta } from '@/shared/presentation/decorators/request-meta.decorator';
import {
  ActivityInputDto,
  CreateActivityDto,
  FeaturedActivitiesQueryDto,
  ListActivitiesQueryDto,
  PublishActivityDto,
  ReopenSalesDto,
} from '../../application/dtos/activities-query.dto';
import {
  ActivityDetailDto,
  ActivityListItemDto,
  ActivityResponseDto,
  ActivitySaveResultDto,
  PaginatedActivitiesResponseDto,
} from '../../application/dtos/activity-response.dto';
import { GetActivityUseCase } from '../../application/use-cases/get-activity/get-activity.use-case';
import { GetFeaturedActivitiesUseCase } from '../../application/use-cases/get-featured-activities/get-featured-activities.use-case';
import { GetPublicCarouselUseCase } from '../../application/use-cases/get-featured-activities/get-public-carousel.use-case';
import { PublicActivityDto } from '../../application/dtos/public-activity.dto';
import { Public } from '@/shared/presentation/decorators/auth.decorators';
import { ListActivitiesUseCase } from '../../application/use-cases/list-activities/list-activities.use-case';
import {
  ChangeActivityPosterUseCase,
  CloseSalesUseCase,
  CreateActivityUseCase,
  DeleteActivityUseCase,
  DuplicateActivityUseCase,
  MAX_POSTER_BYTES,
  PublishActivityUseCase,
  ReopenSalesUseCase,
  UpdateActivityUseCase,
} from '../../application/use-cases/manage-activity/manage-activity.use-cases';

const UUID = new ParseUUIDPipe({ version: '4' });

// TODO(UC-A01): JwtAuthGuard + RolesGuard (Administrador).
@ApiTags('activities')
@Controller('activities')
export class ActivitiesController {
  constructor(
    private readonly listActivities: ListActivitiesUseCase,
    private readonly getFeaturedActivities: GetFeaturedActivitiesUseCase,
    private readonly getPublicCarousel: GetPublicCarouselUseCase,
    private readonly getActivity: GetActivityUseCase,
    private readonly createActivity: CreateActivityUseCase,
    private readonly updateActivity: UpdateActivityUseCase,
    private readonly publishActivity: PublishActivityUseCase,
    private readonly closeSales: CloseSalesUseCase,
    private readonly reopenSales: ReopenSalesUseCase,
    private readonly duplicateActivity: DuplicateActivityUseCase,
    private readonly deleteActivity: DeleteActivityUseCase,
    private readonly changePoster: ChangeActivityPosterUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'UC-13 — lista de actividades (ECR-17): estado, categoria, período',
  })
  @ApiOkResponse({ type: PaginatedActivitiesResponseDto })
  list(
    @Query() query: ListActivitiesQueryDto,
  ): Promise<PaginatedResponse<ActivityListItemDto>> {
    return this.listActivities.execute(query);
  }

  @Get('featured')
  @ApiOperation({
    summary:
      'Actividades em destaque (próximas e realizadas recentemente) — carrossel',
  })
  @ApiOkResponse({ type: ActivityResponseDto, isArray: true })
  featured(
    @Query() query: FeaturedActivitiesQueryDto,
  ): Promise<ActivityResponseDto[]> {
    return this.getFeaturedActivities.execute(query.limit);
  }

  @Public()
  @Get('carousel')
  @ApiOperation({
    summary:
      'Site público — actividades do carrossel (em destaque e com cartaz; dados públicos)',
  })
  @ApiOkResponse({ type: PublicActivityDto, isArray: true })
  carousel(): Promise<PublicActivityDto[]> {
    return this.getPublicCarousel.execute();
  }

  @Post()
  @ApiOperation({
    summary: 'UC-13 — nova actividade: rascunho ou publicada (`publish`)',
  })
  @ApiCreatedResponse({ type: ActivityDetailDto })
  create(
    @Body() dto: CreateActivityDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    return this.createActivity.execute(dto, meta);
  }

  @Get(':id')
  @ApiOperation({ summary: 'UC-13 — detalhe da actividade (ECR-19)' })
  @ApiOkResponse({ type: ActivityDetailDto })
  @ApiNotFoundResponse({ description: 'Actividade não encontrada' })
  findOne(@Param('id') id: string): Promise<ActivityDetailDto> {
    // Sem ParseUUIDPipe: um id inválido dá 404 (como uma actividade inexistente).
    return this.getActivity.execute(id);
  }

  @Put(':id')
  @ApiOperation({
    summary:
      'UC-13 — editar (regras por estado); devolve o aviso de notificação dos compradores',
  })
  @ApiOkResponse({ type: ActivitySaveResultDto })
  update(
    @Param('id', UUID) id: string,
    @Body() dto: ActivityInputDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ActivitySaveResultDto> {
    return this.updateActivity.execute(id, dto, meta);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'UC-13 — eliminar um rascunho' })
  @ApiNoContentResponse()
  async remove(
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.deleteActivity.execute(id, meta);
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-13 — publicar (opcionalmente notifica os associados)',
  })
  @ApiOkResponse({ type: ActivityDetailDto })
  publish(
    @Param('id', UUID) id: string,
    @Body() dto: PublishActivityDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    return this.publishActivity.execute(id, dto, meta);
  }

  @Post(':id/close-sales')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'UC-13 — encerrar vendas' })
  @ApiOkResponse({ type: ActivityDetailDto })
  close(
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    return this.closeSales.execute(id, meta);
  }

  @Post(':id/reopen-sales')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'UC-13 — reabrir vendas (só se a actividade ainda não começou)',
  })
  @ApiOkResponse({ type: ActivityDetailDto })
  reopen(
    @Param('id', UUID) id: string,
    @Body() dto: ReopenSalesDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    return this.reopenSales.execute(id, dto, meta);
  }

  @Post(':id/duplicate')
  @ApiOperation({
    summary: 'UC-13 critério 4 — duplicar (rascunho sem datas e sem vendas)',
  })
  @ApiCreatedResponse({ type: ActivityDetailDto })
  duplicate(
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    return this.duplicateActivity.execute(id, meta);
  }

  @Post(':id/poster')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('poster', {
      limits: { fileSize: MAX_POSTER_BYTES, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { poster: { type: 'string', format: 'binary' } },
      required: ['poster'],
    },
  })
  @ApiOperation({ summary: 'UC-13 — cartaz (JPG/PNG até 5 MB)' })
  @ApiOkResponse({ type: ActivityDetailDto })
  setPoster(
    @Param('id', UUID) id: string,
    @UploadedFile() poster: Express.Multer.File | undefined,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    return this.changePoster.execute(id, poster ?? null, meta);
  }

  @Delete(':id/poster')
  @ApiOperation({ summary: 'UC-13 — remover o cartaz' })
  @ApiOkResponse({ type: ActivityDetailDto })
  removePoster(
    @Param('id', UUID) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    return this.changePoster.execute(id, null, meta);
  }
}
