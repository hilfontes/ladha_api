import {
  BillingConfig,
  OrganizationProfile,
  SettingsKey,
  SettingsValues,
  SiteContent,
  SystemParameters,
} from '@/shared/domain/settings';

/**
 * Configurações em vigor (UC-06, UC-19), em memória: lidas no arranque,
 * actualizadas ao gravar e relidas periodicamente (várias instâncias da API).
 * A leitura é síncrona: os use cases continuam a usar valores simples.
 */
export interface ISettingsStore {
  billing(): BillingConfig;
  organization(): OrganizationProfile;
  system(): SystemParameters;
  site(): SiteContent;
  /** Data e autor da última alteração de cada chave (null = valores por omissão). */
  updatedInfo(key: SettingsKey): { at: Date; by: string } | null;
  save<K extends SettingsKey>(
    key: K,
    value: SettingsValues[K],
    byName: string,
  ): Promise<void>;
  reload(): Promise<void>;
}

export const SETTINGS_STORE = Symbol('ISettingsStore');
