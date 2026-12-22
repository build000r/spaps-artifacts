export const AGENT_INSTALL_COMMAND = `mkdir -p ~/.local/bin ~/.claude/skills/spaps-artifacts && \\
curl -fsSL https://artifacts.sweetpotato.dev/cli.mjs -o ~/.local/bin/spaps-artifacts && \\
chmod +x ~/.local/bin/spaps-artifacts && \\
curl -fsSL https://artifacts.sweetpotato.dev/skill.md -o ~/.claude/skills/spaps-artifacts/SKILL.md`;

export const ARTIFACT_STARTER_PROMPT = `Follow https://artifacts.sweetpotato.dev/skill.md to build an interactive [describe your calculator, proposal, dashboard, or checklist] as a single-file TypeScript React (.tsx) app and publish it directly to SPAPS Artifacts via the CLI (do not ask me to paste code—upload it directly and return the live https://artifacts.sweetpotato.dev/a/<slug> URL).`;

export const ARTIFACT_AGENT_SKILL_MD = `---
name: spaps-artifacts-builder
description: >-
  Build and directly publish interactive single-file TypeScript React (.tsx)
  artifacts to SPAPS Artifacts (https://artifacts.sweetpotato.dev) from your
  coding agent via the zero-dependency CLI or REST API, with Sweet Potato
  (SPAPS) handling Private, Team, Public, and email-invited access automatically.
---

# SPAPS Artifacts — Direct-Publish Skill for AI Coding Agents

Use this skill in **Claude Code, Codex, Cursor, or any terminal coding agent**
whenever the user asks you to build, update, or share an interactive web app on
**SPAPS Artifacts** (\`https://artifacts.sweetpotato.dev\` or a self-hosted instance).

**Core Rule: NEVER ask the user to copy and paste code into a browser.**
Write the \`.tsx\` file locally, upload it directly using the CLI (or REST API),
fix any compiler errors returned by the server automatically, and return the
live \`https://artifacts.sweetpotato.dev/a/<slug>\` link.

## 1. Install CLI & Skill (One-Time, Zero Dependencies — Node 18+)

\`\`\`bash
${AGENT_INSTALL_COMMAND}
\`\`\`

If \`~/.local/bin\` is not on \`PATH\`, invoke \`~/.local/bin/spaps-artifacts\` or download
and run on the fly:

\`\`\`bash
curl -fsSL https://artifacts.sweetpotato.dev/cli.mjs -o /tmp/spaps-artifacts.mjs
node /tmp/spaps-artifacts.mjs whoami
\`\`\`

## 2. Authorize Your Agent (One-Time Browser Click — No Secret Copying)

First check if the user is already authenticated:

\`\`\`bash
spaps-artifacts whoami
\`\`\`

If not authenticated, run:

\`\`\`bash
spaps-artifacts login --label "Coding Agent"
\`\`\`

This prints a short one-time browser URL like:
\`https://artifacts.sweetpotato.dev/connect?code=ABCD-1234\`

Give that link to the user. They sign in with Sweet Potato (SPAPS) and click
**Approve coding agent** once. Your CLI receives a revocable personal agent
token automatically and stores it at \`~/.config/spaps-artifacts/credentials.json\`
(\`chmod 600\`). You can also use \`SPAPS_ARTIFACTS_TOKEN\` in headless/CI shells.

## 3. Publish, Update & Share Directly from the Terminal

Write your React component to a local \`.tsx\` file, then publish it directly:

\`\`\`bash
# Create a new artifact (defaults to private)
spaps-artifacts publish ./roi-modeler.tsx \\
  --title "Q3 ROI Modeler" \\
  --visibility public

# Update the exact same live URL in place on subsequent iterations
spaps-artifacts publish ./roi-modeler.tsx \\
  --slug q3-roi-modeler \\
  --title "Q3 ROI Modeler"

# Publish privately and invite external clients in one command
spaps-artifacts publish ./client-proposal.tsx \\
  --title "Acme Q4 Proposal" \\
  --visibility private \\
  --invite alex@client.com,jordan@partner.io
\`\`\`

Manage visibility and invites anytime without opening the browser:

\`\`\`bash
spaps-artifacts list
spaps-artifacts visibility my-artifact public   # private | team | public
spaps-artifacts invite my-artifact client@company.com
spaps-artifacts revoke my-artifact client@company.com
\`\`\`

### Self-Healing Compile Loop
If \`publish\` exits with code \`1\` and prints \`Ln X, Col Y\` TypeScript or import
diagnostics, fix those exact lines in the local \`.tsx\` file and re-run
\`spaps-artifacts publish\` until it succeeds and prints the live \`URL:\`.

### Direct REST API Alternative (curl / HTTP)
Every endpoint accepts \`Authorization: Bearer <token>\`:
- \`POST https://artifacts.sweetpotato.dev/api/artifacts/publish\`
  JSON body: \`{ "title": "...", "slug": "optional-existing-slug", "visibility": "private|team|public", "inviteEmails": ["a@b.com"], "sourceTsx": "..." }\`
  Returns \`{ "action": "created|updated", "url": "https://artifacts.sweetpotato.dev/a/...", "artifact": { ... }, "grants": [...] }\`.

## 4. Hard Compiler & Sandbox Rules (Must Obey)

Every uploaded \`.tsx\` file is strictly typechecked on the server with TypeScript,
bundled offline with \`esbuild\`, styled offline with Tailwind CSS v4, and run
inside \`<iframe sandbox="allow-scripts">\` with CSP \`default-src 'none'\`.

1. **Single self-contained \`.tsx\` file with a default export:**
   \`export default function MyArtifact(): React.ReactElement { ... }\`
2. **Strict Import Allowlist (ONLY these packages exist):**
   - \`react\` (\`import React, { useMemo, useState } from 'react';\`)
   - \`lucide-react\` (standard icons)
   - **NEVER import** \`recharts\`, \`chart.js\`, \`framer-motion\`, \`lodash\`, \`axios\`, \`zod\`, \`fs\`, \`path\`, relative files (\`./foo\`), or URLs. Render charts and sparklines as clean inline \`<svg viewBox="...">\` elements.
3. **Strict TypeScript — zero bypasses:**
   - Never use \`// @ts-nocheck\`, \`require(...)\`, or dynamic \`import(...)\`.
   - Type all state, props, and handlers cleanly (strict null checks enabled).
4. **Offline Sandbox Isolation:**
   - Never call \`fetch()\`, \`WebSocket\`, \`localStorage\`, \`sessionStorage\`, \`document.cookie\`, or \`window.parent\`. Keep interactive state in React hooks with realistic starter data.
5. **Authentication Belongs Outside the Artifact:**
   - **NEVER build a fake login form or password prompt inside an artifact.**
   - Sweet Potato (SPAPS) enforces \`Private\`, \`Team\`, \`Public\`, and external email invites on the server *before* the bundle is ever delivered to the browser.

## 5. Visual Design System

Match the crisp warm-monochrome aesthetic of SPAPS Artifacts:
- **Canvas:** \`min-h-screen bg-[#faf9f7] text-stone-900 p-6 md:p-8 font-sans\`
- **Container:** \`max-w-5xl mx-auto space-y-6\`
- **Cards:** \`rounded-xl border border-stone-200 bg-white p-5\`
- **Primary buttons / active pills:** \`bg-stone-900 text-white\`
- **Secondary controls:** \`border border-stone-200 bg-white text-stone-700 hover:bg-stone-50\`
- **Figures & currency:** \`tabular-nums\` (and \`font-mono\` for dates/amounts)
- **Status accents (sparingly):** Emerald, Amber, Rose

## 6. Building Standalone Apps with Real SPAPS Auth (Self-Host / Fork)

- Open-source reference repo (MIT): \`https://github.com/build000r/spaps-artifacts\`
- Guided SPAPS onboarding: \`https://app.sweetpotato.dev/onboarding?slug=spaps-artifacts&origin=http://localhost:5173\`
- Docs: \`https://docs.sweetpotato.dev\`
- SDK: \`npm install spaps-sdk@3.0.0\` (publishable key in browser, secret key on server only, per-request \`createServerClient({ authReadCacheTtlMs: 0 })\`).

## Starter Prompt to Give Your Agent

\`\`\`text
${ARTIFACT_STARTER_PROMPT}
\`\`\`
`;
