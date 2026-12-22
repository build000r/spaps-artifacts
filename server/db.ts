import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import type {
  AgentTokenSummary,
  ArtifactGrant,
  ArtifactRecord,
  ArtifactSummary,
  ArtifactVisibility,
  VerifiedUser,
} from '../shared/types.js';
import { SHOWCASE_SEEDS } from '../shared/templates.js';
import { compileArtifactTsx } from './compiler.js';

interface ArtifactRow {
  id: string;
  slug: string;
  owner_user_id: string;
  owner_email: string;
  owner_name: string;
  title: string;
  source_tsx: string;
  compiled_js: string;
  compiled_css: string;
  visibility: ArtifactVisibility;
  created_at: string;
  updated_at: string;
  grant_count?: number;
}

interface GrantRow {
  id: string;
  artifact_id: string;
  grantee_email: string;
  grantee_user_id: string | null;
  granted_by_user_id: string;
  created_at: string;
}

interface AgentTokenRow {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  label: string;
  token_hash: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

interface CompiledSeedCacheEntry {
  compiledJs: string;
  compiledCss: string;
}

// Memoize compiled showcase bundles per process so tests creating fresh DBs start quickly
const compiledSeedCache = new Map<string, CompiledSeedCacheEntry>();

function toArtifactSummary(row: ArtifactRow): ArtifactSummary {
  return {
    id: row.id,
    slug: row.slug,
    ownerUserId: row.owner_user_id,
    ownerEmail: row.owner_email,
    ownerName: row.owner_name,
    title: row.title,
    visibility: row.visibility,
    grantCount: Number(row.grant_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toArtifactRecord(row: ArtifactRow): ArtifactRecord {
  return {
    ...toArtifactSummary(row),
    sourceTsx: row.source_tsx,
    compiledJs: row.compiled_js,
    compiledCss: row.compiled_css,
  };
}

function toArtifactGrant(row: GrantRow): ArtifactGrant {
  return {
    id: row.id,
    artifactId: row.artifact_id,
    granteeEmail: row.grantee_email,
    granteeUserId: row.grantee_user_id,
    status: row.grantee_user_id ? 'active' : 'pending',
    createdAt: row.created_at,
  };
}

function toAgentTokenSummary(row: AgentTokenRow): AgentTokenSummary {
  return {
    id: row.id,
    label: row.label,
    tokenPrefix: row.token_prefix,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'artifact';
}

export class ArtifactStore {
  readonly db: Database.Database;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, 'artifacts.db');
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        spaps_user_id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        display_name TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        owner_user_id TEXT NOT NULL,
        owner_email TEXT NOT NULL,
        owner_name TEXT NOT NULL,
        title TEXT NOT NULL,
        source_tsx TEXT NOT NULL,
        compiled_js TEXT NOT NULL,
        compiled_css TEXT NOT NULL,
        visibility TEXT NOT NULL CHECK(visibility IN ('private','team','public')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS artifact_grants (
        id TEXT PRIMARY KEY,
        artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        grantee_email TEXT NOT NULL,
        grantee_user_id TEXT,
        granted_by_user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(artifact_id, grantee_email)
      );

      CREATE INDEX IF NOT EXISTS idx_artifacts_owner ON artifacts(owner_user_id);
      CREATE INDEX IF NOT EXISTS idx_artifacts_visibility ON artifacts(visibility);
      CREATE INDEX IF NOT EXISTS idx_grants_artifact ON artifact_grants(artifact_id);
      CREATE INDEX IF NOT EXISTS idx_grants_email ON artifact_grants(grantee_email);
      CREATE INDEX IF NOT EXISTS idx_grants_user ON artifact_grants(grantee_user_id);

      CREATE TABLE IF NOT EXISTS daily_compile_usage (
        user_id TEXT NOT NULL,
        day_utc TEXT NOT NULL,
        compile_count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, day_utc)
      );

      CREATE TABLE IF NOT EXISTS agent_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_email TEXT NOT NULL,
        user_name TEXT NOT NULL,
        label TEXT NOT NULL,
        token_hash TEXT UNIQUE NOT NULL,
        token_prefix TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_used_at TEXT,
        revoked_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_agent_tokens_user ON agent_tokens(user_id);
      CREATE INDEX IF NOT EXISTS idx_agent_tokens_hash ON agent_tokens(token_hash);
    `);
  }

  async seedIfEmpty(): Promise<void> {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM artifacts').get() as { cnt: number };
    if (row.cnt > 0) return;

    const now = new Date().toISOString();
    const upsertUser = this.db.prepare(`
      INSERT INTO users (spaps_user_id, email, display_name, last_seen_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(spaps_user_id) DO UPDATE SET
        email = excluded.email,
        display_name = excluded.display_name,
        last_seen_at = excluded.last_seen_at
    `);

    const insertArtifact = this.db.prepare(`
      INSERT INTO artifacts (
        id, slug, owner_user_id, owner_email, owner_name,
        title, source_tsx, compiled_js, compiled_css, visibility,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const seed of SHOWCASE_SEEDS) {
      let cached = compiledSeedCache.get(seed.id);
      if (!cached) {
        const compiled = await compileArtifactTsx(seed.sourceTsx);
        if (!compiled.ok) {
          const msg = compiled.diagnostics.map((d) => `${d.line}:${d.column} ${d.message}`).join('; ');
          throw new Error(`Failed to compile showcase seed "${seed.slug}": ${msg}`);
        }
        cached = {
          compiledJs: compiled.compiledJs,
          compiledCss: compiled.compiledCss,
        };
        compiledSeedCache.set(seed.id, cached);
      }

      upsertUser.run(seed.ownerUserId, seed.ownerEmail.toLowerCase(), seed.ownerName, now);
      insertArtifact.run(
        seed.id,
        seed.slug,
        seed.ownerUserId,
        seed.ownerEmail.toLowerCase(),
        seed.ownerName,
        seed.title,
        seed.sourceTsx,
        cached.compiledJs,
        cached.compiledCss,
        seed.visibility,
        now,
        now,
      );
    }
  }

  upsertUser(user: VerifiedUser): void {
    const now = new Date().toISOString();
    const normalizedEmail = user.email.toLowerCase();
    this.db
      .prepare(
        `
        INSERT INTO users (spaps_user_id, email, display_name, last_seen_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(spaps_user_id) DO UPDATE SET
          email = excluded.email,
          display_name = excluded.display_name,
          last_seen_at = excluded.last_seen_at
      `,
      )
      .run(user.id, normalizedEmail, user.displayName, now);

    // Lazily bind any pending email grants for this verified user
    this.db
      .prepare(
        `
        UPDATE artifact_grants
        SET grantee_user_id = ?
        WHERE grantee_email = ? AND grantee_user_id IS NULL
      `,
      )
      .run(user.id, normalizedEmail);
  }

  findUserIdByEmail(email: string): string | null {
    const row = this.db
      .prepare('SELECT spaps_user_id FROM users WHERE LOWER(email) = ? LIMIT 1')
      .get(email.toLowerCase()) as { spaps_user_id: string } | undefined;
    return row?.spaps_user_id ?? null;
  }

  generateUniqueSlug(title: string): string {
    const base = slugifyTitle(title);
    const exists = this.db.prepare('SELECT 1 FROM artifacts WHERE slug = ? LIMIT 1');
    if (!exists.get(base)) {
      return base;
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = `${base}-${crypto.randomBytes(3).toString('hex')}`;
      if (!exists.get(candidate)) return candidate;
    }
    return `${base}-${crypto.randomUUID().slice(0, 8)}`;
  }

  getArtifactBySlug(slug: string): ArtifactRecord | null {
    const row = this.db
      .prepare(
        `
        SELECT a.*, (SELECT COUNT(*) FROM artifact_grants g WHERE g.artifact_id = a.id) AS grant_count
        FROM artifacts a
        WHERE a.slug = ?
        LIMIT 1
      `,
      )
      .get(slug) as ArtifactRow | undefined;
    return row ? toArtifactRecord(row) : null;
  }

  getArtifactById(id: string): ArtifactRecord | null {
    const row = this.db
      .prepare(
        `
        SELECT a.*, (SELECT COUNT(*) FROM artifact_grants g WHERE g.artifact_id = a.id) AS grant_count
        FROM artifacts a
        WHERE a.id = ?
        LIMIT 1
      `,
      )
      .get(id) as ArtifactRow | undefined;
    return row ? toArtifactRecord(row) : null;
  }

  listMine(userId: string): ArtifactSummary[] {
    const rows = this.db
      .prepare(
        `
        SELECT a.id, a.slug, a.owner_user_id, a.owner_email, a.owner_name,
               a.title, a.visibility, a.created_at, a.updated_at,
               (SELECT COUNT(*) FROM artifact_grants g WHERE g.artifact_id = a.id) AS grant_count
        FROM artifacts a
        WHERE a.owner_user_id = ?
        ORDER BY a.updated_at DESC
      `,
      )
      .all(userId) as ArtifactRow[];
    return rows.map((row) => ({ ...toArtifactSummary(row), accessReason: 'owner' }));
  }

  listSharedWithUser(userId: string, email: string): ArtifactSummary[] {
    const normalizedEmail = email.toLowerCase();
    const rows = this.db
      .prepare(
        `
        SELECT a.id, a.slug, a.owner_user_id, a.owner_email, a.owner_name,
               a.title, a.visibility, a.created_at, a.updated_at,
               (SELECT COUNT(*) FROM artifact_grants g2 WHERE g2.artifact_id = a.id) AS grant_count
        FROM artifacts a
        INNER JOIN artifact_grants g ON g.artifact_id = a.id
        WHERE a.owner_user_id != ?
          AND (g.grantee_user_id = ? OR g.grantee_email = ?)
        ORDER BY g.created_at DESC
      `,
      )
      .all(userId, userId, normalizedEmail) as ArtifactRow[];
    return rows.map((row) => ({ ...toArtifactSummary(row), accessReason: 'explicit_invite' }));
  }

  listTeamVisibleForMember(userId: string): ArtifactSummary[] {
    const rows = this.db
      .prepare(
        `
        SELECT a.id, a.slug, a.owner_user_id, a.owner_email, a.owner_name,
               a.title, a.visibility, a.created_at, a.updated_at,
               (SELECT COUNT(*) FROM artifact_grants g2 WHERE g2.artifact_id = a.id) AS grant_count
        FROM artifacts a
        WHERE a.owner_user_id != ?
          AND a.visibility IN ('team', 'public')
        ORDER BY a.owner_name ASC, a.updated_at DESC
      `,
      )
      .all(userId) as ArtifactRow[];

    return rows.map((row) => {
      const summary = toArtifactSummary(row);
      const accessReason = row.visibility === 'public' ? 'public' : 'team_entitlement';
      return { ...summary, accessReason };
    });
  }

  findMatchingGrant(artifactId: string, userId: string, email: string): ArtifactGrant | null {
    const normalizedEmail = email.toLowerCase();
    const row = this.db
      .prepare(
        `
        SELECT *
        FROM artifact_grants
        WHERE artifact_id = ?
          AND (grantee_user_id = ? OR grantee_email = ?)
        LIMIT 1
      `,
      )
      .get(artifactId, userId, normalizedEmail) as GrantRow | undefined;

    if (!row) return null;

    if (!row.grantee_user_id) {
      this.db
        .prepare('UPDATE artifact_grants SET grantee_user_id = ? WHERE id = ?')
        .run(userId, row.id);
      row.grantee_user_id = userId;
    }

    return toArtifactGrant(row);
  }

  listGrants(artifactId: string): ArtifactGrant[] {
    const rows = this.db
      .prepare(
        `
        SELECT *
        FROM artifact_grants
        WHERE artifact_id = ?
        ORDER BY created_at DESC
      `,
      )
      .all(artifactId) as GrantRow[];
    return rows.map(toArtifactGrant);
  }

  createArtifact(input: {
    owner: VerifiedUser;
    title: string;
    slug?: string;
    sourceTsx: string;
    compiledJs: string;
    compiledCss: string;
    visibility: ArtifactVisibility;
  }): ArtifactRecord {
    const id = crypto.randomUUID();
    const slug = this.generateUniqueSlug(input.slug || input.title);
    const now = new Date().toISOString();

    this.db
      .prepare(
        `
        INSERT INTO artifacts (
          id, slug, owner_user_id, owner_email, owner_name,
          title, source_tsx, compiled_js, compiled_css, visibility,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        slug,
        input.owner.id,
        input.owner.email.toLowerCase(),
        input.owner.displayName,
        input.title,
        input.sourceTsx,
        input.compiledJs,
        input.compiledCss,
        input.visibility,
        now,
        now,
      );

    const created = this.getArtifactById(id);
    if (!created) throw new Error('Failed to load newly created artifact');
    return created;
  }

  updateArtifact(
    id: string,
    updates: {
      title?: string;
      visibility?: ArtifactVisibility;
      sourceTsx?: string;
      compiledJs?: string;
      compiledCss?: string;
    },
  ): ArtifactRecord | null {
    const existing = this.getArtifactById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .prepare(
        `
        UPDATE artifacts
        SET title = ?,
            visibility = ?,
            source_tsx = ?,
            compiled_js = ?,
            compiled_css = ?,
            updated_at = ?
        WHERE id = ?
      `,
      )
      .run(
        updates.title ?? existing.title,
        updates.visibility ?? existing.visibility,
        updates.sourceTsx ?? existing.sourceTsx,
        updates.compiledJs ?? existing.compiledJs,
        updates.compiledCss ?? existing.compiledCss,
        now,
        id,
      );

    return this.getArtifactById(id);
  }

  deleteArtifact(id: string): boolean {
    const info = this.db.prepare('DELETE FROM artifacts WHERE id = ?').run(id);
    return info.changes > 0;
  }

  addGrant(artifactId: string, granteeEmail: string, grantedByUserId: string): ArtifactGrant {
    const normalizedEmail = granteeEmail.trim().toLowerCase();
    const existing = this.db
      .prepare(
        'SELECT * FROM artifact_grants WHERE artifact_id = ? AND grantee_email = ? LIMIT 1',
      )
      .get(artifactId, normalizedEmail) as GrantRow | undefined;

    if (existing) {
      return toArtifactGrant(existing);
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const knownUserId = this.findUserIdByEmail(normalizedEmail);

    this.db
      .prepare(
        `
        INSERT INTO artifact_grants (
          id, artifact_id, grantee_email, grantee_user_id, granted_by_user_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
      )
      .run(id, artifactId, normalizedEmail, knownUserId, grantedByUserId, now);

    const row = this.db
      .prepare('SELECT * FROM artifact_grants WHERE id = ?')
      .get(id) as GrantRow;
    return toArtifactGrant(row);
  }

  revokeGrant(artifactId: string, grantId: string): boolean {
    const info = this.db
      .prepare('DELETE FROM artifact_grants WHERE id = ? AND artifact_id = ?')
      .run(grantId, artifactId);
    return info.changes > 0;
  }

  countOwnedArtifacts(userId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM artifacts WHERE owner_user_id = ?')
      .get(userId) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  countArtifactGrants(artifactId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM artifact_grants WHERE artifact_id = ?')
      .get(artifactId) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  getCompilesToday(userId: string): number {
    const dayUtc = new Date().toISOString().slice(0, 10);
    const row = this.db
      .prepare('SELECT compile_count FROM daily_compile_usage WHERE user_id = ? AND day_utc = ?')
      .get(userId, dayUtc) as { compile_count: number } | undefined;
    return Number(row?.compile_count ?? 0);
  }

  incrementCompilesToday(userId: string): number {
    const dayUtc = new Date().toISOString().slice(0, 10);
    this.db
      .prepare(
        `
        INSERT INTO daily_compile_usage (user_id, day_utc, compile_count)
        VALUES (?, ?, 1)
        ON CONFLICT(user_id, day_utc) DO UPDATE SET
          compile_count = compile_count + 1
      `,
      )
      .run(userId, dayUtc);
    return this.getCompilesToday(userId);
  }

  createAgentToken(
    user: VerifiedUser,
    label: string,
  ): { token: string; record: AgentTokenSummary } {
    const id = crypto.randomUUID();
    const token = `art_pat_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = sha256Hex(token);
    const tokenPrefix = token.slice(0, 14);
    const now = new Date().toISOString();
    const cleanLabel = label.trim().slice(0, 80) || 'Coding Agent CLI';

    this.db
      .prepare(
        `
        INSERT INTO agent_tokens (
          id, user_id, user_email, user_name, label,
          token_hash, token_prefix, created_at, last_used_at, revoked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
      `,
      )
      .run(
        id,
        user.id,
        user.email.toLowerCase(),
        user.displayName,
        cleanLabel,
        tokenHash,
        tokenPrefix,
        now,
      );

    const row = this.db
      .prepare('SELECT * FROM agent_tokens WHERE id = ?')
      .get(id) as AgentTokenRow;
    return {
      token,
      record: toAgentTokenSummary(row),
    };
  }

  verifyAgentToken(rawToken: string): { tokenId: string; user: VerifiedUser } | null {
    if (!rawToken.startsWith('art_pat_')) return null;
    const tokenHash = sha256Hex(rawToken);
    const row = this.db
      .prepare('SELECT * FROM agent_tokens WHERE token_hash = ? AND revoked_at IS NULL LIMIT 1')
      .get(tokenHash) as AgentTokenRow | undefined;
    if (!row) return null;

    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE agent_tokens SET last_used_at = ? WHERE id = ?')
      .run(now, row.id);

    return {
      tokenId: row.id,
      user: {
        id: row.user_id,
        email: row.user_email,
        displayName: row.user_name,
      },
    };
  }

  listAgentTokens(userId: string): AgentTokenSummary[] {
    const rows = this.db
      .prepare(
        `
        SELECT * FROM agent_tokens
        WHERE user_id = ? AND revoked_at IS NULL
        ORDER BY created_at DESC
      `,
      )
      .all(userId) as AgentTokenRow[];
    return rows.map(toAgentTokenSummary);
  }

  revokeAgentToken(userId: string, tokenId: string): boolean {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        'UPDATE agent_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
      )
      .run(now, tokenId, userId);
    return info.changes > 0;
  }

  close(): void {
    this.db.close();
  }
}
