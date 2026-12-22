import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type CreatedApp } from '../../server/app.js';
import { compileArtifactTsx } from '../../server/compiler.js';
import type {
  ArtifactDetailResponse,
  ArtifactGrant,
  ArtifactListResponse,
  CompileResponse,
  HealthResponse,
  MeResponse,
} from '../../shared/types.js';
import { MockSpapsServer } from '../helpers/mock-spaps.js';

const VALID_TSX = `
import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';

export default function CounterDemo(): React.ReactElement {
  const [n, setN] = useState<number>(1);
  return (
    <div className="p-6 bg-white text-stone-900">
      <Sparkles className="w-4 h-4" />
      <button type="button" onClick={() => setN((v) => v + 1)}>Count: {n}</button>
    </div>
  );
}
`;

describe('SPAPS Artifacts Server & Compiler Integration Suite', () => {
  let mockSpaps: MockSpapsServer;
  let createdApp: CreatedApp;
  let httpServer: http.Server;
  let baseUrl = '';
  let tempDataDir = '';

  let ownerUser: { id: string; email: string; token: string };
  let teammateUser: { id: string; email: string; token: string };
  let guestUser: { id: string; email: string; token: string };
  let externalUser: { id: string; email: string; token: string };

  beforeAll(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaps-artifacts-test-'));
    mockSpaps = new MockSpapsServer();
    const spapsUrl = await mockSpaps.start();

    const owner = mockSpaps.seedUser({
      email: 'owner@acme.example',
      entitlements: ['team_member'],
    });
    ownerUser = { id: owner.user.id, email: owner.user.email, token: owner.token };

    const teammate = mockSpaps.seedUser({
      email: 'teammate@acme.example',
      entitlements: ['team_member'],
    });
    teammateUser = { id: teammate.user.id, email: teammate.user.email, token: teammate.token };

    const guest = mockSpaps.seedUser({
      email: 'guest@outsider.example',
      entitlements: [],
    });
    guestUser = { id: guest.user.id, email: guest.user.email, token: guest.token };

    const ext = mockSpaps.seedUser({
      email: 'external@example.com',
      entitlements: [],
    });
    externalUser = { id: ext.user.id, email: ext.user.email, token: ext.token };

    createdApp = await createApp({
      dataDir: tempDataDir,
      spapsApiUrl: spapsUrl,
      spapsApiKey: mockSpaps.serverSecretKey,
      publicSpapsApiUrl: spapsUrl,
      publicSpapsPublishableKey: mockSpaps.browserPublishableKey,
      teamEntitlementKey: 'team_member',
      teamEmailDomains: [],
    });

    httpServer = http.createServer(createdApp.app);
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (httpServer?.listening) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
    createdApp?.close();
    if (mockSpaps?.url) {
      await mockSpaps.stop();
    }
    if (tempDataDir) {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  });

  async function api(
    route: string,
    opts: { method?: string; token?: string; body?: unknown } = {},
  ): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
    const headers: Record<string, string> = {};
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${route}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // non-json
    }
    return { status: res.status, json, text };
  }

  describe('TypeScript Artifact Compiler & Allowlist', () => {
    it('compiles valid TSX offline with bundled JS and Tailwind utility CSS', async () => {
      const res = await compileArtifactTsx(VALID_TSX);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.compiledJs.length).toBeGreaterThan(1000);
        expect(res.compiledCss).toContain('.bg-white');
        expect(res.compiledCss).toContain('.p-6');
      }
    });

    it('rejects broken TypeScript syntax and type errors with structured diagnostics', async () => {
      const brokenSyntax = await compileArtifactTsx('export default function Bad( { return <div/>; }');
      expect(brokenSyntax.ok).toBe(false);
      if (!brokenSyntax.ok) {
        expect(brokenSyntax.diagnostics.length).toBeGreaterThan(0);
        expect(brokenSyntax.diagnostics[0]?.line).toBeGreaterThanOrEqual(1);
        expect(brokenSyntax.diagnostics[0]?.column).toBeGreaterThanOrEqual(1);
      }

      const typeError = await compileArtifactTsx(`
        import React from 'react';
        export default function BadTypes(): React.ReactElement {
          const count: number = "not a number";
          return <div>{count}</div>;
        }
      `);
      expect(typeError.ok).toBe(false);
      if (!typeError.ok) {
        expect(typeError.diagnostics.some((d) => d.message.includes('string'))).toBe(true);
      }
    });

    it('rejects // @ts-nocheck bypasses', async () => {
      const res = await compileArtifactTsx(`
        // @ts-nocheck
        import React from 'react';
        export default function Bypass() { return <div />; }
      `);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics.some((d) => d.message.includes('@ts-nocheck'))).toBe(true);
      }
    });

    it('rejects disallowed imports (fs, remote URLs, relative paths, dynamic import)', async () => {
      const fsImport = await compileArtifactTsx(`
        import fs from 'fs';
        import React from 'react';
        export default function BadFs() { return <div>{String(Boolean(fs))}</div>; }
      `);
      expect(fsImport.ok).toBe(false);
      if (!fsImport.ok) {
        expect(fsImport.diagnostics.some((d) => d.message.includes('Disallowed import "fs"'))).toBe(true);
      }

      const remoteImport = await compileArtifactTsx(`
        import x from 'https://cdn.example.com/evil.js';
        import React from 'react';
        export default function BadUrl() { return <div>{String(x)}</div>; }
      `);
      expect(remoteImport.ok).toBe(false);
      if (!remoteImport.ok) {
        expect(remoteImport.diagnostics.some((d) => d.message.includes('Disallowed import'))).toBe(true);
      }

      const relImport = await compileArtifactTsx(`
        import x from './secret';
        import React from 'react';
        export default function BadRel() { return <div>{String(x)}</div>; }
      `);
      expect(relImport.ok).toBe(false);
      if (!relImport.ok) {
        expect(relImport.diagnostics.some((d) => d.message.includes('Disallowed import'))).toBe(true);
      }
    });

    it('supports authenticated POST /api/artifacts/compile for live preview', async () => {
      const unauth = await api('/api/artifacts/compile', {
        method: 'POST',
        body: { sourceTsx: VALID_TSX },
      });
      expect(unauth.status).toBe(401);

      const authRes = await api('/api/artifacts/compile', {
        method: 'POST',
        token: ownerUser.token,
        body: { sourceTsx: VALID_TSX },
      });
      expect(authRes.status).toBe(200);
      const body = authRes.json as unknown as CompileResponse;
      expect(body.ok).toBe(true);
    });
  });

  describe('Health, Public Access & SPAPS Endpoint Contract', () => {
    it('probes GET ${SPAPS_API_URL}/health and reports healthy status', async () => {
      const res = await api('/api/health');
      expect(res.status).toBe(200);
      const body = res.json as unknown as HealthResponse;
      expect(body.ok).toBe(true);
      expect(body.spaps?.reachable).toBe(true);
      expect(mockSpaps.requests.some((r) => r.path === '/health')).toBe(true);
    });

    it('serves public seeded artifact anonymously with compiled bundle and accessReason=public', async () => {
      const res = await api('/api/artifacts/saas-roi-payback-modeler');
      expect(res.status).toBe(200);
      const data = res.json as unknown as ArtifactDetailResponse;
      expect(data.accessReason).toBe('public');
      expect(data.isOwner).toBe(false);
      expect(data.grants).toBeUndefined();
      expect(data.artifact.compiledJs.length).toBeGreaterThan(1000);
      expect(data.artifact.compiledCss.length).toBeGreaterThan(100);
    });

    it('verifies /api/me live against SPAPS and returns Team vs Guest truthfully', async () => {
      const teamMe = await api('/api/me', { token: ownerUser.token });
      expect(teamMe.status).toBe(200);
      const teamData = teamMe.json as unknown as MeResponse;
      expect(teamData.user.email).toBe('owner@acme.example');
      expect(teamData.isTeamMember).toBe(true);
      expect(teamData.teamReason).toBe('spaps_entitlement');

      const guestMe = await api('/api/me', { token: guestUser.token });
      expect(guestMe.status).toBe(200);
      const guestData = guestMe.json as unknown as MeResponse;
      expect(guestData.isTeamMember).toBe(false);
      expect(guestData.teamReason).toBe('none');
    });
  });

  describe('Private, Team Entitlement & External Invite Flows', () => {
    let privateArtifactId = '';
    let privateArtifactSlug = '';
    let teamArtifactSlug = '';

    it('creates private artifact and enforces 401 anonymous (zero leak), 403 non-invited, 200 owner', async () => {
      const created = await api('/api/artifacts', {
        method: 'POST',
        token: ownerUser.token,
        body: {
          title: 'Secret Board Deck',
          sourceTsx: VALID_TSX,
          visibility: 'private',
        },
      });
      expect(created.status).toBe(201);
      const createdData = created.json as unknown as ArtifactDetailResponse;
      privateArtifactId = createdData.artifact.id;
      privateArtifactSlug = createdData.artifact.slug;

      // Anonymous -> 401 with ZERO source, bundle, or title leaked
      const anon = await api(`/api/artifacts/${privateArtifactSlug}`);
      expect(anon.status).toBe(401);
      expect(anon.json).toEqual({ error: 'Authentication required', requiresAuth: true });
      expect(anon.text).not.toContain('Secret Board Deck');
      expect(anon.text).not.toContain('CounterDemo');
      expect(anon.text).not.toContain('compiledJs');

      // Signed-in non-invited user -> 403 with ZERO source leaked
      const nonInvited = await api(`/api/artifacts/${privateArtifactSlug}`, {
        token: guestUser.token,
      });
      expect(nonInvited.status).toBe(403);
      expect(nonInvited.text).not.toContain('Secret Board Deck');
      expect(nonInvited.text).not.toContain('CounterDemo');
      expect(nonInvited.text).not.toContain('compiledJs');

      // Owner -> 200 with accessReason=owner and grants array
      const ownerView = await api(`/api/artifacts/${privateArtifactSlug}`, {
        token: ownerUser.token,
      });
      expect(ownerView.status).toBe(200);
      const ownerData = ownerView.json as unknown as ArtifactDetailResponse;
      expect(ownerData.accessReason).toBe('owner');
      expect(ownerData.isOwner).toBe(true);
      expect(Array.isArray(ownerData.grants)).toBe(true);
    });

    it('enforces live SPAPS team_member entitlement on team artifacts and instant revocation', async () => {
      const created = await api('/api/artifacts', {
        method: 'POST',
        token: ownerUser.token,
        body: {
          title: 'Internal Team Metrics',
          sourceTsx: VALID_TSX,
          visibility: 'team',
        },
      });
      expect(created.status).toBe(201);
      teamArtifactSlug = (created.json as unknown as ArtifactDetailResponse).artifact.slug;

      // Signed-in teammate WITH team_member entitlement -> 200
      const teammateRes = await api(`/api/artifacts/${teamArtifactSlug}`, {
        token: teammateUser.token,
      });
      expect(teammateRes.status).toBe(200);
      const teammateData = teammateRes.json as unknown as ArtifactDetailResponse;
      expect(teammateData.accessReason).toBe('team_entitlement');
      expect(teammateData.isOwner).toBe(false);
      expect(teammateData.grants).toBeUndefined();

      // Signed-in guest WITHOUT team_member entitlement -> 403
      const guestRes = await api(`/api/artifacts/${teamArtifactSlug}`, {
        token: guestUser.token,
      });
      expect(guestRes.status).toBe(403);
      expect(guestRes.text).not.toContain('Internal Team Metrics');

      // Flip teammate's team_member entitlement OFF in SPAPS -> immediately 403!
      mockSpaps.setEntitlement(teammateUser.id, 'team_member', false);
      const revokedTeamRes = await api(`/api/artifacts/${teamArtifactSlug}`, {
        token: teammateUser.token,
      });
      expect(revokedTeamRes.status).toBe(403);

      // Restore entitlement for later tests
      mockSpaps.setEntitlement(teammateUser.id, 'team_member', true);
    });

    it('supports external email invite -> explicit_invite 200 -> owner revoke -> immediate 403', async () => {
      // Owner invites external@example.com
      const grantRes = await api(`/api/artifacts/${privateArtifactId}/grants`, {
        method: 'POST',
        token: ownerUser.token,
        body: { email: 'External@Example.com' },
      });
      expect(grantRes.status).toBe(201);
      const grant = grantRes.json.grant as ArtifactGrant;
      expect(grant.granteeEmail).toBe('external@example.com');
      expect(grant.status).toBe('pending');

      // Invited external user opens private artifact -> 200 explicit_invite
      const extView = await api(`/api/artifacts/${privateArtifactSlug}`, {
        token: externalUser.token,
      });
      expect(extView.status).toBe(200);
      const extData = extView.json as unknown as ArtifactDetailResponse;
      expect(extData.accessReason).toBe('explicit_invite');
      expect(extData.isOwner).toBe(false);
      expect(extData.grants).toBeUndefined();

      // External user also sees it under sharedWithMe (with zero source/compiledJs leaked in list)
      const listRes = await api('/api/artifacts', { token: externalUser.token });
      expect(listRes.status).toBe(200);
      const listData = listRes.json as unknown as ArtifactListResponse;
      expect(listData.sharedWithMe.some((a) => a.slug === privateArtifactSlug)).toBe(true);
      expect(listData.teamByAuthor).toEqual([]);
      expect(listRes.text).not.toContain('sourceTsx');
      expect(listRes.text).not.toContain('compiledJs');

      // Owner inspects grants and sees grant lazily bound to Active
      const ownerInspect = await api(`/api/artifacts/${privateArtifactSlug}`, {
        token: ownerUser.token,
      });
      const updatedGrant = (ownerInspect.json as unknown as ArtifactDetailResponse).grants?.find(
        (g) => g.id === grant.id,
      );
      expect(updatedGrant?.status).toBe('active');
      expect(updatedGrant?.granteeUserId).toBe(externalUser.id);

      // Owner revokes grant -> next request immediately returns 403
      const revokeRes = await api(`/api/artifacts/${privateArtifactId}/grants/${grant.id}`, {
        method: 'DELETE',
        token: ownerUser.token,
      });
      expect(revokeRes.status).toBe(200);

      const afterRevoke = await api(`/api/artifacts/${privateArtifactSlug}`, {
        token: externalUser.token,
      });
      expect(afterRevoke.status).toBe(403);
      expect(afterRevoke.text).not.toContain('Secret Board Deck');
    });

    it('blocks cross-user IDOR on PUT/DELETE/grant/revoke and ignores spoofed ?user_id=', async () => {
      // Non-owner attempts PUT, DELETE, grant, revoke -> all 403
      const putAttempt = await api(`/api/artifacts/${privateArtifactId}`, {
        method: 'PUT',
        token: teammateUser.token,
        body: { title: 'Hijacked', visibility: 'public' },
      });
      expect(putAttempt.status).toBe(403);

      const grantAttempt = await api(`/api/artifacts/${privateArtifactId}/grants`, {
        method: 'POST',
        token: teammateUser.token,
        body: { email: 'attacker@evil.example' },
      });
      expect(grantAttempt.status).toBe(403);

      const deleteAttempt = await api(`/api/artifacts/${privateArtifactId}`, {
        method: 'DELETE',
        token: teammateUser.token,
      });
      expect(deleteAttempt.status).toBe(403);

      // Passing ?user_id=<ownerId> as guest NEVER bypasses SPAPS identity or entitlement check
      const reqCountBefore = mockSpaps.requests.length;
      const spoofedTeam = await api(
        `/api/artifacts/${teamArtifactSlug}?user_id=${encodeURIComponent(ownerUser.id)}`,
        { token: guestUser.token },
      );
      expect(spoofedTeam.status).toBe(403);

      const entitlementCalls = mockSpaps.requests
        .slice(reqCountBefore)
        .filter((r) => r.path === '/api/entitlements/check');
      expect(entitlementCalls.length).toBeGreaterThan(0);
      for (const call of entitlementCalls) {
        expect(call.query.user_id).toBe(guestUser.id);
        expect(call.query.user_id).not.toBe(ownerUser.id);
      }

      // Spoofing ?user_id= on private artifact still returns 403
      const spoofedPrivate = await api(
        `/api/artifacts/${privateArtifactSlug}?user_id=${encodeURIComponent(ownerUser.id)}`,
        { token: guestUser.token },
      );
      expect(spoofedPrivate.status).toBe(403);
    });

    it('returns 401 immediately for revoked/logged-out SPAPS token and 503 fail-closed on SPAPS 500 outage', async () => {
      const disposable = mockSpaps.seedUser({
        email: 'ephemeral@acme.example',
        entitlements: ['team_member'],
      });
      const okBefore = await api('/api/me', { token: disposable.token });
      expect(okBefore.status).toBe(200);

      // Revoke token in mock SPAPS (equivalent to logout)
      mockSpaps.revokeToken(disposable.token);
      const afterRevoke = await api('/api/me', { token: disposable.token });
      expect(afterRevoke.status).toBe(401);

      const privateAfterRevoke = await api(`/api/artifacts/${privateArtifactSlug}`, {
        token: disposable.token,
      });
      expect(privateAfterRevoke.status).toBe(401);

      // Simulate SPAPS 500 outage -> must fail closed with 503
      mockSpaps.outageMode = true;
      try {
        const outageMe = await api('/api/me', { token: ownerUser.token });
        expect(outageMe.status).toBe(503);

        const outagePrivate = await api(`/api/artifacts/${privateArtifactSlug}`, {
          token: ownerUser.token,
        });
        expect(outagePrivate.status).toBe(503);
      } finally {
        mockSpaps.outageMode = false;
      }
    });
  });

  describe('Hosted Creator Pass ($19 one-time), Free Demo Caps & Abuse Limits', () => {
    let billedApp: CreatedApp;
    let billedServer: http.Server;
    let billedBaseUrl = '';
    let billedDataDir = '';

    beforeAll(async () => {
      billedDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaps-artifacts-billed-'));
      billedApp = await createApp({
        dataDir: billedDataDir,
        spapsApiUrl: mockSpaps.url,
        spapsApiKey: mockSpaps.serverSecretKey,
        publicSpapsApiUrl: mockSpaps.url,
        publicSpapsPublishableKey: mockSpaps.browserPublishableKey,
        publicAppUrl: 'https://artifacts.sweetpotato.dev',
        hostedBannerEnabled: true,
        creatorPriceId: 'price_mock_creator_19',
        creatorEntitlementKey: 'artifacts_creator',
        freeDemoMaxArtifacts: 1,
        freeDemoMaxGrants: 2,
        freeDemoMaxCompilesPerDay: 20,
        creatorMaxArtifacts: 25,
        creatorMaxGrants: 25,
        compileBurstPerMinute: 4,
      });

      billedServer = http.createServer(billedApp.app);
      await new Promise<void>((resolve) => {
        billedServer.listen(0, '127.0.0.1', () => resolve());
      });
      const addr = billedServer.address() as AddressInfo;
      billedBaseUrl = `http://127.0.0.1:${addr.port}`;
    });

    afterAll(async () => {
      if (billedServer?.listening) {
        await new Promise<void>((resolve) => billedServer.close(() => resolve()));
      }
      billedApp?.close();
      if (billedDataDir) {
        fs.rmSync(billedDataDir, { recursive: true, force: true });
      }
    });

    async function billedApi(
      route: string,
      opts: { method?: string; token?: string; body?: unknown } = {},
    ): Promise<{ status: number; json: Record<string, unknown> }> {
      const headers: Record<string, string> = {};
      if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${billedBaseUrl}${route}`, {
        method: opts.method ?? 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: res.status, json };
    }

    it('allows 1 Free Demo artifact, blocks the 2nd with 402 + checkout URL, and unlocks after artifacts_creator entitlement', async () => {
      const freeUser = mockSpaps.seedUser({
        email: 'creator-demo@example.com',
        entitlements: [],
      });

      // Public config advertises hosted banner + Creator billing cleanly without leaking secrets
      const cfg = await billedApi('/api/config');
      expect(cfg.status).toBe(200);
      expect(cfg.json.hostedBannerEnabled).toBe(true);
      expect(cfg.json.creatorBillingEnabled).toBe(true);

      // /api/me reports free_demo quota
      const meBefore = await billedApi('/api/me', { token: freeUser.token });
      expect(meBefore.status).toBe(200);
      expect((meBefore.json as unknown as MeResponse).quota.plan).toBe('free_demo');
      expect((meBefore.json as unknown as MeResponse).quota.maxArtifacts).toBe(1);

      // 1st artifact succeeds under Free Demo
      const first = await billedApi('/api/artifacts', {
        method: 'POST',
        token: freeUser.token,
        body: { title: 'Free Demo App 1', sourceTsx: VALID_TSX, visibility: 'private' },
      });
      expect(first.status).toBe(201);
      const firstId = (first.json as unknown as ArtifactDetailResponse).artifact.id;

      // 2nd artifact hits 402 ARTIFACT_LIMIT_REACHED with upgradeAvailable=true
      const second = await billedApi('/api/artifacts', {
        method: 'POST',
        token: freeUser.token,
        body: { title: 'Free Demo App 2', sourceTsx: VALID_TSX, visibility: 'private' },
      });
      expect(second.status).toBe(402);
      expect(second.json.code).toBe('ARTIFACT_LIMIT_REACHED');
      expect(second.json.upgradeAvailable).toBe(true);

      // Grant limit on Free Demo (max 2) blocks 3rd invite with 402
      expect(
        (
          await billedApi(`/api/artifacts/${firstId}/grants`, {
            method: 'POST',
            token: freeUser.token,
            body: { email: 'one@example.com' },
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await billedApi(`/api/artifacts/${firstId}/grants`, {
            method: 'POST',
            token: freeUser.token,
            body: { email: 'two@example.com' },
          })
        ).status,
      ).toBe(201);
      const thirdGrant = await billedApi(`/api/artifacts/${firstId}/grants`, {
        method: 'POST',
        token: freeUser.token,
        body: { email: 'three@example.com' },
      });
      expect(thirdGrant.status).toBe(402);
      expect(thirdGrant.json.code).toBe('GRANT_LIMIT_REACHED');

      // Checkout endpoint creates one-time Stripe session through SPAPS
      const checkout = await billedApi('/api/billing/checkout', {
        method: 'POST',
        token: freeUser.token,
      });
      expect(checkout.status).toBe(200);
      expect(String(checkout.json.url)).toContain('checkout.stripe.example');

      // Grant artifacts_creator entitlement in SPAPS -> immediately unlocks 2nd artifact!
      mockSpaps.setEntitlement(freeUser.user.id, 'artifacts_creator', true);
      const meAfter = await billedApi('/api/me', { token: freeUser.token });
      expect((meAfter.json as unknown as MeResponse).quota.plan).toBe('creator_pass');
      expect((meAfter.json as unknown as MeResponse).quota.maxArtifacts).toBe(25);

      const secondAfterPay = await billedApi('/api/artifacts', {
        method: 'POST',
        token: freeUser.token,
        body: { title: 'Paid Creator App 2', sourceTsx: VALID_TSX, visibility: 'private' },
      });
      expect(secondAfterPay.status).toBe(201);
    });

    it('enforces per-minute compile burst protection (429) to prevent CPU abuse', async () => {
      const burstUser = mockSpaps.seedUser({
        email: 'burst-tester@example.com',
        entitlements: ['artifacts_creator'],
      });

      for (let i = 0; i < 4; i += 1) {
        const res = await billedApi('/api/artifacts/compile', {
          method: 'POST',
          token: burstUser.token,
          body: { sourceTsx: VALID_TSX },
        });
        expect(res.status).toBe(200);
      }

      const fifth = await billedApi('/api/artifacts/compile', {
        method: 'POST',
        token: burstUser.token,
        body: { sourceTsx: VALID_TSX },
      });
      expect(fifth.status).toBe(429);
      expect(fifth.json.code).toBe('COMPILE_BURST_LIMIT');
    });
  });

  describe('Coding Agent Direct Upload, Device Login & CLI (/cli.mjs, /skill.md)', () => {
    it('serves GET /skill.md and executable GET /cli.mjs pointing at server origin', async () => {
      const skillRes = await fetch(`${baseUrl}/skill.md`);
      expect(skillRes.status).toBe(200);
      expect(skillRes.headers.get('content-type') || '').toContain('text/markdown');
      const skillBody = await skillRes.text();
      expect(skillBody).toContain('name: spaps-artifacts-builder');
      expect(skillBody).toContain('spaps-artifacts publish');
      expect(skillBody).toContain('NEVER ask the user to copy and paste code');
      expect(skillBody).not.toMatch(/spaps_sec_[A-Za-z0-9_-]{8,}/);

      const cliRes = await fetch(`${baseUrl}/cli.mjs`);
      expect(cliRes.status).toBe(200);
      expect(cliRes.headers.get('content-type') || '').toContain('javascript');
      const cliBody = await cliRes.text();
      expect(cliBody).toContain('#!/usr/bin/env node');
      expect(cliBody).toContain('/api/artifacts/publish');
      expect(cliBody).toContain('/api/agent/device/start');
      expect(cliBody).toContain(baseUrl);
    });

    it('completes device login -> single-use handoff -> direct upsert publish -> live SPAPS enforcement -> instant revoke', async () => {
      // 1. Agent starts device flow
      const start = await api('/api/agent/device/start', {
        method: 'POST',
        body: { label: 'Claude Code Test' },
      });
      expect(start.status).toBe(200);
      const deviceCode = String(start.json.deviceCode);
      const userCode = String(start.json.userCode);
      expect(String(start.json.verifyUrl)).toContain(`/connect?code=${encodeURIComponent(userCode)}`);

      // Poll before approval -> pending
      const pollPending = await api('/api/agent/device/poll', {
        method: 'POST',
        body: { deviceCode },
      });
      expect(pollPending.status).toBe(200);
      expect(pollPending.json.status).toBe('pending');

      // 2. Signed-in SPAPS browser user approves device code
      const approve = await api('/api/agent/device/approve', {
        method: 'POST',
        token: ownerUser.token,
        body: { userCode },
      });
      expect(approve.status).toBe(200);
      expect(approve.json.approved).toBe(true);
      const tokenId = String((approve.json.tokenSummary as { id: string }).id);

      // 3. Poll receives personal agent token ONCE; second poll returns expired
      const pollApproved = await api('/api/agent/device/poll', {
        method: 'POST',
        body: { deviceCode },
      });
      expect(pollApproved.status).toBe(200);
      expect(pollApproved.json.status).toBe('approved');
      const agentToken = String(pollApproved.json.token);
      expect(agentToken.startsWith('art_pat_')).toBe(true);

      const pollAgain = await api('/api/agent/device/poll', {
        method: 'POST',
        body: { deviceCode },
      });
      expect(pollAgain.json.status).toBe('expired');

      // 4. Agent token CANNOT mint new tokens or approve device codes (strict 403)
      const mintAttempt = await api('/api/agent/tokens', {
        method: 'POST',
        token: agentToken,
        body: { label: 'Escalation Attempt' },
      });
      expect(mintAttempt.status).toBe(403);

      // 5. Agent publishes a brand-new private artifact + invites an external email directly
      const created = await api('/api/artifacts/publish', {
        method: 'POST',
        token: agentToken,
        body: {
          title: 'Agent Published Estimator',
          slug: 'agent-published-estimator',
          visibility: 'private',
          inviteEmails: ['partner-cli@example.com'],
          sourceTsx: VALID_TSX,
        },
      });
      expect(created.status).toBe(201);
      expect(created.json.action).toBe('created');
      expect(String(created.json.url)).toBe(`${baseUrl}/a/agent-published-estimator`);
      expect((created.json.grants as ArtifactGrant[]).map((g) => g.granteeEmail)).toContain(
        'partner-cli@example.com',
      );

      // 6. Agent updates the exact same slug in place (action='updated', flipped to public)
      const updated = await api('/api/artifacts/publish', {
        method: 'POST',
        token: agentToken,
        body: {
          title: 'Agent Published Estimator v2',
          slug: 'agent-published-estimator',
          visibility: 'public',
          sourceTsx: VALID_TSX,
        },
      });
      expect(updated.status).toBe(200);
      expect(updated.json.action).toBe('updated');
      expect((updated.json.artifact as { visibility: string }).visibility).toBe('public');

      // 7. Another user cannot overwrite ownerUser's slug (strict 403 IDOR block)
      const guestTokenMint = await api('/api/agent/tokens', {
        method: 'POST',
        token: guestUser.token,
        body: { label: 'Guest CLI' },
      });
      expect(guestTokenMint.status).toBe(201);
      const guestAgentToken = String(guestTokenMint.json.token);

      const hijack = await api('/api/artifacts/publish', {
        method: 'POST',
        token: guestAgentToken,
        body: {
          title: 'Hijacked',
          slug: 'agent-published-estimator',
          sourceTsx: VALID_TSX,
        },
      });
      expect(hijack.status).toBe(403);

      // 8. Live SPAPS outage fails closed with 503 even on valid agent tokens
      mockSpaps.outageMode = true;
      try {
        const outageRes = await api('/api/me', { token: agentToken });
        expect(outageRes.status).toBe(503);
      } finally {
        mockSpaps.outageMode = false;
      }

      // 9. Browser revokes agent token -> immediate 401
      const revokeRes = await api(`/api/agent/tokens/${tokenId}`, {
        method: 'DELETE',
        token: ownerUser.token,
      });
      expect(revokeRes.status).toBe(200);

      const afterRevoke = await api('/api/me', { token: agentToken });
      expect(afterRevoke.status).toBe(401);
    });
  });
});
