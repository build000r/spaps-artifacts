import React, { useEffect, useRef, useState } from 'react';
import type {
  ArtifactListResponse,
  ArtifactSummary,
  MeResponse,
  StarterTemplate,
} from '../../shared/types.js';
import { STARTER_TEMPLATES } from '../../shared/templates.js';
import { ARTIFACT_AGENT_SKILL_MD } from '../../shared/agent-skill.js';
import {
  Plus,
  Lock,
  Users,
  Globe,
  LogOut,
  Sparkles,
  Share2,
  Loader2,
  FileCode2,
  Copy,
  Check,
  ExternalLink,
  Terminal,
} from 'lucide-react';

interface LeftRailProps {
  me: MeResponse;
  list: ArtifactListResponse;
  selectedSlug: string | null;
  creating: boolean;
  upgrading?: boolean;
  onSelectSlug: (slug: string) => void;
  onCreateFromTemplate: (template: StarterTemplate) => Promise<void>;
  onOpenConnectAgent?: () => void;
  onUpgrade?: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const VisibilityDot: React.FC<{ visibility: ArtifactSummary['visibility'] }> = ({ visibility }) => {
  if (visibility === 'public') {
    return <Globe className="w-3 h-3 text-stone-400 shrink-0" aria-label="Public" />;
  }
  if (visibility === 'team') {
    return <Users className="w-3 h-3 text-stone-400 shrink-0" aria-label="Team" />;
  }
  return <Lock className="w-3 h-3 text-stone-400 shrink-0" aria-label="Private" />;
};

export const LeftRail: React.FC<LeftRailProps> = ({
  me,
  list,
  selectedSlug,
  creating,
  upgrading = false,
  onSelectSlug,
  onCreateFromTemplate,
  onOpenConnectAgent,
  onUpgrade,
  onSignOut,
}) => {
  const [templateMenuOpen, setTemplateMenuOpen] = useState<boolean>(false);
  const [copiedSkill, setCopiedSkill] = useState<boolean>(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!templateMenuOpen) return;
    const onMouseDown = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setTemplateMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setTemplateMenuOpen(false);
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [templateMenuOpen]);

  const handlePickTemplate = async (template: StarterTemplate): Promise<void> => {
    setTemplateMenuOpen(false);
    await onCreateFromTemplate(template);
  };

  const handleCopySkill = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(ARTIFACT_AGENT_SKILL_MD);
      setCopiedSkill(true);
      window.setTimeout(() => setCopiedSkill(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <aside className="w-[244px] shrink-0 h-full border-r border-stone-200 bg-[#f5f3ef] flex flex-col select-none">
      {/* Brand header */}
      <div className="px-4 h-12 border-b border-stone-200/80 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-stone-900 text-white flex items-center justify-center shrink-0">
            <FileCode2 className="w-3.5 h-3.5" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-stone-950 truncate">
            SPAPS Artifacts
          </span>
        </div>
      </div>

      {/* Scrollable navigation lists */}
      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {/* Section 1: My Artifacts */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              My Artifacts
            </span>
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                disabled={creating}
                onClick={() => setTemplateMenuOpen((v) => !v)}
                data-testid="new-artifact-button"
                className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-800 hover:bg-stone-900 hover:text-white hover:border-stone-900 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {creating ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Plus className="w-3 h-3" />
                )}
                New Artifact
              </button>

              {templateMenuOpen && (
                <div
                  className="absolute left-0 top-full mt-1.5 w-64 rounded-xl border border-stone-200 bg-white shadow-lg p-1.5 z-50 space-y-0.5"
                  data-testid="starter-template-menu"
                >
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                    Choose a TypeScript starter
                  </div>
                  {STARTER_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => void handlePickTemplate(tpl)}
                      data-testid={`template-option-${tpl.id}`}
                      className="w-full text-left rounded-lg px-2.5 py-2 hover:bg-stone-100 transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-medium text-stone-950 flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-stone-500 shrink-0" />
                        <span className="truncate">{tpl.name}</span>
                      </div>
                      <p className="text-[11px] text-stone-500 line-clamp-2 mt-0.5">
                        {tpl.description}
                      </p>
                    </button>
                  ))}
                  <div className="border-t border-stone-100 mt-1 pt-1.5 px-1.5 pb-1 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopySkill()}
                      data-testid="rail-copy-skill-button"
                      className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-100 cursor-pointer"
                    >
                      {copiedSkill ? (
                        <Check className="w-3 h-3 text-emerald-700" />
                      ) : (
                        <Copy className="w-3 h-3 text-stone-500" />
                      )}
                      <span>{copiedSkill ? 'Copied Skill' : 'Copy AI Agent Skill'}</span>
                    </button>
                    <a
                      href="/skill.md"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[10px] font-mono text-stone-400 hover:text-stone-800 px-1"
                    >
                      /skill.md
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>

          {list.mine.length === 0 ? (
            <div className="px-2 py-1.5 text-xs text-stone-400">No artifacts yet</div>
          ) : (
            <ul className="space-y-0.5">
              {list.mine.map((item) => {
                const active = selectedSlug === item.slug;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectSlug(item.slug)}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-stone-900 text-white font-medium'
                          : 'text-stone-700 hover:bg-stone-200/70'
                      }`}
                    >
                      <span className="truncate">{item.title}</span>
                      <VisibilityDot visibility={item.visibility} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Section 2: Team (grouped by teammate) */}
        <section className="space-y-2">
          <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Team
          </div>
          {!me.isTeamMember ? (
            <div className="px-2 text-[11px] text-stone-400 leading-relaxed">
              Team artifacts require the <span className="font-mono">{me.entitlementKey}</span> SPAPS entitlement.
            </div>
          ) : list.teamByAuthor.length === 0 ? (
            <div className="px-2 text-xs text-stone-400">No team artifacts yet</div>
          ) : (
            <div className="space-y-3">
              {list.teamByAuthor.map((group) => (
                <div key={group.authorUserId} className="space-y-0.5">
                  <div className="px-2 flex items-center justify-between gap-1">
                    <span className="text-[11px] font-medium text-stone-700 truncate">
                      {group.authorName}
                    </span>
                    <span className="text-[10px] text-stone-400 truncate max-w-[110px]" title={group.authorEmail}>
                      {group.authorEmail}
                    </span>
                  </div>
                  <ul className="space-y-0.5">
                    {group.artifacts.map((item) => {
                      const active = selectedSlug === item.slug;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => onSelectSlug(item.slug)}
                            className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                              active
                                ? 'bg-stone-900 text-white font-medium'
                                : 'text-stone-700 hover:bg-stone-200/70'
                            }`}
                          >
                            <span className="truncate">{item.title}</span>
                            <VisibilityDot visibility={item.visibility} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 3: Shared With Me */}
        <section className="space-y-1.5">
          <div className="px-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            <Share2 className="w-3 h-3" />
            Shared With Me
          </div>
          {list.sharedWithMe.length === 0 ? (
            <div className="px-2 text-xs text-stone-400">Nothing shared directly yet</div>
          ) : (
            <ul className="space-y-0.5">
              {list.sharedWithMe.map((item) => {
                const active = selectedSlug === item.slug;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectSlug(item.slug)}
                      className={`w-full flex flex-col rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-stone-900 text-white'
                          : 'text-stone-700 hover:bg-stone-200/70'
                      }`}
                    >
                      <span className="text-xs font-medium truncate w-full">{item.title}</span>
                      <span
                        className={`text-[10px] truncate w-full ${
                          active ? 'text-stone-300' : 'text-stone-400'
                        }`}
                      >
                        by {item.ownerName}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Footer: Optional Free Demo / Creator Pass quota, signed-in email, live Team/Guest pill, Sign out */}
      <div className="border-t border-stone-200/80 px-3 py-2.5 bg-[#f0ede8] space-y-2">
        {me.quota.billingEnabled && (
          <div
            className="rounded-lg border border-stone-200/90 bg-white px-2.5 py-2 space-y-1.5"
            data-testid="rail-quota-box"
          >
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-semibold text-stone-800">
                {me.quota.plan === 'team'
                  ? 'Team Plan'
                  : me.quota.hasCreatorPass
                    ? 'Creator Pass'
                    : 'Free Demo'}
              </span>
              <span className="font-mono text-stone-500">
                {me.quota.artifactsUsed}/{me.quota.maxArtifacts} apps
              </span>
            </div>
            {!me.quota.hasCreatorPass && onUpgrade && (
              <button
                type="button"
                disabled={upgrading}
                onClick={() => void onUpgrade()}
                data-testid="rail-upgrade-button"
                className="w-full inline-flex items-center justify-center gap-1 rounded-md bg-stone-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
              >
                {upgrading ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                <span>Unlock 25 apps · {me.quota.priceDisplay}</span>
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span
            className="text-xs font-medium text-stone-800 truncate"
            title={me.user.email}
            data-testid="rail-user-email"
          >
            {me.user.email}
          </span>
          <span
            data-testid="rail-membership-pill"
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
              me.isTeamMember
                ? 'bg-stone-900 text-white border-stone-900'
                : 'bg-white text-stone-600 border-stone-300'
            }`}
          >
            {me.isTeamMember ? 'Team' : 'Guest'}
          </span>
        </div>
        {onOpenConnectAgent && (
          <button
            type="button"
            onClick={onOpenConnectAgent}
            data-testid="open-connect-agent-button"
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-100 hover:text-stone-950 transition-colors cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            Connect Agent CLI
          </button>
        )}
        <button
          type="button"
          onClick={() => void onSignOut()}
          data-testid="sign-out-button"
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 hover:text-stone-950 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>
    </aside>
  );
};
