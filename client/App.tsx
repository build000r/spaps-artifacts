import React, { useCallback, useEffect, useState } from 'react';
import type { SPAPSClient } from 'spaps-sdk';
import type {
  ArtifactDetailResponse,
  ArtifactListResponse,
  ArtifactVisibility,
  MeResponse,
  StarterTemplate,
} from '../shared/types.js';
import {
  clearStoredSessionTokens,
  consumePostAuthRedirect,
  getBrowserSpapsClient,
  getStoredAccessToken,
  persistSessionTokens,
} from './lib/spaps.js';
import {
  addArtifactGrant,
  ApiHttpError,
  createArtifact,
  deleteArtifact,
  fetchArtifactBySlug,
  fetchArtifacts,
  fetchMe,
  revokeArtifactGrant,
  updateArtifact,
} from './lib/api.js';
import { LeftRail } from './components/LeftRail.js';
import { ArtifactPane } from './components/ArtifactPane.js';
import { SpapsGate, type MfaChallengeState } from './components/SpapsGate.js';
import {
  Loader2,
  ShieldAlert,
  LogOut,
  FileCode2,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';

type RouteState =
  | { kind: 'hub'; slug: string | null }
  | { kind: 'share'; slug: string }
  | { kind: 'callback' };

function parseRoute(pathname: string): RouteState {
  if (pathname === '/auth/callback') {
    return { kind: 'callback' };
  }
  const shareMatch = /^\/a\/([^/]+)\/?$/.exec(pathname);
  if (shareMatch?.[1]) {
    return { kind: 'share', slug: decodeURIComponent(shareMatch[1]) };
  }
  const hubMatch = /^\/artifacts\/([^/]+)\/?$/.exec(pathname);
  if (hubMatch?.[1]) {
    return { kind: 'hub', slug: decodeURIComponent(hubMatch[1]) };
  }
  return { kind: 'hub', slug: null };
}

export const App: React.FC = () => {
  const [route, setRoute] = useState<RouteState>(() => parseRoute(window.location.pathname));

  const [spapsClient, setSpapsClient] = useState<SPAPSClient | null>(null);
  const [spapsApiUrl, setSpapsApiUrl] = useState<string>('https://api.sweetpotato.dev');
  const [booting, setBooting] = useState<boolean>(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);

  // Magic link callback state
  const [callbackError, setCallbackError] = useState<string | null>(null);
  const [callbackMfa, setCallbackMfa] = useState<MfaChallengeState | null>(null);
  const [callbackNextPath, setCallbackNextPath] = useState<string>('/');

  // Hub state
  const [artifactList, setArtifactList] = useState<ArtifactListResponse>({
    mine: [],
    teamByAuthor: [],
    sharedWithMe: [],
  });
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [openInEditMode, setOpenInEditMode] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);

  // Active artifact view state (shared by Hub & Share view)
  const [activeDetail, setActiveDetail] = useState<ArtifactDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailStatus, setDetailStatus] = useState<
    'idle' | 'ok' | 'requires_auth' | 'forbidden' | 'not_found' | 'error'
  >('idle');
  const [forbiddenEmail, setForbiddenEmail] = useState<string | null>(null);
  const [detailErrorMessage, setDetailErrorMessage] = useState<string | null>(null);

  const navigate = useCallback((to: string, replace = false): void => {
    if (replace) {
      window.history.replaceState({}, '', to);
    } else {
      window.history.pushState({}, '', to);
    }
    setRoute(parseRoute(new URL(to, window.location.origin).pathname));
  }, []);

  useEffect(() => {
    const onPopState = (): void => {
      setRoute(parseRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Verify token against backend /api/me BEFORE marking UI signed in
  const establishVerifiedSession = useCallback(
    async (
      token: string,
      refreshToken?: string | null,
      clientOverride?: SPAPSClient | null,
    ): Promise<MeResponse> => {
      const verifiedMe = await fetchMe(token);
      persistSessionTokens(token, refreshToken);
      const targetClient = clientOverride ?? spapsClient;
      if (targetClient) {
        targetClient.restoreTokens(token, refreshToken ?? undefined);
      }
      setAccessToken(token);
      setMe(verifiedMe);
      return verifiedMe;
    },
    [spapsClient],
  );

  // Boot: resolve SPAPS client + restore session via GET /api/me (clear stale token on 401)
  useEffect(() => {
    let cancelled = false;

    async function boot(): Promise<void> {
      setBooting(true);
      setBootError(null);
      const { client, config } = await getBrowserSpapsClient();
      if (cancelled) return;
      setSpapsClient(client);
      setSpapsApiUrl(config.apiUrl);

      const stored = getStoredAccessToken();
      if (stored && parseRoute(window.location.pathname).kind !== 'callback') {
        try {
          const verifiedMe = await fetchMe(stored);
          if (cancelled) return;
          setAccessToken(stored);
          setMe(verifiedMe);
        } catch (err) {
          if (cancelled) return;
          if (err instanceof ApiHttpError && err.status === 401) {
            clearStoredSessionTokens();
            client?.clearTokens();
            setAccessToken(null);
            setMe(null);
          } else {
            setBootError(
              err instanceof Error ? err.message : 'Unable to verify your session right now.',
            );
          }
        }
      }

      if (!cancelled) setBooting(false);
    }

    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Handle /auth/callback magic link completion & immediate URL scrubbing
  useEffect(() => {
    if (booting || route.kind !== 'callback') return;

    const params = new URLSearchParams(window.location.search);
    const tokenParam = params.get('token') || '';
    const typeParam = params.get('type') || 'magiclink';
    const stateParam = params.get('state') || undefined;
    const nextParam = params.get('next');

    // Immediately scrub sensitive magic-link query params from URL & history
    window.history.replaceState({}, '', '/auth/callback');

    const safeNext =
      nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//')
        ? nextParam
        : consumePostAuthRedirect() || '/';
    setCallbackNextPath(safeNext);

    if (!tokenParam) {
      setCallbackError('Missing verification token in callback URL. Please request a new magic link.');
      return;
    }
    if (!spapsClient) {
      setCallbackError('SPAPS browser client is not configured.');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await spapsClient.auth.verifyMagicLink({
          token: tokenParam,
          type: typeParam,
          ...(stateParam ? { state: stateParam } : {}),
        });
        if (cancelled) return;

        if ('mfa_required' in res) {
          setCallbackMfa({
            challenge_id: res.challenge_id,
            challenge: res.challenge,
            methods: res.methods,
          });
          return;
        }

        await establishVerifiedSession(res.access_token, res.refresh_token, spapsClient);
        if (!cancelled) {
          navigate(safeNext, true);
        }
      } catch (err) {
        if (!cancelled) {
          setCallbackError(
            err instanceof Error ? err.message : 'Magic link verification failed or expired.',
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [booting, route.kind, spapsClient, establishVerifiedSession, navigate]);

  // Sign out cleanly: always clear local session state in finally
  const handleSignOut = useCallback(async (): Promise<void> => {
    try {
      await spapsClient?.auth.logout();
    } finally {
      spapsClient?.clearTokens();
      clearStoredSessionTokens();
      setAccessToken(null);
      setMe(null);
      setArtifactList({ mine: [], teamByAuthor: [], sharedWithMe: [] });
      setActiveDetail(null);
      setDetailStatus('idle');
      setForbiddenEmail(null);
      setOpenInEditMode(false);
    }
  }, [spapsClient]);

  // Refresh Hub artifact sidebar list
  const refreshHubList = useCallback(
    async (token: string, preferSlug?: string | null): Promise<ArtifactListResponse | null> => {
      try {
        const list = await fetchArtifacts(token);
        setArtifactList(list);

        const allSlugs = [
          ...list.mine.map((a) => a.slug),
          ...list.teamByAuthor.flatMap((g) => g.artifacts.map((a) => a.slug)),
          ...list.sharedWithMe.map((a) => a.slug),
        ];

        const candidate = preferSlug ?? selectedSlug;
        if (candidate && allSlugs.includes(candidate)) {
          setSelectedSlug(candidate);
        } else if (allSlugs[0]) {
          setSelectedSlug(allSlugs[0]);
        } else {
          setSelectedSlug(null);
          setActiveDetail(null);
        }
        return list;
      } catch (err) {
        if (err instanceof ApiHttpError && err.status === 401) {
          await handleSignOut();
        }
        return null;
      }
    },
    [selectedSlug, handleSignOut],
  );

  // Load Hub list when authenticated in hub route
  useEffect(() => {
    if (booting || route.kind !== 'hub' || !accessToken || !me) return;
    void refreshHubList(accessToken, route.slug);
  }, [booting, route, accessToken, me, refreshHubList]);

  // Load selected artifact detail (both Share view /a/:slug and Hub view)
  const slugToLoad = route.kind === 'share' ? route.slug : selectedSlug;

  const loadArtifactDetail = useCallback(
    async (slug: string, token: string | null): Promise<void> => {
      setDetailLoading(true);
      setDetailErrorMessage(null);
      setForbiddenEmail(null);
      try {
        const detail = await fetchArtifactBySlug(slug, token);
        setActiveDetail(detail);
        setDetailStatus('ok');
      } catch (err) {
        setActiveDetail(null);
        if (err instanceof ApiHttpError) {
          if (err.status === 401) {
            // If we sent a token and got 401, clear stale session
            if (token) {
              clearStoredSessionTokens();
              spapsClient?.clearTokens();
              setAccessToken(null);
              setMe(null);
            }
            setDetailStatus('requires_auth');
            return;
          }
          if (err.status === 403) {
            const email =
              typeof err.payload.signedInEmail === 'string'
                ? err.payload.signedInEmail
                : me?.user.email ?? null;
            setForbiddenEmail(email);
            setDetailStatus('forbidden');
            return;
          }
          if (err.status === 404) {
            setDetailStatus('not_found');
            return;
          }
          setDetailErrorMessage(err.message);
          setDetailStatus('error');
          return;
        }
        setDetailErrorMessage(err instanceof Error ? err.message : 'Failed to load artifact.');
        setDetailStatus('error');
      } finally {
        setDetailLoading(false);
      }
    },
    [me?.user.email, spapsClient],
  );

  useEffect(() => {
    if (booting || route.kind === 'callback') return;
    if (route.kind === 'hub' && !me) return;
    if (!slugToLoad) {
      setActiveDetail(null);
      setDetailStatus('idle');
      return;
    }
    void loadArtifactDetail(slugToLoad, accessToken);
  }, [booting, route.kind, slugToLoad, accessToken, me, loadArtifactDetail]);

  const handleCreateFromTemplate = async (template: StarterTemplate): Promise<void> => {
    if (!accessToken) return;
    setCreating(true);
    try {
      const created = await createArtifact(accessToken, {
        title: template.defaultTitle,
        sourceTsx: template.sourceTsx,
        visibility: template.defaultVisibility,
      });
      setOpenInEditMode(true);
      setActiveDetail(created);
      setDetailStatus('ok');
      setSelectedSlug(created.artifact.slug);
      await refreshHubList(accessToken, created.artifact.slug);
    } finally {
      setCreating(false);
    }
  };

  const handleSaveArtifact = async (
    id: string,
    updates: { title?: string; sourceTsx?: string; visibility?: ArtifactVisibility },
  ): Promise<void> => {
    if (!accessToken) return;
    const updated = await updateArtifact(accessToken, id, updates);
    setActiveDetail(updated);
    setDetailStatus('ok');
    if (route.kind === 'hub') {
      await refreshHubList(accessToken, updated.artifact.slug);
    }
  };

  const handleDeleteArtifact = async (id: string): Promise<void> => {
    if (!accessToken) return;
    await deleteArtifact(accessToken, id);
    setOpenInEditMode(false);
    setActiveDetail(null);
    await refreshHubList(accessToken, null);
  };

  const handleGrantEmail = async (artifactId: string, email: string): Promise<void> => {
    if (!accessToken) return;
    const { grants } = await addArtifactGrant(accessToken, artifactId, email);
    setActiveDetail((prev) =>
      prev && prev.artifact.id === artifactId
        ? {
            ...prev,
            grants,
            artifact: { ...prev.artifact, grantCount: grants.length },
          }
        : prev,
    );
    if (route.kind === 'hub') {
      await refreshHubList(accessToken, selectedSlug);
    }
  };

  const handleRevokeGrant = async (artifactId: string, grantId: string): Promise<void> => {
    if (!accessToken) return;
    const { grants } = await revokeArtifactGrant(accessToken, artifactId, grantId);
    setActiveDetail((prev) =>
      prev && prev.artifact.id === artifactId
        ? {
            ...prev,
            grants,
            artifact: { ...prev.artifact, grantCount: grants.length },
          }
        : prev,
    );
    if (route.kind === 'hub') {
      await refreshHubList(accessToken, selectedSlug);
    }
  };

  // Boot spinner
  if (booting) {
    return (
      <div className="min-h-screen bg-[#faf9f7] flex items-center justify-center gap-2 text-xs text-stone-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        Connecting to SPAPS...
      </div>
    );
  }

  // Magic-link callback route (/auth/callback)
  if (route.kind === 'callback') {
    if (callbackMfa) {
      return (
        <SpapsGate
          client={spapsClient}
          apiUrl={spapsApiUrl}
          headline="Complete multi-factor verification"
          subtitle="Enter your authenticator code to finish signing in."
          initialMfaChallenge={callbackMfa}
          onAuthenticated={async (token, refresh) => {
            await establishVerifiedSession(token, refresh);
            navigate(callbackNextPath, true);
          }}
        />
      );
    }

    if (callbackError) {
      return (
        <div className="min-h-screen bg-[#faf9f7] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-xs space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-800">
              <AlertCircle className="w-4 h-4" />
              Sign-in link could not be verified
            </div>
            <p className="text-xs text-stone-600 leading-relaxed">{callbackError}</p>
            <button
              type="button"
              onClick={() => navigate(callbackNextPath || '/', true)}
              className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 cursor-pointer"
            >
              Return and request a new link
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#faf9f7] flex items-center justify-center gap-2 text-xs text-stone-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        Verifying your SPAPS magic link...
      </div>
    );
  }

  // Share Route (/a/:slug) — Full-bleed public OR SPAPS Visitor Gate OR 403 Access Denied
  if (route.kind === 'share') {
    if (detailLoading && detailStatus === 'idle') {
      return (
        <div className="min-h-screen bg-[#faf9f7] flex items-center justify-center gap-2 text-xs text-stone-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading artifact...
        </div>
      );
    }

    if (detailStatus === 'requires_auth') {
      return (
        <SpapsGate
          client={spapsClient}
          apiUrl={spapsApiUrl}
          headline="This artifact is protected by Sweet Potato (SPAPS)."
          subtitle="Sign in to verify access."
          redirectPath={`/a/${route.slug}`}
          onAuthenticated={async (token, refresh) => {
            await establishVerifiedSession(token, refresh);
            await loadArtifactDetail(route.slug, token);
          }}
        />
      );
    }

    if (detailStatus === 'forbidden') {
      return (
        <div
          className="min-h-screen bg-[#faf9f7] flex items-center justify-center p-6"
          data-testid="access-denied-screen"
        >
          <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-xs space-y-5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-800">
              <ShieldAlert className="w-3.5 h-3.5" />
              403 Access Denied
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-stone-950">
                You don&apos;t have permission to view this artifact
              </h1>
              <p className="text-sm text-stone-500 leading-relaxed">
                Signed in as{' '}
                <span className="font-mono font-medium text-stone-900" data-testid="denied-email">
                  {forbiddenEmail || me?.user.email || 'unknown account'}
                </span>
                . Ask the owner to grant access to this email or switch to an authorized account.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await handleSignOut();
                  await loadArtifactDetail(route.slug, null);
                }}
                data-testid="switch-account-button"
                className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Switch account / Sign out
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
              >
                Open Hub
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (detailStatus === 'not_found') {
      return (
        <div className="min-h-screen bg-[#faf9f7] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-xs space-y-4">
            <h1 className="text-lg font-semibold text-stone-950">Artifact not found</h1>
            <p className="text-sm text-stone-500">
              No artifact exists at <code className="font-mono text-xs">/a/{route.slug}</code>.
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 cursor-pointer"
            >
              Go to SPAPS Artifacts
            </button>
          </div>
        </div>
      );
    }

    if (detailStatus === 'error') {
      return (
        <div className="min-h-screen bg-[#faf9f7] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-xs space-y-4">
            <h1 className="text-lg font-semibold text-stone-950">Service temporarily unavailable</h1>
            <p className="text-sm text-stone-500">
              {detailErrorMessage || 'Could not verify access with SPAPS right now.'}
            </p>
            <button
              type="button"
              onClick={() => void loadArtifactDetail(route.slug, accessToken)}
              className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }

    if (activeDetail) {
      return (
        <div className="h-screen w-screen flex flex-col overflow-hidden">
          <ArtifactPane
            detail={activeDetail}
            token={accessToken}
            isShareView
            onSaveArtifact={handleSaveArtifact}
            onDeleteArtifact={async (id) => {
              await handleDeleteArtifact(id);
              navigate('/');
            }}
            onGrantEmail={handleGrantEmail}
            onRevokeGrant={handleRevokeGrant}
            onSignOut={async () => {
              await handleSignOut();
              await loadArtifactDetail(route.slug, null);
            }}
            onOpenHub={() => navigate('/')}
          />
        </div>
      );
    }
  }

  // Hub Route (/) — requires SPAPS sign-in
  if (!me || !accessToken) {
    return (
      <SpapsGate
        client={spapsClient}
        apiUrl={spapsApiUrl}
        headline="Sign in to SPAPS Artifacts"
        subtitle={
          bootError ||
          'Create, share, and gate interactive TypeScript apps with Sweet Potato (SPAPS).'
        }
        redirectPath="/"
        onAuthenticated={async (token, refresh) => {
          await establishVerifiedSession(token, refresh);
        }}
        footerSlot={
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>Want to try a live public artifact first?</span>
            <button
              type="button"
              onClick={() => navigate('/a/saas-roi-payback-modeler')}
              className="inline-flex items-center gap-1 font-medium text-stone-900 hover:underline underline-offset-2 cursor-pointer"
            >
              Open public demo
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        }
      />
    );
  }

  // Signed-in Hub (3 surfaces: Left Rail + Main Pane + Access Popover)
  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[#faf9f7]" data-testid="hub-layout">
      <LeftRail
        me={me}
        list={artifactList}
        selectedSlug={selectedSlug}
        creating={creating}
        onSelectSlug={(slug) => {
          setOpenInEditMode(false);
          setSelectedSlug(slug);
        }}
        onCreateFromTemplate={handleCreateFromTemplate}
        onSignOut={handleSignOut}
      />

      {activeDetail ? (
        <ArtifactPane
          detail={activeDetail}
          token={accessToken}
          initialEditMode={openInEditMode}
          onSaveArtifact={handleSaveArtifact}
          onDeleteArtifact={handleDeleteArtifact}
          onGrantEmail={handleGrantEmail}
          onRevokeGrant={handleRevokeGrant}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-sm text-center space-y-3">
            <div className="mx-auto w-10 h-10 rounded-xl border border-stone-200 bg-white flex items-center justify-center text-stone-600">
              {detailLoading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <FileCode2 className="w-5 h-5" />
              )}
            </div>
            <h2 className="text-sm font-semibold text-stone-900">
              {detailLoading ? 'Loading artifact...' : 'Select or create a TypeScript artifact'}
            </h2>
            <p className="text-xs text-stone-500 leading-relaxed">
              {me.isTeamMember
                ? 'Choose an artifact from the rail on the left, or click + New Artifact to start from a live interactive template.'
                : 'Artifacts explicitly shared with your email appear under Shared With Me. You can also create your own TypeScript artifacts.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
