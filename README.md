# spaps-artifacts

An open-source (MIT), Claude-Artifacts-style interactive TypeScript artifact hub and viewer powered by hosted [Sweet Potato (SPAPS)](https://docs.sweetpotato.dev) authentication, live team entitlements, and external invite-gated sharing.

Write React + TypeScript (`.tsx`) artifacts, compile and render them offline inside a strictly isolated `<iframe sandbox="allow-scripts">`, and control access in real time (`Private`, `Team`, `Public`, or explicit internal/external email invites) with server-enforced SPAPS verification on every request.

- **Hosted instance:** [https://artifacts.sweetpotato.dev](https://artifacts.sweetpotato.dev) — view the interactive Hub walkthrough, try a 1-artifact Free Demo, or unlock up to 25 hosted artifacts with a **$19 one-time (1-year) Creator Pass** powered by SPAPS Stripe Checkout.
- **Direct Publishing from Coding Agents (Zero Paste):** Install the zero-dependency CLI ([`/cli.mjs`](https://artifacts.sweetpotato.dev/cli.mjs)) + [`SKILL.md`](https://artifacts.sweetpotato.dev/skill.md) into Claude Code, Codex, or Cursor, approve once via browser device login (`/connect`), and let your agent run `spaps-artifacts publish ./app.tsx --visibility public` directly from the terminal.
- **Self-host (MIT):** Clone this repository and run it with your own SPAPS keys—hosted banner and paywall flags are off by default.

> **Build provenance:** This repository was generated from the exact one-shot specification preserved in [`PROMPT.md`](./PROMPT.md).

---

## Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Browser (React + Vite)                                                  │
│  • Only holds VITE_SPAPS_PUBLISHABLE_KEY (spaps_pub_...)                │
│  • Renders artifacts in <iframe sandbox="allow-scripts"> + strict CSP   │
│  • Zero access to parent window, localStorage, or SPAPS tokens          │
└──────────────────────────┬──────────────────────────────┬───────────────┘
                           │ Authorization: Bearer <jwt>  │ spaps-sdk@3.0.0
                           │ (/api/*)                     │ (Magic Link, Password,
                           ▼                              │  Passkey, TOTP MFA)
┌──────────────────────────────────────────┐              │
│ Express + TypeScript BFF (server/)       │              │
│  • Only holds SPAPS_API_KEY (spaps_sec_) │              │
│  • Fresh per-request createServerClient  │──────────────┼───────┐
│  • Server-side TS + esbuild + Tailwind   │              │       │
│  • SQLite (users, artifacts, grants)     │              ▼       ▼
└──────────────────────────────────────────┘   ┌──────────────────────────┐
                                               │ Hosted Sweet Potato      │
                                               │ (SPAPS) API              │
                                               │ https://api.sweetpotato.dev
                                               │  • Auth & sessions       │
                                               │  • Live team_member      │
                                               │    entitlements          │
                                               └──────────────────────────┘
```

---

## 60-Second Setup

Fork or clone this repository and get live **Free** SPAPS keys in under 2 minutes with **GitHub sign-in and zero credit card** (up to 3 isolated apps, 25 pooled MAU, 100 auth emails/month, Stripe test mode):

1. **Install dependencies & mint Free SPAPS keys into `.env` (2-command CLI)**
   ```bash
   npm install
   npx spaps login
   npx spaps portal mint spaps-artifacts --origin http://localhost:5173 --vite --env-only > .env
   echo "SPAPS_TEAM_ENTITLEMENT_KEY=team_member" >> .env
   ```
   - **Browser fallback (or manual `.env` setup):** Open the pre-configured guided onboarding link for `http://localhost:5173` at
     [https://app.sweetpotato.dev/onboarding?slug=spaps-artifacts&origin=http://localhost:5173](https://app.sweetpotato.dev/onboarding?slug=spaps-artifacts&origin=http://localhost:5173), copy `.env.example` to `.env`, and paste your `SPAPS_API_KEY` (`spaps_sec_...`, server-only) and `VITE_SPAPS_PUBLISHABLE_KEY` (`spaps_pub_...`, browser-safe). `.env` is gitignored.
   - Documentation: [https://docs.sweetpotato.dev](https://docs.sweetpotato.dev)

2. **Run the dev server**
   ```bash
   npm run dev
   ```
   - Open [http://localhost:5173](http://localhost:5173) (Vite proxies `/api/*` to Express on `http://localhost:3001`, keeping one exact browser `Origin` matching your SPAPS `allowed_origins`).
   - On first run, SQLite (`./data/artifacts.db`) automatically seeds 3 interactive TypeScript showcase artifacts:
     - **SaaS ROI & Payback Modeler** (`/a/saas-roi-payback-modeler`, `public`)
     - **Q4 Launch Readiness Board** (`/a/q4-launch-readiness-board`, `team`)
     - **Client Proposal & Milestone Estimator** (`/a/client-proposal-milestone-estimator`, `private`)

3. **Production build & start**
   ```bash
   npm run build
   npm start
   ```

---

## Live Client Demo Script

Use this 3-minute walkthrough to demonstrate SPAPS auth, team entitlements, and external invite gating live:

1. **Public zero-friction view:** Open `/a/saas-roi-payback-modeler` in a fresh browser tab. It compiles and renders immediately with zero sign-in wall. Click `Verified by SPAPS` in the top bar to show `accessReason: public`.
2. **Create an interactive artifact:** Sign in on `/` as a team user holding the `team_member` entitlement in SPAPS. Notice the `Team` pill in the bottom-left footer and teammates' artifacts grouped under **Team**. Click **+ New Artifact** → pick **Client Proposal & Milestone Estimator** (defaults to `Private`).
3. **Edit & live compile:** Toggle **Edit**, tweak a deliverable price or label in TypeScript, observe the live offline preview on the right (and live line/column diagnostics if you introduce a type error or disallowed import like `import fs from 'fs'`), then click **Save**.
4. **Toggle visibility & invite an external email:** Click **Access** in the top bar:
   - Switch between `Private`, `Team`, and `Public` to see immediate server-enforced changes.
   - Set visibility to `Private`, enter a brand-new external email (e.g., a second inbox you control), and click **Grant access**. Notice it appears as `Pending first sign-in`.
   - Click **Copy link** to copy `/a/:slug`.
5. **External visitor gate (Incognito):** Open `/a/:slug` in an Incognito window:
   - The backend returns `401` with zero source code or metadata; the UI displays the centered **SPAPS Gate** card.
   - Sign in as the invited external email via **Magic Link** (SPAPS automatically provisions and verifies the external account; `/auth/callback` scrubs the token from the URL immediately).
   - The interactive proposal renders live immediately. Open `Verified by SPAPS` to show `accessReason: explicit_invite`, the verified email, and `team_member: false`.
   - Back in the owner's window, refresh `Access` to see the grant status flipped to `Active`.
6. **Instant revocation:** In the owner's `Access` popover, click **Revoke** next to the external email. Reload the Incognito tab—the backend immediately returns `403 Access Denied` with zero artifact code over the wire.

---

## Verification & Quality Checks

```bash
npm run typecheck        # Strict TypeScript check across client/, server/, shared/, tests/
npm run build            # Vite production client build + Express server TypeScript build
npm run verify:security  # Secret-leak scan, .env gitignore check, sandbox isolation audit
npm test                 # Vitest integration suite against ephemeral mock SPAPS HTTP server
npm run test:e2e         # Playwright real-browser E2E tests against built app + mock SPAPS
```

---

## License & Commercial Notice

- This demo repository (`spaps-artifacts`) and published SPAPS client packages (`spaps-sdk`, `spaps-types`, `spaps` CLI, `spaps-issue-reporting-react`, `spaps` Python client) are open source under the [MIT License](./LICENSE).
- **Sweet Potato (SPAPS)** (`https://api.sweetpotato.dev`, `https://app.sweetpotato.dev`) is a **proprietary hosted SaaS** (pre-1.0): **Free tier ($0/month, no credit card)** with GitHub sign-in includes up to 3 isolated apps, 25 pooled MAU, 100 auth emails/month (10/hr per-app burst cap), and Stripe test mode; **Pro ($49/month, monthly only)** upgrades in place on the exact same apps and keys for unlimited apps, 1,000 pooled MAU, live Stripe, and paid email/SMS/notification/channel rails (Studio $99/mo, Scale $299/mo, and annual billing are planned for Wave 2; existing $99/mo subscribers remain honored). SPAPS itself is not open source or self-hosted.
