import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_TRAIL,
  type IAuditTrail,
} from '@/shared/application/ports/audit-trail.port';
import { CLOCK, type IClock } from '@/shared/application/ports/clock.port';
import {
  FILE_STORAGE,
  type IFileStorage,
  StoredFile,
} from '@/shared/application/ports/file-storage.port';
import {
  IMAGE_PROCESSOR,
  type IImageProcessor,
} from '@/shared/application/ports/image-processor.port';
import {
  type ISettingsStore,
  SETTINGS_STORE,
} from '@/shared/application/ports/settings-store.port';
import { RequestMeta } from '@/shared/application/request-meta';
import {
  DomainValidationError,
  EntityNotFoundError,
} from '@/shared/domain/errors/domain.error';
import {
  BillingConfig,
  SECURITY_PARAMETERS,
  SettingsKey,
  SystemParameters,
} from '@/shared/domain/settings';
import { cleanText } from '@/shared/domain/text';
import { YearMonth } from '@/shared/domain/value-objects/year-month.vo';
import { ACTIVITY_LABELS } from '@/modules/activities/application/activity-labels';
import { MEMBER_LABELS } from '@/modules/members/application/member-labels';
import { MemberStatus } from '@/modules/members/domain/enums/member-status.enum';
import {
  type IMemberRepository,
  MEMBER_REPOSITORY,
} from '@/modules/members/domain/interfaces/member-repository.interface';
import { PAYMENT_LABELS } from '@/modules/payments/application/payment-labels';
import {
  diffObjects,
  FeeTableInput,
  validateBankAccount,
  validateBillingConfig,
  validateFeeTable,
  validateOrganization,
  validateSiteContent,
  validateSystemParameters,
  validateTerms,
} from '../domain/settings-rules';
import {
  BankAccountRecord,
  SettingsAdminRepository,
  TermsRecord,
} from '../infrastructure/settings-admin.prisma-repository';
import {
  BankAccountDto,
  BillingConfigDto,
  MunicipalityDto,
  OrganizationDto,
  PublishTermsDto,
  SiteContentDto,
  SystemParametersDto,
} from './dtos/settings-input.dto';

const SETTINGS_ENTITY = 'SETTINGS';
const MAX_LOGO_BYTES = 1024 * 1024;

/** Base: auditoria e "quem alterou" (UC-06 regra 5, UC-19 critério 1). */
abstract class SettingsCommand {
  constructor(
    @Inject(SETTINGS_STORE) protected readonly store: ISettingsStore,
    @Inject(AUDIT_TRAIL) protected readonly audit: IAuditTrail,
    @Inject(CLOCK) protected readonly clock: IClock,
  ) {}

  protected record(
    action: string,
    entityId: string,
    meta: RequestMeta,
    details: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.record({
      action,
      entityType: SETTINGS_ENTITY,
      entityId,
      meta,
      details,
    });
  }

  protected updated(key: SettingsKey) {
    const info = this.store.updatedInfo(key);
    return info ? { at: info.at.toISOString(), by: info.by } : null;
  }

  protected currentMonth(): YearMonth {
    return YearMonth.fromDate(this.clock.now());
  }
}

// ─── UC-06 — Jóia e Quotas ──────────────────────────────────────────────────

export interface FeeTableView {
  id: string;
  validFrom: string;
  joiningFee: number;
  monthlyDue: { WORKER: number; STUDENT: number; OTHER: number };
  createdAt: string;
  createdBy: string;
  /** Em vigor, futura ou anterior. */
  state: 'CURRENT' | 'FUTURE' | 'PAST';
}

@Injectable()
export class BillingSettingsUseCases extends SettingsCommand {
  constructor(
    @Inject(SETTINGS_STORE) store: ISettingsStore,
    @Inject(AUDIT_TRAIL) audit: IAuditTrail,
    @Inject(CLOCK) clock: IClock,
    private readonly repo: SettingsAdminRepository,
    @Inject(MEMBER_REPOSITORY) private readonly members: IMemberRepository,
  ) {
    super(store, audit, clock);
  }

  /** ECR-08 — tabela em vigor, histórico, parâmetros e contas. */
  async get() {
    const [tables, accounts] = await Promise.all([
      this.repo.feeTables(),
      this.repo.bankAccounts(),
    ]);
    const current = this.currentMonth();
    // A tabela em vigor é a mais recente com início ≤ mês corrente.
    const inForce = tables.find((t) => !t.validFrom.isAfter(current));
    const views: FeeTableView[] = tables.map((t) => ({
      id: t.id,
      validFrom: t.validFrom.toString(),
      joiningFee: t.joiningFee,
      monthlyDue: t.monthlyDue,
      createdAt: t.createdAt.toISOString(),
      createdBy: t.createdByName,
      state: t.validFrom.isAfter(current)
        ? 'FUTURE'
        : t.id === inForce?.id
          ? 'CURRENT'
          : 'PAST',
    }));
    return {
      config: this.store.billing(),
      updated: this.updated('billing'),
      feeTables: views,
      bankAccounts: accounts,
      currentMonth: current.toString(),
      // TODO(UC-A01): false para o perfil Administrador (só consulta).
      canEdit: true,
    };
  }

  /** ECR-08a passo 4 — impacto: associados com quotas em aberto abrangidas. */
  async preview(input: FeeTableInput) {
    const month = validateFeeTable(input, this.currentMonth());
    const lastPayable = this.currentMonth().addMonths(
      this.store.billing().maxAdvanceMonths,
    );
    const records = await this.members.findAllMatching({});
    let affected = 0;
    let openMonths = 0;
    for (const { member } of records) {
      if (member.status === MemberStatus.INACTIVE) continue;
      let open = 0;
      for (let m = month; !m.isAfter(lastPayable); m = m.addMonths(1)) {
        if (
          !m.isBefore(member.admissionMonth) &&
          member.dueMonthState(m) === 'OPEN'
        ) {
          open += 1;
        }
      }
      if (open > 0) affected += 1;
      openMonths += open;
    }
    const [year, mm] = month.toString().split('-');
    return {
      validFrom: month.toString(),
      affectedMembers: affected,
      openMonths,
      until: lastPayable.toString(),
      message: `Quotas em aberto a partir de ${mm}/${year} serão calculadas com o novo valor: ${affected} associado${affected === 1 ? '' : 's'} afectado${affected === 1 ? '' : 's'}. As quotas pagas ou pendentes não mudam de valor.`,
    };
  }

  /** UC-06 passo 5 — grava a tabela (as quotas em aberto usam-na a partir do mês de início). */
  async createFeeTable(input: FeeTableInput, meta: RequestMeta) {
    const impact = await this.preview(input);
    const month = validateFeeTable(input, this.currentMonth());
    const id = await this.repo.createFeeTable(month, input, meta.actorName);
    await this.record('FEE_TABLE_CREATED', id, meta, {
      validFrom: month.toString(),
      joiningFee: input.joiningFee,
      monthlyDue: input.monthlyDue,
      affectedMembers: impact.affectedMembers,
    });
    return this.get();
  }

  /** Só as tabelas futuras (ainda sem vigência) se eliminam. */
  async deleteFeeTable(id: string, meta: RequestMeta) {
    const table = (await this.repo.feeTables()).find((t) => t.id === id);
    if (!table) throw new EntityNotFoundError('FeeTable', id);
    if (!table.validFrom.isAfter(this.currentMonth())) {
      throw new DomainValidationError({
        validFrom: [
          'Só se eliminam tabelas futuras. Para mudar os valores, crie uma nova tabela.',
        ],
      });
    }
    await this.repo.deleteFeeTable(id);
    await this.record('FEE_TABLE_DELETED', id, meta, {
      validFrom: table.validFrom.toString(),
      joiningFee: table.joiningFee,
      monthlyDue: table.monthlyDue,
    });
    return this.get();
  }

  async updateConfig(dto: BillingConfigDto, meta: RequestMeta) {
    const before = this.store.billing();
    const next: BillingConfig = validateBillingConfig({
      ...dto,
      // `months` é fixo por periodicidade (o domínio repõe-no).
      periodicities: dto.periodicities.map((p) => ({ ...p, months: 0 })),
      multicaixaExpressNumber: dto.multicaixaExpressNumber ?? null,
    });
    await this.assertAccountsForBankMethods(next.activeMethods);
    const changes = diffObjects(before, next);
    if (changes.length > 0) {
      await this.store.save('billing', next, meta.actorName);
      await this.record('BILLING_SETTINGS_UPDATED', 'billing', meta, {
        changes,
      });
    }
    return this.get();
  }

  async saveBankAccount(
    id: string | null,
    dto: BankAccountDto,
    meta: RequestMeta,
  ) {
    const input = validateBankAccount({
      ...dto,
      accountNumber: dto.accountNumber ?? null,
    });
    const accounts = await this.repo.bankAccounts();
    const before = id ? accounts.find((a) => a.id === id) : undefined;
    if (id && !before) throw new EntityNotFoundError('BankAccount', id);
    if (before?.active && !input.active) {
      const othersActive = accounts.some((a) => a.active && a.id !== id);
      const bankMethods = this.store
        .billing()
        .activeMethods.some(
          (m) => m === 'BANK_TRANSFER' || m === 'BANK_DEPOSIT',
        );
      if (!othersActive && bankMethods) {
        throw new DomainValidationError({
          active: [
            'É a única conta activa: desactive primeiro a transferência e o depósito, ou acrescente outra conta.',
          ],
        });
      }
    }
    const savedId = await this.repo.saveBankAccount(id, input);
    await this.record(
      id ? 'BANK_ACCOUNT_UPDATED' : 'BANK_ACCOUNT_CREATED',
      savedId,
      meta,
      {
        changes: diffObjects(
          before ? accountFields(before) : {},
          accountFields(input),
        ),
      },
    );
    return this.get();
  }

  private async assertAccountsForBankMethods(
    methods: BillingConfig['activeMethods'],
  ): Promise<void> {
    if (!methods.some((m) => m === 'BANK_TRANSFER' || m === 'BANK_DEPOSIT'))
      return;
    const accounts = await this.repo.bankAccounts();
    if (!accounts.some((a) => a.active)) {
      throw new DomainValidationError({
        activeMethods: [
          'Para aceitar transferências ou depósitos, acrescente uma conta bancária activa.',
        ],
      });
    }
  }
}

function accountFields(
  a: Omit<BankAccountRecord, 'id' | 'position' | 'payments'>,
) {
  return {
    bank: a.bank,
    holder: a.holder,
    iban: a.iban,
    accountNumber: a.accountNumber,
    active: a.active,
  };
}

// ─── UC-19 — Organização ────────────────────────────────────────────────────

@Injectable()
export class OrganizationUseCases extends SettingsCommand {
  constructor(
    @Inject(SETTINGS_STORE) store: ISettingsStore,
    @Inject(AUDIT_TRAIL) audit: IAuditTrail,
    @Inject(CLOCK) clock: IClock,
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    @Inject(IMAGE_PROCESSOR) private readonly images: IImageProcessor,
  ) {
    super(store, audit, clock);
  }

  get() {
    const { logo, ...profile } = this.store.organization();
    return {
      ...profile,
      hasLogo: logo !== null,
      updated: this.updated('organization'),
    };
  }

  /** Critério 2: os recibos já emitidos guardam o seu snapshot e não mudam. */
  async update(dto: OrganizationDto, meta: RequestMeta) {
    const current = this.store.organization();
    const next = {
      ...validateOrganization({
        ...dto,
        nif: dto.nif ?? null,
        fax: dto.fax ?? null,
        email: dto.email ?? null,
      }),
      logo: current.logo,
    };
    const changes = diffObjects(current, next);
    if (changes.length > 0) {
      await this.store.save('organization', next, meta.actorName);
      await this.record('ORGANIZATION_UPDATED', 'organization', meta, {
        changes,
      });
    }
    return this.get();
  }

  /** Logótipo dos documentos: PNG ou SVG até 1 MB (null = voltar ao de origem). */
  async setLogo(
    file: { buffer: Buffer; size: number } | null,
    meta: RequestMeta,
  ) {
    const current = this.store.organization();
    let logo: { path: string; contentType: string } | null = null;
    if (file) {
      const fail = (m: string) => new DomainValidationError({ logo: [m] });
      if (file.size === 0 || file.size > MAX_LOGO_BYTES) {
        throw fail('O logótipo tem de ter até 1 MB.');
      }
      const head = file.buffer.subarray(0, 512).toString('utf8').trimStart();
      const isSvg =
        /^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head) &&
        !/<script|on\w+\s*=|javascript:/i.test(file.buffer.toString('utf8'));
      const format = isSvg
        ? 'svg'
        : await this.images.detectFormat(file.buffer);
      if (format !== 'png' && format !== 'svg') {
        throw fail('O logótipo tem de ser PNG ou SVG (sem scripts).');
      }
      const contentType = format === 'svg' ? 'image/svg+xml' : 'image/png';
      const path = `organization/logo-${randomUUID()}.${format}`;
      await this.storage.put(path, file.buffer, contentType);
      logo = { path, contentType };
    }
    await this.store.save('organization', { ...current, logo }, meta.actorName);
    if (current.logo)
      await this.storage.delete(current.logo.path).catch(() => undefined);
    await this.record(
      logo ? 'ORGANIZATION_LOGO_CHANGED' : 'ORGANIZATION_LOGO_REMOVED',
      'organization',
      meta,
      {},
    );
    return this.get();
  }

  async logo(): Promise<StoredFile> {
    const logo = this.store.organization().logo;
    const file = logo ? await this.storage.get(logo.path) : null;
    if (!logo || !file) throw new EntityNotFoundError('Logo', 'organization');
    return { content: file.content, contentType: logo.contentType };
  }
}

// ─── UC-19 — Textos do site público ─────────────────────────────────────────

@Injectable()
export class SiteContentUseCases extends SettingsCommand {
  get() {
    return { ...this.store.site(), updated: this.updated('site') };
  }

  async update(dto: SiteContentDto, meta: RequestMeta) {
    const before = this.store.site();
    const next = validateSiteContent(dto);
    const changes = diffSite(before, next);
    if (changes.length > 0) {
      await this.store.save('site', next, meta.actorName);
      await this.record('SITE_CONTENT_UPDATED', 'site', meta, { changes });
    }
    return this.get();
  }
}

/** Alterações campo a campo (ex.: `pillars.title`), para a auditoria. */
function diffSite(before: object, after: object) {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  return Object.keys(a).flatMap((key) =>
    typeof a[key] === 'object' && a[key] !== null
      ? diffObjects((b[key] as object | undefined) ?? {}, a[key]).map((c) => ({
          ...c,
          field: `${key}.${c.field}`,
        }))
      : diffObjects({ [key]: b[key] }, { [key]: a[key] }),
  );
}

// ─── UC-19 — Parâmetros do sistema ──────────────────────────────────────────

@Injectable()
export class SystemParametersUseCases extends SettingsCommand {
  get() {
    return { ...this.store.system(), updated: this.updated('system') };
  }

  /**
   * Critério 1: auditoria com antes/depois; 2FA, sessão e segregação contam
   * como "alteração de configurações de segurança".
   */
  async update(dto: SystemParametersDto, meta: RequestMeta) {
    const before = this.store.system();
    const next: SystemParameters = validateSystemParameters({ ...dto });
    const changes = diffObjects(before, next);
    if (changes.length === 0) return this.get();
    await this.store.save('system', next, meta.actorName);
    const security = changes.filter((c) =>
      (SECURITY_PARAMETERS as readonly string[]).includes(c.field),
    );
    await this.record('SYSTEM_SETTINGS_UPDATED', 'system', meta, { changes });
    if (security.length > 0) {
      await this.record('SECURITY_SETTINGS_CHANGED', 'system', meta, {
        criticality: 'HIGH',
        changes: security,
      });
    }
    return this.get();
  }
}

// ─── UC-19 — Termos e Política de Privacidade ───────────────────────────────

@Injectable()
export class TermsUseCases extends SettingsCommand {
  constructor(
    @Inject(SETTINGS_STORE) store: ISettingsStore,
    @Inject(AUDIT_TRAIL) audit: IAuditTrail,
    @Inject(CLOCK) clock: IClock,
    private readonly repo: SettingsAdminRepository,
  ) {
    super(store, audit, clock);
  }

  async list() {
    const versions = await this.repo.terms();
    return {
      current: versions[0] ? toTerms(versions[0]) : null,
      versions: versions.map(toTerms),
    };
  }

  /** Nova versão: o associado tem de a aceitar no próximo login (TODO UC-A01). */
  async publish(dto: PublishTermsDto, meta: RequestMeta) {
    const { title, content } = validateTerms(dto.title, dto.content);
    const created = await this.repo.publishTerms(
      title,
      content,
      meta.actorName,
      this.clock.now(),
    );
    await this.record('TERMS_PUBLISHED', created.id, meta, {
      version: created.version,
      title,
    });
    return this.list();
  }
}

function toTerms(t: TermsRecord) {
  return {
    id: t.id,
    version: t.version,
    title: t.title,
    content: t.content,
    publishedAt: t.publishedAt.toISOString(),
    publishedBy: t.publishedByName,
  };
}

// ─── UC-19 — Tabelas de referência ──────────────────────────────────────────

@Injectable()
export class ReferenceTablesUseCases extends SettingsCommand {
  constructor(
    @Inject(SETTINGS_STORE) store: ISettingsStore,
    @Inject(AUDIT_TRAIL) audit: IAuditTrail,
    @Inject(CLOCK) clock: IClock,
    private readonly repo: SettingsAdminRepository,
  ) {
    super(store, audit, clock);
  }

  /**
   * Províncias e municípios são editáveis; as outras listas são fixas nesta
   * versão (fazem parte das regras: categorias, motivos, parentesco).
   */
  async get() {
    const provinces = await this.repo.provinces();
    const list = (record: Record<string, string>) =>
      Object.entries(record).map(([code, label]) => ({ code, label }));
    return {
      provinces: provinces.map((p) => ({
        id: p.id,
        name: p.name,
        municipalities: p.municipalities.map((m) => ({
          id: m.id,
          name: m.name,
          members: m._count.members,
        })),
      })),
      activityCategories: list(ACTIVITY_LABELS.category),
      rejectionReasons: list(PAYMENT_LABELS.rejectionReason),
      guardianRelationships: list(MEMBER_LABELS.guardianRelationship),
      countries: countryCount(),
    };
  }

  async saveMunicipality(
    id: number | null,
    dto: MunicipalityDto,
    meta: RequestMeta,
  ) {
    const name = cleanText(dto.name) ?? '';
    if (name.length < 2 || name.length > 80) {
      throw new DomainValidationError({
        name: ['Indique o nome do município (2 a 80 caracteres).'],
      });
    }
    const savedId = await this.repo.saveMunicipality(id, dto.provinceId, name);
    await this.record(
      id ? 'MUNICIPALITY_RENAMED' : 'MUNICIPALITY_CREATED',
      String(savedId),
      meta,
      { provinceId: dto.provinceId, name },
    );
    return this.get();
  }
}

/** Países e nacionalidades: lista ISO 3166-1 (249), não editável. */
function countryCount(): number {
  return 249;
}
