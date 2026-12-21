import React from 'react';
import { Code2, ExternalLink, Sparkles, Loader2 } from 'lucide-react';
import type { MeResponse, PublicClientConfig } from '../../shared/types.js';

interface HostedBannerProps {
  config: PublicClientConfig;
  me: MeResponse | null;
  upgrading: boolean;
  onUpgrade?: () => Promise<void>;
  onSignInPrompt?: () => void;
}

export const HostedBanner: React.FC<HostedBannerProps> = ({
  config,
  me,
  upgrading,
  onUpgrade,
  onSignInPrompt,
}) => {
  if (!config.hostedBannerEnabled) return null;

  const canUpgrade =
    config.creatorBillingEnabled &&
    (!me || (me.quota.billingEnabled && !me.quota.hasCreatorPass));

  return (
    <div
      data-testid="hosted-oss-banner"
      className="h-8 shrink-0 bg-stone-950 text-stone-200 px-3 sm:px-4 flex items-center justify-between gap-3 text-[11px] border-b border-stone-800"
    >
      <div className="flex items-center gap-2 min-w-0 truncate">
        <Code2 className="w-3.5 h-3.5 text-stone-400 shrink-0" />
        <span className="truncate">
          Open-source demo powered by{' '}
          <a
            href="https://sweetpotato.dev"
            target="_blank"
            rel="noreferrer"
            className="text-white font-medium hover:underline underline-offset-2"
          >
            Sweet Potato (SPAPS)
          </a>
        </span>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <a
          href={config.githubRepoUrl}
          target="_blank"
          rel="noreferrer"
          data-testid="banner-github-link"
          className="inline-flex items-center gap-1 text-stone-300 hover:text-white transition-colors"
        >
          <span>Self-host (MIT)</span>
          <ExternalLink className="w-3 h-3" />
        </a>

        {canUpgrade && (
          me && onUpgrade ? (
            <button
              type="button"
              disabled={upgrading}
              onClick={() => void onUpgrade()}
              data-testid="banner-upgrade-button"
              className="inline-flex items-center gap-1 rounded bg-white text-stone-950 px-2 py-0.5 font-medium hover:bg-stone-200 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {upgrading ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              <span>Creator Pass · {config.creatorPriceDisplay}</span>
            </button>
          ) : onSignInPrompt ? (
            <button
              type="button"
              onClick={onSignInPrompt}
              data-testid="banner-host-cta"
              className="inline-flex items-center gap-1 rounded bg-white text-stone-950 px-2 py-0.5 font-medium hover:bg-stone-200 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>Try Free Demo · {config.creatorPriceDisplay}</span>
            </button>
          ) : null
        )}
      </div>
    </div>
  );
};
