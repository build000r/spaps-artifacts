import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck, Terminal } from 'lucide-react';
import type { MeResponse } from '../../shared/types.js';
import { approveAgentDevice } from '../lib/api.js';

interface ConnectAgentPageProps {
  token: string;
  me: MeResponse;
  initialCode: string;
  onOpenHub: () => void;
}

export const ConnectAgentPage: React.FC<ConnectAgentPageProps> = ({
  token,
  me,
  initialCode,
  onOpenHub,
}) => {
  const [userCode, setUserCode] = useState<string>(initialCode.toUpperCase());
  const [label, setLabel] = useState<string>('Coding Agent CLI');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [approvedLabel, setApprovedLabel] = useState<string | null>(null);

  const handleApprove = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const cleaned = userCode.trim();
    if (!cleaned || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await approveAgentDevice(token, cleaned, label.trim() || undefined);
      setApprovedLabel(res.label);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authorize agent code.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="flex-1 flex items-center justify-center p-6 bg-[#faf9f7]"
      data-testid="connect-agent-page"
    >
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-xs space-y-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-700">
            <Terminal className="w-3 h-3" />
            Coding Agent Authorization
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-stone-950">
            Approve terminal publishing access
          </h1>
          <p className="text-xs text-stone-500 leading-relaxed">
            Signed in via Sweet Potato (SPAPS) as{' '}
            <span className="font-mono font-medium text-stone-900">{me.user.email}</span>.
            Approving lets your coding agent upload, update, and manage access on your artifacts
            directly from the terminal. You can revoke it anytime in your Hub.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {approvedLabel ? (
          <div
            className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3"
            data-testid="agent-approved-banner"
          >
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-900">
              <CheckCircle2 className="w-4 h-4" />
              Agent connected
            </div>
            <p className="text-xs text-emerald-800 leading-relaxed">
              Authorized <span className="font-medium">{approvedLabel}</span> for{' '}
              <span className="font-mono">{me.user.email}</span>. Return to your terminal&mdash;your
              CLI can now run <code className="font-mono">spaps-artifacts publish</code> directly.
            </p>
            <button
              type="button"
              onClick={onOpenHub}
              className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-stone-800 cursor-pointer"
            >
              Open SPAPS Artifacts Hub
            </button>
          </div>
        ) : (
          <form onSubmit={handleApprove} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="agent-device-code"
                className="block text-xs font-medium text-stone-700"
              >
                Verification code
              </label>
              <input
                id="agent-device-code"
                type="text"
                required
                value={userCode}
                onChange={(e) => setUserCode(e.target.value.toUpperCase())}
                placeholder="ABCD-1234"
                data-testid="device-code-input"
                className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5 text-center font-mono text-base font-semibold tracking-widest text-stone-950 focus:bg-white focus:outline-none focus:border-stone-900"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="agent-label" className="block text-xs font-medium text-stone-700">
                Agent name
              </label>
              <input
                id="agent-label"
                type="text"
                maxLength={80}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Claude Code / Codex CLI"
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs text-stone-950 focus:outline-none focus:border-stone-900"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              data-testid="approve-agent-button"
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              Approve coding agent
            </button>

            <button
              type="button"
              onClick={onOpenHub}
              className="w-full rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-stone-600 hover:bg-stone-50 cursor-pointer"
            >
              Cancel &amp; return to Hub
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
