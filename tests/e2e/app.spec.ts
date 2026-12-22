import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AddressInfo } from 'node:net';
import { test, expect } from '@playwright/test';

const execFileAsync = promisify(execFile);
import { createApp, type CreatedApp } from '../../server/app.js';
import type { ArtifactDetailResponse, ArtifactGrant } from '../../shared/types.js';
import { MockSpapsServer } from '../helpers/mock-spaps.js';

const SANDBOX_PROBE_TSX = `
import React, { useEffect, useState } from 'react';

export default function SandboxProbe(): React.ReactElement {
  const [parentStatus, setParentStatus] = useState<string>('checking');
  const [storageStatus, setStorageStatus] = useState<string>('checking');

  useEffect(() => {
    try {
      const parentDoc = window.parent.document;
      setParentStatus(parentDoc ? 'LEAKED_PARENT' : 'PARENT_BLOCKED');
    } catch {
      setParentStatus('PARENT_BLOCKED');
    }

    try {
      const ls = window.localStorage;
      const keyCount = ls.length;
      setStorageStatus(\`LEAKED_STORAGE_\${keyCount}\`);
    } catch {
      setStorageStatus('STORAGE_BLOCKED');
    }
  }, []);

  return (
    <div className="p-6 font-mono text-sm">
      <div data-testid="probe-parent">{parentStatus}</div>
      <div data-testid="probe-storage">{storageStatus}</div>
    </div>
  );
}
`;

const PRIVATE_CLIENT_TSX = `
import React, { useState } from 'react';

export default function ConfidentialProposal(): React.ReactElement {
  const [approved, setApproved] = useState(false);
  return (
    <div className="p-6 bg-white text-stone-900">
      <h1 data-testid="private-artifact-heading">Confidential Client Artifact</h1>
      <button
        type="button"
        data-testid="approve-scope-btn"
        onClick={() => setApproved(true)}
        className="mt-3 px-3 py-1.5 rounded bg-stone-900 text-white text-sm"
      >
        {approved ? 'Scope Approved' : 'Approve Scope'}
      </button>
    </div>
  );
}
`;

let mockSpaps: MockSpapsServer;
let createdApp: CreatedApp;
let httpServer: http.Server;
let appUrl = '';
let tempDataDir = '';

let ownerToken = '';
let externalEmail = 'invited-client@partner.example';
let externalPassword = 'ExternalUser123!';

test.describe('SPAPS Artifacts End-to-End Browser Verification', () => {
  test.beforeAll(async () => {
    const builtIndex = path.resolve(process.cwd(), 'dist', 'client', 'index.html');
    if (!fs.existsSync(builtIndex)) {
      throw new Error('dist/client/index.html not found. Run "npm run build" before "npm run test:e2e".');
    }

    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaps-artifacts-e2e-'));
    mockSpaps = new MockSpapsServer();
    const spapsUrl = await mockSpaps.start();

    const owner = mockSpaps.seedUser({
      email: 'alice@acme.example',
      password: 'OwnerPassword123!',
      entitlements: ['team_member'],
    });
    ownerToken = owner.token;

    mockSpaps.seedUser({
      email: externalEmail,
      password: externalPassword,
      entitlements: [],
    });

    createdApp = await createApp({
      dataDir: tempDataDir,
      spapsApiUrl: spapsUrl,
      spapsApiKey: mockSpaps.serverSecretKey,
      publicSpapsApiUrl: spapsUrl,
      publicSpapsPublishableKey: mockSpaps.browserPublishableKey,
      teamEntitlementKey: 'team_member',
      teamEmailDomains: [],
      hostedBannerEnabled: true,
      githubRepoUrl: 'https://github.com/build000r/spaps-artifacts',
      creatorPriceId: 'price_e2e_creator_19',
      clientDistDir: path.resolve(process.cwd(), 'dist', 'client'),
    });

    httpServer = http.createServer(createdApp.app);
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    appUrl = `http://127.0.0.1:${addr.port}`;
  });

  test.afterAll(async () => {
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

  test('renders public /a/:slug interactively inside sandboxed iframe with zero secret leakage', async ({
    page,
  }) => {
    const wireLeaks: string[] = [];

    page.on('request', (req) => {
      const headersStr = JSON.stringify(req.headers());
      const postData = req.postData() || '';
      if (
        headersStr.includes(mockSpaps.serverSecretKey) ||
        postData.includes(mockSpaps.serverSecretKey) ||
        /spaps_sec_[A-Za-z0-9_-]{8,}/.test(headersStr + postData)
      ) {
        wireLeaks.push(`REQUEST ${req.url()}`);
      }
    });

    page.on('response', async (res) => {
      const ct = res.headers()['content-type'] || '';
      if (ct.includes('json') || ct.includes('javascript') || ct.includes('html')) {
        try {
          const text = await res.text();
          if (
            text.includes(mockSpaps.serverSecretKey) ||
            /spaps_sec_[A-Za-z0-9_-]{8,}/.test(text)
          ) {
            wireLeaks.push(`RESPONSE ${res.url()}`);
          }
        } catch {
          // ignore streaming/closed responses
        }
      }
    });

    await page.goto(`${appUrl}/a/saas-roi-payback-modeler`);

    await expect(page.getByTestId('hosted-oss-banner')).toBeVisible();
    await expect(page.getByTestId('banner-github-link')).toHaveAttribute(
      'href',
      'https://github.com/build000r/spaps-artifacts',
    );
    await expect(page.getByTestId('artifact-title')).toHaveText('SaaS ROI & Payback Modeler');

    // Verify sandbox attribute is strictly "allow-scripts" with NO allow-same-origin
    const iframeEl = page.getByTestId('artifact-sandbox-iframe');
    await expect(iframeEl).toHaveAttribute('sandbox', 'allow-scripts');

    // Interact with the live TypeScript artifact inside the iframe
    const frame = page.frameLocator('[data-testid="artifact-sandbox-iframe"]');
    await expect(frame.getByRole('heading', { name: 'SaaS ROI & Payback Modeler' })).toBeVisible();

    const year3Before = await frame.getByTestId('year3-metric').innerText();
    await frame.getByRole('button', { name: 'Aggressive' }).click();
    await expect(frame.getByTestId('year3-metric')).not.toHaveText(year3Before);

    // Check collapsible Verified by SPAPS pill
    await page.getByTestId('verified-by-spaps-pill').click();
    await expect(page.getByTestId('spaps-verification-details')).toContainText('public');

    expect(wireLeaks).toEqual([]);
  });

  test('proves sandboxed iframe cannot access window.parent or localStorage', async ({ page }) => {
    // Create a public test artifact that attempts to read window.parent.document and localStorage
    const createRes = await fetch(`${appUrl}/api/artifacts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Sandbox Isolation Probe',
        sourceTsx: SANDBOX_PROBE_TSX,
        visibility: 'public',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as ArtifactDetailResponse;

    // Put a canary token in parent localStorage before opening the artifact
    await page.goto(`${appUrl}/a/${created.artifact.slug}`);
    await page.evaluate(() => {
      window.localStorage.setItem('spaps_canary_secret', 'parent_only_value');
    });
    await page.reload();

    const frame = page.frameLocator('[data-testid="artifact-sandbox-iframe"]');
    await expect(frame.getByTestId('probe-parent')).toHaveText('PARENT_BLOCKED');
    await expect(frame.getByTestId('probe-storage')).toHaveText('STORAGE_BLOCKED');
  });

  test('gates private /a/:slug behind SPAPS Gate, unlocks for invited user, and locks again after revoke or sign out', async ({
    page,
  }) => {
    // Owner creates private artifact and invites externalEmail
    const createRes = await fetch(`${appUrl}/api/artifacts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Client Scope Lock Demo',
        sourceTsx: PRIVATE_CLIENT_TSX,
        visibility: 'private',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as ArtifactDetailResponse;
    const slug = created.artifact.slug;
    const artifactId = created.artifact.id;

    const grantRes = await fetch(`${appUrl}/api/artifacts/${artifactId}/grants`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: externalEmail }),
    });
    expect(grantRes.status).toBe(201);
    const grantPayload = (await grantRes.json()) as { grant: ArtifactGrant };

    // 1. Anonymous visitor hits /a/:slug -> sees SPAPS Gate, zero artifact rendered
    await page.goto(`${appUrl}/a/${slug}`);
    await expect(page.getByTestId('spaps-gate')).toBeVisible();
    await expect(page.getByText('This artifact is protected by Sweet Potato (SPAPS).')).toBeVisible();
    await expect(page.getByTestId('artifact-sandbox-iframe')).toHaveCount(0);

    // 2. Visitor signs in via Password tab through mock SPAPS
    await page.getByRole('button', { name: 'Password' }).click();
    await page.locator('#spaps-pw-email').fill(externalEmail);
    await page.locator('#spaps-pw-password').fill(externalPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();

    // 3. Artifact unlocks live immediately inside the sandboxed iframe
    const frame = page.frameLocator('[data-testid="artifact-sandbox-iframe"]');
    await expect(frame.getByTestId('private-artifact-heading')).toHaveText(
      'Confidential Client Artifact',
    );
    await frame.getByTestId('approve-scope-btn').click();
    await expect(frame.getByTestId('approve-scope-btn')).toHaveText('Scope Approved');

    // Verified by SPAPS pill shows explicit_invite + verified email
    await page.getByTestId('verified-by-spaps-pill').click();
    await expect(page.getByTestId('spaps-verification-details')).toContainText('explicit_invite');
    await expect(page.getByTestId('spaps-verification-details')).toContainText(externalEmail);

    // 4. Owner revokes the grant -> reloading immediately shows 403 Access Denied
    const revokeRes = await fetch(
      `${appUrl}/api/artifacts/${artifactId}/grants/${grantPayload.grant.id}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(revokeRes.status).toBe(200);

    await page.reload();
    await expect(page.getByTestId('access-denied-screen')).toBeVisible();
    await expect(page.getByTestId('denied-email')).toHaveText(externalEmail);
    await expect(page.getByTestId('artifact-sandbox-iframe')).toHaveCount(0);

    // 5. Clicking Switch account / Sign out clears session and returns to SPAPS Gate
    await page.getByTestId('switch-account-button').click();
    await expect(page.getByTestId('spaps-gate')).toBeVisible();
  });

  test('magic-link callback scrubs token from URL immediately and unlocks protected artifact', async ({
    page,
  }) => {
    const magicEmail = 'magic-guest@partner.example';

    // Owner creates private artifact and invites brand-new external email (never registered!)
    const createRes = await fetch(`${appUrl}/api/artifacts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Magic Link Private Demo',
        sourceTsx: PRIVATE_CLIENT_TSX,
        visibility: 'private',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as ArtifactDetailResponse;

    await fetch(`${appUrl}/api/artifacts/${created.artifact.id}/grants`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: magicEmail }),
    });

    await page.goto(`${appUrl}/a/${created.artifact.slug}`);
    await expect(page.getByTestId('spaps-gate')).toBeVisible();

    // Request magic link
    await page.locator('#spaps-magic-email').fill(magicEmail);
    await page.getByRole('button', { name: 'Send magic link' }).click();
    await expect(page.getByTestId('magic-link-sent')).toBeVisible();

    const sent = mockSpaps.getLastMagicLink(magicEmail);
    expect(sent?.token).toBeTruthy();

    // Visit /auth/callback with token, type, state & next
    const callbackUrl = new URL('/auth/callback', appUrl);
    callbackUrl.searchParams.set('token', sent!.token);
    callbackUrl.searchParams.set('type', 'magiclink');
    callbackUrl.searchParams.set('state', sent!.state);
    callbackUrl.searchParams.set('next', `/a/${created.artifact.slug}`);

    await page.goto(callbackUrl.toString());

    // Redirected to /a/:slug with token scrubbed from URL and artifact unlocked
    await expect(page).toHaveURL(`${appUrl}/a/${created.artifact.slug}`);
    expect(page.url()).not.toContain(sent!.token);

    const frame = page.frameLocator('[data-testid="artifact-sandbox-iframe"]');
    await expect(frame.getByTestId('private-artifact-heading')).toHaveText(
      'Confidential Client Artifact',
    );

    // Sign out locks artifact back behind SPAPS Gate
    await page.getByTestId('share-sign-out-button').click();
    await expect(page.getByTestId('spaps-gate')).toBeVisible();
  });

  test('hub 3-surface flow: MFA sign-in, Team rail, create artifact, live TS diagnostics, and Access popover', async ({
    page,
  }) => {
    const mfaUserEmail = 'mfa-owner@acme.example';
    const mfaPassword = 'MfaOwnerPassword123!';
    mockSpaps.seedUser({
      email: mfaUserEmail,
      password: mfaPassword,
      entitlements: ['team_member'],
      mfaRequired: true,
      totpCode: '654321',
    });

    await page.goto(`${appUrl}/`);
    await expect(page.getByTestId('spaps-gate')).toBeVisible();

    // Sign in with password -> triggers TOTP MFA step
    await page.getByRole('button', { name: 'Password' }).click();
    await page.locator('#spaps-pw-email').fill(mfaUserEmail);
    await page.locator('#spaps-pw-password').fill(mfaPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByTestId('mfa-form')).toBeVisible();
    await page.locator('#spaps-mfa-code').fill('654321');
    await page.getByRole('button', { name: 'Verify code' }).click();

    // Hub loads with Left Rail showing live Team pill and seeded Team artifacts
    await expect(page.getByTestId('hub-layout')).toBeVisible();
    await expect(page.getByTestId('rail-user-email')).toHaveText(mfaUserEmail);
    await expect(page.getByTestId('rail-membership-pill')).toHaveText('Team');

    // Create a new artifact from starter template (and verify AI Agent Skill button is in menu)
    await page.getByTestId('new-artifact-button').click();
    await expect(page.getByTestId('starter-template-menu')).toBeVisible();
    await expect(page.getByTestId('rail-copy-skill-button')).toBeVisible();
    await page.getByTestId('template-option-blank').click();

    // Opens in Edit mode with live split-pane editor + Agent Skill copy button
    await expect(page.getByTestId('tsx-code-editor')).toBeVisible();
    await expect(page.getByTestId('editor-copy-skill-button')).toBeVisible();

    // Inject disallowed import -> shows structured compile diagnostics
    await page.getByTestId('tsx-code-editor').fill(`import fs from 'fs';\nexport default function Bad() { return <div />; }`);
    await expect(page.getByTestId('compile-diagnostics')).toBeVisible();
    await expect(page.getByTestId('compile-diagnostics')).toContainText('Disallowed import "fs"');

    // Open Access popover -> toggle to Team, invite an external email, then revoke
    await page.getByTestId('access-button').click();
    await expect(page.getByTestId('access-popover')).toBeVisible();

    await page.getByTestId('visibility-option-team').click();
    await expect(page.getByTestId('visibility-badge')).toContainText('Team');

    await page.getByTestId('invite-email-input').fill('reviewer@client.example');
    await page.getByTestId('grant-access-button').click();
    await expect(page.getByTestId('grants-list')).toContainText('reviewer@client.example');
    await expect(page.getByTestId('grants-list')).toContainText('Pending first sign-in');

    await page.getByTestId('revoke-grant-reviewer@client.example').click();
    await expect(page.getByTestId('grants-list')).toHaveCount(0);
  });

  test('handles live SPAPS pending email confirmation (tokens: null) cleanly on Create account', async ({
    page,
  }) => {
    mockSpaps.requireEmailConfirmationOnRegister = true;
    try {
      await page.goto(`${appUrl}/`);
      await page.getByRole('button', { name: 'Password', exact: true }).click();
      await page.getByRole('button', { name: 'Create account', exact: true }).click();
      await page.locator('#spaps-pw-email').fill('pending-confirm@partner.example');
      await page.locator('#spaps-pw-password').fill('ValidPassword123!');
      await page.getByRole('button', { name: 'Create account', exact: true }).click();

      await expect(page.getByTestId('signup-confirmation-sent')).toBeVisible();
      await expect(page.getByTestId('signup-confirmation-sent')).toContainText(
        'pending-confirm@partner.example',
      );
    } finally {
      mockSpaps.requireEmailConfirmationOnRegister = false;
    }
  });

  test('renders public Hub walkthrough screenshots and copy-paste agent skill on /', async ({
    page,
  }) => {
    await page.goto(`${appUrl}/`);

    await expect(page.getByTestId('public-showcase')).toBeVisible();
    await expect(page.getByTestId('spaps-gate')).toBeVisible();
    await expect(page.getByTestId('walkthrough-showcase')).toBeVisible();
    await expect(page.getByTestId('agent-skill-card')).toBeVisible();

    // Verify all 3 walkthrough screenshots switch cleanly and load with non-zero dimensions
    const tabs: Array<{ id: 'hub' | 'access' | 'editor'; expectedSrc: string }> = [
      { id: 'hub', expectedSrc: '/walkthrough/01-hub-list.png' },
      { id: 'access', expectedSrc: '/walkthrough/02-flip-public-access.png' },
      { id: 'editor', expectedSrc: '/walkthrough/03-edit-live-compile.png' },
    ];

    for (const tab of tabs) {
      await page.getByTestId(`walkthrough-tab-${tab.id}`).click();
      const img = page.getByTestId('walkthrough-image');
      await expect(img).toHaveAttribute('src', tab.expectedSrc);
      await expect
        .poll(async () => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
        .toBe(true);
    }

    // Verify 1-line setup, starter prompt, full SKILL.md tabs, and raw /skill.md + /cli.mjs endpoints
    await expect(page.getByTestId('agent-skill-preview')).toContainText(
      'curl -fsSL https://artifacts.sweetpotato.dev/cli.mjs',
    );
    await page.getByTestId('skill-tab-prompt').click();
    await expect(page.getByTestId('agent-skill-preview')).toContainText(
      'publish it directly to SPAPS Artifacts via the CLI',
    );
    await page.getByTestId('skill-tab-skill').click();
    await expect(page.getByTestId('agent-skill-preview')).toContainText('spaps-artifacts-builder');

    const skillRes = await page.request.get(`${appUrl}/skill.md`);
    expect(skillRes.status()).toBe(200);
    expect(await skillRes.text()).toContain('spaps-artifacts publish');

    const cliRes = await page.request.get(`${appUrl}/cli.mjs`);
    expect(cliRes.status()).toBe(200);
    expect(await cliRes.text()).toContain('/api/artifacts/publish');
  });

  test('coding agent device login (/connect) -> real CLI publish -> live interactive render -> Hub token revoke', async ({
    page,
  }) => {
    // 1. Agent starts device authorization
    const startRes = await page.request.post(`${appUrl}/api/agent/device/start`, {
      data: { label: 'Playwright Agent CLI' },
    });
    expect(startRes.status()).toBe(200);
    const { deviceCode, userCode, verifyUrl } = (await startRes.json()) as {
      deviceCode: string;
      userCode: string;
      verifyUrl: string;
    };

    // 2. User opens /connect?code=... -> signs in with SPAPS -> clicks Approve coding agent
    await page.goto(verifyUrl);
    await expect(page.getByTestId('spaps-gate')).toBeVisible();
    await page.getByRole('button', { name: 'Password', exact: true }).click();
    await page.locator('#spaps-pw-email').fill('alice@acme.example');
    await page.locator('#spaps-pw-password').fill('OwnerPassword123!');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    await expect(page.getByTestId('connect-agent-page')).toBeVisible();
    await expect(page.getByTestId('device-code-input')).toHaveValue(userCode);
    await page.getByTestId('approve-agent-button').click();
    await expect(page.getByTestId('agent-approved-banner')).toBeVisible();

    // 3. Agent polls and receives revocable art_pat_... token
    const pollRes = await page.request.post(`${appUrl}/api/agent/device/poll`, {
      data: { deviceCode },
    });
    expect(pollRes.status()).toBe(200);
    const pollJson = (await pollRes.json()) as { status: string; token: string };
    expect(pollJson.status).toBe('approved');
    expect(pollJson.token.startsWith('art_pat_')).toBe(true);

    // 4. Download real /cli.mjs and run `node cli.mjs publish` straight from the shell
    const cliText = await (await page.request.get(`${appUrl}/cli.mjs`)).text();
    const cliDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaps-cli-e2e-'));
    try {
      const cliFile = path.join(cliDir, 'spaps-artifacts.mjs');
      const artifactFile = path.join(cliDir, 'agent-demo.tsx');
      fs.writeFileSync(cliFile, cliText, 'utf8');
      fs.writeFileSync(artifactFile, PRIVATE_CLIENT_TSX, 'utf8');

      const { stdout: publishOut } = await execFileAsync(
        process.execPath,
        [
          cliFile,
          'publish',
          artifactFile,
          '--title',
          'CLI Uploaded Live App',
          '--slug',
          'cli-uploaded-live-app',
          '--visibility',
          'public',
        ],
        {
          env: {
            ...process.env,
            SPAPS_ARTIFACTS_TOKEN: pollJson.token,
            SPAPS_ARTIFACTS_URL: appUrl,
          },
          encoding: 'utf8',
        },
      );
      expect(publishOut).toContain('Published (created): CLI Uploaded Live App');
      expect(publishOut).toContain(`${appUrl}/a/cli-uploaded-live-app`);

      // 5. Open the live URL published by the agent and interact with it!
      await page.goto(`${appUrl}/a/cli-uploaded-live-app`);
      const frame = page.frameLocator('[data-testid="artifact-sandbox-iframe"]');
      await expect(frame.getByTestId('private-artifact-heading')).toHaveText(
        'Confidential Client Artifact',
      );
      await frame.getByTestId('approve-scope-btn').click();
      await expect(frame.getByTestId('approve-scope-btn')).toHaveText('Scope Approved');

      // 6. Owner opens Hub -> Connect Agent CLI -> revokes token -> CLI whoami fails with 401
      await page.goto(`${appUrl}/`);
      await expect(page.getByTestId('hub-layout')).toBeVisible();
      await page.getByTestId('open-connect-agent-button').click();
      await expect(page.getByTestId('agent-access-modal')).toBeVisible();
      await expect(page.getByTestId('agent-tokens-list')).toContainText('Coding Agent CLI');
      await page.getByRole('button', { name: 'Revoke' }).first().click();
      await expect(page.getByTestId('agent-tokens-list')).toHaveCount(0);

      const postRevokeMe = await page.request.get(`${appUrl}/api/me`, {
        headers: { Authorization: `Bearer ${pollJson.token}` },
      });
      expect(postRevokeMe.status()).toBe(401);
    } finally {
      fs.rmSync(cliDir, { recursive: true, force: true });
    }
  });
});
