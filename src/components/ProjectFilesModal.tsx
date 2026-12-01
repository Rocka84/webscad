import React, { useState, useMemo } from 'react';
import {
  X,
  Search,
  FileCode,
  Sliders,
  Box,
  FileText,
  CheckCircle2,
  FolderTree,
  FolderOpen,
  Trash2,
  Upload,
  ArrowRight
} from 'lucide-react';
import {
  ProjectFileContent,
  findCompanionPresetJson,
  getFileByteLength
} from '../services/projectUtils';

interface ProjectFilesModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectFiles: Record<string, ProjectFileContent>;
  activeFilePath?: string;
  onSelectFile: (path: string) => void;
  onImportPresetFile?: (path: string, content: string) => void;
  onClearProjectFiles: () => void;
  onOpenFolderClick: () => void;
  onOpenFileClick: () => void;
  projectTitle?: string;
  onSwitchProject?: () => void;
}

type FileFilter = 'all' | 'scad' | 'json' | 'other';

export const ProjectFilesModal: React.FC<ProjectFilesModalProps> = ({
  isOpen,
  onClose,
  projectFiles,
  activeFilePath,
  onSelectFile,
  onImportPresetFile,
  onClearProjectFiles,
  onOpenFolderClick,
  onOpenFileClick,
  projectTitle,
  onSwitchProject
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<FileFilter>('scad');

  const fileEntries = useMemo(() => {
    return Object.entries(projectFiles).map(([path, content]) => {
      const isScad = /\.scad$/i.test(path);
      const isJson = /\.json$/i.test(path);
      const isStl = /\.(stl|3mf|amf|off|obj)$/i.test(path);
      const type: FileFilter = isScad ? 'scad' : isJson ? 'json' : 'other';

      const lastSlash = path.lastIndexOf('/');
      const dir = lastSlash >= 0 ? path.substring(0, lastSlash + 1) : '';
      const name = lastSlash >= 0 ? path.substring(lastSlash + 1) : path;
      const sizeKb = (getFileByteLength(content) / 1024).toFixed(1);

      let profileCount = 0;
      if (isScad) {
        const companion = findCompanionPresetJson(path, projectFiles);
        if (companion) {
          profileCount = Object.keys(companion.parameterSets).length;
        }
      }

      return {
        path,
        dir,
        name,
        sizeKb,
        type,
        isScad,
        isJson,
        isStl,
        isTopLevel: !dir,
        profileCount,
        content
      };
    });
  }, [projectFiles]);

  const counts = useMemo(() => {
    let scad = 0;
    let json = 0;
    let other = 0;
    for (const f of fileEntries) {
      if (f.type === 'scad') scad++;
      else if (f.type === 'json') json++;
      else other++;
    }
    return { all: fileEntries.length, scad, json, other };
  }, [fileEntries]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fileEntries
      .filter((f) => {
        if (filter !== 'all' && f.type !== filter) return false;
        if (!q) return true;
        return f.path.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        // Active file first
        if (a.path === activeFilePath) return -1;
        if (b.path === activeFilePath) return 1;
        // Then SCAD files before other files
        if (a.isScad && !b.isScad) return -1;
        if (!a.isScad && b.isScad) return 1;
        // Top-level files before subfolder files
        if (a.isTopLevel && !b.isTopLevel) return -1;
        if (!a.isTopLevel && b.isTopLevel) return 1;
        // Then alphabetically
        return a.path.localeCompare(b.path);
      });
  }, [fileEntries, filter, searchQuery, activeFilePath]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
              <FolderTree className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-100">Projekt-Dateien</span>
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                  {counts.all} Dateien
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate max-w-[280px] sm:max-w-md">
                {projectTitle
                  ? `Projekt: ${projectTitle}`
                  : 'Wähle eine Datei aus, um sie im Editor zu bearbeiten & zu rendern'}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Filter Bar */}
        <div className="p-3 border-b border-slate-800/80 bg-slate-950/30 flex flex-col sm:flex-row gap-2 shrink-0">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Datei suchen (z. B. lid, gear, sub/)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-800/90 text-xs text-slate-100 pl-9 pr-8 py-2 rounded-xl border border-slate-700/60 focus:outline-none focus:border-amber-400"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0 scrollbar-none shrink-0">
            <button
              onClick={() => setFilter('scad')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1 ${
                filter === 'scad'
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <span>.scad</span>
              <span className="text-[10px] opacity-80">({counts.scad})</span>
            </button>
            <button
              onClick={() => setFilter('all')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1 ${
                filter === 'all'
                  ? 'bg-cyan-500 text-slate-950 font-bold'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <span>Alle</span>
              <span className="text-[10px] opacity-80">({counts.all})</span>
            </button>
            {counts.json > 0 && (
              <button
                onClick={() => setFilter('json')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1 ${
                  filter === 'json'
                    ? 'bg-purple-500 text-slate-950 font-bold'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <span>.json</span>
                <span className="text-[10px] opacity-80">({counts.json})</span>
              </button>
            )}
            {counts.other > 0 && (
              <button
                onClick={() => setFilter('other')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1 ${
                  filter === 'other'
                    ? 'bg-slate-600 text-slate-100 font-bold'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <span>Andere</span>
                <span className="text-[10px] opacity-80">({counts.other})</span>
              </button>
            )}
          </div>
        </div>

        {/* File List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5 divide-y divide-slate-800/40">
          {filteredFiles.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-xs flex flex-col items-center gap-2">
              <FolderOpen className="w-8 h-8 opacity-40" />
              <span>Keine Dateien für diesen Filter gefunden</span>
            </div>
          ) : (
            filteredFiles.map((file) => {
              const isActive = file.path === activeFilePath;
              return (
                <div
                  key={file.path}
                  onClick={() => {
                    if (file.isScad) {
                      onSelectFile(file.path);
                      onClose();
                    }
                  }}
                  className={`pt-1.5 first:pt-0 group flex items-center justify-between p-2 rounded-xl transition-all cursor-pointer ${
                    isActive
                      ? 'bg-amber-500/15 border border-amber-500/40'
                      : file.isScad
                      ? 'hover:bg-slate-800/80 border border-transparent'
                      : 'hover:bg-slate-800/40 border border-transparent cursor-default'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1 pr-2">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        isActive
                          ? 'bg-amber-500 text-slate-950'
                          : file.isScad
                          ? 'bg-amber-500/20 text-amber-400'
                          : file.isJson
                          ? 'bg-purple-500/20 text-purple-400'
                          : file.isStl
                          ? 'bg-blue-500/20 text-blue-400'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {file.isScad ? (
                        <FileCode className="w-3.5 h-3.5" />
                      ) : file.isJson ? (
                        <Sliders className="w-3.5 h-3.5" />
                      ) : file.isStl ? (
                        <Box className="w-3.5 h-3.5" />
                      ) : (
                        <FileText className="w-3.5 h-3.5" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 truncate">
                        {file.dir && (
                          <span className="text-[11px] text-slate-500 font-mono truncate">
                            {file.dir}
                          </span>
                        )}
                        <span
                          className={`text-xs font-mono font-medium truncate ${
                            isActive
                              ? 'text-amber-300 font-bold'
                              : file.isScad
                              ? 'text-slate-200 group-hover:text-amber-300'
                              : 'text-slate-300'
                          }`}
                        >
                          {file.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-slate-500 font-mono">
                        <span>{file.sizeKb} KB</span>
                        {file.profileCount > 0 && (
                          <span className="text-purple-300 bg-purple-500/15 border border-purple-500/30 px-1.5 py-0.2 rounded">
                            🎛️ {file.profileCount} Profile
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions / Status */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isActive ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-semibold flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Aktiv</span>
                      </span>
                    ) : file.isScad ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectFile(file.path);
                          onClose();
                        }}
                        className="px-2.5 py-1 bg-slate-800 group-hover:bg-amber-500 group-hover:text-slate-950 text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                      >
                        <span>Öffnen</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ) : file.isJson && typeof file.content === 'string' && onImportPresetFile ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (typeof file.content === 'string') {
                            onImportPresetFile(file.path, file.content);
                          }
                          onClose();
                        }}
                        className="px-2.5 py-1 bg-purple-500/20 hover:bg-purple-500 hover:text-slate-950 text-purple-300 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                      >
                        <span>Profile importieren</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            {onSwitchProject && (
              <button
                onClick={() => {
                  onClose();
                  onSwitchProject();
                }}
                title="Gespeicherte Projekte öffnen & wechseln"
                className="px-2.5 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 text-xs flex items-center gap-1.5 transition-colors font-medium"
              >
                <FolderTree className="w-3.5 h-3.5" />
                <span>Projekte</span>
              </button>
            )}
            <button
              onClick={() => {
                onClose();
                onOpenFolderClick();
              }}
              title="Anderen Ordner öffnen"
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-slate-100 text-xs flex items-center gap-1.5 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
              <span>Ordner</span>
            </button>
            <button
              onClick={() => {
                onClose();
                onOpenFileClick();
              }}
              title="ZIP oder Einzeldatei öffnen"
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-slate-100 text-xs flex items-center gap-1.5 transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span>ZIP / Datei</span>
            </button>
            {counts.all > 0 && (
              <button
                onClick={() => {
                  if (confirm('Aktuelles Projekt aus dem Speicher entfernen?')) {
                    onClearProjectFiles();
                    onClose();
                  }
                }}
                title="Aktuelles Projekt aus dem Speicher entfernen"
                className="p-1.5 rounded-xl hover:bg-red-500/20 text-slate-500 hover:text-red-400 transition-colors ml-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-xl font-medium transition-colors"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};
