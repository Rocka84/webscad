import React from 'react';
import {
  X,
  FileCode,
  Plus,
  Sparkles,
  Upload,
  FolderPlus,
  BookOpen,
  FolderTree,
  Archive,
  Trash2,
  CheckCircle2
} from 'lucide-react';
import { TEMPLATES, Template } from '../data/templates';
import { SavedProjectMeta } from '../services/libraryStorage';

interface TemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTemplate: (t: Template) => void;
  onNewProject: () => void;
  onOpenFileClick: () => void;
  onOpenFolderClick: () => void;
  onOpenLibraries: () => void;
  savedProjects: SavedProjectMeta[];
  activeProjectId: string;
  onOpenSavedProject: (projectId: string) => void;
  onDeleteSavedProject: (projectId: string) => void;
}

export const TemplatesModal: React.FC<TemplatesModalProps> = ({
  isOpen,
  onClose,
  onSelectTemplate,
  onNewProject,
  onOpenFileClick,
  onOpenFolderClick,
  onOpenLibraries,
  savedProjects,
  activeProjectId,
  onOpenSavedProject,
  onDeleteSavedProject
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>Vorlagen & Projekte</span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-slate-800 text-slate-400 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* Persistently Saved Multi-File Projects */}
          {savedProjects.length > 0 && (
            <div className="space-y-2 pb-2 border-b border-slate-800/80">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-cyan-300 uppercase tracking-wider font-mono">
                  Gespeicherte Projekte ({savedProjects.length})
                </span>
                <span className="text-[10px] text-slate-500">Offline in IndexedDB</span>
              </div>

              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                {savedProjects.map((proj) => {
                  const isActive = proj.id === activeProjectId;
                  return (
                    <div
                      key={proj.id}
                      onClick={() => {
                        onOpenSavedProject(proj.id);
                        onClose();
                      }}
                      className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer group ${
                        isActive
                          ? 'bg-cyan-500/15 border-cyan-500/40'
                          : 'bg-slate-800/60 hover:bg-slate-800 border-slate-700/60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-cyan-500 text-slate-950'
                              : proj.kind === 'folder'
                              ? 'bg-cyan-500/20 text-cyan-400'
                              : proj.kind === 'zip'
                              ? 'bg-amber-500/20 text-amber-400'
                              : 'bg-slate-700/70 text-slate-300'
                          }`}
                        >
                          {proj.kind === 'folder' ? (
                            <FolderTree className="w-4 h-4" />
                          ) : proj.kind === 'zip' ? (
                            <Archive className="w-4 h-4" />
                          ) : (
                            <FileCode className="w-4 h-4" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-sm font-medium truncate ${
                                isActive
                                  ? 'text-cyan-200 font-semibold'
                                  : 'text-slate-100 group-hover:text-cyan-200'
                              }`}
                            >
                              {proj.name}
                            </span>
                            {isActive && (
                              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-semibold flex items-center gap-0.5 shrink-0">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                <span>Aktiv</span>
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono truncate">
                            {proj.fileCount} {proj.fileCount === 1 ? 'Datei' : 'Dateien'} ({proj.scadCount}{' '}
                            .scad)
                            {proj.activeFilePath ? ` • ${proj.activeFilePath}` : ''}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (
                            confirm(
                              `Gespeichertes Projekt "${proj.name}" wirklich aus dem Browser-Speicher löschen?`
                            )
                          ) {
                            onDeleteSavedProject(proj.id);
                          }
                        }}
                        title={`Projekt "${proj.name}" löschen`}
                        className="w-9 h-9 rounded-lg hover:bg-red-500/20 text-slate-500 hover:text-red-400 flex items-center justify-center shrink-0 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Open local file or ZIP (Google Drive) */}
          <button
            onClick={() => {
              onClose();
              onOpenFileClick();
            }}
            className="w-full p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-amber-500/30 text-left flex items-center gap-3 transition-colors group"
          >
            <div className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-medium text-amber-300">.scad oder .zip öffnen</div>
              <div className="text-xs text-slate-400">Vom Rechner oder Google Drive</div>
            </div>
          </button>

          {/* Open local Folder */}
          <button
            onClick={() => {
              onClose();
              onOpenFolderClick();
            }}
            className="w-full p-3 rounded-xl bg-slate-800/50 hover:bg-slate-800 border border-slate-700/60 text-left flex items-center gap-3 transition-colors group"
          >
            <div className="w-9 h-9 rounded-lg bg-cyan-500/20 text-cyan-400 flex items-center justify-center group-hover:scale-105 transition-transform">
              <FolderPlus className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-medium text-slate-200">Projektordner öffnen</div>
              <div className="text-xs text-slate-400">Ordner mit allen relativen Unterdateien</div>
            </div>
          </button>

          {/* Libraries Manager */}
          <button
            onClick={() => {
              onClose();
              onOpenLibraries();
            }}
            className="w-full p-3 rounded-xl bg-slate-800/50 hover:bg-slate-800 border border-slate-700/60 text-left flex items-center gap-3 transition-colors group"
          >
            <div className="w-9 h-9 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center group-hover:scale-105 transition-transform">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-medium text-slate-200">Bibliotheken & Module</div>
              <div className="text-xs text-slate-400">Community-Libs (Chamfers, BOSL2) verwalten</div>
            </div>
          </button>

          {/* New Blank Project */}
          <button
            onClick={() => {
              onNewProject();
              onClose();
            }}
            className="w-full p-3 rounded-xl bg-slate-800/30 hover:bg-slate-800/60 border border-slate-800 text-left flex items-center gap-3 transition-colors group"
          >
            <div className="w-9 h-9 rounded-lg bg-slate-700/40 text-slate-400 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Plus className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-medium text-slate-300">Neues leeres Projekt</div>
              <div className="text-xs text-slate-500">Leere .scad Datei starten</div>
            </div>
          </button>

          <div className="text-xs font-semibold text-slate-400 px-1 pt-2 uppercase tracking-wider font-mono">
            Beispiel-Vorlagen
          </div>

          {TEMPLATES.map((tmpl) => (
            <button
              key={tmpl.id}
              onClick={() => {
                onSelectTemplate(tmpl);
                onClose();
              }}
              className="w-full p-3 rounded-xl bg-slate-950/50 hover:bg-slate-800/60 border border-slate-800 text-left flex items-start gap-3 transition-colors group"
            >
              <div className="w-8 h-8 rounded-lg bg-slate-800 text-amber-400 flex items-center justify-center shrink-0 mt-0.5 group-hover:bg-amber-500/20 transition-colors">
                <FileCode className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-medium text-slate-200">{tmpl.name}</div>
                <div className="text-xs text-slate-400 mt-0.5">{tmpl.description}</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
