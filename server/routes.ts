import { Router } from 'express';
import type { Request, Response } from 'express';
import type {
  AccessReason,
  ArtifactDetailResponse,
  ArtifactListResponse,
  ArtifactVisibility,
  HealthResponse,
  MeResponse,
  TeamAuthorGroup,
} from '../shared/types.js';
import type { AppConfig } from './config.js';
import type { ArtifactStore } from './db.js';
import { compileArtifactTsx } from './compiler.js';
import {
  extractBearerToken,
  probeSpapsHealth,
  SpapsAuthFailure,
  verifySessionWithSpaps,
  type VerifiedSessionContext,
} from './spaps.js';

const VALID_VISIBILITIES = new Set<ArtifactVisibility>(['private', 'team', 'public']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

async function requireVerifiedSession(
  req: Request,
  res: Response,
  config: AppConfig,
  store: ArtifactStore,
): Promise<VerifiedSessionContext | null> {
  const token = extractBearerToken(req.headers.authorization);
  try {
    const session = await verifySessionWithSpaps(config, token);
    store.upsertUser(session.user);
    return session;
  } catch (err) {
    sendAuthFailure(res, err);
    return null;
  }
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

export function createApiRouter(config: AppConfig, store: ArtifactStore): Router {
  const router = Router();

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
    res.status(200).json({
      apiUrl: config.publicSpapsApiUrl,
      publishableKey: config.publicSpapsPublishableKey,
    });
  });

  // Live SPAPS identity & team entitlement check
  router.get('/me', async (req: Request, res: Response) => {
    const session = await requireVerifiedSession(req, res, config, store);
    if (!session) return;

    const payload: MeResponse = {
      user: session.user,
      isTeamMember: session.isTeamMember,
      teamReason: session.teamReason,
      entitlementKey: config.teamEntitlementKey,
    };
    res.status(200).json(payload);
  });

  // List artifacts strictly filtered by server-side access rules (never returns source/compiled bundles)
  router.get('/artifacts', async (req: Request, res: Response) => {
    const session = await requireVerifiedSession(req, res, config, store);
    if (!session) return;

    const mine = store.listMine(session.user.id);
    const sharedWithMe = store.listSharedWithUser(session.user.id, session.user.email);

    const teamByAuthor: TeamAuthorGroup[] = [];
    if (session.isTeamMember) {
      const teamArtifacts = store.listTeamVisibleForMember(session.user.id, session.user.email);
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
    const session = await requireVerifiedSession(req, res, config, store);
    if (!session) return;

    const sourceTsx = typeof req.body?.sourceTsx === 'string' ? req.body.sourceTsx : '';
    const result = await compileArtifactTsx(sourceTsx);
    res.status(200).json(result);
  });

  // Create artifact owned by verified SPAPS user
  router.post('/artifacts', async (req: Request, res: Response) => {
    const session = await requireVerifiedSession(req, res, config, store);
    if (!session) return;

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
          session = await verifySessionWithSpaps(config, token);
          store.upsertUser(session.user);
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
      session = await verifySessionWithSpaps(config, token);
      store.upsertUser(session.user);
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
    const session = await requireVerifiedSession(req, res, config, store);
    if (!session) return;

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
    const session = await requireVerifiedSession(req, res, config, store);
    if (!session) return;

    const id = String(req.params.id || '');
    const existing = store.getArtifactById(id);
    if (!existing) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }

    if (existing.ownerUserId !== session.user.id) {
      res.status(403).json({ error: 'Only the artifact owner can delete this artifact.' });
      return;
    }

    store.deleteArtifact(id);
    res.status(200).json({ deleted: true, id });
  });

  // Grant access to an internal or external email (owner only)
  router.post('/artifacts/:id/grants', async (req: Request, res: Response) => {
    const session = await requireVerifiedSession(req, res, config, store);
    if (!session) return;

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

    const grant = store.addGrant(id, email, session.user.id);
    const grants = store.listGrants(id);
    res.status(201).json({ grant, grants });
  });

  // Immediately revoke an access grant (owner only)
  router.delete('/artifacts/:id/grants/:grantId', async (req: Request, res: Response) => {
    const session = await requireVerifiedSession(req, res, config, store);
    if (!session) return;

    const id = String(req.params.id || '');
    const grantId = String(req.params.grantId || '');
    const existing = store.getArtifactById(id);
    if (!existing) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }

    if (existing.ownerUserId !== session.user.id) {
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
