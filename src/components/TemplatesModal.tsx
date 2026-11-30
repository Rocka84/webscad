import React from 'react';
import { X, FileCode, Plus, Sparkles, Upload, FolderPlus, BookOpen } from 'lucide-react';
import { TEMPLATES, Template } from '../data/templates';

interface TemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTemplate: (t: Template) => void;
  onNewProject: () => void;
  onOpenFileClick: () => void;
  onOpenFolderClick: () => void;
  onOpenLibraries: () => void;
}

export const TemplatesModal: React.FC<TemplatesModalProps> = ({
  isOpen,
  onClose,
  onSelectTemplate,
  onNewProject,
  onOpenFileClick,
  onOpenFolderClick,
  onOpenLibraries
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>Vorlagen & Projekte</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-slate-800 text-slate-400 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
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
