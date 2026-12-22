import React, { useEffect, useRef, useState } from 'react';
import type {
  ArtifactDetailResponse,
  ArtifactVisibility,
  CompileDiagnostic,
} from '../../shared/types.js';
import {
  Lock,
  Users,
  Globe,
  Code2,
  Eye,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
  Save,
  Loader2,
  AlertTriangle,
  Trash2,
  ChevronDown,
  LogOut,
  ArrowLeft,
} from 'lucide-react';
import { ArtifactSandbox } from './ArtifactSandbox.js';
import { AccessPopover } from './AccessPopover.js';
import { compilePreview, extractDiagnostics } from '../lib/api.js';
import { ARTIFACT_AGENT_SKILL_MD } from '../../shared/agent-skill.js';

interface ArtifactPaneProps {
  detail: ArtifactDetailResponse;
  token: string | null;
  isShareView?: boolean;
  initialEditMode?: boolean;
  onSaveArtifact: (
    id: string,
    updates: { title?: string; sourceTsx?: string; visibility?: ArtifactVisibility },
  ) => Promise<void>;
  onDeleteArtifact?: (id: string) => Promise<void>;
  onGrantEmail: (artifactId: string, email: string) => Promise<void>;
  onRevokeGrant: (artifactId: string, grantId: string) => Promise<void>;
  onSignOut?: () => Promise<void>;
  onOpenHub?: () => void;
}

const VISIBILITY_LABEL: Record<ArtifactVisibility, string> = {
  private: 'Private',
  team: 'Team',
  public: 'Public',
};

const ACCESS_REASON_LABEL: Record<ArtifactDetailResponse['accessReason'], string> = {
  public: 'public',
  owner: 'owner',
  team_entitlement: 'team_entitlement',
  explicit_invite: 'explicit_invite',
};

export const ArtifactPane: React.FC<ArtifactPaneProps> = ({
  detail,
  token,
  isShareView = false,
  initialEditMode = false,
  onSaveArtifact,
  onDeleteArtifact,
  onGrantEmail,
  onRevokeGrant,
  onSignOut,
  onOpenHub,
}) => {
  const { artifact, isOwner, accessReason, verifiedViewer } = detail;
  const grants = detail.grants ?? [];

  const [editMode, setEditMode] = useState<boolean>(isOwner && initialEditMode);
  const [accessOpen, setAccessOpen] = useState<boolean>(false);
  const [spapsPillOpen, setSpapsPillOpen] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [copiedSkill, setCopiedSkill] = useState<boolean>(false);

  // Editor state
  const [draftTitle, setDraftTitle] = useState<string>(artifact.title);
  const [draftSource, setDraftSource] = useState<string>(artifact.sourceTsx);
  const [previewJs, setPreviewJs] = useState<string>(artifact.compiledJs);
  const [previewCss, setPreviewCss] = useState<string>(artifact.compiledCss);
  const [compiling, setCompiling] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [diagnostics, setDiagnostics] = useState<CompileDiagnostic[]>([]);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const compileReqId = useRef<number>(0);

  // Sync local editor buffers when switching artifacts
  useEffect(() => {
    setDraftTitle(artifact.title);
    setDraftSource(artifact.sourceTsx);
    setPreviewJs(artifact.compiledJs);
    setPreviewCss(artifact.compiledCss);
    setDiagnostics([]);
    setSaveMessage(null);
    setConfirmDelete(false);
    setAccessOpen(false);
    setEditMode(isOwner && initialEditMode);
  }, [artifact.id, isOwner, initialEditMode]);

  // Keep saved bundle synced when updated from outside edit mode
  useEffect(() => {
    if (!editMode) {
      setDraftTitle(artifact.title);
      setDraftSource(artifact.sourceTsx);
      setPreviewJs(artifact.compiledJs);
      setPreviewCss(artifact.compiledCss);
    }
  }, [artifact.title, artifact.sourceTsx, artifact.compiledJs, artifact.compiledCss, editMode]);

  // Debounced live server compilation while editing
  useEffect(() => {
    if (!editMode || !token) return;
    if (draftSource === artifact.sourceTsx) {
      setPreviewJs(artifact.compiledJs);
      setPreviewCss(artifact.compiledCss);
      setDiagnostics([]);
      setCompiling(false);
      return;
    }

    const reqId = ++compileReqId.current;
    setCompiling(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await compilePreview(token, draftSource);
        if (reqId !== compileReqId.current) return;
        if (res.ok) {
          setPreviewJs(res.compiledJs);
          setPreviewCss(res.compiledCss);
          setDiagnostics([]);
        } else {
          setDiagnostics(res.diagnostics);
        }
      } catch (err) {
        if (reqId !== compileReqId.current) return;
        setDiagnostics([
          {
            line: 1,
            column: 1,
            message: err instanceof Error ? err.message : 'Preview compilation failed',
            category: 'bundle',
          },
        ]);
      } finally {
        if (reqId === compileReqId.current) {
          setCompiling(false);
        }
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [draftSource, editMode, token, artifact.sourceTsx, artifact.compiledJs, artifact.compiledCss]);

  const isDirty = draftTitle.trim() !== artifact.title || draftSource !== artifact.sourceTsx;

  const handleCopyLink = async (): Promise<void> => {
    const shareUrl = `${window.location.origin}/a/${artifact.slug}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyAgentSkill = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(ARTIFACT_AGENT_SKILL_MD);
      setCopiedSkill(true);
      window.setTimeout(() => setCopiedSkill(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSave = async (): Promise<void> => {
    if (!isOwner || saving) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      await onSaveArtifact(artifact.id, {
        title: draftTitle.trim() || artifact.title,
        sourceTsx: draftSource,
      });
      setDiagnostics([]);
      setSaveMessage('Saved');
      window.setTimeout(() => setSaveMessage(null), 1800);
    } catch (err) {
      const diags = extractDiagnostics(err);
      if (diags.length > 0) {
        setDiagnostics(diags);
      } else {
        setDiagnostics([
          {
            line: 1,
            column: 1,
            message: err instanceof Error ? err.message : 'Failed to save artifact',
            category: 'semantic',
          },
        ]);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (): Promise<void> => {
    if (!onDeleteArtifact || !isOwner || deleting) return;
    setDeleting(true);
    try {
      await onDeleteArtifact(artifact.id);
    } finally {
      setDeleting(false);
    }
  };

  const VisibilityIcon =
    artifact.visibility === 'public'
      ? Globe
      : artifact.visibility === 'team'
        ? Users
        : Lock;

  return (
    <div className="flex-1 min-w-0 h-full flex flex-col bg-[#faf9f7]">
      {/* Slim top bar */}
      <header className="h-12 shrink-0 border-b border-stone-200 bg-white px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {isShareView && onOpenHub && (
            <button
              type="button"
              onClick={onOpenHub}
              className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2 py-1 text-xs font-medium text-stone-600 hover:text-stone-950 hover:bg-stone-50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Hub
            </button>
          )}
          <h1
            className="text-sm font-semibold text-stone-950 truncate"
            data-testid="artifact-title"
          >
            {artifact.title}
          </h1>
          <span className="hidden sm:inline text-xs text-stone-400 truncate">
            by {artifact.ownerName}
          </span>
          <span
            data-testid="visibility-badge"
            className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-700 shrink-0"
          >
            <VisibilityIcon className="w-3 h-3 text-stone-500" />
            {VISIBILITY_LABEL[artifact.visibility]}
            {artifact.grantCount > 0 && (
              <span className="text-stone-500">+{artifact.grantCount} invited</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Collapsible Verified by SPAPS pill */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setSpapsPillOpen((v) => !v)}
              data-testid="verified-by-spaps-pill"
              className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/80 px-2.5 py-1 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100/70 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span className="hidden md:inline">Verified by SPAPS</span>
              <ChevronDown className="w-3 h-3 text-emerald-700" />
            </button>

            {spapsPillOpen && (
              <div
                className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-stone-200 bg-white shadow-lg p-3.5 z-40 text-xs space-y-2"
                data-testid="spaps-verification-details"
              >
                <div className="font-semibold text-stone-950 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  Live SPAPS Access Proof
                </div>
                <dl className="space-y-1.5 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <dt className="text-stone-500">accessReason</dt>
                    <dd className="font-mono font-semibold text-stone-900">
                      {ACCESS_REASON_LABEL[accessReason]}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-stone-500">Verified email</dt>
                    <dd className="font-mono text-stone-900 truncate max-w-[155px]">
                      {verifiedViewer ? verifiedViewer.email : 'Anonymous (public)'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-stone-500">team_member</dt>
                    <dd className="font-mono text-stone-900">
                      {verifiedViewer
                        ? verifiedViewer.isTeamMember
                          ? `true (${verifiedViewer.teamReason})`
                          : 'false'
                        : 'n/a'}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleCopyLink()}
            data-testid="copy-link-button"
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy link'}</span>
          </button>

          {isOwner && (
            <>
              <button
                type="button"
                onClick={() => setEditMode((v) => !v)}
                data-testid="edit-toggle-button"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  editMode
                    ? 'border-stone-900 bg-stone-900 text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                {editMode ? <Eye className="w-3.5 h-3.5" /> : <Code2 className="w-3.5 h-3.5" />}
                {editMode ? 'View' : 'Edit'}
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAccessOpen((v) => !v)}
                  data-testid="access-button"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1 text-xs font-medium text-white hover:bg-stone-800 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Access
                </button>

                {accessOpen && (
                  <AccessPopover
                    artifactId={artifact.id}
                    slug={artifact.slug}
                    visibility={artifact.visibility}
                    grants={grants}
                    onChangeVisibility={async (next) => {
                      await onSaveArtifact(artifact.id, { visibility: next });
                    }}
                    onGrantEmail={(email) => onGrantEmail(artifact.id, email)}
                    onRevokeGrant={(grantId) => onRevokeGrant(artifact.id, grantId)}
                    onClose={() => setAccessOpen(false)}
                  />
                )}
              </div>
            </>
          )}

          {isShareView && verifiedViewer && onSignOut && (
            <button
              type="button"
              onClick={() => void onSignOut()}
              data-testid="share-sign-out-button"
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-600 hover:text-stone-950 hover:bg-stone-50 cursor-pointer"
              title={`Sign out (${verifiedViewer.email})`}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content: ~95% full-bleed Viewer OR Split-Pane Editor */}
      {!editMode ? (
        <main className="flex-1 min-h-0 relative">
          <ArtifactSandbox
            title={artifact.title}
            compiledJs={artifact.compiledJs}
            compiledCss={artifact.compiledCss}
          />
        </main>
      ) : (
        <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-stone-200">
          {/* Left: TypeScript Editor + Diagnostics */}
          <div className="flex flex-col min-h-0 bg-white">
            <div className="px-3.5 py-2 border-b border-stone-200 flex items-center justify-between gap-2 bg-stone-50/70">
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                aria-label="Artifact title"
                placeholder="Artifact title"
                className="flex-1 min-w-0 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-950 focus:outline-none focus:border-stone-900"
              />
              <div className="flex items-center gap-1.5 shrink-0">
                {compiling && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-stone-500">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Compiling
                  </span>
                )}
                {saveMessage && (
                  <span className="text-[11px] font-medium text-emerald-700">{saveMessage}</span>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopyAgentSkill()}
                  data-testid="editor-copy-skill-button"
                  title="Copy SKILL.md for Claude Code, Codex, Cursor, or ChatGPT"
                  className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
                >
                  {copiedSkill ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-stone-500" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedSkill ? 'Copied Skill' : 'Agent Skill'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={saving || !isDirty || diagnostics.length > 0}
                  onClick={() => void handleSave()}
                  data-testid="save-artifact-button"
                  className="inline-flex items-center gap-1.5 rounded-md bg-stone-900 px-3 py-1 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-40 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save
                </button>
                {onDeleteArtifact && (
                  confirmDelete ? (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDelete()}
                      className="rounded-md bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-700 cursor-pointer"
                    >
                      {deleting ? 'Deleting...' : 'Confirm'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      aria-label="Delete artifact"
                      title="Delete artifact"
                      className="p-1.5 rounded-md border border-stone-200 bg-white text-stone-500 hover:text-rose-700 hover:border-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 relative">
              <textarea
                value={draftSource}
                onChange={(e) => setDraftSource(e.target.value)}
                spellCheck={false}
                aria-label="TypeScript TSX source code"
                data-testid="tsx-code-editor"
                className="w-full h-full resize-none p-4 font-mono text-xs leading-relaxed text-stone-900 bg-[#fcfbfa] focus:outline-none"
              />
            </div>

            {diagnostics.length > 0 && (
              <div
                className="border-t border-rose-200 bg-rose-50 px-4 py-2.5 max-h-40 overflow-y-auto space-y-1.5"
                data-testid="compile-diagnostics"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  TypeScript Compile Diagnostics ({diagnostics.length})
                </div>
                <ul className="space-y-1 font-mono text-[11px] text-rose-800">
                  {diagnostics.map((d, idx) => (
                    <li key={`${d.line}-${d.column}-${idx}`}>
                      <span className="font-semibold">
                        Ln {d.line}, Col {d.column}:
                      </span>{' '}
                      {d.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Right: Live Sandboxed Preview */}
          <div className="flex flex-col min-h-0 bg-[#faf9f7]">
            <div className="px-3.5 py-2 border-b border-stone-200 flex items-center justify-between text-[11px] text-stone-500 bg-stone-50/70">
              <span className="font-medium text-stone-700">Live Preview</span>
              <span>Isolated sandbox · Offline TSX + Tailwind</span>
            </div>
            <div className="flex-1 min-h-0">
              <ArtifactSandbox
                title={`${draftTitle} (preview)`}
                compiledJs={previewJs}
                compiledCss={previewCss}
              />
            </div>
          </div>
        </main>
      )}
    </div>
  );
};
