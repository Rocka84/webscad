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
  Link2
} from 'lucide-react';
import { GitHubIcon } from './GitHubIcon';
import { ProjectMeta } from '../services/libraryStorage';
import { RenderMode } from '../services/openscad';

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
  isRendering: boolean;
  isWasmReady: boolean;
  lastRenderMode?: RenderMode;
  onPreview: () => void;
  onRender: () => void;
  onOpenProjectsHub: () => void;
  onOpenLibraries: () => void;
  onExportProjectZip: () => void;
  onExportSTL: () => void;
  onExport3MF: () => void;
  onExportSCAD: () => void;
  onShare: () => void;
  onOpenShareLink?: () => void;
  isSharedSession?: boolean;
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
  isRendering,
  isWasmReady,
  lastRenderMode,
  onPreview,
  onRender,
  onOpenProjectsHub,
  onOpenLibraries,
  onExportProjectZip,
  onExportSTL,
  onExport3MF,
  onExportSCAD,
  onShare,
  onOpenShareLink,
  isSharedSession = false,
  toggleConsole,
  hasErrors,
  hasWarnings,
  durationMs
}) => {
  const [showExportMenu, setShowExportMenu] = React.useState(false);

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

  let gitStatusLabel = 'Synchron';
  let gitStatusColor = 'text-emerald-300';
  if (isSyncing) {
    gitStatusLabel = 'GitHub…';
    gitStatusColor = 'text-amber-300';
  } else if (ghIsConflict) {
    gitStatusLabel = 'Konflikt!';
    gitStatusColor = 'text-red-400';
  } else if (ghIsError) {
    gitStatusLabel = 'Sync-Fehler';
    gitStatusColor = 'text-red-400';
  } else if (ghTotalDirty > 0 && !gitHasWriteAccess) {
    gitStatusLabel = `Nur Lesen (${ghTotalDirty})`;
    gitStatusColor = 'text-amber-300';
  } else if (ghUncommitted > 0 && ghUnpushed > 0) {
    gitStatusLabel = `${ghUncommitted} geändert, ↑${ghUnpushed}`;
    gitStatusColor = 'text-amber-300';
  } else if (ghUncommitted > 0) {
    gitStatusLabel = `${ghUncommitted} geändert`;
    gitStatusColor = 'text-amber-300';
  } else if (ghUnpushed > 0) {
    gitStatusLabel = `↑${ghUnpushed} Push offen`;
    gitStatusColor = 'text-orange-300';
  } else if (ghRemoteBehind) {
    gitStatusLabel = `↓${ghRemoteBehindBy} Pull`;
    gitStatusColor = 'text-cyan-300';
  }

  return (
    <header className="flex items-center justify-between gap-2 px-2.5 sm:px-3 py-2 bg-slate-900 border-b border-slate-800 shrink-0 select-none">
      {/* Left: Sidebar Toggle, Brand & Active Project Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={isSidebarOpen ? 'Projekt-Explorer ausblenden' : 'Projekt-Explorer öffnen'}
          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all active:scale-95 shrink-0 border ${
            isSidebarOpen
              ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
              : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700/60'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="hidden sm:flex w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-amber-700 items-center justify-center text-slate-950 font-bold shadow-md shadow-amber-500/20 shrink-0">
          <span className="font-mono text-xs font-black tracking-tight">WS</span>
        </div>

        <div className="flex flex-col min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenProjectsHub}
            title="Projekt wechseln oder verwalten"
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
                ? 'Berechnen...'
                : durationMs !== undefined
                ? `${durationMs}ms (${lastRenderMode === 'preview' ? 'F5' : 'F6'})`
                : isWasmReady
                ? 'WASM Bereit'
                : 'Laden...'}
            </span>
            {isSharedSession && (
              <>
                <span className="text-slate-600 text-[10px]">•</span>
                <span className="text-[10px] font-mono truncate text-cyan-300">
                  Geteilt (Vorschau)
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
                    ? 'Sync...'
                    : syncStatus === 'dirty'
                    ? 'Ungespeichert'
                    : syncStatus === 'conflict'
                    ? 'Konflikt!'
                    : syncStatus === 'error'
                    ? 'Sync-Fehler'
                    : 'Drive Sync'}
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
      </div>

      {/* Right: Primary IDE Actions */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {/* Manual GitHub Sync / Commit / Push Button */}
        {isGitHub && onOpenGitHubSync && (
          <button
            type="button"
            onClick={onOpenGitHubSync}
            title={`GitHub (${ghMeta?.owner}/${ghMeta?.repo} @ ${ghBranch}) — ${gitStatusLabel}${
              !gitHasWriteAccess ? ' • Nur Lesen (Browser/Drive/Fork verfügbar)' : ''
            }`}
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
        {isGDrive && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing}
            title={
              syncStatus === 'conflict'
                ? 'Sync-Konflikte lösen'
                : syncStatus === 'error'
                ? activeProjectMeta?.lastSyncError || 'Synchronisation erneut versuchen'
                : 'Mit Google Drive synchronisieren'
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
        <button
          type="button"
          onClick={onOpenProjectsHub}
          title={
            otherUnsyncedGitHubCount > 0
              ? `Projekt-Hub (${otherUnsyncedGitHubCount} weitere GitHub-Projekte noch nicht gepusht)`
              : 'Projekt-Hub (Projekte anlegen, exportieren & verschieben)'
          }
          className="w-9 h-9 sm:w-auto sm:px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 active:scale-95 transition-all relative flex items-center justify-center gap-1.5 text-xs font-medium"
        >
          <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="hidden md:inline">Projekte</span>
          {otherUnsyncedGitHubCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400" />
          )}
        </button>

        {/* Dynamic Libraries Manager */}
        <button
          type="button"
          onClick={onOpenLibraries}
          title="Bibliotheken & Schriftarten verwalten"
          className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 active:scale-95 transition-all flex items-center justify-center"
        >
          <BookOpen className="w-4 h-4" />
        </button>

        {/* Console / Log Drawer */}
        <button
          type="button"
          onClick={toggleConsole}
          title="Konsole & Logs"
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

        {/* Export & Share */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowExportMenu((prev) => !prev)}
            title="Exportieren & Teilen (STL: F7)"
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 active:scale-95 transition-all flex items-center justify-center"
          >
            <Download className="w-4 h-4" />
          </button>

          {showExportMenu && (
            <>
              <div
                onClick={() => setShowExportMenu(false)}
                className="fixed inset-0 z-40"
              />
              <div className="absolute right-0 mt-2 w-56 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1 z-50 text-xs">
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
                    <span>Gesamtes Projekt (.zip)</span>
                  </span>
                  <span className="text-[10px] text-amber-400/80 font-mono">Archiv</span>
                </button>
                <div className="h-[1px] bg-slate-800 my-1" />
                <button
                  type="button"
                  onClick={() => {
                    onExportSTL();
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between"
                >
                  <span>STL Datei (.stl)</span>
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
                  <span>3MF Datei (.3mf)</span>
                  <span className="text-[10px] text-cyan-400 font-mono">Modern</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExportSCAD();
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between"
                >
                  <span>Aktive Datei (.scad)</span>
                  <span className="text-[10px] text-slate-400 font-mono">Code</span>
                </button>
                {(onOpenShareLink || canShareStlFiles) && (
                  <div className="h-[1px] bg-slate-800 my-1" />
                )}
                {onOpenShareLink && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenShareLink();
                      setShowExportMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-800 text-emerald-300 flex items-center gap-2 font-medium"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Projekt-Link teilen…</span>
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
                    <span>STL teilen / Slicer</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Preview (F5) Button */}
        <button
          type="button"
          onClick={onPreview}
          disabled={isRendering || !isWasmReady}
          title="Vorschau (F5) – mit #, % & $preview=true"
          className={`flex items-center gap-1.5 h-9 px-2 sm:px-2.5 rounded-xl font-medium text-xs transition-all active:scale-95 border ${
            isRendering || !isWasmReady
              ? 'bg-slate-800 text-slate-500 border-transparent cursor-not-allowed'
              : lastRenderMode === 'preview'
              ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border-cyan-500/40'
              : 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border-slate-700/60'
          }`}
        >
          <Eye className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Vorschau</span>
        </button>

        {/* Full Render (F6) Button */}
        <button
          type="button"
          onClick={onRender}
          disabled={isRendering || !isWasmReady}
          title="Voll rendern (F6) – $preview=false, exportfertig"
          className={`flex items-center gap-1.5 h-9 px-2 sm:px-3 rounded-xl font-medium text-xs shadow-md transition-all active:scale-95 ${
            isRendering || !isWasmReady
              ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
              : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow-amber-500/25'
          }`}
        >
          <Play className="w-3.5 h-3.5 fill-current shrink-0" />
          <span className="hidden sm:inline">Render</span>
        </button>
      </div>
    </header>
  );
};
