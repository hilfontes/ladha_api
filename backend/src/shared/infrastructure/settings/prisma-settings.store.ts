import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '@/config/env.validation';
import type { Prisma } from '@/generated/prisma/client';
import {
  FILE_STORAGE,
  type IFileStorage,
} from '@/shared/application/ports/file-storage.port';
import { ISettingsStore } from '@/shared/application/ports/settings-store.port';
import {
  BillingConfig,
  defaultSettings,
  mergeSiteContent,
  OrganizationProfile,
  SettingsKey,
  SettingsValues,
  SiteContent,
  SystemParameters,
} from '@/shared/domain/settings';
import { PrismaService } from '../database/prisma.service';
import { applyOrganizationProfile } from '../documents/document-helpers';

const KEYS: SettingsKey[] = ['billing', 'organization', 'system', 'site'];
/** Outras instâncias da API vêem as alterações em, no máximo, 30 s. */
const RELOAD_MS = 30_000;

@Injectable()
export class PrismaSettingsStore
  implements ISettingsStore, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaSettingsStore.name);
  private readonly defaults: SettingsValues;
  private values: SettingsValues;
  private info = new Map<SettingsKey, { at: Date; by: string }>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.defaults = defaultSettings({
      dueDay: config.get('DUES_DUE_DAY', { infer: true }),
      segregationOfDuties: config.get('PAYMENTS_SEGREGATION_OF_DUTIES', {
        infer: true,
      }),
      ticketReservationHours: config.get('TICKET_RESERVATION_HOURS', {
        infer: true,
      }),
      autoConfirmFreeTickets: config.get('TICKETS_AUTO_CONFIRM_FREE', {
        infer: true,
      }),
    });
    this.values = structuredClone(this.defaults);
    applyOrganizationProfile(this.values.organization, null);
  }

  async onModuleInit(): Promise<void> {
    await this.reload();
    this.timer = setInterval(() => {
      this.reload().catch((error: unknown) =>
        this.logger.warn(`Settings reload failed: ${String(error)}`),
      );
    }, RELOAD_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  billing(): BillingConfig {
    return this.values.billing;
  }

  organization(): OrganizationProfile {
    return this.values.organization;
  }

  system(): SystemParameters {
    return this.values.system;
  }

  site(): SiteContent {
    return this.values.site;
  }

  updatedInfo(key: SettingsKey): { at: Date; by: string } | null {
    return this.info.get(key) ?? null;
  }

  async save<K extends SettingsKey>(
    key: K,
    value: SettingsValues[K],
    byName: string,
  ): Promise<void> {
    const json = value as unknown as Prisma.InputJsonValue;
    const row = await this.prisma.systemSetting.upsert({
      where: { key },
      create: { key, value: json, updatedByName: byName },
      update: { value: json, updatedByName: byName },
    });
    this.values = { ...this.values, [key]: structuredClone(value) };
    this.info.set(key, { at: row.updatedAt, by: row.updatedByName });
    if (key === 'organization') await this.applyOrganization();
  }

  async reload(): Promise<void> {
    const rows = await this.prisma.systemSetting.findMany({
      where: { key: { in: KEYS } },
    });
    const next = structuredClone(this.defaults);
    const info = new Map<SettingsKey, { at: Date; by: string }>();
    for (const row of rows) {
      const key = row.key as SettingsKey;
      // Campos novos (versões futuras) ficam com o valor por omissão.
      (next as unknown as Record<string, unknown>)[key] =
        key === 'site'
          ? mergeSiteContent(row.value)
          : { ...this.defaults[key], ...(row.value as object) };
      info.set(key, { at: row.updatedAt, by: row.updatedByName });
    }
    this.values = next;
    this.info = info;
    await this.applyOrganization();
  }

  /** Documentos gerados no servidor usam os dados e o logótipo em vigor. */
  private async applyOrganization(): Promise<void> {
    const profile = this.values.organization;
    let logo: string | null = null;
    if (profile.logo) {
      const file = await this.storage.get(profile.logo.path).catch(() => null);
      if (file) {
        logo = `data:${profile.logo.contentType};base64,${file.content.toString('base64')}`;
      }
    }
    applyOrganizationProfile(profile, logo);
  }
}
