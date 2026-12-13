import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Link2,
  Copy,
  Check,
  ExternalLink,
  Share2,
  Sliders,
  Code2,
  FileCode,
  Eye,
  AlertTriangle,
  Cloud,
  HardDrive,
  Globe,
  Lock,
  Loader2,
  RefreshCw,
  Bookmark,
  Settings,
  GitBranch
} from 'lucide-react';
import { GitHubIcon } from './GitHubIcon';
import { ProjectMeta } from '../services/libraryStorage';
import { ProjectListItem } from '../services/projectRepository';
import {
  DriveAuthState,
  DrivePublicSharingStatus,
  googleDriveClient
} from '../services/googleDrive';
import { ProjectFileContent, findCompanionPresetJson } from '../services/projectUtils';
import {
  ShareTarget,
  ShareViewMode,
  buildShareUrl,
  normalizeShareFilePath,
  parseGitHubShareInput,
  parseGoogleDriveInput
} from '../services/shareLinks';
import { t as translate } from '../i18n';
import { useI18n } from '../i18n/useI18n';

interface ShareLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectListItem | ProjectMeta | null;
  projectFiles?: Record<string, ProjectFileContent>;
  initialFilePath?: string;
  sharedTargetFallback?: ShareTarget | null;
  driveAuth: DriveAuthState;
  hasDriveApiKey: boolean;
  gitUncommittedCount?: number;
  gitUnpushedCount?: number;
  onOpenGitHubSync?: () => void;
  onSyncDriveNow?: () => Promise<void> | void;
  onLinkGitHub?: () => void;
  onMoveToDrive?: () => void;
  onOpenDriveSettings?: () => void;
}

type ModalTab = 'project' | 'manual';

export const ShareLinkModal: React.FC<ShareLinkModalProps> = ({
  isOpen,
  onClose,
  project,
  projectFiles,
  initialFilePath,
  sharedTargetFallback,
  driveAuth,
  hasDriveApiKey,
  gitUncommittedCount = 0,
  gitUnpushedCount = 0,
  onOpenGitHubSync,
  onSyncDriveNow,
  onLinkGitHub,
  onMoveToDrive,
  onOpenDriveSettings
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<ModalTab>('project');
  const [selectedView, setSelectedView] = useState<ShareViewMode>('customizer');
  const [isCustomizerOnlyMode, setIsCustomizerOnlyMode] = useState(false);
  const [selectedFile, setSelectedFile] = useState('');
  const [selectedPreset, setSelectedPreset] = useState('');
  const [refMode, setRefMode] = useState<'branch' | 'commit'>('branch');

  // Drive live sharing state
  const [driveShareStatus, setDriveShareStatus] = useState<DrivePublicSharingStatus | null>(null);
  const [isLoadingDriveShare, setIsLoadingDriveShare] = useState(false);
  const [isTogglingDriveShare, setIsTogglingDriveShare] = useState(false);
  const [driveShareError, setDriveShareError] = useState<string | null>(null);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);

  // Manual URL builder state
  const [manualSource, setManualSource] = useState<'github' | 'gdrive'>('github');
  const [manualInput, setManualInput] = useState('');
  const [manualRef, setManualRef] = useState('');
  const [manualSubPath, setManualSubPath] = useState('');
  const [manualFile, setManualFile] = useState('');

  // Clipboard feedback
  const [copied, setCopied] = useState(false);

  const scadFiles = useMemo(() => {
    if (!projectFiles) return [] as string[];
    return Object.keys(projectFiles)
      .filter((p) => /\.scad$/i.test(p))
      .sort((a, b) => a.localeCompare(b));
  }, [projectFiles]);

  const effectiveFileForPreset = activeTab === 'manual' ? manualFile : selectedFile;
  const companionPreset = useMemo(() => {
    if (!projectFiles || !effectiveFileForPreset) return null;
    return findCompanionPresetJson(effectiveFileForPreset, projectFiles);
  }, [projectFiles, effectiveFileForPreset]);

  const availablePresets = useMemo(
    () => (companionPreset ? Object.keys(companionPreset.parameterSets) : []),
    [companionPreset]
  );

  // Reset form fields whenever modal opens
  useEffect(() => {
    if (!isOpen) return;

    setCopied(false);
    setDriveShareError(null);
    setDriveShareStatus(null);
    setRefMode('branch');

    const hasProjectSource = Boolean(sharedTargetFallback || project);
    setActiveTab(hasProjectSource ? 'project' : 'manual');

    if (sharedTargetFallback) {
      const fallbackCustomizerOnly = sharedTargetFallback.mode === 'customizer';
      setIsCustomizerOnlyMode(fallbackCustomizerOnly);
      setSelectedView(fallbackCustomizerOnly ? 'customizer' : sharedTargetFallback.view);
      setSelectedFile(
        initialFilePath ||
          sharedTargetFallback.file ||
          project?.activeFilePath ||
          scadFiles[0] ||
          ''
      );
      setSelectedPreset(sharedTargetFallback.preset || '');
    } else {
      setIsCustomizerOnlyMode(false);
      setSelectedView('customizer');
      setSelectedFile(initialFilePath || project?.activeFilePath || scadFiles[0] || '');
      setSelectedPreset('');
    }
  }, [isOpen, project?.id, initialFilePath, sharedTargetFallback]);

  // Clear stale preset when switching to a .scad file without that preset in project mode
  useEffect(() => {
    if (
      activeTab === 'project' &&
      projectFiles &&
      selectedPreset &&
      !availablePresets.includes(selectedPreset)
    ) {
      setSelectedPreset('');
    }
  }, [activeTab, projectFiles, selectedPreset, availablePresets]);

  const driveFolderId =
    sharedTargetFallback?.source === 'gdrive'
      ? sharedTargetFallback.driveId
      : project?.storageType === 'gdrive'
      ? project.driveFolderId
      : undefined;

  // Fetch live Google Drive public permission status when sharing a Drive project
  useEffect(() => {
    if (!isOpen || activeTab !== 'project' || !driveFolderId || !driveAuth.isSignedIn) {
      return;
    }
    let cancelled = false;
    setIsLoadingDriveShare(true);
    setDriveShareError(null);

    googleDriveClient
      .getPublicSharingStatus(driveFolderId)
      .then((status) => {
        if (!cancelled) setDriveShareStatus(status);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setDriveShareError(
            err instanceof Error ? err.message : translate('share.statusErrorFallback')
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDriveShare(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, driveFolderId, driveAuth.isSignedIn]);

  const parsedManualGitHub = useMemo(
    () => (manualSource === 'github' ? parseGitHubShareInput(manualInput) : null),
    [manualSource, manualInput]
  );
  const parsedManualDrive = useMemo(
    () => (manualSource === 'gdrive' ? parseGoogleDriveInput(manualInput) : null),
    [manualSource, manualInput]
  );

  // Build ShareTarget for current configuration
  const shareTarget: ShareTarget | null = useMemo(() => {
    const effectiveView: ShareViewMode = isCustomizerOnlyMode ? 'customizer' : selectedView;
    const modePatch = isCustomizerOnlyMode ? { mode: 'customizer' as const } : {};

    if (activeTab === 'manual') {
      if (manualSource === 'github') {
        if (!parsedManualGitHub) return null;
        const resolvedRef = manualRef.trim() || undefined;
        const resolvedSub = normalizeShareFilePath(manualSubPath.trim());
        const resolvedFile = normalizeShareFilePath(manualFile.trim());
        return {
          source: 'github',
          owner: parsedManualGitHub.owner,
          repo: parsedManualGitHub.repo,
          ...(resolvedRef ? { ref: resolvedRef } : {}),
          ...(resolvedSub ? { subPath: resolvedSub } : {}),
          ...(resolvedFile ? { file: resolvedFile } : {}),
          view: effectiveView,
          ...modePatch
        };
      }

      if (!parsedManualDrive) return null;
      const resolvedFile = normalizeShareFilePath(manualFile.trim());
      return {
        source: 'gdrive',
        driveId: parsedManualDrive.id,
        ...(resolvedFile ? { file: resolvedFile } : {}),
        view: effectiveView,
        ...modePatch
      };
    }

    const validProjectPreset =
      selectedPreset && (!projectFiles || availablePresets.includes(selectedPreset))
        ? selectedPreset
        : undefined;

    // Active / Selected project tab
    if (sharedTargetFallback) {
      const cleanFile = normalizeShareFilePath(selectedFile);
      if (sharedTargetFallback.source === 'github') {
        return {
          source: 'github',
          owner: sharedTargetFallback.owner,
          repo: sharedTargetFallback.repo,
          ...(sharedTargetFallback.ref ? { ref: sharedTargetFallback.ref } : {}),
          ...(sharedTargetFallback.subPath ? { subPath: sharedTargetFallback.subPath } : {}),
          ...(cleanFile ? { file: cleanFile } : {}),
          view: effectiveView,
          ...modePatch,
          ...(validProjectPreset ? { preset: validProjectPreset } : {}),
          ...(sharedTargetFallback.name ? { name: sharedTargetFallback.name } : {})
        };
      }
      return {
        source: 'gdrive',
        driveId: sharedTargetFallback.driveId,
        ...(cleanFile ? { file: cleanFile } : {}),
        view: effectiveView,
        ...modePatch,
        ...(validProjectPreset ? { preset: validProjectPreset } : {}),
        ...(sharedTargetFallback.name ? { name: sharedTargetFallback.name } : {})
      };
    }

    if (!project) return null;

    if (project.storageType === 'github' && project.github) {
      const gh = project.github;
      const chosenRef =
        refMode === 'commit' && gh.baseCommitSha ? gh.baseCommitSha : gh.branch;
      const cleanFile = normalizeShareFilePath(selectedFile);
      return {
        source: 'github',
        owner: gh.owner,
        repo: gh.repo,
        ...(chosenRef ? { ref: chosenRef } : {}),
        ...(gh.subPath ? { subPath: gh.subPath } : {}),
        ...(cleanFile ? { file: cleanFile } : {}),
        view: effectiveView,
        ...modePatch,
        ...(validProjectPreset ? { preset: validProjectPreset } : {})
      };
    }

    if (project.storageType === 'gdrive' && project.driveFolderId) {
      const cleanFile = normalizeShareFilePath(selectedFile);
      return {
        source: 'gdrive',
        driveId: project.driveFolderId,
        ...(cleanFile ? { file: cleanFile } : {}),
        view: effectiveView,
        ...modePatch,
        ...(validProjectPreset ? { preset: validProjectPreset } : {})
      };
    }

    return null;
  }, [
    activeTab,
    manualSource,
    parsedManualGitHub,
    parsedManualDrive,
    manualRef,
    manualSubPath,
    manualFile,
    selectedView,
    isCustomizerOnlyMode,
    selectedFile,
    selectedPreset,
    projectFiles,
    availablePresets,
    sharedTargetFallback,
    project,
    refMode
  ]);

  const generatedUrl = useMemo(() => {
    if (!shareTarget) return '';
    return buildShareUrl(shareTarget);
  }, [shareTarget]);

  if (!isOpen) return null;

  const isLocalBrowserOnly =
    activeTab === 'project' &&
    !sharedTargetFallback &&
    project?.storageType === 'browser';

  const isProjectGitHub =
    activeTab === 'project' &&
    (sharedTargetFallback?.source === 'github' || project?.storageType === 'github');

  const isProjectDrive =
    activeTab === 'project' &&
    (sharedTargetFallback?.source === 'gdrive' || project?.storageType === 'gdrive');

  const githubDisplayMeta =
    sharedTargetFallback?.source === 'github'
      ? {
          owner: sharedTargetFallback.owner,
          repo: sharedTargetFallback.repo,
          branch: sharedTargetFallback.ref || 'main',
          subPath: sharedTargetFallback.subPath,
          baseCommitSha: undefined as string | undefined,
          isPrivate: false
        }
      : project?.github;

  const hasDirtyGit =
    !sharedTargetFallback &&
    project?.storageType === 'github' &&
    (gitUncommittedCount > 0 ||
      gitUnpushedCount > 0 ||
      (project.github?.uncommittedCount || 0) > 0 ||
      (project.github?.unpushedCount || 0) > 0);

  const hasDirtyDrive =
    !sharedTargetFallback &&
    project?.storageType === 'gdrive' &&
    project.syncStatus === 'dirty';

  const handleManualInputChange = (value: string) => {
    setManualInput(value);
    if (manualSource === 'github') {
      const parsed = parseGitHubShareInput(value);
      if (parsed) {
        if (parsed.ref) setManualRef(parsed.ref);
        if (parsed.subPath) setManualSubPath(parsed.subPath);
        if (parsed.file) setManualFile(parsed.file);
      }
    }
  };

  const handleToggleDrivePublic = async () => {
    if (!driveFolderId) return;
    setIsTogglingDriveShare(true);
    setDriveShareError(null);
    try {
      const next = await googleDriveClient.setPublicReadOnlySharing(
        driveFolderId,
        !driveShareStatus?.isPublicAnyone
      );
      setDriveShareStatus(next);
    } catch (err: unknown) {
      setDriveShareError(
        err instanceof Error ? err.message : t('share.toggleErrorFallback')
      );
    } finally {
      setIsTogglingDriveShare(false);
    }
  };

  const handleTriggerDriveSync = async () => {
    if (!onSyncDriveNow) return;
    setIsSyncingDrive(true);
    try {
      await onSyncDriveNow();
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!generatedUrl) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(generatedUrl);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = generatedUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleNativeShare = async () => {
    if (!generatedUrl || typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: t('share.nativeTitle', { name: project?.name || t('share.nativeTitleFallback') }),
        text:
          selectedView === 'customizer' || isCustomizerOnlyMode
            ? t('share.nativeTextCustomizer')
            : t('share.nativeTextDefault'),
        url: generatedUrl
      });
    } catch {
      // Ignore user-cancelled native share sheets
    }
  };

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/20 text-cyan-300 flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-100 truncate">
                {t('share.title')}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {t('share.subtitle')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        {(sharedTargetFallback || project) && (
          <div className="px-4 pt-3 shrink-0">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950/80 border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('project')}
                className={`h-8 rounded-lg font-semibold transition-colors ${
                  activeTab === 'project'
                    ? 'bg-slate-800 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('share.tabProject')}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('manual')}
                className={`h-8 rounded-lg font-semibold transition-colors ${
                  activeTab === 'manual'
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('share.tabManual')}
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Source Section */}
          {activeTab === 'project' && isLocalBrowserOnly && project && (
            <div className="p-3.5 rounded-2xl bg-slate-950/75 border border-slate-800 space-y-3">
              <div className="flex items-start gap-2.5">
                <HardDrive className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-slate-100">
                    {t('share.localOnlyTitle', { name: project.name })}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {t('share.localOnlyDescBefore')}{' '}
                    <strong className="text-slate-200">{t('common.github')}</strong>{' '}
                    {t('share.localOnlyDescOr')}{' '}
                    <strong className="text-slate-200">{t('common.googleDrive')}</strong>
                    {t('share.localOnlyDescAfter')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {onLinkGitHub && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onLinkGitHub();
                    }}
                    className="h-9 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <GitHubIcon className="w-3.5 h-3.5" />
                    <span>{t('share.linkGitHub')}</span>
                  </button>
                )}
                {onMoveToDrive && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onMoveToDrive();
                    }}
                    className="h-9 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>{t('share.moveToDrive')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('manual')}
                  className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center gap-1.5 transition-colors"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{t('share.buildManualLink')}</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'project' && isProjectGitHub && githubDisplayMeta && (
            <div className="p-3 rounded-2xl bg-slate-950/75 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <GitHubIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="font-mono font-semibold text-emerald-200 truncate">
                    {githubDisplayMeta.owner}/{githubDisplayMeta.repo}
                  </span>
                  {githubDisplayMeta.subPath && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      /{githubDisplayMeta.subPath}
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <GitBranch className="w-3 h-3" />
                  <span>{githubDisplayMeta.branch}</span>
                </span>
              </div>

              {githubDisplayMeta.baseCommitSha && (
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setRefMode('branch')}
                    className={`px-2.5 py-1.5 rounded-xl border text-left transition-colors ${
                      refMode === 'branch'
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 font-semibold'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div>{t('share.branchMode', { branch: githubDisplayMeta.branch })}</div>
                    <div className="text-[10px] opacity-75">{t('share.branchModeSub')}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefMode('commit')}
                    className={`px-2.5 py-1.5 rounded-xl border text-left transition-colors ${
                      refMode === 'commit'
                        ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200 font-semibold'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="font-mono">
                      {t('share.commitMode', { sha: githubDisplayMeta.baseCommitSha.slice(0, 7) })}
                    </div>
                    <div className="text-[10px] opacity-75">{t('share.commitModeSub')}</div>
                  </button>
                </div>
              )}

              {hasDirtyGit && (
                <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span className="text-[11px] leading-snug">
                      {t('share.dirtyGitWarning')}
                    </span>
                  </div>
                  {onOpenGitHubSync && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenGitHubSync();
                      }}
                      className="h-8 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] shrink-0"
                    >
                      {t('sidebar.commitAndPush')}
                    </button>
                  )}
                </div>
              )}

              {githubDisplayMeta.isPrivate && (
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] text-slate-300 flex items-start gap-2">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    {t('share.privateRepoNotice')}
                  </span>
                </div>
              )}
            </div>
          )}

          {activeTab === 'project' && isProjectDrive && driveFolderId && (
            <div className="p-3 rounded-2xl bg-slate-950/75 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Cloud className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="font-semibold text-cyan-200 truncate">
                    {project?.name || t('share.driveProjectFallback')}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-slate-500 truncate max-w-[140px]">
                  ID: {driveFolderId}
                </span>
              </div>

              {hasDirtyDrive && (
                <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-[11px]">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>{t('share.dirtyDriveWarning')}</span>
                  </div>
                  {onSyncDriveNow && (
                    <button
                      type="button"
                      disabled={isSyncingDrive}
                      onClick={handleTriggerDriveSync}
                      className="h-8 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] flex items-center gap-1 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${isSyncingDrive ? 'animate-spin' : ''}`} />
                      <span>{t('share.syncNow')}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Google Drive Public Sharing Control */}
              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                {!driveAuth.isSignedIn ? (
                  <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-300">
                    <span>{t('share.driveSignInPrompt')}</span>
                    {onOpenDriveSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenDriveSettings();
                        }}
                        className="h-7 px-2.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 font-semibold"
                      >
                        {t('share.connectDrive')}
                      </button>
                    )}
                  </div>
                ) : isLoadingDriveShare ? (
                  <div className="flex items-center gap-2 text-[11px] text-slate-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                    <span>{t('share.checkingDriveShare')}</span>
                  </div>
                ) : driveShareStatus ? (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-[11px]">
                      {driveShareStatus.isPublicAnyone ? (
                        <>
                          <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="text-emerald-300 font-medium">
                            {t('share.drivePublic')}
                          </span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="text-amber-200 font-medium">
                            {t('share.drivePrivate')}
                          </span>
                        </>
                      )}
                    </div>

                    {driveShareStatus.canShare && (
                      <button
                        type="button"
                        disabled={isTogglingDriveShare}
                        onClick={handleToggleDrivePublic}
                        className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                          driveShareStatus.isPublicAnyone
                            ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                            : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold'
                        }`}
                      >
                        {isTogglingDriveShare && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>
                          {driveShareStatus.isPublicAnyone
                            ? t('share.driveRevokePublic')
                            : t('share.driveMakePublic')}
                        </span>
                      </button>
                    )}
                  </div>
                ) : null}

                {driveShareError && (
                  <div className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2">
                    {driveShareError}
                  </div>
                )}
              </div>

              {!hasDriveApiKey && (
                <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-[11px] text-cyan-200 flex items-center justify-between gap-2 flex-wrap">
                  <span className="flex-1 min-w-[200px] leading-snug">
                    {t('share.apiKeyHint')}
                  </span>
                  {onOpenDriveSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenDriveSettings();
                      }}
                      className="h-7 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 flex items-center gap-1 shrink-0"
                    >
                      <Settings className="w-3 h-3" />
                      <span>{t('share.apiKeyButton')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Manual URL Builder Tab */}
          {activeTab === 'manual' && (
            <div className="p-3 rounded-2xl bg-slate-950/75 border border-slate-800 space-y-3">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setManualSource('github');
                    setManualInput('');
                  }}
                  className={`h-9 rounded-xl border flex items-center justify-center gap-1.5 font-semibold transition-colors ${
                    manualSource === 'github'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <GitHubIcon className="w-3.5 h-3.5" />
                  <span>{t('share.manualGitHubSource')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualSource('gdrive');
                    setManualInput('');
                  }}
                  className={`h-9 rounded-xl border flex items-center justify-center gap-1.5 font-semibold transition-colors ${
                    manualSource === 'gdrive'
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>{t('common.googleDrive')}</span>
                </button>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-300">
                  {manualSource === 'github'
                    ? t('share.manualGitHubLabel')
                    : t('share.manualDriveLabel')}
                </label>
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => handleManualInputChange(e.target.value)}
                  placeholder={
                    manualSource === 'github'
                      ? t('share.manualGitHubPlaceholder')
                      : t('share.manualDrivePlaceholder')
                  }
                  className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-xl px-3 font-mono text-[11px] text-slate-100 focus:outline-none"
                />
                {manualInput.trim() && manualSource === 'github' && !parsedManualGitHub && (
                  <p className="text-[11px] text-amber-300">
                    {t('share.invalidGitHubInput')}
                  </p>
                )}
                {manualInput.trim() && manualSource === 'gdrive' && !parsedManualDrive && (
                  <p className="text-[11px] text-amber-300">
                    {t('share.invalidDriveInput')}
                  </p>
                )}
                {manualSource === 'gdrive' && parsedManualDrive && (
                  <p className="text-[11px] text-emerald-300 font-mono">
                    {t('share.detectedDriveId', { id: parsedManualDrive.id })}
                  </p>
                )}
              </div>

              {manualSource === 'github' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      {t('share.manualRefLabel')}
                    </label>
                    <input
                      type="text"
                      value={manualRef}
                      onChange={(e) => setManualRef(e.target.value)}
                      placeholder="main"
                      className="w-full h-8 bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-lg px-2.5 font-mono text-[11px] text-slate-100 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      {t('share.manualSubPathLabel')}
                    </label>
                    <input
                      type="text"
                      value={manualSubPath}
                      onChange={(e) => setManualSubPath(e.target.value)}
                      placeholder={t('share.manualSubPathPlaceholder')}
                      className="w-full h-8 bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-lg px-2.5 font-mono text-[11px] text-slate-100 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t('share.manualFileLabel')}
                </label>
                <input
                  type="text"
                  value={manualFile}
                  onChange={(e) => setManualFile(e.target.value)}
                  placeholder={t('share.manualFilePlaceholder')}
                  className="w-full h-8 bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-lg px-2.5 font-mono text-[11px] text-slate-100 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Start Options (File, View, Preset) */}
          {!isLocalBrowserOnly && (
            <div className="p-3 rounded-2xl bg-slate-950/75 border border-slate-800 space-y-3.5">
              {/* Start File Picker (Project mode) */}
              {activeTab === 'project' && (
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                    <FileCode className="w-3.5 h-3.5 text-amber-400" />
                    <span>{t('share.startFileLabel')}</span>
                  </label>
                  {scadFiles.length > 0 ? (
                    <select
                      value={selectedFile}
                      onChange={(e) => setSelectedFile(e.target.value)}
                      className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl px-2.5 font-mono text-xs text-slate-100 focus:outline-none"
                    >
                      {scadFiles.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={selectedFile}
                      onChange={(e) => setSelectedFile(e.target.value)}
                      placeholder="main.scad"
                      className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl px-2.5 font-mono text-xs text-slate-100 focus:outline-none"
                    />
                  )}
                </div>
              )}

              {/* Start View Mode */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-slate-200">{t('share.startViewLabel')}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedView('customizer')}
                    className={`px-3 py-2.5 rounded-xl border text-left transition-all flex items-center gap-2 font-semibold text-xs ${
                      selectedView === 'customizer'
                        ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>{t('share.viewCustomizer')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedView('editor');
                      setIsCustomizerOnlyMode(false);
                    }}
                    className={`px-3 py-2.5 rounded-xl border text-left transition-all flex items-center gap-2 font-semibold text-xs ${
                      selectedView === 'editor'
                        ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-200'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span>{t('share.viewEditor')}</span>
                  </button>
                </div>

                {/* Compact secondary views */}
                <div className="flex items-center gap-1.5 pt-0.5 text-[11px]">
                  <span className="text-slate-500">{t('share.otherViews')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedView('code');
                      setIsCustomizerOnlyMode(false);
                    }}
                    className={`px-2 py-0.5 rounded-lg border transition-colors ${
                      selectedView === 'code'
                        ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200 font-semibold'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t('share.viewCodeOnly')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedView('3d');
                      setIsCustomizerOnlyMode(false);
                    }}
                    className={`px-2 py-0.5 rounded-lg border transition-colors flex items-center gap-1 ${
                      selectedView === '3d'
                        ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200 font-semibold'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    <span>{t('share.view3dOnly')}</span>
                  </button>
                </div>

                {/* Customizer Mode Toggle (focuses UI on customize & export only) */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={isCustomizerOnlyMode}
                  onClick={() =>
                    setIsCustomizerOnlyMode((prev) => {
                      const next = !prev;
                      if (next) setSelectedView('customizer');
                      return next;
                    })
                  }
                  className={`w-full p-3 rounded-xl border text-left transition-all flex items-start justify-between gap-3 ${
                    isCustomizerOnlyMode
                      ? 'bg-amber-500/12 border-amber-500/45 text-slate-100'
                      : 'bg-slate-900/90 border-slate-800 text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <Sliders
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isCustomizerOnlyMode ? 'text-amber-400' : 'text-slate-400'
                        }`}
                      />
                      <span>{t('share.customizerModeToggle')}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      {t('share.customizerModeDesc')}
                    </p>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 mt-0.5 ${
                      isCustomizerOnlyMode ? 'bg-amber-400 justify-end' : 'bg-slate-700 justify-start'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 rounded-full bg-slate-950 shadow-sm block" />
                  </span>
                </button>

                {isCustomizerOnlyMode &&
                  activeTab === 'project' &&
                  isProjectGitHub &&
                  githubDisplayMeta?.isPrivate && (
                    <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-[11px] text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span className="leading-snug">
                        {t('share.customizerModePrivateGitHubWarn')}
                      </span>
                    </div>
                  )}

                {isCustomizerOnlyMode &&
                  activeTab === 'project' &&
                  isProjectDrive &&
                  (!hasDriveApiKey || (driveShareStatus && !driveShareStatus.isPublicAnyone)) && (
                    <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-[11px] text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span className="leading-snug">{t('share.customizerModeDriveWarn')}</span>
                    </div>
                  )}
              </div>

              {/* Optional Customizer Preset */}
              {activeTab === 'project' && availablePresets.length > 0 && (
                <div className="space-y-1">
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                    <Bookmark className="w-3.5 h-3.5 text-purple-400" />
                    <span>
                      {t('share.startPresetLabel', { path: companionPreset?.jsonPath || '' })}
                    </span>
                  </label>
                  <select
                    value={selectedPreset}
                    onChange={(e) => setSelectedPreset(e.target.value)}
                    className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-purple-400 rounded-xl px-2.5 text-xs text-slate-100 focus:outline-none"
                  >
                    <option value="">{t('share.defaultPresetOption')}</option>
                    {availablePresets.map((presetName) => (
                      <option key={presetName} value={presetName}>
                        {presetName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Generated URL Box */}
          {generatedUrl && (
            <div className="p-3 rounded-2xl bg-slate-950 border border-cyan-500/35 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-cyan-300">
                <span className="flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{t('share.readyLinkTitle')}</span>
                </span>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 font-mono text-[11px] text-slate-200 break-all select-all max-h-24 overflow-y-auto">
                {generatedUrl}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors active:scale-95"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? t('share.copied') : t('share.copyLink')}</span>
                </button>

                {canNativeShare && (
                  <button
                    type="button"
                    onClick={handleNativeShare}
                    className="h-9 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 font-semibold text-xs flex items-center gap-1.5 transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{t('share.shareAction')}</span>
                  </button>
                )}

                <a
                  href={generatedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                  <span>{t('share.testInNewTab')}</span>
                </a>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
};
