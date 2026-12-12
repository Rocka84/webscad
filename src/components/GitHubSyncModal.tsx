import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  GitBranch,
  GitCommitHorizontal,
  GitCompare,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  Settings,
  Unlink,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Loader2,
  ChevronDown,
  ChevronRight,
  Undo2,
  GitFork,
  HardDrive,
  Cloud,
  Key
} from 'lucide-react';
import { GitHubIcon } from './GitHubIcon';
import {
  GitHubProjectStateRecord,
  ProjectMeta
} from '../services/libraryStorage';
import { GitHubAuthError, GitHubAuthState } from '../services/githubClient';
import {
  WorkingTreeDiff,
  computeUnifiedTextDiff
} from '../services/gitUtils';
import {
  ProjectFileContent,
  fileContentToString,
  getFileByteLength,
  isBinaryProjectFile
} from '../services/projectUtils';
import { GitHubDivergedError } from '../services/githubSync';
import { formatDateShort } from '../i18n';
import { useI18n } from '../i18n/useI18n';

interface GitHubSyncModalProps {
  isOpen: boolean;
  projectMeta: ProjectMeta | null;
  projectFiles: Record<string, ProjectFileContent>;
  gitState: GitHubProjectStateRecord | null;
  workingDiff: WorkingTreeDiff | null;
  githubAuth: GitHubAuthState;
  isBusy: boolean;
  onClose: () => void;
  onOpenGitHubSettings: () => void;
  onCheckStatus: () => Promise<void>;
  onCommitLocal: (message: string, paths: string[]) => Promise<void>;
  onCommitAndPush: (
    message: string,
    paths: string[],
    onProgress?: (done: number, total: number, cur?: string) => void
  ) => Promise<void>;
  onPushOnly: (
    onProgress?: (done: number, total: number, cur?: string) => void
  ) => Promise<void>;
  onUndoLastCommit: () => Promise<void>;
  onDiscardPaths: (paths: string[]) => Promise<void>;
  onPull: (
    onProgress?: (done: number, total: number, cur?: string) => void
  ) => Promise<void>;
  onUnlink: () => Promise<void>;
  onMoveToBrowser: () => void;
  onMoveToDrive: () => void;
  onForkRepo: (onProgress?: (stageText: string) => void) => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const GitHubSyncModal: React.FC<GitHubSyncModalProps> = ({
  isOpen,
  projectMeta,
  projectFiles,
  gitState,
  workingDiff,
  githubAuth,
  isBusy,
  onClose,
  onOpenGitHubSettings,
  onCheckStatus,
  onCommitLocal,
  onCommitAndPush,
  onPushOnly,
  onUndoLastCommit,
  onDiscardPaths,
  onPull,
  onUnlink,
  onMoveToBrowser,
  onMoveToDrive,
  onForkRepo
}) => {
  const { t, tPlural, locale } = useI18n();
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [expandedDiffPath, setExpandedDiffPath] = useState<string | null>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [localAction, setLocalAction] = useState<
    null | 'status' | 'commit' | 'commit-push' | 'push' | 'pull' | 'undo' | 'discard' | 'unlink' | 'fork'
  >(null);
  const [progressInfo, setProgressInfo] = useState<{
    done: number;
    total: number;
    currentFile?: string;
  } | null>(null);
  const [forkStageText, setForkStageText] = useState<string | null>(null);
  const [pushForbidden, setPushForbidden] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsPullHint, setNeedsPullHint] = useState(false);

  const changes = useMemo(() => workingDiff?.changes || [], [workingDiff]);
  const changePathKey = useMemo(() => changes.map((c) => `${c.path}:${c.status}`).join('|'), [changes]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedPaths(new Set(changes.map((c) => c.path)));
  }, [isOpen, changePathKey, changes]);

  const ghOwner = projectMeta?.github?.owner || '';
  const ghRepoName = projectMeta?.github?.repo || '';

  useEffect(() => {
    if (!isOpen) {
      setExpandedDiffPath(null);
      setErrorMsg(null);
      setNeedsPullHint(false);
      setProgressInfo(null);
      setForkStageText(null);
      setPushForbidden(false);
      setLocalAction(null);
      return;
    }
    setErrorMsg(null);
    setNeedsPullHint(false);
    setPushForbidden(false);
    setForkStageText(null);
  }, [isOpen, ghOwner, ghRepoName, githubAuth.isSignedIn]);

  const diffPreview = useMemo(() => {
    if (!expandedDiffPath || !gitState) return null;
    const change = changes.find((c) => c.path === expandedDiffPath);
    if (!change) return null;

    const headContent = gitState.headFiles[expandedDiffPath];
    const workingContent = projectFiles[expandedDiffPath];
    const isBinary =
      isBinaryProjectFile(expandedDiffPath) ||
      headContent instanceof Uint8Array ||
      workingContent instanceof Uint8Array;

    if (isBinary) {
      return {
        isBinary: true as const,
        oldBytes: headContent !== undefined ? getFileByteLength(headContent) : 0,
        newBytes: workingContent !== undefined ? getFileByteLength(workingContent) : 0,
        status: change.status
      };
    }

    const oldText = headContent !== undefined ? fileContentToString(headContent) : '';
    const newText = workingContent !== undefined ? fileContentToString(workingContent) : '';
    const unified = computeUnifiedTextDiff(oldText, newText, 3, {
      moreAddedHidden: (count) => t('diff.moreAddedHidden', { count }),
      moreRemovedHidden: (count) => t('diff.moreRemovedHidden', { count }),
      unchangedBefore: (count) => t('diff.unchangedBefore', { count }),
      moreRemoved: (count) => t('diff.moreRemoved', { count }),
      moreAdded: (count) => t('diff.moreAdded', { count }),
      moreDiffHidden: (count) => t('diff.moreDiffHidden', { count })
    });
    return {
      isBinary: false as const,
      hasRawDifference: oldText !== newText,
      ...unified
    };
  }, [expandedDiffPath, gitState, changes, projectFiles, t]);

  if (!isOpen || !projectMeta || projectMeta.storageType !== 'github' || !projectMeta.github) {
    return null;
  }

  const gh = projectMeta.github;
  const unpushedCommits = gitState?.unpushedCommits || [];
  const uncommittedCount = workingDiff ? changes.length : gh.uncommittedCount || 0;
  const unpushedCount = gitState ? unpushedCommits.length : gh.unpushedCount || 0;
  const remoteBehindBy = gh.remoteBehindBy || 0;
  const isRemoteBehind = gh.remoteState === 'behind';
  const isDiverged = gh.remoteState === 'diverged';
  const isWorkingClean = uncommittedCount === 0 && unpushedCount === 0;
  const isFullyClean = isWorkingClean && !isRemoteBehind && !isDiverged;
  const isOwnRepo = Boolean(
    githubAuth.user && gh.owner.toLowerCase() === githubAuth.user.login.toLowerCase()
  );
  const hasWriteAccess = githubAuth.isSignedIn && gh.canPush !== false && !pushForbidden;
  const hasLocalChanges = uncommittedCount > 0 || unpushedCount > 0;
  const showReadOnlyOptions = hasLocalChanges && !hasWriteAccess;
  const selectedList = changes.map((c) => c.path).filter((p) => selectedPaths.has(p));
  const busyNow = isBusy || localAction !== null;

  const repoWebUrl =
    gh.htmlUrl ||
    `https://github.com/${gh.owner}/${gh.repo}/tree/${encodeURIComponent(gh.branch)}${
      gh.subPath ? `/${gh.subPath}` : ''
    }`;

  const runAction = async (
    kind: NonNullable<typeof localAction>,
    fn: () => Promise<void>
  ) => {
    setLocalAction(kind);
    setErrorMsg(null);
    setNeedsPullHint(false);
    setProgressInfo(null);
    if (kind !== 'fork') setForkStageText(null);
    try {
      await fn();
    } catch (err: unknown) {
      if (err instanceof GitHubDivergedError) {
        setNeedsPullHint(true);
      }
      if (
        err instanceof GitHubAuthError &&
        err.status === 403 &&
        (kind === 'push' || kind === 'commit-push')
      ) {
        setPushForbidden(true);
      }
      setErrorMsg(err instanceof Error ? err.message : t('ghSync.actionFailed'));
    } finally {
      setLocalAction(null);
      setProgressInfo(null);
      setForkStageText(null);
    }
  };

  const handleTogglePath = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleToggleAll = () => {
    if (selectedList.length === changes.length) {
      setSelectedPaths(new Set());
    } else {
      setSelectedPaths(new Set(changes.map((c) => c.path)));
    }
  };

  const defaultCommitMsg =
    selectedList.length === 1
      ? t('ghSync.defaultCommitSingle', { file: selectedList[0].split('/').pop() || '' })
      : t('ghSync.defaultCommitMultiple', { count: selectedList.length || changes.length });

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <GitHubIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-bold text-slate-100 truncate">
                  {gh.owner}/{gh.repo}
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-800 text-cyan-300 font-mono text-[10px] border border-slate-700">
                  <GitBranch className="w-2.5 h-2.5" />
                  <span>{gh.branch}</span>
                </span>
                {gh.subPath && (
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-800/80 text-slate-300 font-mono text-[10px]">
                    /{gh.subPath}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {t('ghSync.projectLabel', { name: projectMeta.name })}
                {gh.upstreamOwner && gh.upstreamRepo
                  ? t('ghSync.forkOf', { owner: gh.upstreamOwner, repo: gh.upstreamRepo })
                  : ''}
                {gh.lastPushedAt
                  ? t('ghSync.lastPushed', { time: formatDateShort(gh.lastPushedAt, locale) })
                  : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <a
              href={repoWebUrl}
              target="_blank"
              rel="noreferrer"
              title={t('ghSync.openOnGitHubTitle')}
              className="w-8 h-8 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg flex items-center justify-center"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={onClose}
              disabled={busyNow}
              className="w-8 h-8 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg flex items-center justify-center disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Status Card + Quick Actions */}
          <div
            className={`p-3 rounded-xl border space-y-2.5 ${
              isDiverged
                ? 'bg-red-500/10 border-red-500/40'
                : !isWorkingClean
                ? 'bg-amber-500/10 border-amber-500/40'
                : isRemoteBehind
                ? 'bg-cyan-500/10 border-cyan-500/40'
                : 'bg-emerald-500/10 border-emerald-500/35'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {isDiverged ? (
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                ) : !isWorkingClean ? (
                  <GitCommitHorizontal className="w-4 h-4 text-amber-400 shrink-0" />
                ) : isRemoteBehind ? (
                  <ArrowDown className="w-4 h-4 text-cyan-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}

                <div className="font-semibold text-slate-100">
                  {isFullyClean
                    ? t('ghSync.statusClean')
                    : isDiverged
                    ? t('ghSync.statusDiverged')
                    : isWorkingClean && isRemoteBehind
                    ? t('ghSync.statusBehind', { count: remoteBehindBy })
                    : t('ghSync.statusDirty')}
                </div>
              </div>

              {gh.lastCheckedAt && (
                <span className="text-[10px] font-mono text-slate-400">
                  {t('ghSync.checkedAt', { time: formatDateShort(gh.lastCheckedAt, locale) })}
                </span>
              )}
            </div>

            {/* Clear Status Pills */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {uncommittedCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/40 font-medium">
                  {tPlural(uncommittedCount, 'ghSync.pillUncommittedOne', 'ghSync.pillUncommittedOther', {
                    count: uncommittedCount
                  })}
                </span>
              )}
              {unpushedCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-200 border border-orange-500/40 font-medium">
                  {tPlural(unpushedCount, 'ghSync.pillUnpushedOne', 'ghSync.pillUnpushedOther', {
                    count: unpushedCount
                  })}
                </span>
              )}
              {(isRemoteBehind || isDiverged) && (
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-medium">
                  {t('ghSync.pillBehind', { count: Math.max(1, remoteBehindBy) })}
                </span>
              )}
              {gh.remoteState === 'empty' && isWorkingClean && (
                <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-medium">
                  {t('ghSync.pillEmptyRepo')}
                </span>
              )}
              {isFullyClean && gh.remoteState !== 'empty' && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 font-medium">
                  {t('ghSync.pillAllSynced')}
                </span>
              )}
              {!hasWriteAccess && (
                <span className="px-2 py-0.5 rounded-full bg-slate-800 text-amber-200 border border-amber-500/35 font-medium">
                  {t('ghSync.pillReadOnly')}
                </span>
              )}
            </div>

            {/* Toolbar Actions */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <button
                type="button"
                disabled={busyNow}
                onClick={() => void runAction('status', onCheckStatus)}
                className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${localAction === 'status' ? 'animate-spin' : ''}`}
                />
                <span>{t('ghSync.checkStatus')}</span>
              </button>

              <button
                type="button"
                disabled={busyNow || gh.remoteState === 'empty'}
                onClick={() =>
                  void runAction('pull', () =>
                    onPull((done, total, cur) => setProgressInfo({ done, total, currentFile: cur }))
                  )
                }
                className={`h-8 px-2.5 rounded-lg font-medium flex items-center gap-1.5 disabled:opacity-40 ${
                  isRemoteBehind || isDiverged
                    ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold'
                    : 'bg-slate-800 hover:bg-slate-700 text-cyan-300'
                }`}
              >
                <ArrowDown className="w-3.5 h-3.5" />
                <span>
                  {t('ghSync.pull')}
                  {isRemoteBehind ? ` (${remoteBehindBy})` : ''}
                </span>
              </button>

              <button
                type="button"
                disabled={busyNow}
                onClick={() => {
                  onClose();
                  onOpenGitHubSettings();
                }}
                className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center gap-1.5 disabled:opacity-50"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{t('hub.tokenButton')}</span>
              </button>

              <button
                type="button"
                disabled={busyNow}
                onClick={() => {
                  const warnSuffix = !isWorkingClean
                    ? t('ghSync.unlinkWarnDirty', {
                        uncommitted: uncommittedCount,
                        unpushed: unpushedCount
                      })
                    : t('ghSync.unlinkWarnClean');
                  if (
                    confirm(
                      t('ghSync.unlinkConfirm', {
                        owner: gh.owner,
                        repo: gh.repo,
                        suffix: warnSuffix
                      })
                    )
                  ) {
                    void runAction('unlink', async () => {
                      await onUnlink();
                      onClose();
                    });
                  }
                }}
                className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-300 hover:text-red-300 font-medium flex items-center gap-1.5 ml-auto disabled:opacity-50"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>{t('ghSync.unlink')}</span>
              </button>
            </div>
          </div>

          {/* Read-only Recovery Options Card */}
          {showReadOnlyOptions ? (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-2.5 text-xs">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-amber-200">
                    {t('ghSync.noWriteAccessTitle', { owner: gh.owner, repo: gh.repo })}
                  </div>
                  <p className="text-[11px] text-amber-100/85 leading-relaxed">
                    {!githubAuth.isSignedIn
                      ? t('ghSync.noWriteNoAuth')
                      : isOwnRepo
                      ? t('ghSync.noWriteOwnToken')
                      : t('ghSync.noWriteOtherRepo')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyNow}
                  onClick={() => {
                    onClose();
                    onMoveToBrowser();
                  }}
                  className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-500/35 font-semibold flex items-center gap-1.5 disabled:opacity-40"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>{t('ghSync.moveToBrowser')}</span>
                </button>

                <button
                  type="button"
                  disabled={busyNow}
                  onClick={() => {
                    onClose();
                    onMoveToDrive();
                  }}
                  className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-cyan-500/35 font-semibold flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>{t('ghSync.moveToDrive')}</span>
                </button>

                {!isOwnRepo ? (
                  githubAuth.isSignedIn ? (
                    <button
                      type="button"
                      disabled={busyNow}
                      onClick={() =>
                        void runAction('fork', () =>
                          onForkRepo((stageText) => setForkStageText(stageText))
                        )
                      }
                      className="h-9 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-40"
                    >
                      {localAction === 'fork' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <GitFork className="w-3.5 h-3.5" />
                      )}
                      <span>{t('ghSync.forkInOwnAccount')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyNow}
                      onClick={() => {
                        onClose();
                        onOpenGitHubSettings();
                      }}
                      className="h-9 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <GitFork className="w-3.5 h-3.5" />
                      <span>{t('ghSync.setupTokenForFork')}</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    disabled={busyNow}
                    onClick={() => {
                      onClose();
                      onOpenGitHubSettings();
                    }}
                    className="h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Key className="w-3.5 h-3.5" />
                    <span>{t('ghSync.checkTokenPermissions')}</span>
                  </button>
                )}
              </div>

              {localAction === 'fork' && forkStageText && (
                <div className="flex items-center gap-2 text-[11px] text-emerald-200 pt-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400 shrink-0" />
                  <span>{forkStageText}</span>
                </div>
              )}
            </div>
          ) : (
            !hasWriteAccess && (
              <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] text-slate-300 flex items-center justify-between gap-2">
                <span>
                  {t('ghSync.readOnlyNotice')}
                </span>
                {!githubAuth.isSignedIn && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenGitHubSettings();
                    }}
                    className="h-7 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 font-semibold shrink-0"
                  >
                    {t('ghRepo.setupToken')}
                  </button>
                )}
              </div>
            )
          )}

          {/* Uncommitted Working Tree Changes */}
          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-200">
                  {t('ghSync.localChangesTitle', { count: uncommittedCount })}
                </span>
                {changes.length > 0 && (
                  <button
                    type="button"
                    onClick={handleToggleAll}
                    className="text-[11px] text-cyan-300 hover:text-cyan-200"
                  >
                    {selectedList.length === changes.length ? t('ghSync.selectNone') : t('ghSync.selectAll')}
                  </button>
                )}
              </div>

              {selectedList.length > 0 && (
                <button
                  type="button"
                  disabled={busyNow}
                  onClick={() => {
                    if (
                      confirm(
                        t('ghSync.discardSelectedConfirm', { count: selectedList.length })
                      )
                    ) {
                      void runAction('discard', () => onDiscardPaths(selectedList));
                    }
                  }}
                  className="text-[11px] text-red-300 hover:text-red-200 flex items-center gap-1 disabled:opacity-40"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t('ghSync.discardSelected')}</span>
                </button>
              )}
            </div>

            {changes.length === 0 ? (
              <div className="py-3 text-center text-slate-500 text-[11px]">
                {t('ghSync.cleanWorkingTree')}
              </div>
            ) : (
              <>
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                  {changes.map((c) => {
                    const isChecked = selectedPaths.has(c.path);
                    const isDiffOpen = expandedDiffPath === c.path;
                    const badgeColor =
                      c.status === 'added'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : c.status === 'deleted'
                        ? 'bg-red-500/20 text-red-300 border-red-500/40'
                        : 'bg-amber-500/20 text-amber-300 border-amber-500/40';
                    const badgeLetter =
                      c.status === 'added' ? 'A' : c.status === 'deleted' ? 'D' : 'M';

                    return (
                      <div
                        key={c.path}
                        className="rounded-xl bg-slate-900/90 border border-slate-800 overflow-hidden"
                      >
                        <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                          <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleTogglePath(c.path)}
                              className="rounded border-slate-600 bg-slate-950 text-amber-500 focus:ring-0 shrink-0"
                            />
                            <span
                              className={`w-5 h-5 rounded text-[10px] font-mono font-bold border flex items-center justify-center shrink-0 ${badgeColor}`}
                            >
                              {badgeLetter}
                            </span>
                            <span className="font-mono text-[11px] text-slate-200 truncate">
                              {c.path}
                            </span>
                          </label>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setExpandedDiffPath(isDiffOpen ? null : c.path)}
                              title={t('ghSync.showDiffTitle')}
                              className={`h-7 px-2 rounded-lg text-[10px] font-medium flex items-center gap-1 ${
                                isDiffOpen
                                  ? 'bg-cyan-500/20 text-cyan-300'
                                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                              }`}
                            >
                              <GitCompare className="w-3 h-3" />
                              <span>{t('ghSync.diff')}</span>
                              {isDiffOpen ? (
                                <ChevronDown className="w-3 h-3" />
                              ) : (
                                <ChevronRight className="w-3 h-3" />
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={busyNow}
                              onClick={() => {
                                if (confirm(t('ghSync.discardFileConfirm', { path: c.path }))) {
                                  void runAction('discard', () => onDiscardPaths([c.path]));
                                }
                              }}
                              title={t('ghSync.discardFileTitle')}
                              className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-400 hover:text-red-300 flex items-center justify-center disabled:opacity-40"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {isDiffOpen && diffPreview && (
                          <div className="border-t border-slate-800 bg-slate-950 p-2 font-mono text-[10.5px] max-h-48 overflow-auto">
                            {diffPreview.isBinary ? (
                              <div className="text-slate-400 px-1 py-1">
                                {t('ghSync.binaryFileStatus', {
                                  status:
                                    diffPreview.status === 'added'
                                      ? t('ghSync.statusAdded')
                                      : diffPreview.status === 'deleted'
                                      ? t('ghSync.statusDeleted')
                                      : t('ghSync.statusModified')
                                })}{' '}
                                {formatBytes(diffPreview.oldBytes)} →{' '}
                                {formatBytes(diffPreview.newBytes)}
                              </div>
                            ) : diffPreview.lines.length === 0 ? (
                              <div className="text-slate-500 px-1 py-1">
                                {diffPreview.hasRawDifference
                                  ? t('ghSync.whitespaceOnlyDiff')
                                  : t('ghSync.noTextDiff')}
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                {diffPreview.lines.map((line, idx) => (
                                  <div
                                    key={idx}
                                    className={`px-1.5 py-0.5 rounded whitespace-pre-wrap break-all ${
                                      line.type === 'add'
                                        ? 'bg-emerald-500/15 text-emerald-300'
                                        : line.type === 'remove'
                                        ? 'bg-red-500/15 text-red-300'
                                        : line.type === 'info'
                                        ? 'text-cyan-400/80 italic'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    <span className="inline-block w-4 select-none opacity-70">
                                      {line.type === 'add'
                                        ? '+'
                                        : line.type === 'remove'
                                        ? '-'
                                        : line.type === 'info'
                                        ? '·'
                                        : ' '}
                                    </span>
                                    {line.text}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Commit Message + Actions */}
                <div className="space-y-2 pt-2 border-t border-slate-800/80">
                  <input
                    type="text"
                    value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)}
                    placeholder={t('ghSync.commitMessagePlaceholder', { example: defaultCommitMsg })}
                    className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl px-3 text-xs text-slate-100 focus:outline-none"
                  />

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={busyNow || selectedList.length === 0}
                      onClick={() => {
                        const msg = commitMessage.trim() || defaultCommitMsg;
                        void runAction('commit', async () => {
                          await onCommitLocal(msg, selectedList);
                          setCommitMessage('');
                        });
                      }}
                      className="h-9 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 font-semibold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {localAction === 'commit' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <GitCommitHorizontal className="w-3.5 h-3.5" />
                      )}
                      <span>{t('ghSync.commitLocal', { count: selectedList.length })}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyNow || selectedList.length === 0 || !hasWriteAccess}
                      title={
                        !hasWriteAccess
                          ? t('ghSync.noWriteAccessTitleHint')
                          : undefined
                      }
                      onClick={() => {
                        const msg = commitMessage.trim() || defaultCommitMsg;
                        void runAction('commit-push', async () => {
                          await onCommitAndPush(msg, selectedList, (done, total, cur) =>
                            setProgressInfo({ done, total, currentFile: cur })
                          );
                          setCommitMessage('');
                        });
                      }}
                      className="h-9 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {localAction === 'commit-push' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ArrowUp className="w-3.5 h-3.5" />
                      )}
                      <span>{t('ghSync.commitAndPush')}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Unpushed Local Commits Queue */}
          {unpushedCommits.length > 0 && (
            <div className="p-3 rounded-xl bg-slate-950/70 border border-orange-500/35 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-orange-200 flex items-center gap-1.5">
                  <ArrowUp className="w-3.5 h-3.5 text-orange-400" />
                  <span>{t('ghSync.unpushedCommitsTitle', { count: unpushedCommits.length })}</span>
                </span>
                <button
                  type="button"
                  disabled={busyNow}
                  onClick={() => {
                    if (confirm(t('ghSync.undoLastCommitConfirm'))) {
                      void runAction('undo', onUndoLastCommit);
                    }
                  }}
                  className="text-[11px] text-slate-300 hover:text-amber-300 flex items-center gap-1 disabled:opacity-40"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>{t('ghSync.undoLastCommit')}</span>
                </button>
              </div>

              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                {unpushedCommits.map((c, idx) => (
                  <div
                    key={c.id}
                    className="px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-100 truncate">
                        {idx + 1}. {c.message}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {c.changes.length}{' '}
                        {tPlural(c.changes.length, 'common.fileOne', 'common.fileOther')} •{' '}
                        {formatDateShort(c.createdAt, locale)}
                      </div>
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-300 font-mono text-[10px] shrink-0">
                      {t('ghSync.localBadge')}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busyNow || !hasWriteAccess}
                  title={
                    !hasWriteAccess
                      ? t('ghSync.noWriteAccessTitleHint')
                      : undefined
                  }
                  onClick={() =>
                    void runAction('push', () =>
                      onPushOnly((done, total, cur) =>
                        setProgressInfo({ done, total, currentFile: cur })
                      )
                    )
                  }
                  className="h-9 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {localAction === 'push' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ArrowUp className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {tPlural(
                      unpushedCommits.length,
                      'ghSync.pushCommitsOne',
                      'ghSync.pushCommitsOther',
                      { count: unpushedCommits.length }
                    )}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Transfer Progress */}
          {busyNow && progressInfo && (
            <div className="p-3 rounded-xl bg-slate-950 border border-cyan-500/30 space-y-1.5">
              <div className="flex items-center justify-between text-cyan-200">
                <span className="truncate">
                  {progressInfo.currentFile
                    ? t('ghSync.progressTransferring', { file: progressInfo.currentFile })
                    : t('ghSync.progressSyncing')}
                </span>
                {progressInfo.total > 0 && (
                  <span className="font-mono shrink-0">
                    {progressInfo.done}/{progressInfo.total}
                  </span>
                )}
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all duration-200"
                  style={{
                    width:
                      progressInfo.total > 0
                        ? `${Math.min(100, Math.round((progressInfo.done / progressInfo.total) * 100))}%`
                        : '25%'
                  }}
                />
              </div>
            </div>
          )}

          {/* Error Box */}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-200 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              {needsPullHint && (
                <button
                  type="button"
                  disabled={busyNow}
                  onClick={() =>
                    void runAction('pull', () =>
                      onPull((done, total, cur) =>
                        setProgressInfo({ done, total, currentFile: cur })
                      )
                    )
                  }
                  className="h-8 px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold inline-flex items-center gap-1.5"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span>{t('ghSync.pullAndMergeNow')}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={busyNow}
            className="h-9 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium disabled:opacity-40"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
};
