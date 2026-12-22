import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import type {
  AccessReason,
  AgentTokenCreatedResponse,
  ArtifactDetailResponse,
  ArtifactListResponse,
  ArtifactVisibility,
  CreatorPlanTier,
  CreatorQuotaSummary,
  DeviceAuthPollResponse,
  DeviceAuthStartResponse,
  HealthResponse,
  MeResponse,
  PublicClientConfig,
  PublishArtifactResponse,
  TeamAuthorGroup,
} from '../shared/types.js';
import type { AppConfig } from './config.js';
import { slugifyTitle, type ArtifactStore } from './db.js';
import { compileArtifactTsx } from './compiler.js';
import {
  createCreatorCheckoutSession,
  extractBearerToken,
  probeSpapsHealth,
  SpapsAuthFailure,
  verifySessionWithSpaps,
  verifyUserEntitlementsWithSpaps,
  type VerifiedSessionContext,
} from './spaps.js';

const VALID_VISIBILITIES = new Set<ArtifactVisibility>(['private', 'team', 'public']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DEVICE_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEVICE_CODE_TTL_MS = 10 * 60 * 1000;

interface PendingDeviceAuth {
  deviceCode: string;
  userCode: string;
  label: string;
  expiresAt: number;
  approvedPayload?: {
    token: string;
    email: string;
    label: string;
  };
}

function generateUserCode(): string {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += DEVICE_CODE_CHARS[bytes[i]! % DEVICE_CODE_CHARS.length]!;
    if (i === 3) out += '-';
  }
  return out;
}

function normalizeUserCode(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length === 8) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  }
  return input.trim().toUpperCase();
}

function resolveAppBaseUrl(req: Request, config: AppConfig): string {
  if (config.publicAppUrl) {
    return config.publicAppUrl.replace(/\/+$/, '');
  }
  const host = req.get('host') || `localhost:${config.port}`;
  return `${req.protocol}://${host}`;
}

function isValidVisibility(val: unknown): val is ArtifactVisibility {
  return typeof val === 'string' && VALID_VISIBILITIES.has(val as ArtifactVisibility);
}

function sendAuthFailure(res: Response, err: unknown): void {
  if (err instanceof SpapsAuthFailure) {
    if (err.status === 401) {
      res.status(401).json({ error: 'Authentication required', requiresAuth: true });
      return;
    }
    res.status(503).json({ error: err.message });
    return;
  }
  res.status(503).json({ error: 'Authentication service unavailable' });
}

type AuthKind = 'spaps_jwt' | 'agent_token';

async function verifyBearerToken(
  token: string | null,
  config: AppConfig,
  store: ArtifactStore,
): Promise<{ session: VerifiedSessionContext; token: string; authKind: AuthKind }> {
  if (!token) {
    throw new SpapsAuthFailure(401, 'Authentication required');
  }

  if (token.startsWith('art_pat_')) {
    const verified = store.verifyAgentToken(token);
    if (!verified) {
      throw new SpapsAuthFailure(401, 'Invalid or revoked agent token');
    }
    const session = await verifyUserEntitlementsWithSpaps(config, verified.user);
    store.upsertUser(session.user);
    return { session, token, authKind: 'agent_token' };
  }

  const session = await verifySessionWithSpaps(config, token);
  store.upsertUser(session.user);
  return { session, token, authKind: 'spaps_jwt' };
}

async function requireVerifiedSession(
  req: Request,
  res: Response,
  config: AppConfig,
  store: ArtifactStore,
): Promise<{ session: VerifiedSessionContext; token: string; authKind: AuthKind } | null> {
  const token = extractBearerToken(req.headers.authorization);
  try {
    return await verifyBearerToken(token, config, store);
  } catch (err) {
    sendAuthFailure(res, err);
    return null;
  }
}

async function requireBrowserSession(
  req: Request,
  res: Response,
  config: AppConfig,
  store: ArtifactStore,
): Promise<{ session: VerifiedSessionContext; token: string } | null> {
  const auth = await requireVerifiedSession(req, res, config, store);
  if (!auth) return null;
  if (auth.authKind !== 'spaps_jwt') {
    res.status(403).json({
      error: 'This action requires an interactive browser SPAPS session, not an agent token.',
    });
    return null;
  }
  return { session: auth.session, token: auth.token };
}

function toVerifiedViewer(session: VerifiedSessionContext) {
  return {
    id: session.user.id,
    email: session.user.email,
    displayName: session.user.displayName,
    isTeamMember: session.isTeamMember,
    teamReason: session.teamReason,
  };
}

function buildQuotaSummary(
  config: AppConfig,
  store: ArtifactStore,
  session: VerifiedSessionContext,
): CreatorQuotaSummary {
  const billingEnabled = Boolean(config.creatorPriceId);
  const artifactsUsed = store.countOwnedArtifacts(session.user.id);
  const compilesToday = store.getCompilesToday(session.user.id);

  let plan: CreatorPlanTier = 'self_hosted';
  if (billingEnabled) {
    if (session.isTeamMember) {
      plan = 'team';
    } else if (session.hasCreatorPass) {
      plan = 'creator_pass';
    } else {
      plan = 'free_demo';
    }
  } else if (session.isTeamMember) {
    plan = 'team';
  }

  const isFreeDemo = billingEnabled && !session.isTeamMember && !session.hasCreatorPass;

  return {
    plan,
    billingEnabled,
    hasCreatorPass: !isFreeDemo,
    creatorEntitlementKey: config.creatorEntitlementKey,
    priceDisplay: config.creatorPriceDisplay,
    artifactsUsed,
    maxArtifacts: isFreeDemo ? config.freeDemoMaxArtifacts : config.creatorMaxArtifacts,
    maxGrantsPerArtifact: isFreeDemo ? config.freeDemoMaxGrants : config.creatorMaxGrants,
    compilesToday,
    maxCompilesPerDay: isFreeDemo
      ? config.freeDemoMaxCompilesPerDay
      : config.creatorMaxCompilesPerDay,
  };
}

export function createApiRouter(config: AppConfig, store: ArtifactStore): Router {
  const router = Router();
  const compileBurstWindow = new Map<string, number[]>();
  const pendingDevicesByDeviceCode = new Map<string, PendingDeviceAuth>();
  const pendingDevicesByUserCode = new Map<string, PendingDeviceAuth>();

  function pruneExpiredDevices(): void {
    const now = Date.now();
    for (const [deviceCode, entry] of pendingDevicesByDeviceCode.entries()) {
      if (entry.expiresAt <= now) {
        pendingDevicesByDeviceCode.delete(deviceCode);
        pendingDevicesByUserCode.delete(entry.userCode);
      }
    }
  }

  function checkAndRecordCompileQuota(
    session: VerifiedSessionContext,
    res: Response,
  ): boolean {
    const now = Date.now();
    const recent = (compileBurstWindow.get(session.user.id) ?? []).filter(
      (ts) => now - ts < 60_000,
    );
    if (recent.length >= config.compileBurstPerMinute) {
      res.status(429).json({
        error: `Compile rate limit reached (${config.compileBurstPerMinute} per minute). Please pause a few seconds and try again.`,
        code: 'COMPILE_BURST_LIMIT',
      });
      return false;
    }

    const quota = buildQuotaSummary(config, store, session);
    if (quota.compilesToday >= quota.maxCompilesPerDay) {
      const canUpgrade = quota.billingEnabled && !quota.hasCreatorPass;
      res.status(429).json({
        error: canUpgrade
          ? `Free Demo daily compile limit reached (${quota.maxCompilesPerDay}/day). Upgrade to the Creator Pass (${quota.priceDisplay}) for ${config.creatorMaxCompilesPerDay} compiles/day.`
          : `Daily compile limit reached (${quota.maxCompilesPerDay}/day). Resets at 00:00 UTC.`,
        code: 'COMPILE_LIMIT_REACHED',
        upgradeAvailable: canUpgrade,
      });
      return false;
    }

    recent.push(now);
    compileBurstWindow.set(session.user.id, recent);
    store.incrementCompilesToday(session.user.id);
    return true;
  }

  // App health + optional SPAPS reachability check (probing GET ${SPAPS_API_URL}/health)
  router.get('/health', async (req: Request, res: Response) => {
    const checkSpaps = req.query.spaps !== '0';
    const body: HealthResponse = {
      ok: true,
      service: 'spaps-artifacts',
    };
    if (checkSpaps) {
      const reachable = await probeSpapsHealth(config);
      body.spaps = {
        apiUrl: config.spapsApiUrl,
        reachable,
      };
    }
    res.status(200).json(body);
  });

  // Public, browser-safe client config (publishable key ONLY; never reads SPAPS_API_KEY)
  router.get('/config', (_req: Request, res: Response) => {
    const payload: PublicClientConfig = {
      apiUrl: config.publicSpapsApiUrl,
      publishableKey: config.publicSpapsPublishableKey,
      hostedBannerEnabled: config.hostedBannerEnabled,
      githubRepoUrl: config.githubRepoUrl,
      creatorBillingEnabled: Boolean(config.creatorPriceId),
      creatorPriceDisplay: config.creatorPriceDisplay,
    };
    res.status(200).json(payload);
  });

  // Live SPAPS identity, team entitlement, and Creator Pass quota summary
  router.get('/me', async (req: Request, res: Response) => {
    const auth = await requireVerifiedSession(req, res, config, store);
    if (!auth) return;

    const payload: MeResponse = {
      user: auth.session.user,
      isTeamMember: auth.session.isTeamMember,
      teamReason: auth.session.teamReason,
      entitlementKey: config.teamEntitlementKey,
      quota: buildQuotaSummary(config, store, auth.session),
    };
    res.status(200).json(payload);
  });

  // Create hosted SPAPS Stripe one-time checkout session for the Creator Pass
  router.post('/billing/checkout', async (req: Request, res: Response) => {
    const auth = await requireBrowserSession(req, res, config, store);
    if (!auth) return;

    if (!config.creatorPriceId) {
      res.status(400).json({ error: 'Hosted Creator Pass billing is not enabled on this instance.' });
      return;
    }

    if (auth.session.isTeamMember || auth.session.hasCreatorPass) {
      res.status(400).json({ error: 'Your account already has Creator Pass access.' });
      return;
    }

    const appBaseUrl = resolveAppBaseUrl(req, config);

    try {
      const checkout = await createCreatorCheckoutSession(config, auth.token, appBaseUrl);
      res.status(200).json(checkout);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to start Stripe checkout right now.';
      res.status(502).json({ error: message });
    }
  });

  // --- Coding Agent Device Login & Revocable Personal Agent Tokens ---

  // Step 1: CLI starts device authorization and receives a browser approval URL
  router.post('/agent/device/start', (req: Request, res: Response) => {
    pruneExpiredDevices();
    const rawLabel = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
    const label = rawLabel.slice(0, 80) || 'Coding Agent CLI';
    const deviceCode = crypto.randomBytes(32).toString('hex');
    let userCode = generateUserCode();
    while (pendingDevicesByUserCode.has(userCode)) {
      userCode = generateUserCode();
    }

    const entry: PendingDeviceAuth = {
      deviceCode,
      userCode,
      label,
      expiresAt: Date.now() + DEVICE_CODE_TTL_MS,
    };
    pendingDevicesByDeviceCode.set(deviceCode, entry);
    pendingDevicesByUserCode.set(userCode, entry);

    const appBaseUrl = resolveAppBaseUrl(req, config);
    const payload: DeviceAuthStartResponse = {
      deviceCode,
      userCode,
      verifyUrl: `${appBaseUrl}/connect?code=${encodeURIComponent(userCode)}`,
      expiresIn: Math.floor(DEVICE_CODE_TTL_MS / 1000),
      intervalSeconds: 2,
    };
    res.status(200).json(payload);
  });

  // Step 2: Signed-in SPAPS browser user approves the device code on /connect
  router.post('/agent/device/approve', async (req: Request, res: Response) => {
    const auth = await requireBrowserSession(req, res, config, store);
    if (!auth) return;

    pruneExpiredDevices();
    const rawCode = typeof req.body?.userCode === 'string' ? req.body.userCode : '';
    const userCode = normalizeUserCode(rawCode);
    const entry = pendingDevicesByUserCode.get(userCode);
    if (!entry || entry.approvedPayload) {
      res.status(404).json({
        error: 'Verification code not found or already expired. Restart login from your terminal.',
      });
      return;
    }

    const customLabel =
      typeof req.body?.label === 'string' && req.body.label.trim()
        ? req.body.label.trim().slice(0, 80)
        : entry.label;

    const created = store.createAgentToken(auth.session.user, customLabel);
    entry.approvedPayload = {
      token: created.token,
      email: auth.session.user.email,
      label: created.record.label,
    };
    pendingDevicesByUserCode.delete(entry.userCode);

    res.status(200).json({
      approved: true,
      label: created.record.label,
      tokenSummary: created.record,
    });
  });

  // Step 3: CLI polls until browser approves; token is handed off ONCE and deleted from memory
  router.post('/agent/device/poll', (req: Request, res: Response) => {
    pruneExpiredDevices();
    const deviceCode = typeof req.body?.deviceCode === 'string' ? req.body.deviceCode.trim() : '';
    const entry = pendingDevicesByDeviceCode.get(deviceCode);
    if (!entry) {
      const expired: DeviceAuthPollResponse = { status: 'expired' };
      res.status(200).json(expired);
      return;
    }

    if (!entry.approvedPayload) {
      const pending: DeviceAuthPollResponse = { status: 'pending' };
      res.status(200).json(pending);
      return;
    }

    const approved: DeviceAuthPollResponse = {
      status: 'approved',
      token: entry.approvedPayload.token,
      email: entry.approvedPayload.email,
      label: entry.approvedPayload.label,
    };
    pendingDevicesByDeviceCode.delete(deviceCode);
    pendingDevicesByUserCode.delete(entry.userCode);
    res.status(200).json(approved);
  });

  // List active agent tokens (browser SPAPS session only)
  router.get('/agent/tokens', async (req: Request, res: Response) => {
    const auth = await requireBrowserSession(req, res, config, store);
    if (!auth) return;
    res.status(200).json({ tokens: store.listAgentTokens(auth.session.user.id) });
  });

  // Mint a named personal agent token (browser SPAPS session only; plaintext shown once)
  router.post('/agent/tokens', async (req: Request, res: Response) => {
    const auth = await requireBrowserSession(req, res, config, store);
    if (!auth) return;
    const rawLabel = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
    const created: AgentTokenCreatedResponse = store.createAgentToken(
      auth.session.user,
      rawLabel || 'Coding Agent Token',
    );
    res.status(201).json(created);
  });

  // Immediately revoke an agent token (browser SPAPS session only)
  router.delete('/agent/tokens/:id', async (req: Request, res: Response) => {
    const auth = await requireBrowserSession(req, res, config, store);
    if (!auth) return;
    const tokenId = String(req.params.id || '');
    const revoked = store.revokeAgentToken(auth.session.user.id, tokenId);
    if (!revoked) {
      res.status(404).json({ error: 'Agent token not found.' });
      return;
    }
    res.status(200).json({ revoked: true, id: tokenId });
  });

  // List artifacts strictly filtered by server-side access rules (never returns source/compiled bundles)
  router.get('/artifacts', async (req: Request, res: Response) => {
    const auth = await requireVerifiedSession(req, res, config, store);
    if (!auth) return;
    const { session } = auth;

    const mine = store.listMine(session.user.id);
    const sharedWithMe = store.listSharedWithUser(session.user.id, session.user.email);

    const teamByAuthor: TeamAuthorGroup[] = [];
    if (session.isTeamMember) {
      const teamArtifacts = store.listTeamVisibleForMember(session.user.id);
      const grouped = new Map<string, TeamAuthorGroup>();
      for (const item of teamArtifacts) {
        let group = grouped.get(item.ownerUserId);
        if (!group) {
          group = {
            authorUserId: item.ownerUserId,
            authorEmail: item.ownerEmail,
            authorName: item.ownerName,
            artifacts: [],
          };
          grouped.set(item.ownerUserId, group);
        }
        group.artifacts.push(item);
      }
      teamByAuthor.push(...grouped.values());
    }

    const payload: ArtifactListResponse = {
      mine,
      teamByAuthor,
      sharedWithMe,
    };
    res.status(200).json(payload);
  });

  // Live preview compilation endpoint
  router.post('/artifacts/compile', async (req: Request, res: Response) => {
    const auth = await requireVerifiedSession(req, res, config, store);
    if (!auth) return;

    if (!checkAndRecordCompileQuota(auth.session, res)) return;

    const sourceTsx = typeof req.body?.sourceTsx === 'string' ? req.body.sourceTsx : '';
    const result = await compileArtifactTsx(sourceTsx);
    res.status(200).json(result);
  });

  // Agent-first upsert publish endpoint (create new OR update existing owned artifact by slug)
  router.post('/artifacts/publish', async (req: Request, res: Response) => {
    const auth = await requireVerifiedSession(req, res, config, store);
    if (!auth) return;
    const { session } = auth;

    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const rawSlug = typeof req.body?.slug === 'string' ? slugifyTitle(req.body.slug.trim()) : '';
    const sourceTsx = typeof req.body?.sourceTsx === 'string' ? req.body.sourceTsx : '';
    const rawVisibility = req.body?.visibility;
    const rawInvites: unknown[] = Array.isArray(req.body?.inviteEmails) ? req.body.inviteEmails : [];

    if (rawVisibility !== undefined && !isValidVisibility(rawVisibility)) {
      res.status(400).json({ error: 'Visibility must be private, team, or public.' });
      return;
    }

    const inviteEmails: string[] = [];
    for (const item of rawInvites) {
      const email = typeof item === 'string' ? item.trim().toLowerCase() : '';
      if (!EMAIL_REGEX.test(email)) {
        res.status(400).json({ error: `Invalid invite email: "${String(item)}"` });
        return;
      }
      if (email !== session.user.email.toLowerCase() && !inviteEmails.includes(email)) {
        inviteEmails.push(email);
      }
    }

    const existing = rawSlug ? store.getArtifactBySlug(rawSlug) : null;
    if (existing && existing.ownerUserId !== session.user.id) {
      res.status(403).json({
        error: `Slug "${rawSlug}" is owned by another user. Choose a different --slug or omit --slug.`,
      });
      return;
    }

    const quota = buildQuotaSummary(config, store, session);
    if (!existing && quota.artifactsUsed >= quota.maxArtifacts) {
      const canUpgrade = quota.billingEnabled && !quota.hasCreatorPass;
      res.status(canUpgrade ? 402 : 403).json({
        error: canUpgrade
          ? `Free Demo includes ${quota.maxArtifacts} hosted artifact. Upgrade to the Creator Pass (${quota.priceDisplay}) for up to ${config.creatorMaxArtifacts} artifacts.`
          : `Artifact limit reached (${quota.maxArtifacts} max). Delete an existing artifact or update an existing slug.`,
        code: 'ARTIFACT_LIMIT_REACHED',
        upgradeAvailable: canUpgrade,
      });
      return;
    }

    const effectiveTitle = rawTitle || existing?.title || '';
    if (!effectiveTitle || effectiveTitle.length > 120) {
      res.status(400).json({ error: 'Title is required and must be 120 characters or fewer.' });
      return;
    }

    if (!checkAndRecordCompileQuota(session, res)) return;

    const compiled = await compileArtifactTsx(sourceTsx);
    if (!compiled.ok) {
      res.status(400).json({
        error: 'TypeScript compilation failed',
        diagnostics: compiled.diagnostics,
      });
      return;
    }

    const artifact = existing
      ? store.updateArtifact(existing.id, {
          title: effectiveTitle,
          ...(rawVisibility !== undefined ? { visibility: rawVisibility } : {}),
          sourceTsx,
          compiledJs: compiled.compiledJs,
          compiledCss: compiled.compiledCss,
        })
      : store.createArtifact({
          owner: session.user,
          title: effectiveTitle,
          ...(rawSlug ? { slug: rawSlug } : {}),
          sourceTsx,
          compiledJs: compiled.compiledJs,
          compiledCss: compiled.compiledCss,
          visibility: rawVisibility ?? 'private',
        });

    if (!artifact) {
      res.status(500).json({ error: 'Failed to persist published artifact.' });
      return;
    }

    if (inviteEmails.length > 0) {
      const currentGrants = store.listGrants(artifact.id);
      const existingEmails = new Set(currentGrants.map((g) => g.granteeEmail.toLowerCase()));
      const newEmails = inviteEmails.filter((e) => !existingEmails.has(e));
      if (currentGrants.length + newEmails.length > quota.maxGrantsPerArtifact) {
        const canUpgrade = quota.billingEnabled && !quota.hasCreatorPass;
        res.status(canUpgrade ? 402 : 403).json({
          error: canUpgrade
            ? `Free Demo allows up to ${quota.maxGrantsPerArtifact} invited emails per artifact. Upgrade to the Creator Pass (${quota.priceDisplay}) for up to ${config.creatorMaxGrants} invites.`
            : `Maximum invited emails reached (${quota.maxGrantsPerArtifact}) for this artifact.`,
          code: 'GRANT_LIMIT_REACHED',
          upgradeAvailable: canUpgrade,
        });
        return;
      }
      for (const email of newEmails) {
        store.addGrant(artifact.id, email, session.user.id);
      }
    }

    const grants = store.listGrants(artifact.id);
    const appBaseUrl = resolveAppBaseUrl(req, config);
    const payload: PublishArtifactResponse = {
      action: existing ? 'updated' : 'created',
      url: `${appBaseUrl}/a/${artifact.slug}`,
      artifact: { ...artifact, grantCount: grants.length },
      accessReason: 'owner',
      isOwner: true,
      verifiedViewer: toVerifiedViewer(session),
      grants,
    };
    res.status(existing ? 200 : 201).json(payload);
  });

  // Create artifact owned by verified SPAPS user
  router.post('/artifacts', async (req: Request, res: Response) => {
    const auth = await requireVerifiedSession(req, res, config, store);
    if (!auth) return;
    const { session } = auth;

    const quota = buildQuotaSummary(config, store, session);
    if (quota.artifactsUsed >= quota.maxArtifacts) {
      const canUpgrade = quota.billingEnabled && !quota.hasCreatorPass;
      res.status(canUpgrade ? 402 : 403).json({
        error: canUpgrade
          ? `Free Demo includes ${quota.maxArtifacts} hosted artifact. Upgrade to the Creator Pass (${quota.priceDisplay}) for up to ${config.creatorMaxArtifacts} artifacts.`
          : `Artifact limit reached (${quota.maxArtifacts} max). Delete an existing artifact to create a new one.`,
        code: 'ARTIFACT_LIMIT_REACHED',
        upgradeAvailable: canUpgrade,
      });
      return;
    }

    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const sourceTsx = typeof req.body?.sourceTsx === 'string' ? req.body.sourceTsx : '';
    const rawVisibility = req.body?.visibility ?? 'private';

    if (!rawTitle || rawTitle.length > 120) {
      res.status(400).json({ error: 'Title is required and must be 120 characters or fewer.' });
      return;
    }

    if (!isValidVisibility(rawVisibility)) {
      res.status(400).json({ error: 'Visibility must be private, team, or public.' });
      return;
    }

    if (!checkAndRecordCompileQuota(session, res)) return;

    const compiled = await compileArtifactTsx(sourceTsx);
    if (!compiled.ok) {
      res.status(400).json({
        error: 'TypeScript compilation failed',
        diagnostics: compiled.diagnostics,
      });
      return;
    }

    const artifact = store.createArtifact({
      owner: session.user,
      title: rawTitle,
      sourceTsx,
      compiledJs: compiled.compiledJs,
      compiledCss: compiled.compiledCss,
      visibility: rawVisibility,
    });

    const payload: ArtifactDetailResponse = {
      artifact,
      accessReason: 'owner',
      isOwner: true,
      verifiedViewer: toVerifiedViewer(session),
      grants: [],
    };
    res.status(201).json(payload);
  });

  // Fetch single artifact by slug with full server-side enforcement
  router.get('/artifacts/:slug', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim();
    if (!slug) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }

    const artifact = store.getArtifactBySlug(slug);
    if (!artifact) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }

    // Public artifacts render immediately with zero sign-in wall
    if (artifact.visibility === 'public') {
      const token = extractBearerToken(req.headers.authorization);
      let session: VerifiedSessionContext | null = null;
      if (token) {
        try {
          const verified = await verifyBearerToken(token, config, store);
          session = verified.session;
        } catch {
          // Public artifacts remain viewable even if a stale/revoked token was attached
          session = null;
        }
      }

      const isOwner = Boolean(session && artifact.ownerUserId === session.user.id);
      const accessReason: AccessReason = isOwner ? 'owner' : 'public';
      const payload: ArtifactDetailResponse = {
        artifact,
        accessReason,
        isOwner,
        verifiedViewer: session ? toVerifiedViewer(session) : null,
        ...(isOwner ? { grants: store.listGrants(artifact.id) } : {}),
      };
      res.status(200).json(payload);
      return;
    }

    // Non-public artifacts (team / private): fail closed, zero metadata or source leaked on 401/403
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'Authentication required', requiresAuth: true });
      return;
    }

    let session: VerifiedSessionContext;
    try {
      const verified = await verifyBearerToken(token, config, store);
      session = verified.session;
    } catch (err) {
      sendAuthFailure(res, err);
      return;
    }

    const isOwner = artifact.ownerUserId === session.user.id;
    let accessReason: AccessReason | null = null;

    if (isOwner) {
      accessReason = 'owner';
    } else if (artifact.visibility === 'team' && session.isTeamMember) {
      accessReason = 'team_entitlement';
    } else {
      const grant = store.findMatchingGrant(artifact.id, session.user.id, session.user.email);
      if (grant) {
        accessReason = 'explicit_invite';
      }
    }

    if (!accessReason) {
      res.status(403).json({
        error: 'Access denied',
        signedInEmail: session.user.email,
        isTeamMember: session.isTeamMember,
      });
      return;
    }

    const payload: ArtifactDetailResponse = {
      artifact,
      accessReason,
      isOwner,
      verifiedViewer: toVerifiedViewer(session),
      ...(isOwner ? { grants: store.listGrants(artifact.id) } : {}),
    };
    res.status(200).json(payload);
  });

  // Update artifact (owner only)
  router.put('/artifacts/:id', async (req: Request, res: Response) => {
    const auth = await requireVerifiedSession(req, res, config, store);
    if (!auth) return;
    const { session } = auth;

    const id = String(req.params.id || '');
    const existing = store.getArtifactById(id);
    if (!existing) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }

    if (existing.ownerUserId !== session.user.id) {
      res.status(403).json({ error: 'Only the artifact owner can update this artifact.' });
      return;
    }

    const updates: {
      title?: string;
      visibility?: ArtifactVisibility;
      sourceTsx?: string;
      compiledJs?: string;
      compiledCss?: string;
    } = {};

    if (req.body?.title !== undefined) {
      const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
      if (!title || title.length > 120) {
        res.status(400).json({ error: 'Title must be between 1 and 120 characters.' });
        return;
      }
      updates.title = title;
    }

    if (req.body?.visibility !== undefined) {
      if (!isValidVisibility(req.body.visibility)) {
        res.status(400).json({ error: 'Visibility must be private, team, or public.' });
        return;
      }
      updates.visibility = req.body.visibility;
    }

    if (req.body?.sourceTsx !== undefined) {
      if (!checkAndRecordCompileQuota(session, res)) return;
      const sourceTsx = typeof req.body.sourceTsx === 'string' ? req.body.sourceTsx : '';
      const compiled = await compileArtifactTsx(sourceTsx);
      if (!compiled.ok) {
        res.status(400).json({
          error: 'TypeScript compilation failed',
          diagnostics: compiled.diagnostics,
        });
        return;
      }
      updates.sourceTsx = sourceTsx;
      updates.compiledJs = compiled.compiledJs;
      updates.compiledCss = compiled.compiledCss;
    }

    const updated = store.updateArtifact(id, updates);
    if (!updated) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }

    const payload: ArtifactDetailResponse = {
      artifact: updated,
      accessReason: 'owner',
      isOwner: true,
      verifiedViewer: toVerifiedViewer(session),
      grants: store.listGrants(updated.id),
    };
    res.status(200).json(payload);
  });

  // Delete artifact (owner only)
  router.delete('/artifacts/:id', async (req: Request, res: Response) => {
    const auth = await requireVerifiedSession(req, res, config, store);
    if (!auth) return;

    const id = String(req.params.id || '');
    const existing = store.getArtifactById(id);
    if (!existing) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }

    if (existing.ownerUserId !== auth.session.user.id) {
      res.status(403).json({ error: 'Only the artifact owner can delete this artifact.' });
      return;
    }

    store.deleteArtifact(id);
    res.status(200).json({ deleted: true, id });
  });

  // Grant access to an internal or external email (owner only)
  router.post('/artifacts/:id/grants', async (req: Request, res: Response) => {
    const auth = await requireVerifiedSession(req, res, config, store);
    if (!auth) return;
    const { session } = auth;

    const id = String(req.params.id || '');
    const existing = store.getArtifactById(id);
    if (!existing) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }

    if (existing.ownerUserId !== session.user.id) {
      res.status(403).json({ error: 'Only the artifact owner can manage access grants.' });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    if (email === session.user.email.toLowerCase()) {
      res.status(400).json({ error: 'You already own this artifact.' });
      return;
    }

    const currentGrants = store.listGrants(id);
    const alreadyInvited = currentGrants.some((g) => g.granteeEmail === email);
    if (!alreadyInvited) {
      const quota = buildQuotaSummary(config, store, session);
      if (currentGrants.length >= quota.maxGrantsPerArtifact) {
        const canUpgrade = quota.billingEnabled && !quota.hasCreatorPass;
        res.status(canUpgrade ? 402 : 403).json({
          error: canUpgrade
            ? `Free Demo allows up to ${quota.maxGrantsPerArtifact} invited emails per artifact. Upgrade to the Creator Pass (${quota.priceDisplay}) for up to ${config.creatorMaxGrants} invites.`
            : `Maximum invited emails reached (${quota.maxGrantsPerArtifact}) for this artifact.`,
          code: 'GRANT_LIMIT_REACHED',
          upgradeAvailable: canUpgrade,
        });
        return;
      }
    }

    const grant = store.addGrant(id, email, session.user.id);
    const grants = store.listGrants(id);
    res.status(201).json({ grant, grants });
  });

  // Immediately revoke an access grant (owner only)
  router.delete('/artifacts/:id/grants/:grantId', async (req: Request, res: Response) => {
    const auth = await requireVerifiedSession(req, res, config, store);
    if (!auth) return;

    const id = String(req.params.id || '');
    const grantId = String(req.params.grantId || '');
    const existing = store.getArtifactById(id);
    if (!existing) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }

    if (existing.ownerUserId !== auth.session.user.id) {
      res.status(403).json({ error: 'Only the artifact owner can revoke access grants.' });
      return;
    }

    const revoked = store.revokeGrant(id, grantId);
    if (!revoked) {
      res.status(404).json({ error: 'Access grant not found' });
      return;
    }

    const grants = store.listGrants(id);
    res.status(200).json({ revoked: true, grantId, grants });
  });

  return router;
}
