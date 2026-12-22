export function renderAgentCliScript(defaultBaseUrl: string): string {
  const cleanUrl = defaultBaseUrl.replace(/\/+$/, '');
  return `#!/usr/bin/env node
// SPAPS Artifacts CLI — zero-dependency Node 18+ uploader for AI coding agents
// Source & MIT repo: https://github.com/build000r/spaps-artifacts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_BASE_URL = ${JSON.stringify(cleanUrl)};
const CREDENTIALS_DIR = path.join(os.homedir(), '.config', 'spaps-artifacts');
const CREDENTIALS_FILE = path.join(CREDENTIALS_DIR, 'credentials.json');

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function getBaseUrl(flags) {
  const raw =
    (typeof flags.url === 'string' && flags.url) ||
    process.env.SPAPS_ARTIFACTS_URL ||
    DEFAULT_BASE_URL;
  return raw.replace(/\\/+$/, '');
}

function readCredentialsStore() {
  try {
    const raw = fs.readFileSync(CREDENTIALS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCredentialsStore(store) {
  fs.mkdirSync(CREDENTIALS_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CREDENTIALS_FILE, JSON.stringify(store, null, 2) + '\\n', {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    fs.chmodSync(CREDENTIALS_FILE, 0o600);
  } catch {
    // Ignore chmod failures on non-POSIX filesystems
  }
}

function getToken(baseUrl, flags) {
  if (typeof flags.token === 'string' && flags.token.trim()) {
    return flags.token.trim();
  }
  if (process.env.SPAPS_ARTIFACTS_TOKEN && process.env.SPAPS_ARTIFACTS_TOKEN.trim()) {
    return process.env.SPAPS_ARTIFACTS_TOKEN.trim();
  }
  const store = readCredentialsStore();
  const entry = store[baseUrl];
  if (entry && typeof entry.token === 'string' && entry.token.trim()) {
    return entry.token.trim();
  }
  return null;
}

function saveToken(baseUrl, token, email, label) {
  const store = readCredentialsStore();
  store[baseUrl] = {
    token,
    email,
    label,
    savedAt: new Date().toISOString(),
  };
  writeCredentialsStore(store);
}

function clearToken(baseUrl) {
  const store = readCredentialsStore();
  delete store[baseUrl];
  writeCredentialsStore(store);
}

async function apiRequest(baseUrl, endpoint, { method = 'GET', token = null, body = undefined } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = \`Bearer \${token}\`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(\`\${baseUrl}\${endpoint}\`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, ok: res.ok, json, text };
}

function deriveTitleFromFile(filePath) {
  const base = path.basename(filePath, path.extname(filePath));
  return (
    base
      .split(/[-_\\s]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ') || 'Untitled Artifact'
  );
}

function printUsage() {
  console.log(\`SPAPS Artifacts CLI (\${DEFAULT_BASE_URL})

Usage:
  spaps-artifacts login [--label "Claude Code"]
  spaps-artifacts whoami [--json]
  spaps-artifacts publish <file.tsx|-> [--title "..."] [--slug "..."] [--visibility private|team|public] [--invite a@b.com,c@d.com] [--json]
  spaps-artifacts list [--json]
  spaps-artifacts visibility <slug> <private|team|public>
  spaps-artifacts invite <slug> <email>
  spaps-artifacts revoke <slug> <email>
  spaps-artifacts delete <slug>
  spaps-artifacts logout

Environment:
  SPAPS_ARTIFACTS_TOKEN   Optional personal agent token (overrides saved credentials)
  SPAPS_ARTIFACTS_URL     Optional server base URL (defaults to \${DEFAULT_BASE_URL})
\`);
}

function requireTokenOrExit(baseUrl, flags) {
  const token = getToken(baseUrl, flags);
  if (!token) {
    console.error(\`Not authenticated for \${baseUrl}.\`);
    console.error('Run "spaps-artifacts login" to authorize this agent in your browser (one-time).');
    process.exit(1);
  }
  return token;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cmdLogin(baseUrl, flags) {
  const label =
    typeof flags.label === 'string' && flags.label.trim()
      ? flags.label.trim()
      : \`Coding Agent (\${os.hostname()})\`;

  const start = await apiRequest(baseUrl, '/api/agent/device/start', {
    method: 'POST',
    body: { label },
  });
  if (!start.ok || !start.json?.deviceCode) {
    console.error('Failed to start agent login:', start.json?.error || start.text);
    process.exit(1);
  }

  const { deviceCode, userCode, verifyUrl, expiresIn, intervalSeconds } = start.json;
  console.log(\`Open this link in your browser to authorize your agent (one-time):\\n  \${verifyUrl}\\n\`);
  console.log(\`Verification code: \${userCode} (expires in \${Math.round(expiresIn / 60)} min)\`);
  console.log('Waiting for browser approval...');

  const deadline = Date.now() + expiresIn * 1000;
  const intervalMs = Math.max(1500, (intervalSeconds || 2) * 1000);

  while (Date.now() < deadline) {
    await sleep(intervalMs);
    const poll = await apiRequest(baseUrl, '/api/agent/device/poll', {
      method: 'POST',
      body: { deviceCode },
    });
    if (poll.json?.status === 'approved' && poll.json?.token) {
      saveToken(baseUrl, poll.json.token, poll.json.email, poll.json.label || label);
      console.log(\`\\nAuthorized as \${poll.json.email}.\`);
      console.log(\`Credentials saved to \${CREDENTIALS_FILE}\`);
      return;
    }
    if (poll.json?.status === 'expired' || poll.status === 410) {
      console.error('\\nAuthorization code expired. Run "spaps-artifacts login" to try again.');
      process.exit(1);
    }
  }

  console.error('\\nTimed out waiting for browser approval.');
  process.exit(1);
}

async function cmdWhoami(baseUrl, flags) {
  const token = requireTokenOrExit(baseUrl, flags);
  const res = await apiRequest(baseUrl, '/api/me', { token });
  if (!res.ok) {
    console.error(\`Auth check failed (HTTP \${res.status}):\`, res.json?.error || res.text);
    process.exit(1);
  }
  if (flags.json) {
    console.log(JSON.stringify(res.json, null, 2));
    return;
  }
  const { user, isTeamMember, quota } = res.json;
  console.log(\`Email:     \${user.email}\`);
  console.log(\`Team:      \${isTeamMember ? 'yes' : 'no'}\`);
  console.log(\`Plan:      \${quota.plan}\`);
  console.log(\`Artifacts: \${quota.artifactsUsed}/\${quota.maxArtifacts}\`);
  console.log(\`Compiles:  \${quota.compilesToday}/\${quota.maxCompilesPerDay} today\`);
}

async function cmdPublish(baseUrl, positional, flags) {
  const token = requireTokenOrExit(baseUrl, flags);
  const fileArg = positional[1];
  if (!fileArg) {
    console.error('Missing file path. Usage: spaps-artifacts publish <file.tsx> [--title "..."] [--visibility private|team|public]');
    process.exit(1);
  }

  let sourceTsx = '';
  if (fileArg === '-') {
    sourceTsx = fs.readFileSync(0, 'utf8');
  } else {
    const resolved = path.resolve(fileArg);
    if (!fs.existsSync(resolved)) {
      console.error(\`File not found: \${resolved}\`);
      process.exit(1);
    }
    sourceTsx = fs.readFileSync(resolved, 'utf8');
  }

  const title =
    typeof flags.title === 'string' && flags.title.trim()
      ? flags.title.trim()
      : fileArg === '-'
        ? 'Untitled Artifact'
        : deriveTitleFromFile(fileArg);

  const visibility =
    typeof flags.visibility === 'string' && flags.visibility.trim()
      ? flags.visibility.trim().toLowerCase()
      : undefined;

  const slug =
    typeof flags.slug === 'string' && flags.slug.trim() ? flags.slug.trim() : undefined;

  const inviteEmails =
    typeof flags.invite === 'string' && flags.invite.trim()
      ? flags.invite
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

  const res = await apiRequest(baseUrl, '/api/artifacts/publish', {
    method: 'POST',
    token,
    body: {
      title,
      ...(slug ? { slug } : {}),
      ...(visibility ? { visibility } : {}),
      ...(inviteEmails ? { inviteEmails } : {}),
      sourceTsx,
    },
  });

  if (!res.ok) {
    if (res.json?.diagnostics && Array.isArray(res.json.diagnostics)) {
      console.error('TypeScript compilation failed:');
      for (const d of res.json.diagnostics) {
        console.error(\`  Ln \${d.line}, Col \${d.column} [\${d.category}]: \${d.message}\`);
      }
      process.exit(1);
    }
    console.error(\`Publish failed (HTTP \${res.status}): \${res.json?.error || res.text}\`);
    if (res.status === 402) {
      console.error(\`Upgrade at \${baseUrl} or self-host MIT open source.\`);
    }
    process.exit(1);
  }

  if (flags.json) {
    console.log(JSON.stringify(res.json, null, 2));
    return;
  }

  const { action, url, artifact, grants } = res.json;
  console.log(\`Published (\${action}): \${artifact.title}\`);
  console.log(\`URL:        \${url}\`);
  console.log(\`Slug:       \${artifact.slug}\`);
  console.log(\`Visibility: \${artifact.visibility}\`);
  if (Array.isArray(grants) && grants.length > 0) {
    console.log(\`Invites:    \${grants.map((g) => \`\${g.granteeEmail} (\${g.status})\`).join(', ')}\`);
  }
}

async function cmdList(baseUrl, flags) {
  const token = requireTokenOrExit(baseUrl, flags);
  const res = await apiRequest(baseUrl, '/api/artifacts', { token });
  if (!res.ok) {
    console.error(\`Failed to list artifacts (HTTP \${res.status}):\`, res.json?.error || res.text);
    process.exit(1);
  }
  if (flags.json) {
    console.log(JSON.stringify(res.json, null, 2));
    return;
  }
  const { mine = [], teamByAuthor = [], sharedWithMe = [] } = res.json;
  console.log('My Artifacts:');
  if (mine.length === 0) {
    console.log('  (none)');
  } else {
    for (const a of mine) {
      console.log(\`  - \${a.title} [\${a.visibility}]  \${baseUrl}/a/\${a.slug}\`);
    }
  }
  if (teamByAuthor.length > 0) {
    console.log('\\nTeam:');
    for (const g of teamByAuthor) {
      for (const a of g.artifacts) {
        console.log(\`  - \${a.title} (by \${g.authorName}) [\${a.visibility}]  \${baseUrl}/a/\${a.slug}\`);
      }
    }
  }
  if (sharedWithMe.length > 0) {
    console.log('\\nShared With Me:');
    for (const a of sharedWithMe) {
      console.log(\`  - \${a.title} (by \${a.ownerName})  \${baseUrl}/a/\${a.slug}\`);
    }
  }
}

async function resolveOwnedArtifact(baseUrl, token, slug) {
  const res = await apiRequest(baseUrl, \`/api/artifacts/\${encodeURIComponent(slug)}\`, { token });
  if (!res.ok) {
    console.error(\`Could not load artifact "\${slug}" (HTTP \${res.status}):\`, res.json?.error || res.text);
    process.exit(1);
  }
  if (!res.json?.isOwner) {
    console.error(\`You do not own artifact "\${slug}".\`);
    process.exit(1);
  }
  return res.json;
}

async function cmdVisibility(baseUrl, positional, flags) {
  const token = requireTokenOrExit(baseUrl, flags);
  const slug = positional[1];
  const visibility = positional[2];
  if (!slug || !['private', 'team', 'public'].includes(visibility)) {
    console.error('Usage: spaps-artifacts visibility <slug> <private|team|public>');
    process.exit(1);
  }
  const detail = await resolveOwnedArtifact(baseUrl, token, slug);
  const res = await apiRequest(baseUrl, \`/api/artifacts/\${detail.artifact.id}\`, {
    method: 'PUT',
    token,
    body: { visibility },
  });
  if (!res.ok) {
    console.error(\`Failed to update visibility (HTTP \${res.status}):\`, res.json?.error || res.text);
    process.exit(1);
  }
  console.log(\`Updated "\${res.json.artifact.title}" to \${res.json.artifact.visibility}: \${baseUrl}/a/\${res.json.artifact.slug}\`);
}

async function cmdInvite(baseUrl, positional, flags) {
  const token = requireTokenOrExit(baseUrl, flags);
  const slug = positional[1];
  const email = positional[2];
  if (!slug || !email) {
    console.error('Usage: spaps-artifacts invite <slug> <email>');
    process.exit(1);
  }
  const detail = await resolveOwnedArtifact(baseUrl, token, slug);
  const res = await apiRequest(baseUrl, \`/api/artifacts/\${detail.artifact.id}/grants\`, {
    method: 'POST',
    token,
    body: { email },
  });
  if (!res.ok) {
    console.error(\`Invite failed (HTTP \${res.status}):\`, res.json?.error || res.text);
    process.exit(1);
  }
  console.log(\`Invited \${res.json.grant.granteeEmail} (\${res.json.grant.status}) to \${baseUrl}/a/\${slug}\`);
}

async function cmdRevoke(baseUrl, positional, flags) {
  const token = requireTokenOrExit(baseUrl, flags);
  const slug = positional[1];
  const email = (positional[2] || '').trim().toLowerCase();
  if (!slug || !email) {
    console.error('Usage: spaps-artifacts revoke <slug> <email>');
    process.exit(1);
  }
  const detail = await resolveOwnedArtifact(baseUrl, token, slug);
  const grant = (detail.grants || []).find((g) => g.granteeEmail.toLowerCase() === email);
  if (!grant) {
    console.error(\`No active invite found for \${email} on "\${slug}".\`);
    process.exit(1);
  }
  const res = await apiRequest(baseUrl, \`/api/artifacts/\${detail.artifact.id}/grants/\${grant.id}\`, {
    method: 'DELETE',
    token,
  });
  if (!res.ok) {
    console.error(\`Revoke failed (HTTP \${res.status}):\`, res.json?.error || res.text);
    process.exit(1);
  }
  console.log(\`Revoked access for \${email} on \${slug}\`);
}

async function cmdDelete(baseUrl, positional, flags) {
  const token = requireTokenOrExit(baseUrl, flags);
  const slug = positional[1];
  if (!slug) {
    console.error('Usage: spaps-artifacts delete <slug>');
    process.exit(1);
  }
  const detail = await resolveOwnedArtifact(baseUrl, token, slug);
  const res = await apiRequest(baseUrl, \`/api/artifacts/\${detail.artifact.id}\`, {
    method: 'DELETE',
    token,
  });
  if (!res.ok) {
    console.error(\`Delete failed (HTTP \${res.status}):\`, res.json?.error || res.text);
    process.exit(1);
  }
  console.log(\`Deleted artifact "\${slug}".\`);
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional[0];
  const baseUrl = getBaseUrl(flags);

  if (!cmd || cmd === 'help' || cmd === '--help' || flags.help) {
    printUsage();
    return;
  }

  switch (cmd) {
    case 'login':
      await cmdLogin(baseUrl, flags);
      return;
    case 'whoami':
      await cmdWhoami(baseUrl, flags);
      return;
    case 'publish':
      await cmdPublish(baseUrl, positional, flags);
      return;
    case 'list':
      await cmdList(baseUrl, flags);
      return;
    case 'visibility':
      await cmdVisibility(baseUrl, positional, flags);
      return;
    case 'invite':
      await cmdInvite(baseUrl, positional, flags);
      return;
    case 'revoke':
      await cmdRevoke(baseUrl, positional, flags);
      return;
    case 'delete':
      await cmdDelete(baseUrl, positional, flags);
      return;
    case 'logout':
      clearToken(baseUrl);
      console.log(\`Removed saved credentials for \${baseUrl}.\`);
      return;
    default:
      console.error(\`Unknown command: \${cmd}\`);
      printUsage();
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
`;
}
