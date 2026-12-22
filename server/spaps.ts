import { createServerClient, SPAPSSDKError } from 'spaps-sdk';
import type { SPAPSClient } from 'spaps-sdk';
import type { CheckoutSessionResult, TeamReason, VerifiedUser } from '../shared/types.js';
import type { AppConfig } from './config.js';

export class SpapsAuthFailure extends Error {
  readonly status: 401 | 503;

  constructor(status: 401 | 503, message: string) {
    super(message);
    this.name = 'SpapsAuthFailure';
    this.status = status;
  }
}

export interface VerifiedSessionContext {
  user: VerifiedUser;
  isTeamMember: boolean;
  teamReason: TeamReason;
  hasCreatorPass: boolean;
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  return match?.[1] ?? null;
}

export function deriveDisplayName(email: string): string {
  const local = email.split('@')[0] || 'User';
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getHttpStatusFromError(err: unknown): number | undefined {
  if (err instanceof SPAPSSDKError) {
    return err.status ?? err.statusCode;
  }
  if (err && typeof err === 'object') {
    const rec = err as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } };
    if (typeof rec.status === 'number') return rec.status;
    if (typeof rec.statusCode === 'number') return rec.statusCode;
    if (typeof rec.response?.status === 'number') return rec.response.status;
  }
  return undefined;
}

/**
 * Instantiate a fresh, non-shared SPAPS server client for a single request.
 * Never reuse a singleton client across requests when calling setAccessToken().
 */
export function createPerRequestSpapsClient(config: AppConfig, accessToken?: string): SPAPSClient {
  if (!config.spapsApiKey) {
    throw new SpapsAuthFailure(503, 'SPAPS_API_KEY is not configured on the server.');
  }
  const client = createServerClient(config.spapsApiKey, {
    apiUrl: config.spapsApiUrl,
    authReadCacheTtlMs: 0,
  });
  if (accessToken) {
    client.setAccessToken(accessToken);
  }
  return client;
}

/**
 * Evaluate live SPAPS team & Creator Pass entitlements for a verified SPAPS user.
 * Works for both browser JWT sessions and revocable Personal Agent Tokens.
 * Fails closed with 503 if SPAPS is unreachable or returns 5xx.
 */
export async function verifyUserEntitlementsWithSpaps(
  config: AppConfig,
  user: VerifiedUser,
  clientOverride?: SPAPSClient,
): Promise<VerifiedSessionContext> {
  const client = clientOverride ?? createPerRequestSpapsClient(config);

  let teamEntitled = false;
  try {
    const entitlementResult = await client.entitlements.check(
      config.teamEntitlementKey,
      user.id,
    );
    teamEntitled = Boolean(entitlementResult?.entitled);
  } catch (err) {
    const status = getHttpStatusFromError(err);
    if (status === 401) {
      throw new SpapsAuthFailure(401, 'Session expired during entitlement check');
    }
    throw new SpapsAuthFailure(503, 'Entitlement verification service unavailable');
  }

  const emailDomain = user.email.split('@')[1] ?? '';
  const isTeamMember =
    teamEntitled || (Boolean(emailDomain) && config.teamEmailDomains.includes(emailDomain));
  const teamReason: TeamReason = teamEntitled
    ? 'spaps_entitlement'
    : isTeamMember
      ? 'email_domain'
      : 'none';

  let hasCreatorPass = isTeamMember;
  if (!hasCreatorPass && config.creatorPriceId) {
    try {
      const creatorResult = await client.entitlements.check(
        config.creatorEntitlementKey,
        user.id,
      );
      hasCreatorPass = Boolean(creatorResult?.entitled);
    } catch (err) {
      const status = getHttpStatusFromError(err);
      if (status === 401) {
        throw new SpapsAuthFailure(401, 'Session expired during entitlement check');
      }
      throw new SpapsAuthFailure(503, 'Entitlement verification service unavailable');
    }
  }

  return {
    user,
    isTeamMember,
    teamReason,
    hasCreatorPass,
  };
}

/**
 * Verify a bearer token live against SPAPS and check team + creator entitlements
 * (always passing verified user.id with secret key).
 *
 * Fail closed:
 * - 401 ONLY when token is missing/malformed or SPAPS explicitly returns 401.
 * - 503 on SPAPS outages, 5xx responses, misconfiguration, or network failures.
 */
export async function verifySessionWithSpaps(
  config: AppConfig,
  accessToken: string | null,
): Promise<VerifiedSessionContext> {
  if (!accessToken) {
    throw new SpapsAuthFailure(401, 'Authentication required');
  }

  const client = createPerRequestSpapsClient(config, accessToken);

  let rawUser: { id?: string; email?: string; role?: string };
  try {
    rawUser = await client.auth.getCurrentUser();
  } catch (err) {
    const status = getHttpStatusFromError(err);
    if (status === 401) {
      throw new SpapsAuthFailure(401, 'Invalid or expired session token');
    }
    throw new SpapsAuthFailure(503, 'Authentication service unavailable');
  }

  if (!rawUser || typeof rawUser.id !== 'string' || !rawUser.id) {
    throw new SpapsAuthFailure(503, 'Authentication service returned an invalid user payload');
  }

  const email = (rawUser.email || '').trim().toLowerCase();
  if (!email) {
    throw new SpapsAuthFailure(401, 'Verified SPAPS account must include an email address');
  }

  const user: VerifiedUser = {
    id: rawUser.id,
    email,
    displayName: deriveDisplayName(email),
    role: rawUser.role,
  };

  return verifyUserEntitlementsWithSpaps(config, user, client);
}

export async function createCreatorCheckoutSession(
  config: AppConfig,
  accessToken: string,
  appBaseUrl: string,
): Promise<CheckoutSessionResult> {
  if (!config.creatorPriceId) {
    throw new Error('Creator Pass billing is not enabled on this server.');
  }
  const client = createPerRequestSpapsClient(config, accessToken);
  const cleanOrigin = appBaseUrl.replace(/\/+$/, '');
  const session = await client.payments.createPaymentCheckout({
    price_id: config.creatorPriceId,
    quantity: 1,
    success_url: `${cleanOrigin}/?checkout=success`,
    cancel_url: `${cleanOrigin}/?checkout=cancelled`,
  });

  if (!session?.url || !session?.id) {
    throw new Error('SPAPS checkout did not return a valid Stripe checkout URL.');
  }

  return {
    url: session.url,
    sessionId: session.id,
  };
}

export async function probeSpapsHealth(config: AppConfig): Promise<boolean> {
  try {
    const response = await fetch(`${config.spapsApiUrl}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(2500),
    });
    return response.ok;
  } catch {
    return false;
  }
}
