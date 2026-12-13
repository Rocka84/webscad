import React from 'react';
import {
  Play,
  Eye,
  Share2,
  Download,
  FolderOpen,
  Terminal,
  BookOpen,
  PanelLeft,
  HardDrive,
  Cloud,
  RefreshCw,
  Archive,
  AlertTriangle,
  ChevronDown,
  GitBranch,
  CheckCircle2,
  ArrowDown,
  Link2,
  Settings,
  Code2
} from 'lucide-react';
import { GitHubIcon } from './GitHubIcon';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeSwitcher } from './ThemeSwitcher';
import { useI18n } from '../i18n/useI18n';
import { useTheme } from '../hooks/useTheme';
import { getThemeIconUrl } from '../services/theme';
import { ProjectMeta } from '../services/libraryStorage';
import { RenderMode } from '../services/openscad';
import { DriveAuthState } from '../services/googleDrive';
import { GitHubAuthState } from '../services/githubClient';

interface HeaderProps {
  activeProjectMeta: ProjectMeta | null;
  projectFilesCount: number;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  isSyncing: boolean;
  onSyncNow: () => void;
  gitUncommittedCount?: number;
  gitUnpushedCount?: number;
  gitHasWriteAccess?: boolean;
  otherUnsyncedGitHubCount?: number;
  onOpenGitHubSync?: () => void;
  driveAuth?: DriveAuthState;
  githubAuth?: GitHubAuthState;
  isRendering: boolean;
  isWasmReady: boolean;
  lastRenderMode?: RenderMode;
  onPreview: () => void;
  onRender: () => void;
  onOpenProjectsHub: () => void;
  onOpenLibraries: () => void;
  onOpenDriveSettings: () => void;
  onOpenGitHubSettings: () => void;
  onExportProjectZip: () => void;
  onExportSTL: () => void;
  onExport3MF: () => void;
  onExportSCAD: () => void;
  onShare: () => void;
  onOpenShareLink?: () => void;
  isSharedSession?: boolean;
  isCustomizerMode?: boolean;
  onSwitchToFullMode?: () => void;
  toggleConsole: () => void;
  hasErrors: boolean;
  hasWarnings?: boolean;
  durationMs?: number;
}

export const Header: React.FC<HeaderProps> = ({
  activeProjectMeta,
  projectFilesCount,
  isSidebarOpen,
  onToggleSidebar,
  isSyncing,
  onSyncNow,
  gitUncommittedCount,
  gitUnpushedCount,
  gitHasWriteAccess = true,
  otherUnsyncedGitHubCount = 0,
  onOpenGitHubSync,
  driveAuth,
  githubAuth,
  isRendering,
  isWasmReady,
  lastRenderMode,
  onPreview,
  onRender,
  onOpenProjectsHub,
  onOpenLibraries,
  onOpenDriveSettings,
  onOpenGitHubSettings,
  onExportProjectZip,
  onExportSTL,
  onExport3MF,
  onExportSCAD,
  onShare,
  onOpenShareLink,
  isSharedSession = false,
  isCustomizerMode = false,
  onSwitchToFullMode,
  toggleConsole,
  hasErrors,
  hasWarnings,
  durationMs
}) => {
  const { t } = useI18n();
  const { theme } = useTheme();
  const [showExportMenu, setShowExportMenu] = React.useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = React.useState(false);

  React.useEffect(() => {
    if (!showExportMenu && !showSettingsMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowExportMenu(false);
        setShowSettingsMenu(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showExportMenu, showSettingsMenu]);

  const canShareStlFiles = React.useMemo(() => {
    try {
      if (
        typeof navigator === 'undefined' ||
        typeof navigator.share !== 'function' ||
        typeof navigator.canShare !== 'function' ||
        typeof File === 'undefined'
      ) {
        return false;
      }
      return navigator.canShare({
        files: [new File(['solid\nendsolid\n'], 'probe.stl', { type: 'model/stl' })]
      });
    } catch {
      return false;
    }
  }, []);

  const isGDrive = !isSharedSession && activeProjectMeta?.storageType === 'gdrive';
  const isGitHub = !isSharedSession && activeProjectMeta?.storageType === 'github';
  const syncStatus = isSyncing ? 'syncing' : activeProjectMeta?.syncStatus || 'local';

  const ghMeta = activeProjectMeta?.github;
  const ghBranch = ghMeta?.branch || 'main';
  const ghUncommitted =
    gitUncommittedCount !== undefined ? gitUncommittedCount : ghMeta?.uncommittedCount || 0;
  const ghUnpushed =
    gitUnpushedCount !== undefined ? gitUnpushedCount : ghMeta?.unpushedCount || 0;
  const ghTotalDirty = ghUncommitted + ghUnpushed;
  const ghRemoteBehind = ghMeta?.remoteState === 'behind';
  const ghRemoteBehindBy = ghMeta?.remoteBehindBy || 1;
  const ghIsConflict = syncStatus === 'conflict' || ghMeta?.remoteState === 'diverged';
  const ghIsError = syncStatus === 'error';

  let gitStatusLabel = t('header.gitSynced');
  let gitStatusColor = 'text-emerald-300';
  if (isSyncing) {
    gitStatusLabel = t('header.gitSyncing');
    gitStatusColor = 'text-amber-300';
  } else if (ghIsConflict) {
    gitStatusLabel = t('header.gitConflict');
    gitStatusColor = 'text-red-400';
  } else if (ghIsError) {
    gitStatusLabel = t('header.gitError');
    gitStatusColor = 'text-red-400';
  } else if (ghTotalDirty > 0 && !gitHasWriteAccess) {
    gitStatusLabel = t('header.gitReadOnly', { count: ghTotalDirty });
    gitStatusColor = 'text-amber-300';
  } else if (ghUncommitted > 0 && ghUnpushed > 0) {
    gitStatusLabel = t('header.gitModifiedAndUnpushed', {
      modified: ghUncommitted,
      unpushed: ghUnpushed
    });
    gitStatusColor = 'text-amber-300';
  } else if (ghUncommitted > 0) {
    gitStatusLabel = t('header.gitModified', { count: ghUncommitted });
    gitStatusColor = 'text-amber-300';
  } else if (ghUnpushed > 0) {
    gitStatusLabel = t('header.gitUnpushed', { count: ghUnpushed });
    gitStatusColor = 'text-orange-300';
  } else if (ghRemoteBehind) {
    gitStatusLabel = t('header.gitBehind', { count: ghRemoteBehindBy });
    gitStatusColor = 'text-cyan-300';
  }

  return (
    <header className="flex items-center justify-between gap-2 px-2.5 sm:px-3 py-2 bg-slate-900 border-b border-slate-800 shrink-0 select-none">
      {/* Left: Sidebar Toggle, Brand & Active Project Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
        {!isCustomizerMode && (
          <button
            type="button"
            onClick={onToggleSidebar}
            title={isSidebarOpen ? t('header.hideExplorer') : t('header.showExplorer')}
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all active:scale-95 shrink-0 border ${
              isSidebarOpen
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700/60'
            }`}
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        )}

        <img
          src={getThemeIconUrl(theme)}
          alt="WebSCAD"
          title="WebSCAD"
          draggable={false}
          className={`${
            isCustomizerMode ? 'w-8 h-8 sm:w-9 sm:h-9' : 'hidden sm:block w-9 h-9'
          } rounded-xl object-cover ring-1 ring-slate-700/70 shadow-md shrink-0 select-none`}
        />

        {isCustomizerMode ? (
          <div className="flex flex-col min-w-0 flex-1">
            <div className="flex items-center gap-1.5 px-1.5 py-0.5 min-w-0 max-w-full">
              <span className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
                {activeProjectMeta?.name || 'WebSCAD'}
              </span>
              <span className="hidden md:inline text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                {t('header.customizerModeBadge')}
              </span>
            </div>

            <div className="flex items-center gap-1.5 px-1.5 min-w-0">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isWasmReady ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                }`}
              />
              <span className="text-[10px] text-slate-400 font-mono truncate">
                {isRendering
                  ? t('header.calculating')
                  : durationMs !== undefined
                  ? `${durationMs}ms`
                  : isWasmReady
                  ? t('header.wasmReady')
                  : t('header.loading')}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col min-w-0 flex-1">
            <button
              type="button"
              onClick={onOpenProjectsHub}
              title={t('header.switchProjectTitle')}
              className="flex items-center gap-1.5 px-1.5 py-0.5 rounded-lg hover:bg-slate-800/80 text-left min-w-0 max-w-full transition-colors group"
            >
              {isSharedSession ? (
                <Share2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              ) : isGDrive ? (
                <Cloud className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              ) : isGitHub ? (
                <GitHubIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <HardDrive className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              )}
              <span className="text-xs sm:text-sm font-semibold text-slate-100 group-hover:text-amber-200 truncate">
                {activeProjectMeta?.name || 'WebSCAD'}
              </span>
              {projectFilesCount > 1 && (
                <span className="hidden md:inline text-[10px] font-mono text-slate-400 bg-slate-800 px-1.5 py-0.2 rounded shrink-0">
                  {projectFilesCount}
                </span>
              )}
              <ChevronDown className="w-3 h-3 text-slate-500 group-hover:text-slate-300 shrink-0" />
            </button>

            <div className="flex items-center gap-1.5 px-1.5 min-w-0">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isWasmReady ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                }`}
              />
              <span className="text-[10px] text-slate-400 font-mono truncate">
                {isRendering
                  ? t('header.calculating')
                  : durationMs !== undefined
                  ? `${durationMs}ms (${lastRenderMode === 'preview' ? 'F5' : 'F6'})`
                  : isWasmReady
                  ? t('header.wasmReady')
                  : t('header.loading')}
              </span>
              {isSharedSession && (
                <>
                  <span className="text-slate-600 text-[10px]">•</span>
                  <span className="text-[10px] font-mono truncate text-cyan-300">
                    {t('header.sharedPreview')}
                  </span>
                </>
              )}
              {isGDrive && (
                <>
                  <span className="text-slate-600 text-[10px]">•</span>
                  <span
                    className={`text-[10px] font-mono truncate ${
                      syncStatus === 'conflict' || syncStatus === 'error'
                        ? 'text-red-400'
                        : syncStatus === 'dirty' || syncStatus === 'syncing'
                        ? 'text-amber-300'
                        : 'text-cyan-300'
                    }`}
                  >
                    {syncStatus === 'syncing'
                      ? t('header.driveSyncing')
                      : syncStatus === 'dirty'
                      ? t('header.driveDirty')
                      : syncStatus === 'conflict'
                      ? t('header.driveConflict')
                      : syncStatus === 'error'
                      ? t('header.driveError')
                      : t('header.driveSynced')}
                  </span>
                </>
              )}
              {isGitHub && (
                <>
                  <span className="text-slate-600 text-[10px]">•</span>
                  <span className={`text-[10px] font-mono truncate ${gitStatusColor}`}>
                    {ghBranch} • {gitStatusLabel}
                  </span>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right: Primary IDE Actions */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {/* Manual GitHub Sync / Commit / Push Button */}
        {!isCustomizerMode && isGitHub && onOpenGitHubSync && (
          <button
            type="button"
            onClick={onOpenGitHubSync}
            title={`${t('header.gitButtonTitle', {
              owner: ghMeta?.owner || '',
              repo: ghMeta?.repo || '',
              branch: ghBranch,
              status: gitStatusLabel
            })}${!gitHasWriteAccess ? t('header.gitReadOnlySuffix') : ''}`}
            className={`h-9 px-2 rounded-xl transition-all active:scale-95 relative flex items-center justify-center gap-1 border text-xs font-mono ${
              ghIsConflict || ghIsError
                ? 'bg-red-500/20 text-red-300 border-red-500/40'
                : ghTotalDirty > 0
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : ghRemoteBehind
                ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
            }`}
          >
            {isSyncing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : ghIsConflict || ghIsError ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            ) : ghTotalDirty > 0 ? (
              <GitBranch className="w-3.5 h-3.5 shrink-0" />
            ) : ghRemoteBehind ? (
              <ArrowDown className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            {ghTotalDirty > 0 ? (
              <span className="font-bold text-[11px]">{ghTotalDirty}</span>
            ) : ghRemoteBehind ? (
              <span className="font-bold text-[11px]">↓{ghRemoteBehindBy}</span>
            ) : (
              <span className="hidden lg:inline text-[11px]">Git</span>
            )}
            {ghTotalDirty > 0 && !isSyncing && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400" />
            )}
          </button>
        )}

        {/* Manual Drive Sync Button (only when active project is in Google Drive) */}
        {!isCustomizerMode && isGDrive && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing}
            title={
              syncStatus === 'conflict'
                ? t('header.driveResolveConflictsTitle')
                : syncStatus === 'error'
                ? activeProjectMeta?.lastSyncError || t('header.driveRetrySyncTitle')
                : t('header.driveSyncNowTitle')
            }
            className={`w-9 h-9 rounded-xl transition-all active:scale-95 relative flex items-center justify-center border ${
              syncStatus === 'conflict' || syncStatus === 'error'
                ? 'bg-red-500/20 text-red-300 border-red-500/40'
                : syncStatus === 'dirty'
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border-transparent'
            }`}
          >
            {syncStatus === 'conflict' ? (
              <AlertTriangle className="w-4 h-4" />
            ) : (
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            )}
            {syncStatus === 'dirty' && !isSyncing && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400" />
            )}
          </button>
        )}

        {/* Projects Hub */}
        {!isCustomizerMode && (
          <button
            type="button"
            onClick={onOpenProjectsHub}
            title={
              otherUnsyncedGitHubCount > 0
                ? t('header.projectsHubUnsyncedTitle', { count: otherUnsyncedGitHubCount })
                : t('header.projectsHubTitle')
            }
            className="w-9 h-9 sm:w-auto sm:px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 active:scale-95 transition-all relative flex items-center justify-center gap-1.5 text-xs font-medium"
          >
            <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="hidden md:inline">{t('header.projects')}</span>
            {otherUnsyncedGitHubCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400" />
            )}
          </button>
        )}

        {/* Console / Log Drawer */}
        {!isCustomizerMode && (
          <button
            type="button"
            onClick={toggleConsole}
            title={t('header.consoleTitle')}
            className={`w-9 h-9 rounded-xl transition-all active:scale-95 relative flex items-center justify-center ${
              hasErrors
                ? 'bg-red-500/20 text-red-400 border border-red-500/40'
                : hasWarnings
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <Terminal className="w-4 h-4" />
            {hasErrors && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500" />}
            {!hasErrors && hasWarnings && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400" />
            )}
          </button>
        )}

        {/* Export & Share */}
        <div className="relative">
          {isCustomizerMode ? (
            <button
              type="button"
              disabled={isRendering || !isWasmReady}
              onClick={() => {
                setShowSettingsMenu(false);
                setShowExportMenu((prev) => !prev);
              }}
              title={t('header.exportTitle')}
              className={`h-9 px-2.5 sm:px-3 rounded-xl font-bold text-xs shadow-md transition-all active:scale-95 flex items-center gap-1.5 ${
                isRendering || !isWasmReady
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-amber-500/25'
              }`}
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>{t('header.export')}</span>
              <ChevronDown className="w-3 h-3 opacity-80 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setShowSettingsMenu(false);
                setShowExportMenu((prev) => !prev);
              }}
              title={t('header.exportTitle')}
              className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 active:scale-95 transition-all flex items-center justify-center"
            >
              <Download className="w-4 h-4" />
            </button>
          )}

          {showExportMenu && (
            <>
              <div
                onClick={() => setShowExportMenu(false)}
                className="fixed inset-0 z-40"
              />
              <div className="absolute right-0 mt-2 w-56 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1 z-50 text-xs">
                {!isCustomizerMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onExportProjectZip();
                        setShowExportMenu(false);
                      }}
                      className="w-full text-left px-3 py-2.5 hover:bg-slate-800 text-amber-300 flex items-center justify-between font-semibold"
                    >
                      <span className="flex items-center gap-2">
                        <Archive className="w-3.5 h-3.5" />
                        <span>{t('header.exportZip')}</span>
                      </span>
                      <span className="text-[10px] text-amber-400/80 font-mono">{t('header.exportZipBadge')}</span>
                    </button>
                    <div className="h-[1px] bg-slate-800 my-1" />
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onExportSTL();
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between"
                >
                  <span>{t('header.exportStl')}</span>
                  <span className="text-[10px] text-amber-400 font-mono">F7 • STL</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExport3MF();
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between"
                >
                  <span>{t('header.export3mf')}</span>
                  <span className="text-[10px] text-cyan-400 font-mono">{t('header.export3mfBadge')}</span>
                </button>
                {!isCustomizerMode && (
                  <button
                    type="button"
                    onClick={() => {
                      onExportSCAD();
                      setShowExportMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between"
                  >
                    <span>{t('header.exportScad')}</span>
                    <span className="text-[10px] text-slate-400 font-mono">{t('header.exportScadBadge')}</span>
                  </button>
                )}
                {((!isCustomizerMode && onOpenShareLink) || canShareStlFiles) && (
                  <div className="h-[1px] bg-slate-800 my-1" />
                )}
                {!isCustomizerMode && onOpenShareLink && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenShareLink();
                      setShowExportMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-800 text-emerald-300 flex items-center gap-2 font-medium"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{t('header.shareProjectLink')}</span>
                  </button>
                )}
                {canShareStlFiles && (
                  <button
                    type="button"
                    onClick={() => {
                      onShare();
                      setShowExportMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-800 text-cyan-300 flex items-center gap-2"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{t('header.shareStl')}</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Settings & Connections Gear Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowExportMenu(false);
              setShowSettingsMenu((prev) => !prev);
            }}
            title={t('header.settingsTitle')}
            aria-label={t('common.settings')}
            aria-expanded={showSettingsMenu}
            className={`w-9 h-9 rounded-xl active:scale-95 transition-all flex items-center justify-center ${
              showSettingsMenu
                ? 'bg-slate-700 text-amber-300 border border-slate-600'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>

          {showSettingsMenu && (
            <>
              <div
                onClick={() => setShowSettingsMenu(false)}
                className="fixed inset-0 z-40"
              />
              <div className="absolute right-0 mt-2 w-60 sm:w-64 max-h-[calc(var(--app-height,100dvh)-4.5rem)] overflow-y-auto bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1.5 z-50 text-xs">
                {!isCustomizerMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSettingsMenu(false);
                        onOpenDriveSettings();
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-2 shrink-0">
                        <Cloud className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>{t('common.googleDrive')}</span>
                      </span>
                      {driveAuth?.isSignedIn ? (
                        <span className="flex items-center gap-1.5 min-w-0 justify-end text-[10px] text-cyan-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
                          <span className="truncate">
                            {driveAuth.user?.email || t('header.settingsConnected')}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {t('header.settingsNotConnected')}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowSettingsMenu(false);
                        onOpenGitHubSettings();
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-2 shrink-0">
                        <GitHubIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>{t('common.github')}</span>
                      </span>
                      {githubAuth?.isSignedIn ? (
                        <span className="flex items-center gap-1.5 min-w-0 justify-end text-[10px] text-emerald-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                          <span className="truncate">
                            {githubAuth.user?.login
                              ? `@${githubAuth.user.login}`
                              : t('header.settingsConnected')}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {t('header.settingsNotConnected')}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowSettingsMenu(false);
                        onOpenLibraries();
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center gap-2"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <span className="truncate">{t('header.settingsLibraries')}</span>
                    </button>

                    <div className="h-[1px] bg-slate-800 my-1.5" />
                  </>
                )}

                <ThemeSwitcher onSelect={() => setShowSettingsMenu(false)} />

                <div className="h-[1px] bg-slate-800 my-1.5" />

                <LanguageSwitcher
                  variant="inline"
                  onSelect={() => setShowSettingsMenu(false)}
                />
              </div>
            </>
          )}
        </div>

        {/* Subtle Switch to Full Mode button */}
        {isCustomizerMode && onSwitchToFullMode && (
          <button
            type="button"
            onClick={onSwitchToFullMode}
            title={t('header.fullModeTitle')}
            aria-label={t('header.fullModeTitle')}
            className="h-9 px-2 sm:px-2.5 rounded-xl bg-transparent hover:bg-slate-800/80 text-slate-400 hover:text-slate-200 border border-slate-800/90 hover:border-slate-700 text-[11px] font-medium flex items-center gap-1.5 transition-colors active:scale-95 shrink-0"
          >
            <Code2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('header.fullMode')}</span>
          </button>
        )}

        {/* Preview (F5) & Full Render (F6) Buttons */}
        {!isCustomizerMode && (
          <>
            <button
              type="button"
              onClick={onPreview}
              disabled={isRendering || !isWasmReady}
              title={t('header.previewTitle')}
              className={`flex items-center gap-1.5 h-9 px-2 sm:px-2.5 rounded-xl font-medium text-xs transition-all active:scale-95 border ${
                isRendering || !isWasmReady
                  ? 'bg-slate-800 text-slate-500 border-transparent cursor-not-allowed'
                  : lastRenderMode === 'preview'
                  ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border-cyan-500/40'
                  : 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border-slate-700/60'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('header.preview')}</span>
            </button>

            <button
              type="button"
              onClick={onRender}
              disabled={isRendering || !isWasmReady}
              title={t('header.renderTitle')}
              className={`flex items-center gap-1.5 h-9 px-2 sm:px-3 rounded-xl font-medium text-xs shadow-md transition-all active:scale-95 ${
                isRendering || !isWasmReady
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow-amber-500/25'
              }`}
            >
              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              <span className="hidden sm:inline">{t('header.render')}</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
};
