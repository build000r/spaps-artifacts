import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { AgentTokenSummary } from '../../shared/types.js';
import { AGENT_INSTALL_COMMAND } from '../../shared/agent-skill.js';
import { createAgentToken, fetchAgentTokens, revokeAgentToken } from '../lib/api.js';

interface AgentAccessModalProps {
  token: string;
  onClose: () => void;
}

export const AgentAccessModal: React.FC<AgentAccessModalProps> = ({ token, onClose }) => {
  const [tokens, setTokens] = useState<AgentTokenSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [label, setLabel] = useState<string>('');
  const [creating, setCreating] = useState<boolean>(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const origin = window.location.origin;
  const installSnippet = `${AGENT_INSTALL_COMMAND.replaceAll('https://artifacts.sweetpotato.dev', origin)}\nspaps-artifacts login`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchAgentTokens(token);
        if (!cancelled) setTokens(res.tokens);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load connected agents.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const copyValue = async (id: string, value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCreateToken = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const created = await createAgentToken(token, label.trim() || 'Coding Agent CLI');
      setFreshToken(created.token);
      setTokens((prev) => [created.record, ...prev]);
      setLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create agent token.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string): Promise<void> => {
    setRevokingId(id);
    setError(null);
    try {
      await revokeAgentToken(token, id);
      setTokens((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke agent token.');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/35 backdrop-blur-[1px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="agent-access-modal"
    >
      <div className="w-full max-w-xl rounded-2xl border border-stone-200 bg-white shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-stone-800" />
            <div>
              <h2 className="text-sm font-semibold text-stone-950">Connect Coding Agent CLI</h2>
              <p className="text-[11px] text-stone-500">
                Let Claude Code, Codex, or Cursor publish directly from your terminal
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 rounded-md text-stone-400 hover:text-stone-800 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Install CLI + Skill */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                1. Install CLI + Skill &amp; Login (Recommended)
              </span>
              <button
                type="button"
                onClick={() => void copyValue('install', installSnippet)}
                className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
              >
                {copiedId === 'install' ? (
                  <Check className="w-3 h-3 text-emerald-700" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                {copiedId === 'install' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="rounded-xl border border-stone-200 bg-[#faf9f7] p-3 font-mono text-[11px] text-stone-800 overflow-x-auto whitespace-pre-wrap">
              {installSnippet}
            </pre>
          </div>

          {/* Step 2: Optional manual token for CI / headless agents */}
          <div className="space-y-2.5 pt-2 border-t border-stone-100">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              2. Connected Agents &amp; Manual Tokens
            </div>

            <form onSubmit={handleCreateToken} className="flex items-center gap-2">
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Agent name (e.g., Claude Code Laptop)"
                data-testid="new-agent-token-label"
                className="flex-1 min-w-0 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-950 placeholder:text-stone-400 focus:outline-none focus:border-stone-900"
              />
              <button
                type="submit"
                disabled={creating}
                data-testid="create-agent-token-button"
                className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-60 shrink-0 cursor-pointer"
              >
                {creating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                Mint token
              </button>
            </form>

            {freshToken && (
              <div
                className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2"
                data-testid="fresh-agent-token-box"
              >
                <div className="flex items-center justify-between text-xs font-medium text-emerald-900">
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    Shown once &mdash; save in your shell env
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyValue('fresh', `export SPAPS_ARTIFACTS_TOKEN="${freshToken}"`)
                    }
                    className="inline-flex items-center gap-1 rounded bg-white border border-emerald-200 px-2 py-0.5 text-[11px] text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                  >
                    {copiedId === 'fresh' ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copiedId === 'fresh' ? 'Copied' : 'Copy export'}
                  </button>
                </div>
                <code className="block break-all rounded-lg bg-white border border-emerald-200 px-2.5 py-2 font-mono text-[11px] text-stone-900">
                  export SPAPS_ARTIFACTS_TOKEN=&quot;{freshToken}&quot;
                </code>
              </div>
            )}

            {loading ? (
              <div className="py-4 flex items-center justify-center gap-2 text-xs text-stone-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Loading tokens...
              </div>
            ) : tokens.length === 0 ? (
              <p className="text-xs text-stone-400">
                No connected agents yet. Run <code className="font-mono">spaps-artifacts login</code>{' '}
                or mint a token above.
              </p>
            ) : (
              <ul
                className="divide-y divide-stone-100 rounded-xl border border-stone-200 overflow-hidden"
                data-testid="agent-tokens-list"
              >
                {tokens.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-stone-900 truncate">{item.label}</div>
                      <div className="text-[11px] text-stone-500 font-mono">
                        {item.tokenPrefix}&hellip;
                        {item.lastUsedAt ? ' · recently used' : ' · never used'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={revokingId === item.id}
                      onClick={() => void handleRevoke(item.id)}
                      data-testid={`revoke-agent-token-${item.id}`}
                      className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2 py-1 text-[11px] font-medium text-stone-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 shrink-0 cursor-pointer"
                    >
                      {revokingId === item.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Trash2 className="w-3 h-3" />
                      )}
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
