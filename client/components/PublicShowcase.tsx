import React, { useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileCode2,
  KeyRound,
  LayoutList,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { ARTIFACT_AGENT_SKILL_MD, ARTIFACT_STARTER_PROMPT } from '../../shared/agent-skill.js';

interface PublicShowcaseProps {
  onOpenPublicDemo: () => void;
}

interface WalkthroughSlide {
  id: 'hub' | 'access' | 'editor';
  step: string;
  label: string;
  urlBar: string;
  imageSrc: string;
  imageAlt: string;
  caption: string;
  icon: React.FC<{ className?: string }>;
}

const WALKTHROUGH_SLIDES: WalkthroughSlide[] = [
  {
    id: 'hub',
    step: '1',
    label: 'Artifacts & Team Hub',
    urlBar: 'artifacts.sweetpotato.dev',
    imageSrc: '/walkthrough/01-hub-list.png',
    imageAlt:
      'SPAPS Artifacts Hub displaying My Artifacts, Team artifacts grouped by teammate, Shared With Me, and a live rendered TypeScript dashboard',
    caption:
      'Browse your own artifacts, teammates\u2019 apps grouped by author, and private artifacts shared directly with your email.',
    icon: LayoutList,
  },
  {
    id: 'access',
    step: '2',
    label: 'Flip to Public or Invite',
    urlBar: 'artifacts.sweetpotato.dev/a/client-proposal-milestone-estimator',
    imageSrc: '/walkthrough/02-flip-public-access.png',
    imageAlt:
      'Access settings popover showing Private, Team, and Public (Anyone with the link) visibility controls alongside invited external emails and revoke buttons',
    caption:
      'Flip any artifact to Public (\u201cAnyone with the link\u201d), restrict it to your Team, or invite external emails with one-click revoke.',
    icon: KeyRound,
  },
  {
    id: 'editor',
    step: '3',
    label: 'Paste TSX & Live Compile',
    urlBar: 'artifacts.sweetpotato.dev \u00b7 Edit Mode',
    imageSrc: '/walkthrough/03-edit-live-compile.png',
    imageAlt:
      'Split-pane TypeScript source editor on the left paired with a live offline compiled React preview on the right',
    caption:
      'Paste single-file TypeScript + Tailwind from your coding agent. Strict typechecking and isolated sandbox preview update live.',
    icon: FileCode2,
  },
];

const CLI_INSTALL_SNIPPET = `mkdir -p .claude/skills/spaps-artifacts
curl -fsSL https://artifacts.sweetpotato.dev/skill.md -o .claude/skills/spaps-artifacts/SKILL.md`;

export const PublicShowcase: React.FC<PublicShowcaseProps> = ({ onOpenPublicDemo }) => {
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [skillTab, setSkillTab] = useState<'prompt' | 'skill' | 'cli'>('prompt');
  const [copiedTarget, setCopiedTarget] = useState<'skill' | 'prompt' | 'cli' | null>(null);

  const activeSlide = WALKTHROUGH_SLIDES[activeIndex] ?? WALKTHROUGH_SLIDES[0]!;

  const copyText = async (target: 'skill' | 'prompt' | 'cli', text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => {
        setCopiedTarget((prev) => (prev === target ? null : prev));
      }, 2000);
    } catch {
      // Ignore clipboard failures in restricted browser environments
    }
  };

  const activeSnippet =
    skillTab === 'prompt'
      ? ARTIFACT_STARTER_PROMPT
      : skillTab === 'skill'
        ? ARTIFACT_AGENT_SKILL_MD
        : CLI_INSTALL_SNIPPET;

  return (
    <div className="space-y-6" data-testid="public-showcase">
      {/* Header & direct demo CTA */}
      <div className="space-y-3">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
          Interactive TypeScript Artifacts &middot; Auth by Sweet Potato (SPAPS)
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-stone-950 leading-tight">
          Share live React apps&mdash;with real access control.
        </h1>
        <p className="text-sm text-stone-600 leading-relaxed max-w-2xl">
          Paste single-file TypeScript from your coding agent, run it inside an isolated offline
          sandbox, and flip between Private, Team, Public (&ldquo;Anyone with the link&rdquo;), or
          external email invites in one click.
        </p>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onOpenPublicDemo}
            data-testid="open-public-demo-button"
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <span>Open live public artifact</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void copyText('skill', ARTIFACT_AGENT_SKILL_MD)}
            data-testid="hero-copy-skill-button"
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-800 hover:bg-stone-50 transition-colors cursor-pointer"
          >
            {copiedTarget === 'skill' ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-stone-500" />
            )}
            <span>{copiedTarget === 'skill' ? 'Copied Agent Skill' : 'Copy Agent Skill'}</span>
          </button>

          <a
            href="/skill.md"
            target="_blank"
            rel="noreferrer"
            data-testid="raw-skill-link"
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 hover:text-stone-950 px-2 py-1.5 underline-offset-2 hover:underline"
          >
            <span>View /skill.md</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* 3-Step Real Screenshot Walkthrough */}
      <section
        className="rounded-2xl border border-stone-200 bg-white shadow-xs overflow-hidden"
        data-testid="walkthrough-showcase"
      >
        {/* Step selector tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 border-b border-stone-200 bg-stone-50/70 divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
          {WALKTHROUGH_SLIDES.map((slide, idx) => {
            const Icon = slide.icon;
            const active = idx === activeIndex;
            return (
              <button
                key={slide.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                data-testid={`walkthrough-tab-${slide.id}`}
                className={`flex items-center gap-2 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-stone-950 font-medium'
                    : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100/70'
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-semibold shrink-0 ${
                    active ? 'bg-stone-900 text-white' : 'bg-stone-200 text-stone-700'
                  }`}
                >
                  {slide.step}
                </span>
                <Icon className="w-3.5 h-3.5 shrink-0 text-stone-500" />
                <span className="text-xs truncate">{slide.label}</span>
              </button>
            );
          })}
        </div>

        {/* Framed browser bar */}
        <div className="px-3.5 py-2 border-b border-stone-100 bg-[#f7f5f1] flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-stone-300" />
            <span className="w-2.5 h-2.5 rounded-full bg-stone-300" />
            <span className="w-2.5 h-2.5 rounded-full bg-stone-300" />
          </div>
          <div className="flex-1 min-w-0 flex justify-center">
            <span className="truncate rounded-md border border-stone-200 bg-white px-2.5 py-0.5 font-mono text-[11px] text-stone-600">
              {activeSlide.urlBar}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() =>
                setActiveIndex(
                  (prev) => (prev - 1 + WALKTHROUGH_SLIDES.length) % WALKTHROUGH_SLIDES.length,
                )
              }
              aria-label="Previous walkthrough screenshot"
              className="p-1 rounded border border-stone-200 bg-white text-stone-600 hover:text-stone-950 hover:bg-stone-50 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setActiveIndex((prev) => (prev + 1) % WALKTHROUGH_SLIDES.length)}
              aria-label="Next walkthrough screenshot"
              className="p-1 rounded border border-stone-200 bg-white text-stone-600 hover:text-stone-950 hover:bg-stone-50 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Authentic product screenshot */}
        <div className="bg-[#faf9f7] aspect-[16/10] w-full overflow-hidden">
          <img
            key={activeSlide.id}
            src={activeSlide.imageSrc}
            alt={activeSlide.imageAlt}
            data-testid="walkthrough-image"
            className="w-full h-full object-cover object-top block"
          />
        </div>

        {/* Caption bar */}
        <div className="px-4 py-3 border-t border-stone-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-xs text-stone-600 leading-relaxed" data-testid="walkthrough-caption">
            {activeSlide.caption}
          </p>
          <span className="text-[11px] font-mono text-stone-400 shrink-0 tabular-nums">
            {activeIndex + 1} / {WALKTHROUGH_SLIDES.length}
          </span>
        </div>
      </section>

      {/* Copy & Paste Agent Skill + Starter Prompt Card */}
      <section
        className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs space-y-3.5"
        data-testid="agent-skill-card"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-stone-950 flex items-center gap-1.5">
              <Terminal className="w-4 h-4 text-stone-700" />
              Copy-paste skill &amp; starter prompt for coding agents
            </h2>
            <p className="text-xs text-stone-500 leading-relaxed">
              Give this to Claude Code, Codex, Cursor, or ChatGPT (or derive your own team skills
              from it) so every generated <code className="font-mono">.tsx</code> artifact compiles
              on the first paste, matches this design, and lets SPAPS handle authentication.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setSkillTab('prompt')}
              data-testid="skill-tab-prompt"
              className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                skillTab === 'prompt'
                  ? 'bg-white text-stone-950 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Starter prompt
            </button>
            <button
              type="button"
              onClick={() => setSkillTab('skill')}
              data-testid="skill-tab-skill"
              className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                skillTab === 'skill'
                  ? 'bg-white text-stone-950 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Full SKILL.md
            </button>
            <button
              type="button"
              onClick={() => setSkillTab('cli')}
              data-testid="skill-tab-cli"
              className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                skillTab === 'cli'
                  ? 'bg-white text-stone-950 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Install CLI
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void copyText('prompt', ARTIFACT_STARTER_PROMPT)}
              data-testid="copy-starter-prompt-button"
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
            >
              {copiedTarget === 'prompt' ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-stone-500" />
              )}
              <span>{copiedTarget === 'prompt' ? 'Copied prompt' : 'Copy prompt'}</span>
            </button>

            <button
              type="button"
              onClick={() => void copyText('skill', ARTIFACT_AGENT_SKILL_MD)}
              data-testid="copy-agent-skill-button"
              className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 cursor-pointer"
            >
              {copiedTarget === 'skill' ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedTarget === 'skill' ? 'Copied SKILL.md' : 'Copy full SKILL.md'}</span>
            </button>
          </div>
        </div>

        <pre
          data-testid="agent-skill-preview"
          className="rounded-xl border border-stone-200 bg-[#faf9f7] p-3.5 font-mono text-[11px] leading-relaxed text-stone-800 overflow-x-auto max-h-56 overflow-y-auto whitespace-pre-wrap"
        >
          {activeSnippet}
        </pre>

        {skillTab === 'cli' && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void copyText('cli', CLI_INSTALL_SNIPPET)}
              data-testid="copy-cli-install-button"
              className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
            >
              {copiedTarget === 'cli' ? (
                <Check className="w-3 h-3 text-emerald-700" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copiedTarget === 'cli' ? 'Copied command' : 'Copy install command'}</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
