import React, { useEffect, useRef, useState } from 'react';
import type { ArtifactGrant, ArtifactVisibility } from '../../shared/types.js';
import {
  Lock,
  Users,
  Globe,
  UserPlus,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  X,
  Loader2,
} from 'lucide-react';

interface AccessPopoverProps {
  artifactId: string;
  slug: string;
  visibility: ArtifactVisibility;
  grants: ArtifactGrant[];
  onChangeVisibility: (next: ArtifactVisibility) => Promise<void>;
  onGrantEmail: (email: string) => Promise<void>;
  onRevokeGrant: (grantId: string) => Promise<void>;
  onClose: () => void;
}

const VISIBILITY_OPTIONS: Array<{
  value: ArtifactVisibility;
  label: string;
  description: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    value: 'private',
    label: 'Private',
    description: 'Only you + explicitly invited emails.',
    icon: Lock,
  },
  {
    value: 'team',
    label: 'Team',
    description: 'Verified SPAPS users holding team access.',
    icon: Users,
  },
  {
    value: 'public',
    label: 'Public',
    description: 'Anyone with the link — no sign-in required.',
    icon: Globe,
  },
];

export const AccessPopover: React.FC<AccessPopoverProps> = ({
  slug,
  visibility,
  grants,
  onChangeVisibility,
  onGrantEmail,
  onRevokeGrant,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [inviteEmail, setInviteEmail] = useState<string>('');
  const [savingVisibility, setSavingVisibility] = useState<ArtifactVisibility | null>(null);
  const [granting, setGranting] = useState<boolean>(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const sharePath = `/a/${slug}`;
  const shareUrl = `${window.location.origin}${sharePath}`;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    const onMouseDown = (e: MouseEvent): void => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [onClose]);

  const handleVisibilitySelect = async (next: ArtifactVisibility): Promise<void> => {
    if (next === visibility || savingVisibility) return;
    setSavingVisibility(next);
    setError(null);
    try {
      await onChangeVisibility(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update visibility.');
    } finally {
      setSavingVisibility(null);
    }
  };

  const handleGrantSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const trimmed = inviteEmail.trim().toLowerCase();
    if (!trimmed) return;
    setGranting(true);
    setError(null);
    try {
      await onGrantEmail(trimmed);
      setInviteEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grant access.');
    } finally {
      setGranting(false);
    }
  };

  const handleRevoke = async (grantId: string): Promise<void> => {
    setRevokingId(grantId);
    setError(null);
    try {
      await onRevokeGrant(grantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke grant.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Artifact Access Settings"
      data-testid="access-popover"
      className="absolute right-0 top-full mt-2 w-[380px] max-w-[calc(100vw-2rem)] rounded-2xl border border-stone-200 bg-white shadow-xl z-40 overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100">
        <div>
          <h2 className="text-sm font-semibold text-stone-950">Access &amp; Sharing</h2>
          <p className="text-[11px] text-stone-500">Server-enforced by Sweet Potato (SPAPS)</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-stone-400 hover:text-stone-800 hover:bg-stone-100 cursor-pointer"
          aria-label="Close access settings"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Visibility
          </div>
          <div className="space-y-1.5">
            {VISIBILITY_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = visibility === opt.value;
              const busy = savingVisibility === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => void handleVisibilitySelect(opt.value)}
                  data-testid={`visibility-option-${opt.value}`}
                  className={`w-full flex items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-stone-900 bg-stone-900/[0.03]'
                      : 'border-stone-200 hover:border-stone-300 bg-white'
                  }`}
                >
                  <div
                    className={`mt-0.5 p-1.5 rounded-lg ${
                      selected ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'
                    }`}
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Icon className="w-3.5 h-3.5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-950">{opt.label}</span>
                      {selected && (
                        <span className="text-[10px] font-medium text-stone-700 bg-stone-100 px-1.5 py-0.5 rounded">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-stone-500 mt-0.5">{opt.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-stone-100">
          <div className="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Invite specific people (internal or external)
          </div>
          <form onSubmit={handleGrantSubmit} className="flex items-center gap-2">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="client@external-company.com"
              data-testid="invite-email-input"
              className="flex-1 min-w-0 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-950 placeholder:text-stone-400 focus:outline-none focus:border-stone-900"
            />
            <button
              type="submit"
              disabled={granting}
              data-testid="grant-access-button"
              className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-60 shrink-0 cursor-pointer"
            >
              {granting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              Grant access
            </button>
          </form>

          {grants.length > 0 ? (
            <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 max-h-44 overflow-y-auto" data-testid="grants-list">
              {grants.map((grant) => (
                <li
                  key={grant.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-stone-900 truncate" title={grant.granteeEmail}>
                      {grant.granteeEmail}
                    </div>
                    <div className="text-[10px] text-stone-500">
                      {grant.status === 'active' ? (
                        <span className="text-emerald-700 font-medium">Active</span>
                      ) : (
                        <span>Pending first sign-in</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={revokingId === grant.id}
                    onClick={() => void handleRevoke(grant.id)}
                    data-testid={`revoke-grant-${grant.granteeEmail}`}
                    className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2 py-1 text-[11px] font-medium text-stone-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 shrink-0 cursor-pointer"
                  >
                    {revokingId === grant.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Trash2 className="w-3 h-3" />
                    )}
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-stone-400">
              No individual emails invited yet. Works for brand-new external people too.
            </p>
          )}
        </div>

        <div className="space-y-2 pt-2 border-t border-stone-100">
          <div className="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Share link
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5">
            <code className="flex-1 text-xs font-mono text-stone-700 truncate">{sharePath}</code>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-100 cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <a
            href={sharePath}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 hover:text-stone-950"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open share view
          </a>
        </div>
      </div>
    </div>
  );
};
