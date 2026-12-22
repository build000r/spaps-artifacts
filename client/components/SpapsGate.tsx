import React, { useEffect, useState } from 'react';
import type { AuthMethodAvailability, MfaRequiredAuthResponse, SPAPSClient } from 'spaps-sdk';
import {
  ShieldCheck,
  Mail,
  KeyRound,
  Fingerprint,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Lock,
} from 'lucide-react';
import { isWebAuthnReadyInBrowser, savePostAuthRedirect } from '../lib/spaps.js';

export interface MfaChallengeState {
  challenge_id: string;
  challenge: string;
  methods: string[];
}

interface SpapsGateProps {
  client: SPAPSClient | null;
  apiUrl: string;
  headline?: string;
  subtitle?: string;
  redirectPath?: string;
  initialMfaChallenge?: MfaChallengeState | null;
  onAuthenticated: (accessToken: string, refreshToken?: string | null) => Promise<void>;
  footerSlot?: React.ReactNode;
  embedded?: boolean;
}

function isMethodReady(method: AuthMethodAvailability): boolean {
  const allowed = method.allowed ?? method.enabled;
  const ready = method.ready ?? method.enabled;
  return Boolean(allowed && ready);
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Authentication failed. Please try again.';
}

export const SpapsGate: React.FC<SpapsGateProps> = ({
  client,
  apiUrl,
  headline = 'This artifact is protected by Sweet Potato (SPAPS).',
  subtitle = 'Sign in to verify access.',
  redirectPath,
  initialMfaChallenge = null,
  onAuthenticated,
  footerSlot,
  embedded = false,
}) => {
  const [methodsLoading, setMethodsLoading] = useState<boolean>(true);
  const [methodsError, setMethodsError] = useState<string | null>(null);
  const [hasMagicLink, setHasMagicLink] = useState<boolean>(false);
  const [hasPassword, setHasPassword] = useState<boolean>(false);
  const [hasPasskey, setHasPasskey] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<'magic_link' | 'password'>('magic_link');
  const [passwordMode, setPasswordMode] = useState<'signin' | 'signup'>('signin');

  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [magicLinkSentTo, setMagicLinkSentTo] = useState<string | null>(null);
  const [signupConfirmationEmail, setSignupConfirmationEmail] = useState<string | null>(null);

  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeState | null>(initialMfaChallenge);
  const [mfaCode, setMfaCode] = useState<string>('');
  const [useRecoveryCode, setUseRecoveryCode] = useState<boolean>(false);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMfaChallenge(initialMfaChallenge);
  }, [initialMfaChallenge]);

  useEffect(() => {
    let cancelled = false;

    async function loadMethods(): Promise<void> {
      if (!client) {
        setMethodsLoading(false);
        return;
      }
      setMethodsLoading(true);
      setMethodsError(null);
      try {
        const res = await client.auth.getMethods();
        if (cancelled) return;
        const available = Array.isArray(res?.methods) ? res.methods : [];
        const magicReady = available.some((m) => m.method === 'magic_link' && isMethodReady(m));
        const passReady = available.some((m) => m.method === 'password' && isMethodReady(m));
        const webauthnReady =
          available.some((m) => m.method === 'webauthn' && isMethodReady(m)) &&
          isWebAuthnReadyInBrowser();

        setHasMagicLink(magicReady);
        setHasPassword(passReady);
        setHasPasskey(webauthnReady);

        if (magicReady) {
          setActiveTab('magic_link');
        } else if (passReady) {
          setActiveTab('password');
        }
      } catch (err) {
        if (cancelled) return;
        setMethodsError(formatErrorMessage(err));
      } finally {
        if (!cancelled) setMethodsLoading(false);
      }
    }

    void loadMethods();
    return () => {
      cancelled = true;
    };
  }, [client]);

  const handleMfaResult = (challenge: Pick<MfaRequiredAuthResponse, 'challenge_id' | 'challenge' | 'methods'>): void => {
    setMfaChallenge({
      challenge_id: challenge.challenge_id,
      challenge: challenge.challenge,
      methods: challenge.methods,
    });
    setMfaCode('');
    setUseRecoveryCode(false);
    setError(null);
  };

  const handleMagicLinkSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!client) return;
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) return;

    setSubmitting(true);
    setError(null);
    try {
      const targetNext = redirectPath || `${window.location.pathname}${window.location.search}`;
      savePostAuthRedirect(targetNext);
      const callbackUrl = new URL('/auth/callback', window.location.origin);
      if (targetNext && targetNext !== '/auth/callback') {
        callbackUrl.searchParams.set('next', targetNext);
      }
      await client.auth.requestMagicLink({
        email: trimmed,
        redirect_url: callbackUrl.toString(),
      });
      setMagicLinkSentTo(trimmed);
    } catch (err) {
      setError(formatErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!client) return;
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) return;

    setSubmitting(true);
    setError(null);
    try {
      const res =
        passwordMode === 'signin'
          ? await client.auth.login({ email: trimmedEmail, password })
          : await client.auth.register({ email: trimmedEmail, password });

      if ('mfa_required' in res) {
        handleMfaResult(res);
        return;
      }

      if (!res.access_token) {
        setSignupConfirmationEmail(trimmedEmail);
        setPassword('');
        return;
      }

      await onAuthenticated(res.access_token, res.refresh_token);
    } catch (err) {
      setError(formatErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasskeySignIn = async (): Promise<void> => {
    if (!client) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await client.auth.passkeys.signIn();
      if ('mfa_required' in res) {
        handleMfaResult(res);
        return;
      }
      await onAuthenticated(res.access_token, res.refresh_token);
    } catch (err) {
      setError(formatErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!client || !mfaChallenge) return;
    const trimmedCode = mfaCode.trim();
    if (!trimmedCode) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await client.auth.mfa.verify({
        challenge_id: mfaChallenge.challenge_id,
        challenge: mfaChallenge.challenge,
        ...(useRecoveryCode ? { recovery_code: trimmedCode } : { code: trimmedCode }),
      });
      await onAuthenticated(res.access_token, res.refresh_token);
    } catch (err) {
      setError(formatErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (!client) {
    return (
      <div
        className={
          embedded
            ? 'w-full'
            : 'min-h-screen bg-[#faf9f7] flex items-center justify-center p-6'
        }
      >
        <div
          className={`w-full ${embedded ? '' : 'max-w-md'} rounded-2xl border border-stone-200 bg-white p-7 shadow-xs space-y-4`}
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-medium text-stone-700">
            <ShieldCheck className="w-3.5 h-3.5" />
            Sweet Potato (SPAPS) Setup Required
          </div>
          <h1 className="text-lg font-semibold text-stone-950">
            Configure your SPAPS publishable key
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            Set <code className="font-mono text-xs bg-stone-100 px-1.5 py-0.5 rounded">VITE_SPAPS_PUBLISHABLE_KEY</code> and{' '}
            <code className="font-mono text-xs bg-stone-100 px-1.5 py-0.5 rounded">SPAPS_API_KEY</code> in{' '}
            <code className="font-mono text-xs bg-stone-100 px-1.5 py-0.5 rounded">.env</code> to enable live SPAPS authentication.
          </p>
          <p className="text-xs text-stone-500">
            Configured SPAPS API URL: <span className="font-mono">{apiUrl}</span>
          </p>
          {footerSlot}
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        embedded
          ? 'w-full'
          : 'min-h-screen bg-[#faf9f7] flex items-center justify-center p-6'
      }
      data-testid="spaps-gate"
    >
      <div
        className={`w-full ${embedded ? '' : 'max-w-md'} rounded-2xl border border-stone-200 bg-white p-7 shadow-xs space-y-6`}
      >
        <div className="space-y-2.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-700">
            <Lock className="w-3 h-3" />
            Protected by Sweet Potato (SPAPS)
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-stone-950 leading-snug">
            {headline}
          </h1>
          <p className="text-sm text-stone-500">{subtitle}</p>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {mfaChallenge ? (
          <form onSubmit={handleMfaSubmit} className="space-y-4" data-testid="mfa-form">
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs text-stone-700">
              Multi-factor authentication is required for this account. Enter your{' '}
              {useRecoveryCode ? 'recovery code' : '6-digit authenticator code'}.
            </div>
            <div className="space-y-1.5">
              <label htmlFor="spaps-mfa-code" className="block text-xs font-medium text-stone-700">
                {useRecoveryCode ? 'Recovery code' : 'Authenticator code (TOTP)'}
              </label>
              <input
                id="spaps-mfa-code"
                type="text"
                inputMode={useRecoveryCode ? 'text' : 'numeric'}
                autoComplete="one-time-code"
                required
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder={useRecoveryCode ? 'XXXX-XXXX' : '123456'}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-mono tracking-widest text-stone-950 focus:outline-none focus:border-stone-900"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              Verify code
            </button>
            <div className="flex items-center justify-between text-xs text-stone-500">
              <button
                type="button"
                onClick={() => setUseRecoveryCode((v) => !v)}
                className="hover:text-stone-900 underline underline-offset-2 cursor-pointer"
              >
                {useRecoveryCode ? 'Use authenticator code' : 'Use a recovery code'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMfaChallenge(null);
                  setMfaCode('');
                  setError(null);
                }}
                className="hover:text-stone-900 cursor-pointer"
              >
                Back
              </button>
            </div>
          </form>
        ) : methodsLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-stone-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Checking enabled SPAPS auth methods...
          </div>
        ) : methodsError ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2 text-xs text-amber-900">
            <div className="font-semibold">Unable to reach SPAPS authentication service</div>
            <p className="text-amber-800">{methodsError}</p>
          </div>
        ) : !hasMagicLink && !hasPassword && !hasPasskey ? (
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs text-stone-600">
            No browser sign-in methods are currently enabled and ready for this SPAPS application.
          </div>
        ) : (
          <div className="space-y-4">
            {hasMagicLink && hasPassword && (
              <div className="grid grid-cols-2 rounded-lg border border-stone-200 bg-stone-50 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('magic_link');
                    setError(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    activeTab === 'magic_link'
                      ? 'bg-white text-stone-950 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Magic Link
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('password');
                    setError(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    activeTab === 'password'
                      ? 'bg-white text-stone-950 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Password
                </button>
              </div>
            )}

            {activeTab === 'magic_link' && hasMagicLink && (
              magicLinkSentTo ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5" data-testid="magic-link-sent">
                  <div className="flex items-center gap-2 text-sm font-medium text-emerald-900">
                    <CheckCircle2 className="w-4 h-4" />
                    Magic link sent
                  </div>
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    We sent a one-time sign-in link to <span className="font-mono font-medium">{magicLinkSentTo}</span>. Open it to verify your identity with SPAPS and unlock access.
                  </p>
                  <button
                    type="button"
                    onClick={() => setMagicLinkSentTo(null)}
                    className="text-xs font-medium text-emerald-900 underline underline-offset-2 cursor-pointer"
                  >
                    Use a different email
                  </button>
                </div>
              ) : (
                <form onSubmit={handleMagicLinkSubmit} className="space-y-3.5" data-testid="magic-link-form">
                  <div className="space-y-1.5">
                    <label htmlFor="spaps-magic-email" className="block text-xs font-medium text-stone-700">
                      Work or invited email
                    </label>
                    <input
                      id="spaps-magic-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@company.com"
                      className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-950 placeholder:text-stone-400 focus:outline-none focus:border-stone-900"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Mail className="w-4 h-4" />
                    )}
                    Send magic link
                  </button>
                  <p className="text-[11px] text-stone-500 leading-relaxed">
                    External invitees can sign in directly via magic link—SPAPS creates and verifies your account automatically.
                  </p>
                </form>
              )
            )}

            {activeTab === 'password' && hasPassword && (
              signupConfirmationEmail ? (
                <div
                  className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5"
                  data-testid="signup-confirmation-sent"
                >
                  <div className="flex items-center gap-2 text-sm font-medium text-emerald-900">
                    <CheckCircle2 className="w-4 h-4" />
                    Confirm your email to sign in
                  </div>
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    Account created for <span className="font-mono font-medium">{signupConfirmationEmail}</span>. Check your inbox for the Sweet Potato (SPAPS) confirmation link, then return here to sign in.
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSignupConfirmationEmail(null);
                        setPasswordMode('signin');
                      }}
                      className="text-xs font-medium text-emerald-950 underline underline-offset-2 cursor-pointer"
                    >
                      Back to Sign in
                    </button>
                    {hasMagicLink && (
                      <button
                        type="button"
                        onClick={() => {
                          setSignupConfirmationEmail(null);
                          setActiveTab('magic_link');
                        }}
                        className="text-xs font-medium text-emerald-900 underline underline-offset-2 cursor-pointer"
                      >
                        Use Magic Link instead
                      </button>
                    )}
                  </div>
                </div>
              ) : (
              <form onSubmit={handlePasswordSubmit} className="space-y-3.5" data-testid="password-form">
                <div className="space-y-1.5">
                  <label htmlFor="spaps-pw-email" className="block text-xs font-medium text-stone-700">
                    Email
                  </label>
                  <input
                    id="spaps-pw-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-950 placeholder:text-stone-400 focus:outline-none focus:border-stone-900"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="spaps-pw-password" className="block text-xs font-medium text-stone-700">
                    Password
                  </label>
                  <input
                    id="spaps-pw-password"
                    type="password"
                    required
                    minLength={8}
                    autoComplete={passwordMode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-950 placeholder:text-stone-400 focus:outline-none focus:border-stone-900"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ArrowRight className="w-4 h-4" />
                  )}
                  {passwordMode === 'signin' ? 'Sign in' : 'Create account'}
                </button>
                <div className="text-center text-xs text-stone-500">
                  {passwordMode === 'signin' ? (
                    <>
                      Need an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setPasswordMode('signup');
                          setError(null);
                        }}
                        className="font-medium text-stone-900 hover:underline underline-offset-2 cursor-pointer"
                      >
                        Create account
                      </button>
                    </>
                  ) : (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setPasswordMode('signin');
                          setError(null);
                        }}
                        className="font-medium text-stone-900 hover:underline underline-offset-2 cursor-pointer"
                      >
                        Sign in
                      </button>
                    </>
                  )}
                </div>
              </form>
              )
            )}

            {hasPasskey && (
              <div className="pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={handlePasskeySignIn}
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-60 cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  Sign in with passkey
                </button>
              </div>
            )}
          </div>
        )}

        {footerSlot && <div className="pt-4 border-t border-stone-100">{footerSlot}</div>}
      </div>
    </div>
  );
};
