# Initial One-Shot Prompt

This file records the exact initial prompt used to generate `spaps-artifacts`. Keep this file intact as provenance for open-source readers.

---

Build a complete, open-source (MIT) repository (`spaps-artifacts`) in this directory: a dead-simple, Claude-Artifacts-style interactive TypeScript artifact hub and viewer powered by hosted Sweet Potato (SPAPS) authentication and entitlements.

This is a flagship client demo of what you can build with SPAPS—putting real, instant, server-enforced auth, team visibility, and external invite gating onto shareable interactive TypeScript apps. Keep the UI ruthlessly simple and uncluttered, and put the "wow factor" into how effortlessly artifacts compile, render live in an isolated sandbox, and lock/unlock through SPAPS.

---

## 1. Non-Negotiable Product & UX Scope

### Incredibly Simple UI (3 Surfaces Only — Zero Bloat)
Do NOT add folders, workspaces, billing pages, notification bells, comments, settings tabs, or marketing fluff. Keep the layout razor-clean (warm monochrome + crisp borders, Linear/Notion-level restraint):

1. **Left Rail (~240px) — People & Artifacts**
   - **My Artifacts**: the signed-in user's artifacts + a `+ New Artifact` button (with 3 one-click starter templates, see §3).
   - **Team**: grouped by teammate (display name / email), listing the artifacts each teammate has made visible to the team (or public, or shared with you).
   - **Shared With Me**: artifacts owned by someone else explicitly shared with the signed-in user's email (this is what external non-team guests see if they open the hub).
   - Footer bar: signed-in email, subtle `Team` or `Guest` pill (derived live from SPAPS), and `Sign out`.
2. **Main Pane — Live Artifact Viewer / Editor**
   - Slim top bar: artifact title, author, visibility badge (`Private`, `Team`, `Public`, plus `+N invited`), `Edit` toggle (owner only), `Access` button (owner only), `Copy link` button (copies `/a/:slug`), and a tiny collapsible `Verified by SPAPS` pill showing the live server-returned `accessReason` (`public` | `owner` | `team_entitlement` | `explicit_invite`), verified email, and `team_member` status.
   - Viewer mode: **full-bleed** live rendered TypeScript artifact taking ~95% of the pane.
   - Edit mode (owner only): clean split-pane (`Code` on left, `Live Preview` on right) with `Save` and live compile diagnostics (line/column errors if TypeScript fails to parse/typecheck).
3. **The `Access` Popover (Owner Only — The Hero Feature)**
   - **Visibility selector (3 options)**:
     - `Private` — Only owner + explicitly invited emails.
     - `Team` — Anyone signed in via SPAPS who holds team access (`team_member` entitlement in SPAPS, or matches optional `TEAM_EMAIL_DOMAINS`).
     - `Public` — Anyone with `/a/:slug` (no login required).
   - **Invite specific people (internal OR external)**:
     - Single email input + `Grant access` button. Works for existing users AND brand-new external people who have never signed in before.
     - List of granted emails with status (`Active` or `Pending first sign-in`) and one-click `Revoke` (cuts off access immediately).
   - **Share link**: `/a/:slug` + `Copy link` + `Open share view` link.

### The External Visitor Gate (`/a/:slug`)
- If the artifact is `public`: render full-bleed immediately with zero sign-in wall.
- If the artifact is `team` or `private` (including explicitly invited externals) and the visitor is unauthenticated:
  - The backend MUST return `401` with zero artifact source, zero compiled bundle, and no sensitive metadata (only `{ error: "Authentication required", requiresAuth: true }`).
  - The UI renders a crisp, centered SPAPS Gate card: *"This artifact is protected by Sweet Potato (SPAPS). Sign in to verify access."*
  - Auth methods dynamically reflect `spaps.auth.getMethods()` (show only `allowed && ready` methods):
    - **Magic Link** (primary for external invitees — `spaps.auth.requestMagicLink({ email, redirect_url })` → `/auth/callback` reads `token`, `type`, `state`, scrubs the URL immediately via `history.replaceState`, calls `spaps.auth.verifyMagicLink`, which auto-creates external accounts in SPAPS).
    - **Email + Password** (`Sign in` and `Create account` via `spaps.auth.login` / `spaps.auth.register`).
    - **Passkey** (`spaps.auth.passkeys.signIn()` when WebAuthn is ready).
    - **TOTP MFA step** whenever login/passkey returns `'mfa_required' in res` (`spaps.auth.mfa.verify`).
  - As soon as SPAPS verifies the visitor, the page re-fetches `/api/artifacts/:slug`:
    - If authorized (`owner`, `team_entitlement`, or `explicit_invite` matching verified `user.id` or case-insensitive `user.email`): the artifact renders live immediately.
    - If unauthorized: render a clean `403 Access Denied` screen showing the signed-in email and a `Switch account / Sign out` button (zero artifact code ever sent over the wire).

---

## 2. Strict "All TypeScript" Rule & Safe Artifact Sandbox

1. **Repo is 100% TypeScript**: React + Vite frontend (`client/`), Express + TypeScript backend (`server/`), shared contracts (`shared/`), and strict `tsconfig` (`"strict": true`, `noEmit` clean).
2. **Artifacts MUST be TypeScript (`.tsx`)**:
   - Every artifact must be a valid TypeScript React component (default-exporting a React component).
   - On `POST /api/artifacts`, `PUT /api/artifacts/:id`, and `POST /api/artifacts/compile` (live preview), validate and compile on the server using:
     1. TypeScript compiler API (`typescript`) to reject syntax errors and disallow `// @ts-nocheck` bypasses or non-TS garbage, returning structured `{ line, column, message }` diagnostics.
     2. `esbuild` (`loader: "tsx"`, `bundle: true`, `format: "iife"`, `platform: "browser"`) with an explicit import-allowlist plugin permitting ONLY `react`, `react/jsx-runtime`, `react-dom/client`, and `lucide-react` (bundled from local `node_modules`—ZERO external CDN calls so demos work 100% offline!). Any other import (`fs`, `http`, remote URLs, relative paths) fails compilation with a clear error message.
     3. Server-side utility CSS generation (e.g., Tailwind v4 programmatic `compile()` from local `tailwindcss` or a clean bundled utility stylesheet) injected inline into the iframe `<style>`, so arbitrary clean styling works offline without external CDN requests.
3. **Strict Sandbox Isolation**:
   - Render every compiled artifact inside `<iframe sandbox="allow-scripts" srcDoc={...} />`—**NEVER** add `allow-same-origin`, `allow-top-navigation`, or `allow-popups`.
   - Include a strict `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:;">` inside the iframe `srcDoc` so artifacts cannot exfiltrate data, make network calls, or touch parent `window` / `localStorage` / SPAPS tokens.
   - Wrap the mounted artifact inside an inline React ErrorBoundary so runtime exceptions show a clean overlay inside the iframe instead of a white screen.

---

## 3. Pre-Seeded Showcase Artifacts (Instant Wow Factor)

On first run (when the SQLite DB is empty), seed 3 genuinely polished, interactive `.tsx` showcase artifacts (with clear demo authors) so the app feels alive immediately—all pure TypeScript + React + `lucide-react` + Tailwind:
1. **SaaS ROI & Payback Modeler** (`public`) — interactive sliders (seats, ACV, churn, implementation cost) with live computed payback curve SVG and scenario toggles.
2. **Q4 Launch Readiness Board** (`team`) — interactive kanban/checklist artifact with filter pills, status cycling, and live readiness progress meter.
3. **Client Proposal & Milestone Estimator** (`private`) — interactive scope builder with toggleable deliverables, timeline bars, and live total calculator (perfect for demonstrating sharing a private client artifact with an external email via SPAPS!).

Also make those 3 available as starter templates in `+ New Artifact` (alongside `Blank TypeScript Component`).

---

## 4. Exact SPAPS Integration Contract (`spaps-sdk@3.0.0`)

Follow every rule below strictly—these prevent real `spaps-sdk@3.0.0` runtime and type failures:

1. **Install exact published SDK**: `npm install spaps-sdk@3.0.0` (do NOT import unpublished `3.1.0` paths like `spaps-sdk/browser-client`, `auth.verifyToken`, `entitlements.checkFor`, or `auth.logoutWithResult`).
2. **Two-key security boundary**:
   - **Browser (`client/`)**: ONLY `VITE_SPAPS_PUBLISHABLE_KEY` (`spaps_pub_...`) and `VITE_SPAPS_API_URL` via `createBrowserClient(publishableKey, { apiUrl })` from `spaps-sdk`.
   - **Server (`server/`)**: ONLY `SPAPS_API_KEY` (`spaps_sec_...`) and `SPAPS_API_URL` (default `https://api.sweetpotato.dev`).
   - NEVER put `SPAPS_API_KEY` or any `spaps_sec_...` value in `client/`, `VITE_*`, `index.html`, `dist/`, git, or logs. Keep `.env` and `.env.local` in `.gitignore`.
   - Never add a "dev auth bypass" or fake-login backdoor in production server code.
3. **Per-request server client (no singleton sharing)**:
   - On every authenticated server request, instantiate a **fresh** `createServerClient(SPAPS_API_KEY, { apiUrl: SPAPS_API_URL, authReadCacheTtlMs: 0 })`, call `client.setAccessToken(token)`, and verify via `await client.auth.getCurrentUser()`.
   - **Fail closed**: return `401` only when SPAPS responds `401` (or token missing/malformed), and `503` on SPAPS outages/5xx/network errors.
4. **Team entitlement check (secret-key `userId` rule)**:
   - Check team membership live on the server via `client.entitlements.check(SPAPS_TEAM_ENTITLEMENT_KEY, user.id)` (default key `team_member`).
   - **CRITICAL**: Always pass `user.id` derived from the verified bearer token—NEVER omit `user.id` with a secret key (SPAPS returns `400 Either user_id or email is required`), and NEVER read `user_id` or `email` from `req.query`, `req.body`, or custom headers.
   - Optionally also treat a user as team if their verified SPAPS email domain matches comma-separated `TEAM_EMAIL_DOMAINS` (when configured, empty by default).
   - Never trust client-stored `isTeamMember` flags or `localStorage` for authorization.
5. **TypeScript narrowing & auth UX**:
   - Narrow `auth.login`, `auth.register`, `auth.verifyMagicLink`, and `auth.passkeys.signIn` with `if ('mfa_required' in res)` (never `&& res.mfa_required`, which fails `tsc --noEmit` on `spaps-sdk@3.0.0`).
   - Call `/api/me` on the backend with `Authorization: Bearer <token>` before marking the UI signed in, so an invalid/revoked token never opens a half-authenticated UI.
   - On Sign Out: call `await spaps.auth.logout()` and clear all local session state in `finally` (`3.0.0` swallows network errors in `logout()`).
   - Support session restore cleanly via `GET /api/me` on boot (and handle `401` by clearing stale tokens and prompting sign-in).
   - Dev server runs Vite on `http://localhost:5173` proxying `/api/*` to Express on `http://localhost:3001`, so the browser uses one exact `Origin` (`http://localhost:5173`) matching the SPAPS application's `allowed_origins`. Production Express serves built `dist/` on one port.
   - Probe SPAPS health at `GET ${SPAPS_API_URL}/health` (not bare `/`).

---

## 5. Persistence & API Design

Use local SQLite (e.g., `better-sqlite3` or Node 22 built-in `node:sqlite`, stored at `DATA_DIR/artifacts.db` defaulting to `./data/artifacts.db`, gitignored) with 3 minimal tables:
- `users`: `spaps_user_id TEXT PRIMARY KEY`, `email TEXT NOT NULL`, `display_name TEXT NOT NULL`, `last_seen_at TEXT NOT NULL` (pure display/directory projection; authorization ALWAYS checks live SPAPS bearer + live SPAPS entitlement).
- `artifacts`: `id TEXT PRIMARY KEY`, `slug TEXT UNIQUE NOT NULL`, `owner_user_id TEXT NOT NULL`, `owner_email TEXT NOT NULL`, `owner_name TEXT NOT NULL`, `title TEXT NOT NULL`, `source_tsx TEXT NOT NULL`, `compiled_js TEXT NOT NULL`, `compiled_css TEXT NOT NULL`, `visibility TEXT NOT NULL CHECK(visibility IN ('private','team','public'))`, `created_at TEXT`, `updated_at TEXT`.
- `artifact_grants`: `id TEXT PRIMARY KEY`, `artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE`, `grantee_email TEXT NOT NULL` (lowercased), `grantee_user_id TEXT`, `granted_by_user_id TEXT NOT NULL`, `created_at TEXT NOT NULL`, `UNIQUE(artifact_id, grantee_email)`.

### Exact Server Endpoints
- `GET /api/health` — app health + optional SPAPS reachability check.
- `GET /api/me` — verifies SPAPS bearer, checks live SPAPS `team_member` entitlement, upserts `users` display row, returns `{ user, isTeamMember, teamReason }`.
- `GET /api/artifacts` — requires verified SPAPS bearer; returns `{ mine, teamByAuthor, sharedWithMe }` strictly filtered by server-side access rules (never returns `source_tsx` or `compiled_js` for unauthorized artifacts).
- `GET /api/artifacts/:slug` — public if `visibility === 'public'`; otherwise requires SPAPS bearer and authorizes via `owner` | (`team` + live SPAPS team check) | `explicit_invite` (matching `grantee_user_id === user.id` or `grantee_email === user.email.toLowerCase()`, lazily binding `grantee_user_id`). Returns artifact + compiled bundle + `accessReason` + `isOwner` + `grants` (grants array returned to owner ONLY). Returns `401` if unauthenticated on non-public, `403` if authenticated without access.
- `POST /api/artifacts/compile` — requires verified SPAPS bearer; compiles `.tsx` preview and returns `{ ok: true, compiledJs, compiledCss }` or `{ ok: false, diagnostics }`.
- `POST /api/artifacts` — requires verified SPAPS bearer; validates & compiles `.tsx`, saves artifact owned by verified `user.id`.
- `PUT /api/artifacts/:id` — owner only (`artifact.owner_user_id === user.id`, else `403`); re-validates & recompiles `.tsx` if changed, updates title/visibility.
- `DELETE /api/artifacts/:id` — owner only (`403` otherwise).
- `POST /api/artifacts/:id/grants` — owner only; adds normalized `email` to `artifact_grants`.
- `DELETE /api/artifacts/:id/grants/:grantId` — owner only; immediately deletes grant.

---

## 6. Open-Source Hygiene & Accurate SPAPS Positioning

- Preserve `LICENSE` (MIT) and `PROMPT.md` intact.
- Include `.env.example` with placeholders only (`SPAPS_API_URL=https://api.sweetpotato.dev`, `SPAPS_API_KEY=<spaps_sec_...>`, `VITE_SPAPS_API_URL=https://api.sweetpotato.dev`, `VITE_SPAPS_PUBLISHABLE_KEY=<spaps_pub_...>`, `SPAPS_TEAM_ENTITLEMENT_KEY=team_member`, `TEAM_EMAIL_DOMAINS=`).
- Write a crisp `README.md` with:
  - 60-second setup linking to `https://app.sweetpotato.dev/onboarding?slug=spaps-artifacts&origin=http://localhost:5173` and `https://docs.sweetpotato.dev`.
  - Clear commercial honesty: this demo repository is MIT open source; Sweet Potato (SPAPS) itself is a proprietary hosted SaaS (`https://api.sweetpotato.dev`, $99/month developer plan for up to 3 staging apps, pre-1.0, no free tier/trial—never claim SPAPS is open source or self-hosted).
  - Architecture diagram (Browser with `spaps_pub_` + sandboxed iframe ↔ Express BFF with `spaps_sec_` + SQLite ↔ Hosted SPAPS API).
  - Step-by-step live client demo script (creating an artifact → toggling Private/Team/Public → inviting an external email → opening in Incognito → signing in via SPAPS → revoking live).
  - Link to `PROMPT.md` so visitors can inspect the exact initial one-shot prompt.
- Zero private/internal host paths, zero personal emails, zero secret-like literals anywhere in the repo.

---

## 7. Automated Verification (All Must Pass Before Finishing)

Create and run all of the following before reporting completion:
1. **`npm run typecheck`** — strict TypeScript check across `client/`, `server/`, and `shared/`.
2. **`npm run build`** — clean Vite client build + server TypeScript build.
3. **`npm run verify:security`** — verifies:
   - `grep -rnE 'spaps_sec_[A-Za-z0-9_-]{8,}' dist client index.html` returns zero matches (ignoring `spaps-sdk`'s bare prefix literal `"spaps_sec_"`).
   - `git check-ignore .env` succeeds.
   - No `allow-same-origin` exists anywhere in the artifact iframe renderer.
4. **`npm test` (Vitest integration suite with a test-only ephemeral mock SPAPS HTTP server)** proving:
   - TypeScript compiler rejects broken TS syntax and disallowed imports (`fs`, remote URLs), and compiles valid `.tsx`.
   - Public artifact returns `200` anonymously with compiled bundle.
   - Private artifact returns `401` anonymously (zero source leaked), `403` for a signed-in non-invited user, and `200` for owner.
   - Team artifact returns `200` for a SPAPS user holding `team_member` entitlement, and `403` for a signed-in guest without `team_member` (and flipping entitlement off immediately returns `403`).
   - External invite flow: owner invites `external@example.com` → guest signs in through SPAPS → receives `200` (`accessReason: "explicit_invite"`) → owner clicks revoke → next request immediately returns `403`.
   - Cross-user IDOR: non-owner attempting `PUT`/`DELETE`/grant/revoke on another user's artifact gets `403`; passing `?user_id=<other>` never bypasses SPAPS identity.
   - Revoked/logged-out SPAPS token immediately returns `401`; upstream SPAPS 500/outage fails closed with `503`.
5. **`npm run test:e2e` (Playwright real browser test against built app + ephemeral mock SPAPS server)** proving:
   - Public `/a/:slug` renders the interactive TSX artifact inside the sandboxed iframe and responds to clicks.
   - Sandboxed iframe cannot read `window.parent` or `localStorage` (verified via a test artifact attempting access).
   - Private `/a/:slug` shows the SPAPS Gate screen, signs in a user, unlocks the live artifact, and locks again after owner revokes access or user signs out.
   - Zero secret keys ever appear on the browser wire or in client bundles.

Commit your work cleanly in git on `main` (keeping the initial commit with `PROMPT.md` intact) once all 5 checks pass, and output a concise summary of commands run and observed results.
