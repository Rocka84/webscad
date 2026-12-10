import React, { useState, useMemo } from 'react';
import {
  X,
  Plus,
  Search,
  Cloud,
  HardDrive,
  RefreshCw,
  Settings,
  Download,
  ArrowLeftRight,
  Pencil,
  Copy,
  Trash2,
  FolderPlus,
  Upload,
  FileCode,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  BookOpen,
  Check,
  Loader2,
  FolderTree,
  GitBranch,
  Link2,
  FolderGit2,
  Share2
} from 'lucide-react';
import { GitHubIcon } from './GitHubIcon';
import { TEMPLATES, Template } from '../data/templates';
import { ProjectStorageType } from '../services/libraryStorage';
import { ProjectListItem } from '../services/projectRepository';
import { DriveAuthState, GoogleDriveConfig } from '../services/googleDrive';
import { GitHubAuthState } from '../services/githubClient';
import { isGitHubProjectDirty } from '../services/gitUtils';

interface ProjectsHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: ProjectListItem[];
  activeProjectId: string;
  driveConfig: GoogleDriveConfig;
  driveAuth: DriveAuthState;
  githubAuth: GitHubAuthState;
  isDiscoveringDrive: boolean;
  loadingProjectId: string | null;
  transferMessage: string | null;
  onRefreshProjects: () => Promise<void> | void;
  onOpenProject: (item: ProjectListItem) => Promise<void> | void;
  onCreateBlankProject: (name: string, storageType: ProjectStorageType) => Promise<void> | void;
  onCreateTemplateProject: (
    template: Template,
    name: string,
    storageType: ProjectStorageType
  ) => Promise<void> | void;
  onImportFilesForNewProject: (storageType: ProjectStorageType) => void;
  onImportFolderForNewProject: (storageType: ProjectStorageType) => void;
  onExportProjectZip: (item: ProjectListItem) => Promise<void> | void;
  onOpenMoveModal: (item: ProjectListItem) => void;
  onRenameProject: (item: ProjectListItem, newName: string) => Promise<void> | void;
  onDuplicateProject: (item: ProjectListItem) => Promise<void> | void;
  onDeleteProject: (item: ProjectListItem) => Promise<void> | void;
  onOpenDriveSettings: () => void;
  onOpenGitHubSettings: () => void;
  onOpenGitHubImport: () => void;
  onOpenGitHubLink: (item: ProjectListItem) => void;
  onOpenGitHubSync: (item: ProjectListItem) => void;
  onShareProject?: (item: ProjectListItem) => void;
  onOpenLibraries: () => void;
}

type StorageFilter = 'all' | 'browser' | 'gdrive' | 'github';
type NewStartKind = 'blank' | 'template' | 'folder' | 'file' | 'github';

function formatRelativeTime(ts: number): string {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'gerade eben';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `vor ${diffMin} Min.`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `vor ${diffHours} Std.`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `vor ${diffDays} T.`;
  return new Date(ts).toLocaleDateString('de-DE');
}

export const ProjectsHubModal: React.FC<ProjectsHubModalProps> = ({
  isOpen,
  onClose,
  projects,
  activeProjectId,
  driveConfig,
  driveAuth,
  githubAuth,
  isDiscoveringDrive,
  loadingProjectId,
  transferMessage,
  onRefreshProjects,
  onOpenProject,
  onCreateBlankProject,
  onCreateTemplateProject,
  onImportFilesForNewProject,
  onImportFolderForNewProject,
  onExportProjectZip,
  onOpenMoveModal,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenDriveSettings,
  onOpenGitHubSettings,
  onOpenGitHubImport,
  onOpenGitHubLink,
  onOpenGitHubSync,
  onShareProject,
  onOpenLibraries
}) => {
  const [filter, setFilter] = useState<StorageFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreatePanel, setShowCreatePanel] = useState(false);

  // Create form state
  const [newName, setNewName] = useState('');
  const [newStorage, setNewStorage] = useState<ProjectStorageType>('browser');
  const [startKind, setStartKind] = useState<NewStartKind>('blank');
  const [selectedTemplateId, setSelectedTemplateId] = useState(TEMPLATES[0].id);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const driveReady = driveAuth.isSignedIn && Boolean(driveConfig.rootFolderId);

  const counts = useMemo(() => {
    let browser = 0;
    let gdrive = 0;
    let github = 0;
    for (const p of projects) {
      if (p.storageType === 'gdrive') gdrive++;
      else if (p.storageType === 'github') github++;
      else browser++;
    }
    return { all: projects.length, browser, gdrive, github };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (filter !== 'all' && p.storageType !== filter) return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !(p.github && `${p.github.owner}/${p.github.repo}`.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [projects, filter, searchQuery]);

  if (!isOpen) return null;

  const selectedTemplate =
    TEMPLATES.find((t) => t.id === selectedTemplateId) || TEMPLATES[0];

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (startKind === 'github') {
      setShowCreatePanel(false);
      onClose();
      onOpenGitHubImport();
      return;
    }

    if (newStorage === 'gdrive' && !driveReady) {
      setCreateError('Bitte zuerst Google Drive verbinden & einen Basisordner auswählen.');
      return;
    }

    if (startKind === 'folder') {
      setShowCreatePanel(false);
      onClose();
      onImportFolderForNewProject(newStorage);
      return;
    }

    if (startKind === 'file') {
      setShowCreatePanel(false);
      onClose();
      onImportFilesForNewProject(newStorage);
      return;
    }

    const fallbackName =
      startKind === 'template'
        ? selectedTemplate.name.replace(/\s+/g, '')
        : `Projekt_${new Date().toISOString().slice(5, 10)}`;
    const finalName = newName.trim() || fallbackName;

    setIsCreating(true);
    try {
      if (startKind === 'blank') {
        await onCreateBlankProject(finalName, newStorage);
      } else {
        await onCreateTemplateProject(selectedTemplate, finalName, newStorage);
      }
      setNewName('');
      setShowCreatePanel(false);
      onClose();
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Projekt konnte nicht erstellt werden.');
    } finally {
      setIsCreating(false);
    }
  };

  const renderSyncBadge = (proj: ProjectListItem) => {
    if (proj.storageType === 'github' && proj.github) {
      const gh = proj.github;
      const uncommitted = gh.uncommittedCount || 0;
      const unpushed = gh.unpushedCount || 0;
      if (proj.syncStatus === 'conflict' || gh.remoteState === 'diverged') {
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 text-[10px] inline-flex items-center gap-0.5">
            <AlertTriangle className="w-2.5 h-2.5" />
            <span>Konflikt</span>
          </span>
        );
      }
      if (uncommitted > 0 || unpushed > 0) {
        const parts: string[] = [];
        if (uncommitted > 0) parts.push(`${uncommitted} geändert`);
        if (unpushed > 0) parts.push(`↑${unpushed} nicht gepusht`);
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
            {parts.join(' • ')}
          </span>
        );
      }
      if (gh.remoteState === 'behind') {
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px]">
            ↓{gh.remoteBehindBy || 1} Remote
          </span>
        );
      }
      return (
        <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px]">
          Synchron
        </span>
      );
    }

    if (proj.storageType !== 'gdrive') return null;
    if (proj.isRemoteOnly) {
      return (
        <span className="px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[10px]">
          Nur in Cloud
        </span>
      );
    }
    switch (proj.syncStatus) {
      case 'dirty':
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
            Änderungen lokal
          </span>
        );
      case 'syncing':
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px]">
            Synchronisiert...
          </span>
        );
      case 'conflict':
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 text-[10px] inline-flex items-center gap-0.5">
            <AlertTriangle className="w-2.5 h-2.5" />
            <span>Konflikt</span>
          </span>
        );
      case 'error':
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 text-[10px]">
            Sync-Fehler
          </span>
        );
      default:
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px]">
            Synchronisiert
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <FolderTree className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-100">Projekt-Hub</div>
              <div className="text-[11px] text-slate-400">
                Projekte anlegen, öffnen, als .zip exportieren &amp; verschieben
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setShowCreatePanel((prev) => !prev);
                setCreateError(null);
              }}
              className="h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Neues Projekt</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-xl flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Google Drive Connection Bar */}
        <div className="px-4 py-2.5 bg-slate-950/60 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Cloud
              className={`w-4 h-4 shrink-0 ${
                driveReady
                  ? 'text-cyan-400'
                  : driveAuth.isSignedIn
                  ? 'text-amber-400'
                  : 'text-slate-500'
              }`}
            />
            {driveReady ? (
              <div className="min-w-0">
                <span className="text-slate-200 font-medium truncate">
                  {driveAuth.user?.email || 'Google Drive verbunden'}
                </span>
                <span className="text-slate-500 mx-1.5">•</span>
                <span className="text-cyan-300 font-mono text-[11px]">
                  /{driveConfig.rootFolderName || 'Basisordner'}
                </span>
              </div>
            ) : driveAuth.isSignedIn ? (
              <span className="text-amber-300 font-medium">
                Verbunden — bitte Basisordner auswählen
              </span>
            ) : (
              <span className="text-slate-400">
                Google Drive nicht verbunden (nur Browser-Speicher aktiv)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {driveReady && (
              <button
                type="button"
                onClick={() => onRefreshProjects()}
                disabled={isDiscoveringDrive}
                title="Google-Drive-Ordner aktualisieren"
                className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isDiscoveringDrive ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">Drive aktualisieren</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDriveSettings();
              }}
              className={`h-8 px-2.5 rounded-lg flex items-center gap-1.5 transition-colors font-medium ${
                driveReady
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  : 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{driveReady ? 'Einstellungen' : 'Drive einrichten'}</span>
            </button>
          </div>
        </div>

        {/* GitHub Connection Bar */}
        <div className="px-4 py-2 bg-slate-950/40 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <GitHubIcon
              className={`w-4 h-4 shrink-0 ${
                githubAuth.isSignedIn ? 'text-emerald-400' : 'text-slate-400'
              }`}
            />
            {githubAuth.isSignedIn && githubAuth.user ? (
              <div className="min-w-0">
                <span className="text-slate-200 font-medium truncate">GitHub verbunden:</span>
                <span className="text-emerald-300 font-mono text-[11px] ml-1.5">
                  @{githubAuth.user.login}
                </span>
              </div>
            ) : (
              <span className="text-slate-400 truncate">
                GitHub nicht angemeldet (öffentliche Repos ohne Token importierbar)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGitHubImport();
              }}
              className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 flex items-center gap-1.5 transition-colors font-medium"
            >
              <FolderGit2 className="w-3.5 h-3.5" />
              <span>Repo importieren</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGitHubSettings();
              }}
              className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1.5 transition-colors font-medium"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{githubAuth.isSignedIn ? 'Token' : 'GitHub einrichten'}</span>
            </button>
          </div>
        </div>

        {/* Transfer progress banner */}
        {(loadingProjectId || transferMessage) && (
          <div className="px-4 py-2 bg-cyan-500/15 border-b border-cyan-500/30 flex items-center gap-2 text-xs text-cyan-200 shrink-0">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
            <span className="truncate">{transferMessage || 'Projekt wird geladen...'}</span>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Expandable Create New Project Form */}
          {showCreatePanel && (
            <form
              onSubmit={handleCreateSubmit}
              className="p-3.5 rounded-2xl bg-slate-950/80 border border-amber-500/30 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-300 font-mono">
                  Neues Projekt anlegen
                </span>
                <button
                  type="button"
                  onClick={() => setShowCreatePanel(false)}
                  className="text-slate-500 hover:text-slate-300 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Projektname</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={
                      startKind === 'template'
                        ? selectedTemplate.name.replace(/\s+/g, '')
                        : 'z. B. Gehaeuse_V2'
                    }
                    className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl px-3 text-xs text-slate-100 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Speicherort</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNewStorage('browser')}
                      className={`h-9 px-2.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
                        newStorage === 'browser'
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                          : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      <span>Browser</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewStorage('gdrive')}
                      className={`h-9 px-2.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
                        newStorage === 'gdrive'
                          ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                          : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      <span>Drive</span>
                    </button>
                  </div>
                </div>
              </div>

              {newStorage === 'gdrive' && !driveReady && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 text-[11px] text-amber-200">
                  <span>Für Google-Drive-Projekte bitte zuerst anmelden &amp; Basisordner wählen.</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDriveSettings();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold shrink-0"
                  >
                    Einrichten
                  </button>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Startinhalt</label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setStartKind('blank')}
                    className={`h-9 px-2 rounded-xl border font-medium flex items-center justify-center gap-1 ${
                      startKind === 'blank'
                        ? 'bg-slate-800 border-amber-400/60 text-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <FileCode className="w-3.5 h-3.5" />
                    <span>Leer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartKind('template')}
                    className={`h-9 px-2 rounded-xl border font-medium flex items-center justify-center gap-1 ${
                      startKind === 'template'
                        ? 'bg-slate-800 border-amber-400/60 text-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Vorlage</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartKind('folder')}
                    className={`h-9 px-2 rounded-xl border font-medium flex items-center justify-center gap-1 ${
                      startKind === 'folder'
                        ? 'bg-slate-800 border-cyan-400/60 text-cyan-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>Ordner</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartKind('file')}
                    className={`h-9 px-2 rounded-xl border font-medium flex items-center justify-center gap-1 ${
                      startKind === 'file'
                        ? 'bg-slate-800 border-cyan-400/60 text-cyan-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>ZIP / Datei</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartKind('github')}
                    className={`col-span-2 sm:col-span-1 h-9 px-2 rounded-xl border font-medium flex items-center justify-center gap-1 ${
                      startKind === 'github'
                        ? 'bg-slate-800 border-emerald-400/60 text-emerald-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <GitHubIcon className="w-3.5 h-3.5" />
                    <span>GitHub-Repo</span>
                  </button>
                </div>
              </div>

              {startKind === 'template' && (
                <div className="space-y-1.5">
                  {TEMPLATES.map((tmpl) => (
                    <button
                      key={tmpl.id}
                      type="button"
                      onClick={() => setSelectedTemplateId(tmpl.id)}
                      className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                        selectedTemplateId === tmpl.id
                          ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">{tmpl.name}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {tmpl.description}
                        </div>
                      </div>
                      {selectedTemplateId === tmpl.id && (
                        <Check className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
              )}

              {createError && (
                <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">
                  {createError}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreatePanel(false)}
                  className="h-9 px-3 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="h-9 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isCreating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {startKind === 'github'
                      ? 'GitHub-Repo wählen...'
                      : startKind === 'folder'
                      ? 'Ordner auswählen...'
                      : startKind === 'file'
                      ? 'ZIP / Datei wählen...'
                      : 'Projekt erstellen'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* Filter & Search Bar */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="flex items-center gap-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800 shrink-0 overflow-x-auto">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  filter === 'all'
                    ? 'bg-slate-800 text-slate-100 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Alle ({counts.all})
              </button>
              <button
                type="button"
                onClick={() => setFilter('browser')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                  filter === 'browser'
                    ? 'bg-amber-500/20 text-amber-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <HardDrive className="w-3 h-3" />
                <span>Browser ({counts.browser})</span>
              </button>
              <button
                type="button"
                onClick={() => setFilter('gdrive')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                  filter === 'gdrive'
                    ? 'bg-cyan-500/20 text-cyan-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Cloud className="w-3 h-3" />
                <span>Drive ({counts.gdrive})</span>
              </button>
              <button
                type="button"
                onClick={() => setFilter('github')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                  filter === 'github'
                    ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <GitHubIcon className="w-3 h-3" />
                <span>GitHub ({counts.github})</span>
              </button>
            </div>

            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Projekt filtern..."
                className="w-full h-9 bg-slate-950/70 border border-slate-800 focus:border-amber-400 rounded-xl pl-9 pr-7 text-xs text-slate-200 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Project Cards */}
          <div className="space-y-2">
            {filteredProjects.length === 0 ? (
              <div className="py-10 text-center space-y-2 text-xs text-slate-500">
                <FolderTree className="w-8 h-8 mx-auto opacity-40" />
                <div>Keine Projekte für diesen Filter gefunden</div>
              </div>
            ) : (
              filteredProjects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                const isGDrive = proj.storageType === 'gdrive';
                const isGitHub = proj.storageType === 'github';
                const isRenaming = renamingId === proj.id;

                return (
                  <div
                    key={proj.id}
                    onClick={() => {
                      if (!isRenaming && !loadingProjectId) {
                        onOpenProject(proj);
                      }
                    }}
                    className={`p-3 rounded-2xl border transition-all ${
                      isRenaming ? 'cursor-default' : 'cursor-pointer'
                    } ${
                      isActive
                        ? 'bg-amber-500/10 border-amber-500/40'
                        : 'bg-slate-800/45 hover:bg-slate-800/80 border-slate-800'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                            isGDrive
                              ? 'bg-cyan-500/20 text-cyan-300'
                              : isGitHub
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : isActive
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-800 text-amber-400'
                          }`}
                        >
                          {isGDrive ? (
                            <Cloud className="w-4 h-4" />
                          ) : isGitHub ? (
                            <GitHubIcon className="w-4 h-4" />
                          ) : (
                            <HardDrive className="w-4 h-4" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          {isRenaming ? (
                            <form
                              onClick={(e) => e.stopPropagation()}
                              onSubmit={async (e) => {
                                e.preventDefault();
                                if (renameValue.trim() && renameValue.trim() !== proj.name) {
                                  await onRenameProject(proj, renameValue.trim());
                                }
                                setRenamingId(null);
                              }}
                              className="flex items-center gap-1.5"
                            >
                              <input
                                type="text"
                                autoFocus
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                className="flex-1 min-w-0 h-8 bg-slate-950 border border-amber-400 rounded-lg px-2 text-xs text-slate-100 focus:outline-none"
                              />
                              <button
                                type="submit"
                                className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center shrink-0"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingId(null)}
                                className="w-8 h-8 rounded-lg bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </form>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-sm font-semibold truncate ${
                                  isActive ? 'text-amber-200' : 'text-slate-100'
                                }`}
                              >
                                {proj.name}
                              </span>
                              {isActive && (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold inline-flex items-center gap-0.5">
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                  <span>Aktiv</span>
                                </span>
                              )}
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium border ${
                                  isGDrive
                                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                                    : isGitHub
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : 'bg-slate-800 text-slate-300 border-slate-700'
                                }`}
                              >
                                {isGDrive
                                  ? 'Google Drive'
                                  : isGitHub && proj.github
                                  ? `${proj.github.owner}/${proj.github.repo} @ ${proj.github.branch}`
                                  : isGitHub
                                  ? 'GitHub'
                                  : 'Browser'}
                              </span>
                              {renderSyncBadge(proj)}
                            </div>
                          )}

                          <div className="text-[11px] text-slate-400 font-mono truncate">
                            {proj.isRemoteOnly
                              ? 'Zum Öffnen oder Exportieren antippen'
                              : `${proj.fileCount} ${
                                  proj.fileCount === 1 ? 'Datei' : 'Dateien'
                                } (${proj.scadCount} .scad)`}
                            {proj.activeFilePath ? ` • ${proj.activeFilePath}` : ''}
                            {proj.updatedAt ? ` • ${formatRelativeTime(proj.updatedAt)}` : ''}
                          </div>
                        </div>
                      </div>

                      {/* Project Action Buttons */}
                      <div
                        className="flex items-center gap-1 shrink-0 self-end sm:self-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {onShareProject && (
                          <button
                            type="button"
                            onClick={() => onShareProject(proj)}
                            title="Projekt-Link teilen"
                            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-cyan-500/20 text-cyan-300 flex items-center justify-center transition-colors"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                        )}
                        {isGitHub ? (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenGitHubSync(proj);
                            }}
                            title="Git-Status, Commit, Push & Pull"
                            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center transition-colors"
                          >
                            <GitBranch className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenGitHubLink(proj);
                            }}
                            title="Mit GitHub-Repository verknüpfen"
                            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center transition-colors"
                          >
                            <Link2 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onExportProjectZip(proj)}
                          title="Als .zip exportieren"
                          className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 flex items-center justify-center transition-colors"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenMoveModal(proj)}
                          title={
                            isGDrive
                              ? 'In Browser-Speicher verschieben'
                              : isGitHub
                              ? 'In Browser / Google Drive verschieben'
                              : 'Nach Google Drive verschieben'
                          }
                          className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 flex items-center justify-center transition-colors"
                        >
                          <ArrowLeftRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(proj.id);
                            setRenameValue(proj.name);
                          }}
                          title="Projekt umbenennen"
                          className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateProject(proj)}
                          title="Projekt duplizieren"
                          className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const dirtyWarn =
                              isGitHub && isGitHubProjectDirty(proj)
                                ? '\n\nACHTUNG: Es gibt noch uncommittete Änderungen oder noch nicht gepushte Commits, die dabei lokal verloren gehen!'
                                : '';
                            const msg = isGDrive
                              ? `Google-Drive-Projekt "${proj.name}" in den Google-Drive-Papierkorb verschieben und lokalen Cache entfernen?`
                              : isGitHub
                              ? `Nur die lokale Browser-Kopie von "${proj.name}" löschen? Das GitHub-Repository (${proj.github?.owner}/${proj.github?.repo}) bleibt vollständig erhalten.${dirtyWarn}`
                              : `Projekt "${proj.name}" wirklich dauerhaft aus dem Browser-Speicher löschen?`;
                            if (confirm(msg)) {
                              onDeleteProject(proj);
                            }
                          }}
                          title="Projekt löschen"
                          className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-red-500/20 text-slate-400 hover:text-red-400 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onImportFolderForNewProject('browser');
              }}
              className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Ordner</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onImportFilesForNewProject('browser');
              }}
              className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>ZIP / Datei</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLibraries();
              }}
              title="Bibliotheken & Schriftarten verwalten"
              className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <BookOpen className="w-4 h-4 text-indigo-400" />
              <span className="hidden sm:inline">Bibliotheken</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};
