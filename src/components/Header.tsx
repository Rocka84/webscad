import React from 'react';
import { Play, Share2, Download, FolderOpen, Terminal, Upload, BookOpen, FolderTree } from 'lucide-react';
import { SavedProjectMeta } from '../services/libraryStorage';

interface HeaderProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  isRendering: boolean;
  isWasmReady: boolean;
  onRender: () => void;
  onOpenTemplates: () => void;
  onOpenFileClick: () => void;
  onOpenFolderClick: () => void;
  onOpenLibraries: () => void;
  onExportSTL: () => void;
  onExport3MF: () => void;
  onExportSCAD: () => void;
  onShare: () => void;
  toggleConsole: () => void;
  hasErrors: boolean;
  hasWarnings?: boolean;
  durationMs?: number;
  projectFilesCount?: number;
  onOpenProjectFiles?: () => void;
  savedProjects?: SavedProjectMeta[];
  activeProjectId?: string;
  onOpenSavedProject?: (projectId: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  projectName,
  onProjectNameChange,
  isRendering,
  isWasmReady,
  onRender,
  onOpenTemplates,
  onOpenFileClick,
  onOpenFolderClick,
  onOpenLibraries,
  onExportSTL,
  onExport3MF,
  onExportSCAD,
  onShare,
  toggleConsole,
  hasErrors,
  hasWarnings,
  durationMs,
  projectFilesCount,
  onOpenProjectFiles,
  savedProjects,
  activeProjectId,
  onOpenSavedProject
}) => {
  const [showExportMenu, setShowExportMenu] = React.useState(false);
  const [showOpenMenu, setShowOpenMenu] = React.useState(false);

  return (
    <header className="flex items-center justify-between px-3 py-2 bg-slate-900 border-b border-slate-800 shrink-0 select-none">
      {/* Brand & Project Name */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center text-slate-950 font-bold shadow-md shadow-amber-500/20 shrink-0">
          <span className="font-mono text-xs font-black tracking-tight">WS</span>
        </div>

        <div className="flex flex-col min-w-0">
          <input
            type="text"
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            className="bg-transparent text-sm font-semibold text-slate-100 hover:bg-slate-800/60 focus:bg-slate-800 focus:outline-none rounded px-1.5 py-0.5 border border-transparent focus:border-slate-700 max-w-[95px] sm:max-w-[180px] truncate"
          />
          <div className="flex items-center gap-1.5 px-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                isWasmReady ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
              }`}
            />
            <span className="text-[10px] text-slate-400 font-mono truncate">
              {isRendering
                ? 'Rendern...'
                : durationMs !== undefined
                ? `${durationMs}ms (Manifold)`
                : isWasmReady
                ? 'WASM Bereit'
                : 'Laden...'}
            </span>
          </div>
        </div>
      </div>

      {/* Primary Actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        {projectFilesCount !== undefined && projectFilesCount > 0 && (
          <button
            type="button"
            onClick={onOpenProjectFiles}
            title={`Datei wechseln (${projectFilesCount} Projektdateien)`}
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 active:scale-95 transition-all text-xs font-semibold shrink-0"
          >
            <FolderTree className="w-4 h-4 shrink-0" />
            <span className="hidden md:inline">Datei wechseln</span>
            <span className="text-[11px] font-mono bg-cyan-500/20 px-1.5 rounded-md text-cyan-200">
              {projectFilesCount}
            </span>
          </button>
        )}

        {/* Open Menu (File / ZIP / Folder / Google Drive) */}
        <div className="relative">
          <button
            onClick={() => setShowOpenMenu(!showOpenMenu)}
            title="Projekt oder Datei öffnen (auch Google Drive)"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 active:scale-95 transition-all flex items-center gap-1"
          >
            <Upload className="w-4 h-4" />
          </button>

          {showOpenMenu && (
            <div className="absolute left-0 sm:right-0 sm:left-auto mt-2 w-56 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1 z-50 text-xs">
              <button
                onClick={() => {
                  setShowOpenMenu(false);
                  onOpenFileClick();
                }}
                className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between"
              >
                <div>
                  <div className="font-medium text-amber-300">.scad oder .zip öffnen</div>
                  <div className="text-[10px] text-slate-400">Auch Google Drive</div>
                </div>
                <span className="text-[10px] text-slate-500 font-mono">Datei</span>
              </button>
              <button
                onClick={() => {
                  setShowOpenMenu(false);
                  onOpenFolderClick();
                }}
                className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between"
              >
                <div>
                  <div className="font-medium text-cyan-300">Projektordner öffnen</div>
                  <div className="text-[10px] text-slate-400">Mit Unterordnern</div>
                </div>
                <span className="text-[10px] text-slate-500 font-mono">Ordner</span>
              </button>
              {projectFilesCount !== undefined && projectFilesCount > 0 && (
                <button
                  onClick={() => {
                    setShowOpenMenu(false);
                    onOpenProjectFiles?.();
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between border-t border-slate-800/80"
                >
                  <div>
                    <div className="font-medium text-amber-300">Projekt-Dateien ({projectFilesCount})</div>
                    <div className="text-[10px] text-slate-400">Datei wechseln & durchsuchen</div>
                  </div>
                  <span className="text-[10px] text-amber-500 font-mono">Dateien</span>
                </button>
              )}
              {savedProjects && savedProjects.length > 0 && (
                <div className="border-t border-slate-800 mt-1 pt-1">
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 font-mono">
                    Gespeicherte Projekte
                  </div>
                  {savedProjects.slice(0, 5).map((proj) => {
                    const isActive = proj.id === activeProjectId;
                    return (
                      <button
                        key={proj.id}
                        onClick={() => {
                          setShowOpenMenu(false);
                          onOpenSavedProject?.(proj.id);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-slate-800 text-slate-200 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isActive ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                          <span
                            className={`truncate font-medium ${
                              isActive ? 'text-cyan-300' : 'text-slate-200'
                            }`}
                          >
                            {proj.name}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono shrink-0">
                          {proj.fileCount}
                        </span>
                      </button>
                    );
                  })}
                  {savedProjects.length > 5 && (
                    <button
                      onClick={() => {
                        setShowOpenMenu(false);
                        onOpenTemplates();
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-slate-800 text-cyan-400 text-[11px] font-medium"
                    >
                      Alle Projekte anzeigen ({savedProjects.length})...
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Dynamic Libraries Manager */}
        <button
          onClick={onOpenLibraries}
          title="Bibliotheken & Module verwalten"
          className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 active:scale-95 transition-all"
        >
          <BookOpen className="w-4 h-4" />
        </button>

        {/* Templates */}
        <button
          onClick={onOpenTemplates}
          title="Vorlagen & Projekte"
          className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 active:scale-95 transition-all"
        >
          <FolderOpen className="w-4 h-4" />
        </button>

        {/* Console / Log Drawer */}
        <button
          onClick={toggleConsole}
          title="Konsole & Logs"
          className={`p-2 rounded-xl transition-all active:scale-95 relative ${
            hasErrors
              ? 'bg-red-500/20 text-red-400 border border-red-500/40'
              : hasWarnings
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
          }`}
        >
          <Terminal className="w-4 h-4" />
          {hasErrors && (
            <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-500" />
          )}
          {!hasErrors && hasWarnings && (
            <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400" />
          )}
        </button>

        {/* Share & Export */}
        <div className="relative">
          <button
            onClick={() => setShowExportMenu(!showExportMenu)}
            title="Exportieren & Teilen"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 active:scale-95 transition-all"
          >
            <Download className="w-4 h-4" />
          </button>

          {showExportMenu && (
            <div className="absolute right-0 mt-2 w-44 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1 z-50 text-xs">
              <button
                onClick={() => {
                  onExportSTL();
                  setShowExportMenu(false);
                }}
                className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between"
              >
                <span>STL Datei (.stl)</span>
                <span className="text-[10px] text-amber-400 font-mono">3D-Druck</span>
              </button>
              <button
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
                onClick={() => {
                  onExportSCAD();
                  setShowExportMenu(false);
                }}
                className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-200 flex items-center justify-between"
              >
                <span>OpenSCAD (.scad)</span>
                <span className="text-[10px] text-slate-400 font-mono">Code</span>
              </button>
              <div className="h-[1px] bg-slate-800 my-1" />
              <button
                onClick={() => {
                  onShare();
                  setShowExportMenu(false);
                }}
                className="w-full text-left px-3 py-2 hover:bg-slate-800 text-amber-300 flex items-center gap-2"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Teilen / Slicer</span>
              </button>
            </div>
          )}
        </div>

        {/* Big Render Button */}
        <button
          onClick={onRender}
          disabled={isRendering || !isWasmReady}
          title="Rendern (F6)"
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-medium text-xs shadow-md transition-all active:scale-95 ${
            isRendering || !isWasmReady
              ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
              : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow-amber-500/25'
          }`}
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>Render</span>
        </button>
      </div>
    </header>
  );
};
