import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import {
  IMAGE_PROCESSOR,
  type IImageProcessor,
} from '@/shared/application/ports/image-processor.port';
import {
  type INotifier,
  NOTIFIER,
} from '@/shared/application/ports/notifier.port';
import { RequestMeta } from '@/shared/application/request-meta';
import { DomainValidationError } from '@/shared/domain/errors/domain.error';
import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  Activity,
  ActivityInput,
} from '../../../domain/entities/activity.entity';
import { InvalidActivityTransitionError } from '../../../domain/errors/activity.errors';
import {
  ACTIVITY_REPOSITORY,
  type IActivityRepository,
} from '../../../domain/interfaces/activity-repository.interface';
import { ACTIVITY_ENTITY } from '../../activity-labels';
import {
  ActivityInputDto,
  CreateActivityDto,
  PublishActivityDto,
  ReopenSalesDto,
} from '../../dtos/activities-query.dto';
import {
  ActivityDetailDto,
  ActivitySaveResultDto,
} from '../../dtos/activity-response.dto';
import {
  type IPosterStorage,
  POSTER_STORAGE,
} from '../../ports/poster-storage.port';
import { ActivityDetailLoader } from '../../services/activity-detail.loader';

/** UC-13: cartaz JPG/PNG até 5 MB. */
export const MAX_POSTER_BYTES = 5 * 1024 * 1024;

const toDate = (value: string | null | undefined): Date | null =>
  value ? new Date(value) : null;

/** DTO → entrada do domínio (tipos novos recebem um id aqui). */
export function toActivityInput(dto: ActivityInputDto): ActivityInput {
  return {
    title: dto.title,
    category: dto.category,
    description: dto.description ?? null,
    startsAt: toDate(dto.startsAt),
    endsAt: toDate(dto.endsAt),
    location: dto.location ?? null,
    city: dto.city ?? null,
    capacity: dto.capacity ?? null,
    salesStartAt: toDate(dto.salesStartAt),
    salesEndAt: toDate(dto.salesEndAt),
    maxPerPurchase: dto.maxPerPurchase ?? null,
    visibleInPortal: dto.visibleInPortal,
    ticketTypes: dto.ticketTypes.map((type) => ({
      id: type.id ?? randomUUID(),
      name: type.name,
      price: Money.fromKwanza(type.price),
      quantity: type.quantity ?? null,
      membersOnly: type.membersOnly,
      requiresDuesUpToDate: type.requiresDuesUpToDate,
      active: type.active,
    })),
  };
}

/** Base comum: repositório, auditoria, notificações e detalhe. */
abstract class ActivityCommand {
  protected readonly logger = new Logger(this.constructor.name);

  constructor(
    @Inject(ACTIVITY_REPOSITORY)
    protected readonly activities: IActivityRepository,
    @Inject(AUDIT_TRAIL) protected readonly audit: IAuditTrail,
    @Inject(NOTIFIER) protected readonly notifier: INotifier,
    @Inject(CLOCK) protected readonly clock: IClock,
    protected readonly loader: ActivityDetailLoader,
  ) {}

  protected record(
    action: string,
    activity: Activity,
    meta: RequestMeta,
    details: Record<string, unknown> = {},
  ): Promise<void> {
    return this.audit.record({
      action,
      entityType: ACTIVITY_ENTITY,
      entityId: activity.id,
      meta,
      details: { title: activity.title, ...details },
    });
  }

  protected notifyPublished(activity: Activity, notifyMembers: boolean) {
    return this.notifier
      .notify({
        type: 'ACTIVITY_PUBLISHED',
        activityId: activity.id,
        notifyMembers,
      })
      .catch((error: unknown) =>
        this.logger.warn(`Notification failed: ${String(error)}`),
      );
  }
}

/** UC-13 — Nova actividade: "Guardar rascunho" ou "Publicar". */
@Injectable()
export class CreateActivityUseCase extends ActivityCommand {
  async execute(
    dto: CreateActivityDto,
    meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    const now = this.clock.now();
    const activity = Activity.create(
      randomUUID(),
      toActivityInput(dto),
      now,
      dto.publish,
    );
    await this.activities.create(activity);
    await this.record('ACTIVITY_CREATED', activity, meta, {
      ticketTypes: activity.ticketTypes.map((t) => t.name),
    });
    if (dto.publish) {
      await this.record('ACTIVITY_PUBLISHED', activity, meta, {
        notifyMembers: dto.notifyMembers ?? false,
      });
      await this.notifyPublished(activity, dto.notifyMembers ?? false);
    }
    return this.loader.detail(activity.id);
  }
}

/** UC-13 — Editar, com as regras de cada estado; avisa os compradores. */
@Injectable()
export class UpdateActivityUseCase extends ActivityCommand {
  async execute(
    id: string,
    dto: ActivityInputDto,
    meta: RequestMeta,
  ): Promise<ActivitySaveResultDto> {
    const activity = await this.loader.load(id);
    const { changes, scheduleOrPlaceChanged } = activity.update(
      toActivityInput(dto),
      this.clock.now(),
    );
    if (changes.length === 0) {
      return { activity: await this.loader.detail(id), warning: null };
    }
    await this.activities.save(activity);
    await this.record('ACTIVITY_UPDATED', activity, meta, { changes });

    let warning: string | null = null;
    if (scheduleOrPlaceChanged) {
      const buyers = await this.loader.buyers(id);
      if (buyers > 0) {
        // UC-13 critério 3 — os compradores são notificados (UC-18).
        warning = `${buyers} comprador${buyers === 1 ? '' : 'es'} ${buyers === 1 ? 'será notificado' : 'serão notificados'} da alteração.`;
        await this.notifier
          .notify({
            type: 'ACTIVITY_CHANGED',
            activityId: id,
            buyers,
            changes: changes.filter((c) =>
              ['startsAt', 'endsAt', 'location', 'city'].includes(c),
            ),
          })
          .catch((error: unknown) =>
            this.logger.warn(`Notification failed: ${String(error)}`),
          );
      }
    }
    return { activity: await this.loader.detail(id), warning };
  }
}

/** UC-13 — Publicar um rascunho. */
@Injectable()
export class PublishActivityUseCase extends ActivityCommand {
  async execute(
    id: string,
    dto: PublishActivityDto,
    meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    const activity = await this.loader.load(id);
    activity.publish(this.clock.now());
    await this.activities.save(activity);
    await this.record('ACTIVITY_PUBLISHED', activity, meta, {
      notifyMembers: dto.notifyMembers ?? false,
    });
    await this.notifyPublished(activity, dto.notifyMembers ?? false);
    return this.loader.detail(id);
  }
}

/** UC-13 — Encerrar vendas. */
@Injectable()
export class CloseSalesUseCase extends ActivityCommand {
  async execute(id: string, meta: RequestMeta): Promise<ActivityDetailDto> {
    const activity = await this.loader.load(id);
    activity.closeSales(this.clock.now());
    await this.activities.save(activity);
    await this.record('ACTIVITY_SALES_CLOSED', activity, meta);
    return this.loader.detail(id);
  }
}

/** UC-13 — Reabrir vendas (se a actividade ainda não começou). */
@Injectable()
export class ReopenSalesUseCase extends ActivityCommand {
  async execute(
    id: string,
    dto: ReopenSalesDto,
    meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    const activity = await this.loader.load(id);
    activity.reopenSales(this.clock.now(), toDate(dto.until));
    await this.activities.save(activity);
    await this.record('ACTIVITY_SALES_REOPENED', activity, meta, {
      salesEndAt: activity.salesEndAt?.toISOString() ?? null,
    });
    return this.loader.detail(id);
  }
}

/** UC-13 critério 4 — Duplicar: rascunho sem datas e sem vendas. */
@Injectable()
export class DuplicateActivityUseCase extends ActivityCommand {
  async execute(id: string, meta: RequestMeta): Promise<ActivityDetailDto> {
    const original = await this.loader.load(id);
    const copy = original.duplicate(
      randomUUID(),
      original.ticketTypes.map(() => randomUUID()),
    );
    await this.activities.create(copy);
    await this.record('ACTIVITY_DUPLICATED', copy, meta, {
      duplicatedFrom: original.id,
    });
    return this.loader.detail(copy.id);
  }
}

/** UC-13 — Eliminar (só rascunhos sem vendas; as outras cancelam-se, UC-16). */
@Injectable()
export class DeleteActivityUseCase extends ActivityCommand {
  constructor(
    @Inject(ACTIVITY_REPOSITORY) activities: IActivityRepository,
    @Inject(AUDIT_TRAIL) audit: IAuditTrail,
    @Inject(NOTIFIER) notifier: INotifier,
    @Inject(CLOCK) clock: IClock,
    loader: ActivityDetailLoader,
    @Inject(POSTER_STORAGE) private readonly posters: IPosterStorage,
  ) {
    super(activities, audit, notifier, clock, loader);
  }

  async execute(id: string, meta: RequestMeta): Promise<void> {
    const activity = await this.loader.load(id);
    if (!activity.canBeDeleted()) {
      throw new InvalidActivityTransitionError(
        'Só um rascunho pode ser eliminado. Uma actividade publicada cancela-se (UC-16).',
      );
    }
    await this.activities.delete(id);
    if (activity.posterPath) {
      await this.posters
        .delete(activity.posterPath)
        .catch((error: unknown) =>
          this.logger.warn(`Could not delete poster: ${String(error)}`),
        );
    }
    await this.record('ACTIVITY_DELETED', activity, meta);
  }
}

export interface UploadedPoster {
  buffer: Buffer;
  size: number;
}

/** UC-13 — Cartaz (JPG/PNG até 5 MB, tipo detectado pelo conteúdo). */
@Injectable()
export class ChangeActivityPosterUseCase extends ActivityCommand {
  constructor(
    @Inject(ACTIVITY_REPOSITORY) activities: IActivityRepository,
    @Inject(AUDIT_TRAIL) audit: IAuditTrail,
    @Inject(NOTIFIER) notifier: INotifier,
    @Inject(CLOCK) clock: IClock,
    loader: ActivityDetailLoader,
    @Inject(POSTER_STORAGE) private readonly posters: IPosterStorage,
    @Inject(IMAGE_PROCESSOR) private readonly images: IImageProcessor,
  ) {
    super(activities, audit, notifier, clock, loader);
  }

  async execute(
    id: string,
    file: UploadedPoster | null,
    meta: RequestMeta,
  ): Promise<ActivityDetailDto> {
    const activity = await this.loader.load(id);
    const previous = activity.posterPath;
    let path: string | null = null;
    if (file) {
      const extension = await this.validate(file);
      path = await this.posters.save(id, file.buffer, extension);
    }
    try {
      activity.setPoster(path, this.clock.now());
      await this.activities.save(activity);
    } catch (error) {
      if (path) await this.posters.delete(path).catch(() => undefined);
      throw error;
    }
    if (previous) {
      await this.posters
        .delete(previous)
        .catch((error: unknown) =>
          this.logger.warn(`Could not delete poster: ${String(error)}`),
        );
    }
    await this.record(
      path ? 'ACTIVITY_POSTER_CHANGED' : 'ACTIVITY_POSTER_REMOVED',
      activity,
      meta,
    );
    return this.loader.detail(id);
  }

  private async validate(file: UploadedPoster): Promise<'jpg' | 'png'> {
    const fail = (message: string) =>
      new DomainValidationError({ poster: [message] });
    if (file.size === 0) throw fail('O ficheiro do cartaz está vazio.');
    if (file.size > MAX_POSTER_BYTES) {
      throw fail('O cartaz não pode ter mais de 5 MB.');
    }
    const format = await this.images.detectFormat(file.buffer);
    if (format === 'jpeg') return 'jpg';
    if (format === 'png') return 'png';
    throw fail('O cartaz tem de ser uma imagem JPG ou PNG.');
  }
}
