import 'dotenv/config';
import path from 'node:path';

export interface AppConfig {
  port: number;
  dataDir: string;
  spapsApiUrl: string;
  spapsApiKey: string;
  publicSpapsApiUrl: string;
  publicSpapsPublishableKey: string;
  teamEntitlementKey: string;
  teamEmailDomains: string[];
  clientDistDir: string;
}

export function parseDomainList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const spapsApiUrl = (
    overrides.spapsApiUrl ??
    process.env.SPAPS_API_URL ??
    'https://api.sweetpotato.dev'
  ).replace(/\/+$/, '');

  const rawPublishableKey =
    overrides.publicSpapsPublishableKey ??
    process.env.VITE_SPAPS_PUBLISHABLE_KEY ??
    '';

  // Enforce strict two-key boundary: never expose non-publishable keys to browser config.
  const safePublishableKey = rawPublishableKey.startsWith('spaps_pub_')
    ? rawPublishableKey
    : '';

  const publicSpapsApiUrl = (
    overrides.publicSpapsApiUrl ??
    process.env.VITE_SPAPS_API_URL ??
    spapsApiUrl
  ).replace(/\/+$/, '');

  return {
    port: overrides.port ?? Number(process.env.PORT || 3001),
    dataDir: overrides.dataDir ?? path.resolve(process.cwd(), process.env.DATA_DIR || './data'),
    spapsApiUrl,
    spapsApiKey: overrides.spapsApiKey ?? (process.env.SPAPS_API_KEY || ''),
    publicSpapsApiUrl,
    publicSpapsPublishableKey: safePublishableKey,
    teamEntitlementKey:
      overrides.teamEntitlementKey ??
      (process.env.SPAPS_TEAM_ENTITLEMENT_KEY || 'team_member'),
    teamEmailDomains:
      overrides.teamEmailDomains ?? parseDomainList(process.env.TEAM_EMAIL_DOMAINS),
    clientDistDir:
      overrides.clientDistDir ?? path.resolve(process.cwd(), 'dist', 'client'),
  };
}
