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
  publicAppUrl: string;
  hostedBannerEnabled: boolean;
  githubRepoUrl: string;
  creatorEntitlementKey: string;
  creatorPriceId: string;
  creatorPriceDisplay: string;
  freeDemoMaxArtifacts: number;
  freeDemoMaxGrants: number;
  freeDemoMaxCompilesPerDay: number;
  creatorMaxArtifacts: number;
  creatorMaxGrants: number;
  creatorMaxCompilesPerDay: number;
  compileBurstPerMinute: number;
}

export function parseDomainList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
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

  const publicAppUrl = (
    overrides.publicAppUrl ??
    process.env.PUBLIC_APP_URL ??
    ''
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
    publicAppUrl,
    hostedBannerEnabled:
      overrides.hostedBannerEnabled ?? parseBool(process.env.HOSTED_BANNER_ENABLED, false),
    githubRepoUrl:
      overrides.githubRepoUrl ??
      (process.env.GITHUB_REPO_URL || 'https://github.com/build000r/spaps-artifacts'),
    creatorEntitlementKey:
      overrides.creatorEntitlementKey ??
      (process.env.SPAPS_CREATOR_ENTITLEMENT_KEY || 'artifacts_creator'),
    creatorPriceId:
      overrides.creatorPriceId ?? (process.env.SPAPS_CREATOR_PRICE_ID || '').trim(),
    creatorPriceDisplay:
      overrides.creatorPriceDisplay ??
      (process.env.CREATOR_PRICE_DISPLAY || '$19 one-time (1 year)'),
    freeDemoMaxArtifacts:
      overrides.freeDemoMaxArtifacts ?? parsePositiveInt(process.env.FREE_DEMO_MAX_ARTIFACTS, 1),
    freeDemoMaxGrants:
      overrides.freeDemoMaxGrants ?? parsePositiveInt(process.env.FREE_DEMO_MAX_GRANTS, 3),
    freeDemoMaxCompilesPerDay:
      overrides.freeDemoMaxCompilesPerDay ??
      parsePositiveInt(process.env.FREE_DEMO_MAX_COMPILES_PER_DAY, 30),
    creatorMaxArtifacts:
      overrides.creatorMaxArtifacts ?? parsePositiveInt(process.env.CREATOR_MAX_ARTIFACTS, 25),
    creatorMaxGrants:
      overrides.creatorMaxGrants ?? parsePositiveInt(process.env.CREATOR_MAX_GRANTS, 25),
    creatorMaxCompilesPerDay:
      overrides.creatorMaxCompilesPerDay ??
      parsePositiveInt(process.env.CREATOR_MAX_COMPILES_PER_DAY, 200),
    compileBurstPerMinute:
      overrides.compileBurstPerMinute ??
      parsePositiveInt(process.env.COMPILE_BURST_PER_MINUTE, 12),
  };
}
