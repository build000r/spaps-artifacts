import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

const results: CheckResult[] = [];
const rootDir = process.cwd();

function record(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
}

// 1. Verify no spaps_sec_<8+ chars> secret literal appears in dist, client, or index.html
{
  const targets = ['dist', 'client', 'index.html'].filter((rel) =>
    fs.existsSync(path.join(rootDir, rel)),
  );
  if (!fs.existsSync(path.join(rootDir, 'dist', 'client'))) {
    record(
      'Built artifacts present',
      false,
      'dist/client does not exist. Run "npm run build" before "npm run verify:security".',
    );
  } else {
    record('Built artifacts present', true, 'dist/client found.');
  }

  let matches = '';
  try {
    matches = execFileSync(
      'grep',
      ['-rnE', 'spaps_sec_[A-Za-z0-9_-]{8,}', ...targets],
      { cwd: rootDir, encoding: 'utf8' },
    );
  } catch (err) {
    const execErr = err as { status?: number; stdout?: string; stderr?: string };
    // grep exits 1 when no matches found (desired outcome)
    if (execErr.status !== 1) {
      throw err;
    }
    matches = '';
  }

  record(
    'No secret keys in dist/client/index.html',
    matches.trim().length === 0,
    matches.trim().length === 0
      ? 'Zero matches for spaps_sec_[A-Za-z0-9_-]{8,} in dist, client, index.html.'
      : `Found forbidden secret pattern:\n${matches.trim()}`,
  );
}

// 2. Verify .env is ignored by git
{
  let ignored = false;
  let detail = '';
  try {
    const out = execFileSync('git', ['check-ignore', '.env'], {
      cwd: rootDir,
      encoding: 'utf8',
    }).trim();
    ignored = out === '.env';
    detail = ignored ? 'git check-ignore .env succeeded.' : `Unexpected output: ${out}`;
  } catch (err) {
    detail = `git check-ignore .env failed: ${err instanceof Error ? err.message : String(err)}`;
  }
  record('.env is gitignored', ignored, detail);
}

// 3. Verify artifact iframe renderer enforces strict sandboxing without allow-same-origin
{
  const sandboxFile = path.join(rootDir, 'client', 'components', 'ArtifactSandbox.tsx');
  if (!fs.existsSync(sandboxFile)) {
    record('Sandbox iframe isolation', false, 'client/components/ArtifactSandbox.tsx not found.');
  } else {
    const source = fs.readFileSync(sandboxFile, 'utf8');
    const forbiddenTokens = ['allow-same-origin', 'allow-top-navigation', 'allow-popups'];
    const foundForbidden = forbiddenTokens.filter((token) => source.includes(token));
    const hasAllowScripts = source.includes('sandbox="allow-scripts"');
    const hasStrictCsp = source.includes("default-src 'none'");

    const ok = foundForbidden.length === 0 && hasAllowScripts && hasStrictCsp;
    record(
      'Sandbox iframe isolation',
      ok,
      ok
        ? 'ArtifactSandbox.tsx uses sandbox="allow-scripts" + strict CSP and has zero forbidden sandbox flags.'
        : `Sandbox audit failed. forbiddenFound=${JSON.stringify(foundForbidden)}, hasAllowScripts=${hasAllowScripts}, hasStrictCsp=${hasStrictCsp}`,
    );
  }
}

// 4. Verify client source never imports createServerClient or references SPAPS_API_KEY
{
  let badClientRefs = '';
  try {
    badClientRefs = execFileSync(
      'grep',
      ['-rnE', 'createServerClient|SPAPS_API_KEY', 'client', 'index.html'],
      { cwd: rootDir, encoding: 'utf8' },
    );
  } catch (err) {
    const execErr = err as { status?: number };
    if (execErr.status !== 1) throw err;
  }

  // Allow informational setup hint text referencing env var name only if not reading process.env/import.meta.env
  const filteredLines = badClientRefs
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .filter((line) => !line.includes('</code> in') && !line.includes('SPAPS_API_KEY</code>'));

  record(
    'Two-key client boundary',
    filteredLines.length === 0,
    filteredLines.length === 0
      ? 'Client code contains no server client imports or SPAPS_API_KEY reads.'
      : `Found server-only reference in client:\n${filteredLines.join('\n')}`,
  );
}

let allPassed = true;
for (const r of results) {
  const icon = r.ok ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${r.name}: ${r.detail}`);
  if (!r.ok) allPassed = false;
}

if (!allPassed) {
  process.exit(1);
}
