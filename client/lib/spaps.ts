import { createBrowserClient, isPasskeySupported } from 'spaps-sdk';
import type { SPAPSClient } from 'spaps-sdk';

const ACCESS_TOKEN_STORAGE_KEY = 'spaps_artifacts_access_token';
const REFRESH_TOKEN_STORAGE_KEY = 'spaps_artifacts_refresh_token';
const NEXT_PATH_STORAGE_KEY = 'spaps_artifacts_next_path';

export interface BrowserSpapsConfig {
  apiUrl: string;
  publishableKey: string;
}

let cachedClient: SPAPSClient | null = null;
let cachedConfig: BrowserSpapsConfig | null = null;

export function getStoredAccessToken(): string | null {
  try {
    return window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getStoredRefreshToken(): string | null {
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function persistSessionTokens(accessToken: string, refreshToken?: string | null): void {
  try {
    window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, accessToken);
    if (refreshToken) {
      window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, refreshToken);
    } else {
      window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearStoredSessionTokens(): void {
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function savePostAuthRedirect(path: string): void {
  try {
    if (path.startsWith('/') && !path.startsWith('//')) {
      window.sessionStorage.setItem(NEXT_PATH_STORAGE_KEY, path);
    }
  } catch {
    // Ignore
  }
}

export function consumePostAuthRedirect(): string | null {
  try {
    const val = window.sessionStorage.getItem(NEXT_PATH_STORAGE_KEY);
    window.sessionStorage.removeItem(NEXT_PATH_STORAGE_KEY);
    if (val && val.startsWith('/') && !val.startsWith('//')) {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

export async function resolveBrowserSpapsConfig(): Promise<BrowserSpapsConfig> {
  if (cachedConfig) return cachedConfig;

  const envApiUrl = (import.meta.env.VITE_SPAPS_API_URL || '').trim();
  const envPublishableKey = (import.meta.env.VITE_SPAPS_PUBLISHABLE_KEY || '').trim();

  // Check server's browser-safe public config so a single production build can target
  // different SPAPS endpoints/keys at runtime (publishable spaps_pub_ key only).
  let runtimeApiUrl = '';
  let runtimePublishableKey = '';
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { apiUrl?: string; publishableKey?: string };
      runtimeApiUrl = (data.apiUrl || '').trim();
      runtimePublishableKey = (data.publishableKey || '').trim();
    }
  } catch {
    // Fall back to Vite env vars
  }

  const apiUrl = (runtimeApiUrl || envApiUrl || 'https://api.sweetpotato.dev').replace(/\/+$/, '');
  const publishableKey =
    runtimePublishableKey.startsWith('spaps_pub_')
      ? runtimePublishableKey
      : envPublishableKey.startsWith('spaps_pub_')
        ? envPublishableKey
        : '';

  cachedConfig = { apiUrl, publishableKey };
  return cachedConfig;
}

export async function getBrowserSpapsClient(): Promise<{
  client: SPAPSClient | null;
  config: BrowserSpapsConfig;
}> {
  const config = await resolveBrowserSpapsConfig();
  if (!config.publishableKey) {
    return { client: null, config };
  }
  if (!cachedClient) {
    cachedClient = createBrowserClient(config.publishableKey, {
      apiUrl: config.apiUrl,
    });
    const storedAccess = getStoredAccessToken();
    const storedRefresh = getStoredRefreshToken();
    if (storedAccess) {
      cachedClient.restoreTokens(storedAccess, storedRefresh ?? undefined);
    }
  }
  return { client: cachedClient, config };
}

export function isWebAuthnReadyInBrowser(): boolean {
  try {
    return isPasskeySupported();
  } catch {
    return false;
  }
}
