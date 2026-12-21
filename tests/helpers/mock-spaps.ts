import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';

export interface MockSpapsUser {
  id: string;
  email: string;
  password: string;
  role: string;
  entitlements: Set<string>;
  mfaRequired?: boolean;
  totpCode?: string;
}

export interface RecordedSpapsRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  apiKey: string | undefined;
  authorization: string | undefined;
}

interface PendingMagicLink {
  token: string;
  email: string;
  redirectUrl?: string;
  state: string;
  used: boolean;
}

interface PendingMfaChallenge {
  challengeId: string;
  challenge: string;
  userId: string;
}

export class MockSpapsServer {
  readonly serverSecretKey: string;
  readonly browserPublishableKey: string;

  private readonly server: http.Server;
  private readonly usersById = new Map<string, MockSpapsUser>();
  private readonly usersByEmail = new Map<string, MockSpapsUser>();
  private readonly activeTokens = new Map<string, string>(); // token -> userId
  private readonly magicLinksByToken = new Map<string, PendingMagicLink>();
  private readonly latestMagicLinkByEmail = new Map<string, PendingMagicLink>();
  private readonly mfaChallenges = new Map<string, PendingMfaChallenge>();

  readonly requests: RecordedSpapsRequest[] = [];
  outageMode = false;
  requireEmailConfirmationOnRegister = false;
  url = '';

  constructor() {
    // Dynamically constructed test-only keys so no secret-like literals exist in source
    this.serverSecretKey = ['spaps', 'sec', 'mock', 'server', crypto.randomBytes(6).toString('hex')].join('_');
    this.browserPublishableKey = ['spaps', 'pub', 'mock', 'browser', crypto.randomBytes(6).toString('hex')].join('_');

    this.server = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = this.server.address() as AddressInfo;
    this.url = `http://127.0.0.1:${addr.port}`;
    return this.url;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.close((err) => (err ? reject(err) : resolve()));
    });
  }

  seedUser(input: {
    id?: string;
    email: string;
    password?: string;
    role?: string;
    entitlements?: string[];
    mfaRequired?: boolean;
    totpCode?: string;
  }): { user: MockSpapsUser; token: string } {
    const email = input.email.trim().toLowerCase();
    const id = input.id ?? `usr_${crypto.randomBytes(6).toString('hex')}`;
    const user: MockSpapsUser = {
      id,
      email,
      password: input.password ?? 'Password123!',
      role: input.role ?? 'user',
      entitlements: new Set(input.entitlements ?? []),
      mfaRequired: input.mfaRequired,
      totpCode: input.totpCode ?? '123456',
    };
    this.usersById.set(id, user);
    this.usersByEmail.set(email, user);
    const token = this.issueToken(user.id);
    return { user, token };
  }

  issueToken(userId: string): string {
    const token = `tok_${crypto.randomBytes(16).toString('hex')}`;
    this.activeTokens.set(token, userId);
    return token;
  }

  revokeToken(token: string): void {
    this.activeTokens.delete(token);
  }

  setEntitlement(userId: string, entitlementKey: string, enabled: boolean): void {
    const user = this.usersById.get(userId);
    if (!user) throw new Error(`Unknown mock user ${userId}`);
    if (enabled) {
      user.entitlements.add(entitlementKey);
    } else {
      user.entitlements.delete(entitlementKey);
    }
  }

  getLastMagicLink(email: string): PendingMagicLink | undefined {
    return this.latestMagicLinkByEmail.get(email.trim().toLowerCase());
  }

  private writeJson(res: http.ServerResponse, status: number, body: unknown): void {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.end(JSON.stringify(body));
  }

  private async readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw) return {};
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private buildAuthSuccessPayload(user: MockSpapsUser) {
    const accessToken = this.issueToken(user.id);
    const refreshToken = `ref_${crypto.randomBytes(12).toString('hex')}`;
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: 3600,
      token_type: 'Bearer',
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    };
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.end();
      return;
    }

    const parsed = new URL(req.url || '/', this.url || 'http://127.0.0.1');
    const query: Record<string, string> = {};
    parsed.searchParams.forEach((v, k) => {
      query[k] = v;
    });

    const apiKeyHeader =
      typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'] : undefined;
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;

    this.requests.push({
      method: req.method || 'GET',
      path: parsed.pathname,
      query,
      apiKey: apiKeyHeader,
      authorization: authHeader,
    });

    if (this.outageMode) {
      this.writeJson(res, 500, {
        success: false,
        error: { code: 'UPSTREAM_OUTAGE', message: 'Simulated SPAPS upstream 500 error' },
      });
      return;
    }

    // GET /health
    if (req.method === 'GET' && parsed.pathname === '/health') {
      this.writeJson(res, 200, { success: true, data: { status: 'healthy' } });
      return;
    }

    // Validate API key on /api/*
    const validKey =
      apiKeyHeader === this.serverSecretKey || apiKeyHeader === this.browserPublishableKey;
    if (!validKey) {
      this.writeJson(res, 401, {
        success: false,
        error: { code: 'INVALID_API_KEY', message: 'Invalid or missing X-API-Key' },
      });
      return;
    }

    // GET /api/auth/methods
    if (req.method === 'GET' && parsed.pathname === '/api/auth/methods') {
      this.writeJson(res, 200, {
        success: true,
        data: {
          methods: [
            { method: 'magic_link', enabled: true, allowed: true, ready: true, config: {} },
            { method: 'password', enabled: true, allowed: true, ready: true, config: {} },
            { method: 'webauthn', enabled: false, allowed: false, ready: false, config: {} },
          ],
        },
      });
      return;
    }

    // POST /api/auth/login
    if (req.method === 'POST' && parsed.pathname === '/api/auth/login') {
      const body = await this.readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const user = this.usersByEmail.get(email);
      if (!user || user.password !== password) {
        this.writeJson(res, 401, {
          success: false,
          error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
        });
        return;
      }

      if (user.mfaRequired) {
        const challengeId = `mfa_${crypto.randomBytes(6).toString('hex')}`;
        const challenge = crypto.randomBytes(8).toString('hex');
        this.mfaChallenges.set(challengeId, { challengeId, challenge, userId: user.id });
        this.writeJson(res, 200, {
          success: true,
          data: {
            mfa_required: true,
            challenge_id: challengeId,
            challenge,
            expires_at: new Date(Date.now() + 300_000).toISOString(),
            methods: ['totp'],
          },
        });
        return;
      }

      this.writeJson(res, 200, { success: true, data: this.buildAuthSuccessPayload(user) });
      return;
    }

    // POST /api/auth/register
    if (req.method === 'POST' && parsed.pathname === '/api/auth/register') {
      const body = await this.readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!email || password.length < 8) {
        this.writeJson(res, 400, {
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'Valid email and 8+ character password required' },
        });
        return;
      }
      if (this.usersByEmail.has(email)) {
        this.writeJson(res, 409, {
          success: false,
          error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists' },
        });
        return;
      }
      const { user } = this.seedUser({ email, password, entitlements: [] });
      if (this.requireEmailConfirmationOnRegister) {
        this.writeJson(res, 201, {
          success: true,
          data: {
            tokens: null,
            token_type: 'Bearer',
            user: { id: user.id, email: user.email, role: user.role },
            email_confirmed: false,
          },
        });
        return;
      }
      this.writeJson(res, 200, { success: true, data: this.buildAuthSuccessPayload(user) });
      return;
    }

    // POST /api/auth/magic-link
    if (req.method === 'POST' && parsed.pathname === '/api/auth/magic-link') {
      const body = await this.readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const redirectUrl = typeof body.redirect_url === 'string' ? body.redirect_url : undefined;
      const entry: PendingMagicLink = {
        token: `ml_${crypto.randomBytes(12).toString('hex')}`,
        email,
        redirectUrl,
        state: `st_${crypto.randomBytes(6).toString('hex')}`,
        used: false,
      };
      this.magicLinksByToken.set(entry.token, entry);
      this.latestMagicLinkByEmail.set(email, entry);
      this.writeJson(res, 200, { success: true, data: { message: 'Magic link sent' } });
      return;
    }

    // POST /api/auth/verify-magic-link
    if (req.method === 'POST' && parsed.pathname === '/api/auth/verify-magic-link') {
      const body = await this.readJsonBody(req);
      const token = String(body.token || '');
      const entry = this.magicLinksByToken.get(token);
      if (!entry || entry.used) {
        this.writeJson(res, 401, {
          success: false,
          error: { code: 'INVALID_MAGIC_LINK', message: 'Magic link is invalid or already used' },
        });
        return;
      }
      entry.used = true;
      let user = this.usersByEmail.get(entry.email);
      if (!user) {
        user = this.seedUser({ email: entry.email, entitlements: [] }).user;
      }
      this.writeJson(res, 200, { success: true, data: this.buildAuthSuccessPayload(user) });
      return;
    }

    // POST /api/auth/mfa/verify
    if (req.method === 'POST' && parsed.pathname === '/api/auth/mfa/verify') {
      const body = await this.readJsonBody(req);
      const challengeId = String(body.challenge_id || '');
      const code = String(body.code || '');
      const pending = this.mfaChallenges.get(challengeId);
      if (!pending) {
        this.writeJson(res, 401, {
          success: false,
          error: { code: 'INVALID_MFA_CHALLENGE', message: 'Invalid MFA challenge' },
        });
        return;
      }
      const user = this.usersById.get(pending.userId);
      if (!user || code !== (user.totpCode || '123456')) {
        this.writeJson(res, 401, {
          success: false,
          error: { code: 'INVALID_MFA_CODE', message: 'Invalid TOTP code' },
        });
        return;
      }
      this.mfaChallenges.delete(challengeId);
      this.writeJson(res, 200, {
        success: true,
        data: { ...this.buildAuthSuccessPayload(user), mfa_method: 'totp' },
      });
      return;
    }

    // POST /api/auth/logout
    if (req.method === 'POST' && parsed.pathname === '/api/auth/logout') {
      const bearer = /^Bearer\s+(\S+)$/i.exec(authHeader || '')?.[1];
      if (bearer) {
        this.activeTokens.delete(bearer);
      }
      this.writeJson(res, 200, { success: true, data: { logged_out: true } });
      return;
    }

    // GET /api/auth/user
    if (req.method === 'GET' && parsed.pathname === '/api/auth/user') {
      const bearer = /^Bearer\s+(\S+)$/i.exec(authHeader || '')?.[1];
      const userId = bearer ? this.activeTokens.get(bearer) : undefined;
      const user = userId ? this.usersById.get(userId) : undefined;
      if (!user) {
        this.writeJson(res, 401, {
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Invalid or expired access token' },
        });
        return;
      }
      this.writeJson(res, 200, {
        success: true,
        data: {
          user: {
            id: user.id,
            email: user.email,
            role: user.role,
          },
        },
      });
      return;
    }

    // GET /api/entitlements/check?entitlement_key=...&user_id=...
    if (req.method === 'GET' && parsed.pathname === '/api/entitlements/check') {
      const key = parsed.searchParams.get('entitlement_key') || '';
      const userIdParam = parsed.searchParams.get('user_id');

      // Enforce real hosted SPAPS secret-key rule: user_id or email is REQUIRED
      if (apiKeyHeader === this.serverSecretKey && !userIdParam) {
        this.writeJson(res, 400, {
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'Either user_id or email is required' },
        });
        return;
      }

      const targetUserId = userIdParam || '';
      const user = this.usersById.get(targetUserId);
      const entitled = Boolean(user && user.entitlements.has(key));
      this.writeJson(res, 200, {
        success: true,
        data: {
          has_entitlement: entitled,
          entitlements: entitled
            ? [{ id: `ent_${targetUserId}_${key}`, key, status: 'active' }]
            : [],
        },
      });
      return;
    }

    // POST /api/stripe/checkout-sessions
    if (req.method === 'POST' && parsed.pathname === '/api/stripe/checkout-sessions') {
      const bearer = /^Bearer\s+(\S+)$/i.exec(authHeader || '')?.[1];
      const userId = bearer ? this.activeTokens.get(bearer) : undefined;
      if (!userId) {
        this.writeJson(res, 401, {
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        });
        return;
      }
      const body = await this.readJsonBody(req);
      const sessionId = `cs_mock_${crypto.randomBytes(6).toString('hex')}`;
      const successUrl = typeof body.success_url === 'string' ? body.success_url : '';
      this.writeJson(res, 200, {
        success: true,
        data: {
          id: sessionId,
          status: 'open',
          url: `https://checkout.stripe.example/pay/${sessionId}?return=${encodeURIComponent(successUrl)}`,
        },
      });
      return;
    }

    this.writeJson(res, 404, {
      success: false,
      error: { code: 'NOT_FOUND', message: `Mock SPAPS endpoint not found: ${parsed.pathname}` },
    });
  }
}
