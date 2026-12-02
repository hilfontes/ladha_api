import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  defaultSettings,
  type OrganizationProfile,
} from '@/shared/domain/settings';

/** Valores por omissão até o SettingsStore carregar (ex.: scripts como o seed). */
let profile: OrganizationProfile = defaultSettings({
  dueDay: 10,
  segregationOfDuties: false,
  ticketReservationHours: 48,
  autoConfirmFreeTickets: false,
}).organization;
let customLogoDataUri: string | null = null;

/** Chamado pelo SettingsStore sempre que os dados da organização mudam (UC-19). */
export function applyOrganizationProfile(
  next: OrganizationProfile,
  logoDataUri: string | null,
): void {
  profile = next;
  customLogoDataUri = logoDataUri;
}

function current(): OrganizationProfile {
  return profile;
}

/**
 * Dados da organização nos documentos (UC-19 "Dados da organização"). Lidos
 * no momento da geração; os recibos já emitidos guardam o seu snapshot.
 */
export const ORGANIZATION = {
  get name(): string {
    return current().name;
  },
  get shortName(): string {
    return current().shortName;
  },
  get address(): string {
    return current().address;
  },
  /** "Tel. 222 39 15 45/14 42, Fax. 222 39 18 36" */
  get contacts(): string {
    const { phones, fax } = current();
    return [phones && `Tel. ${phones}`, fax && `Fax. ${fax}`]
      .filter(Boolean)
      .join(', ');
  },
  get nif(): string | null {
    return current().nif;
  },
  get email(): string | null {
    return current().email;
  },
  get documentFooter(): string {
    return current().documentFooter;
  },
};

let defaultLogoDataUri: string | null = null;

/** Logótipo embutido (data URI): o PDF é gerado sem acesso à rede. */
export function ladhaLogoDataUri(): string {
  if (customLogoDataUri) return customLogoDataUri;
  if (!defaultLogoDataUri) {
    const file = readFileSync(
      join(process.cwd(), 'assets', 'brand', 'ladha-logo.png'),
    );
    defaultLogoDataUri = `data:image/png;base64,${file.toString('base64')}`;
  }
  return defaultLogoDataUri;
}

export function escapeHtml(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LOCALE = 'pt-AO';
const TIME_ZONE = 'Africa/Luanda';

/** "+244923000101" → "+244 923 000 101" */
export function formatPhone(value: string | null): string {
  if (!value) return '';
  const angolan = /^\+244(\d{3})(\d{3})(\d{3})$/.exec(value);
  return angolan ? `+244 ${angolan[1]} ${angolan[2]} ${angolan[3]}` : value;
}

/** "1993-04-30" → "30/04/1993" */
export function formatDate(calendarDate: string | null): string {
  if (!calendarDate) return '';
  const [year, month, day] = calendarDate.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

export function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: TIME_ZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

/** Nacionalidade: "AO" → "Angolana" (como na ficha em papel); outros → nome do país. */
export function countryName(code: string): string {
  if (code === 'AO') return 'Angolana';
  try {
    return new Intl.DisplayNames(['pt'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function formatMemberNumber(memberNumber: number): string {
  return String(memberNumber).padStart(6, '0');
}
