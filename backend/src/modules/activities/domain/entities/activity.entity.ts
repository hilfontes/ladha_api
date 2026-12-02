import { FieldErrorCollector } from '@/shared/domain/errors/domain.error';
import { cleanText } from '@/shared/domain/text';
import { Money } from '@/shared/domain/value-objects/money.vo';
import {
  ActivityCategory,
  ActivityEditMode,
  ActivityPublication,
  ActivityStatus,
} from '../enums/activity.enums';
import {
  ActivityNotEditableError,
  InvalidActivityTransitionError,
} from '../errors/activity.errors';

export const ACTIVITY_LIMITS = {
  titleMin: 5,
  titleMax: 120,
  descriptionMax: 5000,
  locationMax: 200,
  cityMax: 120,
  capacityMax: 100_000,
  maxPerPurchaseMax: 100,
  defaultMaxPerPurchase: 10,
  ticketNameMax: 60,
  ticketPriceMax: 100_000_000,
  cancelReasonMin: 10,
  cancelReasonMax: 500,
} as const;

export interface TicketType {
  id: string;
  name: string;
  price: Money;
  /** `null` = sem limite próprio (apenas a lotação total). */
  quantity: number | null;
  /** Só associados `Activo`. */
  membersOnly: boolean;
  /** Só associados "Em dia" (UC-07). */
  requiresDuesUpToDate: boolean;
  /** Desactivado = deixa de estar à venda, sem ser apagado. */
  active: boolean;
  /** Lugares ocupados: reservas + emitidos (contam para a lotação, UC-15). */
  sold: number;
}

export interface ActivityCancellation {
  at: Date;
  byName: string;
  reason: string;
}

export interface ActivityProps {
  id: string;
  title: string;
  category: ActivityCategory;
  /** Formatação simples: **negrito**, listas "- ", [ligações](https://…). */
  description: string;
  /** Datas nulas só em rascunho (UC-13 critério 4). */
  startsAt: Date | null;
  endsAt: Date | null;
  location: string;
  city: string;
  /** Caminho relativo no storage público (ex.: `activities/x.jpg`). */
  posterPath: string | null;
  /** `null` = sem limite. */
  capacity: number | null;
  salesStartAt: Date | null;
  salesEndAt: Date | null;
  maxPerPurchase: number;
  publication: ActivityPublication;
  visibleInPortal: boolean;
  publishedAt: Date | null;
  cancellation: ActivityCancellation | null;
  ticketTypes: TicketType[];
}

export interface TicketTypeInput {
  /** Id de um tipo existente, ou um id novo (gerado pela aplicação). */
  id: string;
  name: string;
  price: Money;
  quantity: number | null;
  membersOnly: boolean;
  requiresDuesUpToDate: boolean;
  active: boolean;
}

/** Campos do formulário ECR-18. */
export interface ActivityInput {
  title: string;
  category: ActivityCategory;
  description: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  location: string | null;
  city: string | null;
  capacity: number | null;
  salesStartAt: Date | null;
  salesEndAt: Date | null;
  maxPerPurchase: number | null;
  visibleInPortal: boolean;
  ticketTypes: TicketTypeInput[];
}

export interface ActivityUpdateResult {
  /** Campos alterados (para a auditoria). */
  changes: string[];
  /** Datas ou local mudaram: os compradores são notificados (UC-13 critério 3). */
  scheduleOrPlaceChanged: boolean;
}

type EditableField = Exclude<
  keyof ActivityProps,
  | 'id'
  | 'publication'
  | 'publishedAt'
  | 'cancellation'
  | 'posterPath'
  | 'ticketTypes'
>;

/** Campos editáveis em cada modo (UC-13 "Regras de Edição"). */
const EDITABLE: Record<ActivityEditMode, readonly EditableField[]> = {
  [ActivityEditMode.FULL]: [
    'title',
    'category',
    'description',
    'startsAt',
    'endsAt',
    'location',
    'city',
    'capacity',
    'salesStartAt',
    'salesEndAt',
    'maxPerPurchase',
    'visibleInPortal',
  ],
  [ActivityEditMode.WITH_SALES]: [
    'description',
    'location',
    'city',
    'startsAt',
    'endsAt',
    'salesEndAt',
    'capacity',
  ],
  [ActivityEditMode.SALES_CLOSED]: ['description', 'location', 'city'],
  [ActivityEditMode.READ_ONLY]: [],
};

const FIELD_LABELS: Record<EditableField, string> = {
  title: 'o título',
  category: 'a categoria',
  description: 'a descrição',
  startsAt: 'a data de início',
  endsAt: 'a data de fim',
  location: 'o local',
  city: 'a morada',
  capacity: 'a lotação',
  salesStartAt: 'o início das vendas',
  salesEndAt: 'o fim das vendas',
  maxPerPurchase: 'o máximo por compra',
  visibleInPortal: 'a visibilidade no portal',
};

export class Activity {
  private constructor(private props: ActivityProps) {}

  static restore(props: ActivityProps): Activity {
    return new Activity({
      ...props,
      ticketTypes: props.ticketTypes.map((type) => ({ ...type })),
    });
  }

  /** UC-13 passo 3 — "Guardar rascunho" (e, com `publish`, "Publicar"). */
  static create(
    id: string,
    input: ActivityInput,
    now: Date,
    publish: boolean,
  ): Activity {
    const activity = new Activity({
      id,
      ...normalizeInput(input),
      posterPath: null,
      publication: ActivityPublication.DRAFT,
      publishedAt: null,
      cancellation: null,
      ticketTypes: input.ticketTypes.map((type) => ({ ...type, sold: 0 })),
    });
    if (publish) {
      activity.publish(now);
    } else {
      activity.validate(now, { publishing: false }).throwIfAny();
    }
    return activity;
  }

  // ─── Leitura ────────────────────────────────────────────────────────────

  get id(): string {
    return this.props.id;
  }
  get title(): string {
    return this.props.title;
  }
  get category(): ActivityCategory {
    return this.props.category;
  }
  get description(): string {
    return this.props.description;
  }
  get startsAt(): Date | null {
    return this.props.startsAt;
  }
  get endsAt(): Date | null {
    return this.props.endsAt;
  }
  get location(): string {
    return this.props.location;
  }
  get city(): string {
    return this.props.city;
  }
  get posterPath(): string | null {
    return this.props.posterPath;
  }
  get capacity(): number | null {
    return this.props.capacity;
  }
  get salesStartAt(): Date | null {
    return this.props.salesStartAt;
  }
  get salesEndAt(): Date | null {
    return this.props.salesEndAt;
  }
  get maxPerPurchase(): number {
    return this.props.maxPerPurchase;
  }
  get publication(): ActivityPublication {
    return this.props.publication;
  }
  get visibleInPortal(): boolean {
    return this.props.visibleInPortal;
  }
  get publishedAt(): Date | null {
    return this.props.publishedAt;
  }
  get cancellation(): ActivityCancellation | null {
    return this.props.cancellation;
  }
  get ticketTypes(): readonly TicketType[] {
    return this.props.ticketTypes;
  }

  ticketType(id: string): TicketType | undefined {
    return this.props.ticketTypes.find((type) => type.id === id);
  }

  ticketsSold(): number {
    return this.props.ticketTypes.reduce((sum, t) => sum + t.sold, 0);
  }

  hasSales(): boolean {
    return this.ticketsSold() > 0;
  }

  ticketsRemaining(): number | null {
    if (this.props.capacity === null) return null;
    return Math.max(0, this.props.capacity - this.ticketsSold());
  }

  /** Disponíveis de um tipo: o mínimo entre a quantidade do tipo e a lotação. */
  remainingFor(type: TicketType): number | null {
    const own =
      type.quantity === null ? null : Math.max(0, type.quantity - type.sold);
    const total = this.ticketsRemaining();
    if (own === null) return total;
    if (total === null) return own;
    return Math.min(own, total);
  }

  isSoldOut(): boolean {
    if (this.ticketsRemaining() === 0) return true;
    const onSale = this.props.ticketTypes.filter((t) => t.active);
    return onSale.length > 0 && onSale.every((t) => this.remainingFor(t) === 0);
  }

  hasTicketSales(): boolean {
    return this.props.ticketTypes.some((type) => type.active);
  }

  /** Preço mais baixo dos ingressos à venda ("a partir de"). */
  lowestPrice(): Money | null {
    const prices = this.props.ticketTypes
      .filter((t) => t.active)
      .map((t) => t.price);
    if (prices.length === 0) return null;
    return prices.reduce((min, price) =>
      price.minorUnits < min.minorUnits ? price : min,
    );
  }

  /** Transições automáticas do UC-13 (derivadas das datas e da lotação). */
  statusAt(now: Date): ActivityStatus {
    switch (this.props.publication) {
      case ActivityPublication.DRAFT:
        return ActivityStatus.DRAFT;
      case ActivityPublication.CANCELLED:
        return ActivityStatus.CANCELLED;
      case ActivityPublication.PUBLISHED: {
        const { endsAt } = this.props;
        if (endsAt && now >= endsAt) return ActivityStatus.COMPLETED;
        if (this.salesEndedAt(now) || this.isSoldOut()) {
          return ActivityStatus.SALES_CLOSED;
        }
        return ActivityStatus.PUBLISHED;
      }
    }
  }

  /** Passou o "Fim das vendas" (encerramento por data ou manual). */
  private salesEndedAt(now: Date): boolean {
    const { salesEndAt } = this.props;
    return salesEndAt !== null && now >= salesEndAt;
  }

  isSalesOpenAt(now: Date): boolean {
    const { salesStartAt } = this.props;
    return (
      this.hasTicketSales() &&
      this.statusAt(now) === ActivityStatus.PUBLISHED &&
      (salesStartAt === null || now >= salesStartAt)
    );
  }

  /**
   * UC-14 passo 2 — o Administrador vende com as vendas abertas; com
   * `doorSale`, também em "Vendas encerradas" (venda à porta), enquanto houver
   * lugares e a actividade não tiver terminado.
   */
  canSellAt(now: Date, options: { doorSale: boolean }): boolean {
    if (this.isSalesOpenAt(now)) return true;
    return (
      options.doorSale &&
      this.hasTicketSales() &&
      this.statusAt(now) === ActivityStatus.SALES_CLOSED &&
      !this.isSoldOut()
    );
  }

  editMode(now: Date): ActivityEditMode {
    const status = this.statusAt(now);
    if (status === ActivityStatus.DRAFT) return ActivityEditMode.FULL;
    if (
      status === ActivityStatus.COMPLETED ||
      status === ActivityStatus.CANCELLED
    ) {
      return ActivityEditMode.READ_ONLY;
    }
    // Esgotada não conta como "vendas encerradas": pode aumentar a lotação.
    if (this.salesEndedAt(now)) return ActivityEditMode.SALES_CLOSED;
    return this.hasSales()
      ? ActivityEditMode.WITH_SALES
      : ActivityEditMode.FULL;
  }

  /** Tipos com vendas: nome, preço e condições ficam fixos. */
  lockedTicketTypeIds(): string[] {
    return this.props.ticketTypes.filter((t) => t.sold > 0).map((t) => t.id);
  }

  canBeDeleted(): boolean {
    return (
      this.props.publication === ActivityPublication.DRAFT && !this.hasSales()
    );
  }

  canBeCancelled(now: Date): boolean {
    const status = this.statusAt(now);
    return (
      status === ActivityStatus.DRAFT ||
      status === ActivityStatus.PUBLISHED ||
      status === ActivityStatus.SALES_CLOSED
    );
  }

  canCloseSales(now: Date): boolean {
    return (
      this.statusAt(now) === ActivityStatus.PUBLISHED && this.hasTicketSales()
    );
  }

  /** Reabrir: vendas encerradas por data e a actividade ainda não começou. */
  canReopenSales(now: Date): boolean {
    const { startsAt } = this.props;
    return (
      this.statusAt(now) === ActivityStatus.SALES_CLOSED &&
      this.salesEndedAt(now) &&
      startsAt !== null &&
      now < startsAt
    );
  }

  // ─── Acções ─────────────────────────────────────────────────────────────

  /** UC-13 — editar, com as regras de cada estado. */
  update(input: ActivityInput, now: Date): ActivityUpdateResult {
    const mode = this.editMode(now);
    if (mode === ActivityEditMode.READ_ONLY) {
      throw new ActivityNotEditableError(
        'Uma actividade realizada ou cancelada já não pode ser alterada.',
      );
    }
    const errors = new FieldErrorCollector();
    const next = normalizeInput(input);
    const allowed = EDITABLE[mode];
    const changes: string[] = [];
    const before = { ...this.props };

    for (const field of Object.keys(FIELD_LABELS) as EditableField[]) {
      if (sameValue(before[field], next[field])) continue;
      if (!allowed.includes(field)) {
        errors.add(field, lockedMessage(field, mode));
        continue;
      }
      changes.push(field);
      (this.props as unknown as Record<string, unknown>)[field] = next[field];
    }

    const typeChanges = this.applyTicketTypes(input.ticketTypes, mode, errors);
    changes.push(...typeChanges);

    // Datas mudaram numa actividade publicada: a nova data tem de ser futura.
    const published = this.props.publication === ActivityPublication.PUBLISHED;
    errors.merge(
      this.validate(now, {
        publishing: false,
        startChanged: published && changes.includes('startsAt'),
      }),
    );
    errors.throwIfAny();

    return {
      changes,
      scheduleOrPlaceChanged: changes.some((field) =>
        ['startsAt', 'endsAt', 'location', 'city'].includes(field),
      ),
    };
  }

  private applyTicketTypes(
    inputs: TicketTypeInput[],
    mode: ActivityEditMode,
    errors: FieldErrorCollector,
  ): string[] {
    const current = new Map(this.props.ticketTypes.map((t) => [t.id, t]));
    const changes: string[] = [];
    const next: TicketType[] = [];

    inputs.forEach((input, index) => {
      const existing = current.get(input.id);
      const key = `ticketTypes.${index}`;
      if (!existing) {
        if (mode === ActivityEditMode.SALES_CLOSED) {
          errors.add(
            'ticketTypes',
            'Com as vendas encerradas não se acrescentam tipos de ingresso.',
          );
          return;
        }
        changes.push(`ticketTypes.${input.name}+`);
        next.push({ ...input, name: input.name.trim(), sold: 0 });
        return;
      }
      const lockedAll = mode === ActivityEditMode.SALES_CLOSED;
      const lockedTerms = existing.sold > 0;
      const updated: TicketType = { ...existing };
      const assign = <K extends keyof TicketTypeInput & keyof TicketType>(
        field: K,
        value: TicketType[K],
        locked: boolean,
        message: string,
      ) => {
        if (sameValue(existing[field], value)) return;
        if (locked) {
          errors.add(`${key}.${field}`, message);
          return;
        }
        updated[field] = value;
        changes.push(`ticketTypes.${existing.name}.${field}`);
      };
      const termsMessage =
        'Este tipo já tem vendas: o nome, o preço e as condições não se alteram.';
      const closedMessage =
        'Com as vendas encerradas os tipos de ingresso não se alteram.';
      const locked = lockedAll || lockedTerms;
      const why = lockedAll ? closedMessage : termsMessage;
      assign('name', input.name.trim(), locked, why);
      assign('price', input.price, locked, why);
      assign('membersOnly', input.membersOnly, locked, why);
      assign('requiresDuesUpToDate', input.requiresDuesUpToDate, locked, why);
      assign('quantity', input.quantity, lockedAll, closedMessage);
      assign('active', input.active, lockedAll, closedMessage);
      next.push(updated);
      current.delete(input.id);
    });

    for (const removed of current.values()) {
      if (removed.sold > 0) {
        errors.add(
          'ticketTypes',
          `O tipo "${removed.name}" já tem vendas: desactive-o em vez de o remover.`,
        );
        next.push(removed);
      } else if (mode === ActivityEditMode.SALES_CLOSED) {
        errors.add(
          'ticketTypes',
          'Com as vendas encerradas os tipos de ingresso não se alteram.',
        );
        next.push(removed);
      } else {
        changes.push(`ticketTypes.${removed.name}-`);
      }
    }
    if (
      next.map((t) => t.id).join() !==
      this.props.ticketTypes.map((t) => t.id).join()
    ) {
      if (!changes.some((c) => c.startsWith('ticketTypes'))) {
        changes.push('ticketTypes.order');
      }
    }
    this.props.ticketTypes = next;
    return changes;
  }

  /** UC-13 passo 3 — "Publicar": visível no portal; vendas a partir do início das vendas. */
  publish(now: Date): void {
    if (this.props.publication !== ActivityPublication.DRAFT) {
      throw new InvalidActivityTransitionError(
        'Só os rascunhos podem ser publicados.',
      );
    }
    // Por omissão: vendas desde a publicação até ao início da actividade.
    this.props.salesStartAt ??= now;
    this.props.salesEndAt ??= this.props.startsAt;
    this.validate(now, { publishing: true }).throwIfAny();
    this.props.publication = ActivityPublication.PUBLISHED;
    this.props.publishedAt = now;
  }

  /** "Encerrar vendas" — o fim das vendas passa a ser agora. */
  closeSales(now: Date): void {
    if (!this.canCloseSales(now)) {
      throw new InvalidActivityTransitionError(
        'Só se encerram as vendas de uma actividade publicada com vendas abertas.',
      );
    }
    this.props.salesEndAt = now;
    if (this.props.salesStartAt && this.props.salesStartAt > now) {
      this.props.salesStartAt = now;
    }
  }

  /** "Reabrir vendas" (só se a actividade ainda não começou). */
  reopenSales(now: Date, until: Date | null): void {
    if (!this.canReopenSales(now)) {
      throw new InvalidActivityTransitionError(
        'Só se reabrem as vendas encerradas de uma actividade que ainda não começou.',
      );
    }
    const end = until ?? this.props.startsAt!;
    const errors = new FieldErrorCollector();
    errors.check(
      end > now,
      'salesEndAt',
      'O novo fim das vendas tem de ser futuro.',
    );
    errors.check(
      end <= this.props.endsAt!,
      'salesEndAt',
      'O fim das vendas não pode ser depois do fim da actividade.',
    );
    errors.throwIfAny();
    this.props.salesEndAt = end;
  }

  /** UC-16 passo 4 — passa a `Cancelada` e fecha as vendas. */
  cancel(byName: string, reason: string, now: Date): void {
    if (!this.canBeCancelled(now)) {
      throw new InvalidActivityTransitionError(
        this.props.publication === ActivityPublication.CANCELLED
          ? 'Esta actividade já foi cancelada.'
          : 'Uma actividade realizada já não pode ser cancelada.',
      );
    }
    const text = cleanText(reason);
    const errors = new FieldErrorCollector();
    errors.check(
      (text?.length ?? 0) >= ACTIVITY_LIMITS.cancelReasonMin,
      'reason',
      `Indique o motivo do cancelamento (mínimo ${ACTIVITY_LIMITS.cancelReasonMin} caracteres) — será comunicado aos compradores.`,
    );
    errors.check(
      (text?.length ?? 0) <= ACTIVITY_LIMITS.cancelReasonMax,
      'reason',
      `O motivo tem no máximo ${ACTIVITY_LIMITS.cancelReasonMax} caracteres.`,
    );
    errors.throwIfAny();
    this.props.publication = ActivityPublication.CANCELLED;
    this.props.cancellation = { at: now, byName, reason: text! };
  }

  /** UC-13 critério 4 — rascunho com os mesmos dados, sem datas e sem vendas. */
  duplicate(newId: string, newTypeIds: string[]): Activity {
    const suffix = ' (cópia)';
    const title =
      this.props.title.length + suffix.length <= ACTIVITY_LIMITS.titleMax
        ? `${this.props.title}${suffix}`
        : this.props.title;
    return new Activity({
      ...this.props,
      id: newId,
      title,
      startsAt: null,
      endsAt: null,
      salesStartAt: null,
      salesEndAt: null,
      publication: ActivityPublication.DRAFT,
      publishedAt: null,
      cancellation: null,
      ticketTypes: this.props.ticketTypes.map((type, index) => ({
        ...type,
        id: newTypeIds[index],
        sold: 0,
      })),
    });
  }

  setPoster(path: string | null, now: Date): void {
    if (this.editMode(now) === ActivityEditMode.READ_ONLY) {
      throw new ActivityNotEditableError();
    }
    this.props.posterPath = path;
  }

  // ─── Validação ──────────────────────────────────────────────────────────

  /**
   * Regras dos campos. Num rascunho só o título e a categoria são
   * obrigatórios; ao publicar (ou já publicada), todos os do ECR-18.
   */
  private validate(
    now: Date,
    options: { publishing: boolean; startChanged?: boolean },
  ): FieldErrorCollector {
    const p = this.props;
    const errors = new FieldErrorCollector();
    const complete =
      options.publishing || p.publication !== ActivityPublication.DRAFT;
    const L = ACTIVITY_LIMITS;

    errors.check(
      p.title.length >= L.titleMin && p.title.length <= L.titleMax,
      'title',
      `O título tem de ${L.titleMin} a ${L.titleMax} caracteres.`,
    );
    errors.check(
      p.description.length <= L.descriptionMax,
      'description',
      `A descrição tem no máximo ${L.descriptionMax} caracteres.`,
    );
    errors.check(
      p.location.length <= L.locationMax,
      'location',
      `O local tem no máximo ${L.locationMax} caracteres.`,
    );
    errors.check(
      p.city.length <= L.cityMax,
      'city',
      `A morada tem no máximo ${L.cityMax} caracteres.`,
    );
    if (complete) {
      errors.check(
        p.description !== '',
        'description',
        'Descreva a actividade.',
      );
      errors.check(p.location !== '', 'location', 'Indique o local.');
      errors.check(p.city !== '', 'city', 'Indique a morada.');
      errors.check(p.startsAt !== null, 'startsAt', 'Indique o início.');
      errors.check(p.endsAt !== null, 'endsAt', 'Indique o fim.');
      errors.check(
        p.salesStartAt !== null,
        'salesStartAt',
        'Indique o início das vendas.',
      );
      errors.check(
        p.salesEndAt !== null,
        'salesEndAt',
        'Indique o fim das vendas.',
      );
    }
    if ((options.publishing || options.startChanged) && p.startsAt) {
      errors.check(
        p.startsAt > now,
        'startsAt',
        'A actividade tem de começar no futuro.',
      );
    }
    if (p.startsAt && p.endsAt) {
      errors.check(
        p.endsAt > p.startsAt,
        'endsAt',
        'O fim tem de ser depois do início.',
      );
    }
    if (p.salesStartAt && p.salesEndAt) {
      errors.check(
        p.salesEndAt > p.salesStartAt,
        'salesEndAt',
        'O fim das vendas tem de ser depois do início das vendas.',
      );
    }
    if (p.salesEndAt && p.endsAt) {
      errors.check(
        p.salesEndAt <= p.endsAt,
        'salesEndAt',
        'O fim das vendas não pode ser depois do fim da actividade.',
      );
    }
    errors.check(
      Number.isInteger(p.maxPerPurchase) &&
        p.maxPerPurchase >= 1 &&
        p.maxPerPurchase <= L.maxPerPurchaseMax,
      'maxPerPurchase',
      `O máximo por compra é um número de 1 a ${L.maxPerPurchaseMax}.`,
    );
    if (p.capacity !== null) {
      const sold = this.ticketsSold();
      errors.check(
        Number.isInteger(p.capacity) &&
          p.capacity >= 1 &&
          p.capacity <= L.capacityMax,
        'capacity',
        `A lotação é um número de 1 a ${L.capacityMax} (vazio = sem limite).`,
      );
      errors.check(
        p.capacity >= sold,
        'capacity',
        `A lotação não pode ser inferior aos ${sold} ingressos já vendidos ou reservados.`,
      );
      const typed = p.ticketTypes
        .filter((t) => t.quantity !== null)
        .reduce((sum, t) => sum + (t.quantity ?? 0), 0);
      errors.check(
        typed <= p.capacity,
        'ticketTypes',
        `A soma das quantidades dos tipos (${typed}) excede a lotação total (${p.capacity}).`,
      );
    }

    if (complete) {
      errors.check(
        p.ticketTypes.some((t) => t.active),
        'ticketTypes',
        'Acrescente pelo menos um tipo de ingresso activo (preço 0 = gratuito).',
      );
    }
    const names = new Set<string>();
    p.ticketTypes.forEach((type, index) => {
      const key = `ticketTypes.${index}`;
      const name = type.name.trim();
      errors.check(
        name.length >= 1 && name.length <= L.ticketNameMax,
        `${key}.name`,
        `O nome tem de 1 a ${L.ticketNameMax} caracteres.`,
      );
      const normalized = name.toLocaleLowerCase('pt');
      errors.check(
        !names.has(normalized),
        `${key}.name`,
        'Já existe um tipo de ingresso com este nome.',
      );
      names.add(normalized);
      errors.check(
        !type.price.isNegative() && type.price.toKwanza() <= L.ticketPriceMax,
        `${key}.price`,
        'O preço tem de ser 0 Kz ou mais.',
      );
      if (type.quantity !== null) {
        errors.check(
          Number.isInteger(type.quantity) && type.quantity >= 1,
          `${key}.quantity`,
          'A quantidade é um número inteiro positivo (vazio = sem limite).',
        );
        errors.check(
          type.quantity >= type.sold,
          `${key}.quantity`,
          `Já há ${type.sold} vendidos ou reservados deste tipo.`,
        );
      }
    });
    return errors;
  }
}

function normalizeInput(
  input: ActivityInput,
): Omit<
  ActivityProps,
  | 'id'
  | 'posterPath'
  | 'publication'
  | 'publishedAt'
  | 'cancellation'
  | 'ticketTypes'
> {
  return {
    title: input.title.trim(),
    category: input.category,
    description: (input.description ?? '').trim(),
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    location: cleanText(input.location) ?? '',
    city: cleanText(input.city) ?? '',
    capacity: input.capacity,
    salesStartAt: input.salesStartAt,
    salesEndAt: input.salesEndAt,
    maxPerPurchase:
      input.maxPerPurchase ?? ACTIVITY_LIMITS.defaultMaxPerPurchase,
    visibleInPortal: input.visibleInPortal,
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return (
      a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
    );
  }
  if (a instanceof Money || b instanceof Money) {
    return a instanceof Money && b instanceof Money && a.equals(b);
  }
  return a === b;
}

function lockedMessage(field: EditableField, mode: ActivityEditMode): string {
  const label = FIELD_LABELS[field];
  return mode === ActivityEditMode.SALES_CLOSED
    ? `Com as vendas encerradas não se altera ${label} (reabra as vendas primeiro).`
    : `Depois de haver vendas não se altera ${label}.`;
}
