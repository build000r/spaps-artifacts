export const ARTIFACT_STARTER_PROMPT = `Build a single-file interactive TypeScript React (.tsx) artifact for SPAPS Artifacts following https://artifacts.sweetpotato.dev/skill.md:
- Goal: [describe your interactive calculator, proposal, dashboard, or checklist]
- Default-export one React component using ONLY \`react\` and \`lucide-react\` + Tailwind CSS utility classes.
- No external chart libraries, no network/fetch/localStorage calls, no \`// @ts-nocheck\`, and no custom login screens (Sweet Potato / SPAPS enforces Private, Team, Public, and email-invited access automatically outside the sandbox).
- Style in warm monochrome (#faf9f7 canvas, white cards, crisp stone-200 borders, stone-900 primary buttons, tabular-nums for figures).`;

export const ARTIFACT_AGENT_SKILL_MD = `---
name: spaps-artifacts-builder
description: >-
  Generate polished, single-file interactive TypeScript React (.tsx) artifacts
  that compile cleanly on the first paste in SPAPS Artifacts
  (https://artifacts.sweetpotato.dev), with strict sandbox safety, zero
  disallowed imports, and Sweet Potato (SPAPS) auth handled cleanly outside
  the sandbox.
---

# SPAPS Artifacts — Builder Skill (Copy & Paste into Claude Code, Codex, Cursor, or ChatGPT)

Use this skill whenever the user asks you to create or edit an interactive
TypeScript artifact for **SPAPS Artifacts** (\`https://artifacts.sweetpotato.dev\`
or a self-hosted instance of \`https://github.com/build000r/spaps-artifacts\`).

## Install or Derive This Skill for Your Coding Agent

Save this file directly into your project or global skills folder so your agent
applies it automatically—and feel free to fork or derive your own domain skills
(sales calculators, client proposals, ops checklists) on top of it:

\`\`\`bash
mkdir -p .claude/skills/spaps-artifacts
curl -fsSL https://artifacts.sweetpotato.dev/skill.md -o .claude/skills/spaps-artifacts/SKILL.md
\`\`\`

## Hard Compiler & Sandbox Rules (Must Obey)

Every artifact is typechecked strictly on the server with TypeScript, bundled
offline with \`esbuild\`, styled offline with Tailwind CSS v4, and executed inside
\`<iframe sandbox="allow-scripts">\` with CSP \`default-src 'none'\`.

1. **Single self-contained \`.tsx\` file with a default export.**
   - Always export one React component as default:
     \`export default function MyArtifact(): React.ReactElement { ... }\`
2. **Strict Import Allowlist (ONLY these packages exist):**
   - \`react\` (e.g., \`import React, { useMemo, useState } from 'react';\`)
   - \`lucide-react\` (any standard Lucide icon, e.g., \`TrendingUp\`, \`Check\`, \`SlidersHorizontal\`)
   - \`react/jsx-runtime\` and \`react-dom/client\` (handled automatically; rarely needed directly)
   - **NEVER import** \`recharts\`, \`chart.js\`, \`framer-motion\`, \`lodash\`, \`axios\`, \`zod\`, \`fs\`, \`path\`, relative files (\`./foo\`), or remote URLs. Any other import fails compilation immediately.
   - For charts, sparklines, and timelines, render clean inline \`<svg viewBox="...">\` elements driven by React state.
3. **Strict TypeScript — zero bypasses:**
   - Never use \`// @ts-nocheck\`.
   - Type all state, props, and event handlers explicitly so strict \`tsc\` passes with zero errors (including \`noUncheckedIndexedAccess\` and strict null checks).
   - Never use \`require(...)\` or dynamic \`import(...)\`.
4. **Offline Sandbox Isolation (No Network or Storage):**
   - Do **not** call \`fetch()\`, \`WebSocket\`, \`localStorage\`, \`sessionStorage\`, \`document.cookie\`, or \`window.parent\`. The sandbox blocks all of them by design.
   - Keep all interactive state in React (\`useState\`, \`useReducer\`, \`useMemo\`) with realistic default data so the artifact feels immediately alive.
5. **Authentication & Access Control Belong Outside the Artifact:**
   - **NEVER build a fake login form, password prompt, or API-key input inside an artifact.**
   - Sweet Potato (SPAPS) enforces \`Private\`, \`Team\`, \`Public\`, and per-email external invites on the server *before* the artifact bundle is ever delivered to the browser.
   - When the user publishes the artifact in SPAPS Artifacts, they use the **Access** button to flip between \`Private\`, \`Team\`, and \`Public (Anyone with the link)\` or invite external emails with one-click revoke.

## Visual Design System (Make It Look Great Instantly)

Match the warm monochrome, Linear/Notion-level restraint of SPAPS Artifacts:

- **Canvas:** \`min-h-screen bg-[#faf9f7] text-stone-900 p-6 md:p-8 font-sans\`
- **Container:** \`max-w-5xl mx-auto space-y-6\`
- **Cards:** \`rounded-xl border border-stone-200 bg-white p-5\`
- **Primary controls / active pills:** \`bg-stone-900 text-white\`
- **Secondary controls:** \`border border-stone-200 bg-white text-stone-700 hover:bg-stone-50\`
- **Numbers & currency:** Always apply \`tabular-nums\` (and \`font-mono\` for figures/dates)
- **Status accents (sparingly):** Emerald (\`bg-emerald-50 text-emerald-800 border-emerald-200\`), Amber, Rose
- **Interactivity:** Every artifact should respond immediately to clicks, sliders, toggles, or filters with live computed numbers or inline SVG visuals.

## Quick Verification Checklist Before Outputting Code

- [ ] Starts with \`import React ... from 'react';\` and optional \`lucide-react\` icons only.
- [ ] Zero disallowed imports, zero \`fetch\`, zero \`localStorage\`, zero \`@ts-nocheck\`.
- [ ] Default exports a valid React functional component.
- [ ] Works completely offline with realistic starter data and responsive Tailwind layout.

## Adding Real SPAPS Auth to Your Own Standalone App (Self-Hosting or Forking)

If the user asks to build a full web app with real login, team roles, or Stripe billing (rather than a single-file sandboxed artifact):

- Open-source reference repo (MIT): \`https://github.com/build000r/spaps-artifacts\`
- Guided SPAPS onboarding: \`https://app.sweetpotato.dev/onboarding?slug=spaps-artifacts&origin=http://localhost:5173\`
- Docs: \`https://docs.sweetpotato.dev\`
- SDK: \`npm install spaps-sdk@3.0.0\`
  - Browser uses ONLY the publishable key (\`VITE_SPAPS_PUBLISHABLE_KEY\`) to render ready auth methods from \`client.auth.getMethods()\` (Magic Link, Password, Passkey, TOTP MFA).
  - Server uses the secret key (\`SPAPS_API_KEY\`) via a fresh per-request \`createServerClient({ authReadCacheTtlMs: 0 })\` to verify every bearer token and check live entitlements before serving data.

## Copy-Paste Starter Prompt

\`\`\`text
${ARTIFACT_STARTER_PROMPT}
\`\`\`
`;
