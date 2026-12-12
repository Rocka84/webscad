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
import { getLocalizedTemplates, Template } from '../data/templates';
import { formatRelativeTime } from '../i18n';
import { useI18n } from '../i18n/useI18n';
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
  const { t, tPlural, locale } = useI18n();
  const templates = useMemo(() => getLocalizedTemplates(locale), [locale]);
  const [filter, setFilter] = useState<StorageFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreatePanel, setShowCreatePanel] = useState(false);

  // Create form state
  const [newName, setNewName] = useState('');
  const [newStorage, setNewStorage] = useState<ProjectStorageType>('browser');
  const [startKind, setStartKind] = useState<NewStartKind>('blank');
  const [selectedTemplateId, setSelectedTemplateId] = useState(templates[0].id);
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
    templates.find((item) => item.id === selectedTemplateId) || templates[0];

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
      setCreateError(t('hub.driveRequiredError'));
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
        : `${t('hub.defaultNewProjectPrefix')}_${new Date().toISOString().slice(5, 10)}`;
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
      setCreateError(err instanceof Error ? err.message : t('hub.createError'));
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
            <span>{t('sidebar.statusConflict')}</span>
          </span>
        );
      }
      if (uncommitted > 0 || unpushed > 0) {
        const parts: string[] = [];
        if (uncommitted > 0) parts.push(t('hub.badgeGitModified', { count: uncommitted }));
        if (unpushed > 0) parts.push(t('hub.badgeGitUnpushed', { count: unpushed }));
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
            {parts.join(' • ')}
          </span>
        );
      }
      if (gh.remoteState === 'behind') {
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px]">
            {t('sidebar.statusBehind', { count: gh.remoteBehindBy || 1 })}
          </span>
        );
      }
      return (
        <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px]">
          {t('sidebar.statusSynced')}
        </span>
      );
    }

    if (proj.storageType !== 'gdrive') return null;
    if (proj.isRemoteOnly) {
      return (
        <span className="px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[10px]">
          {t('hub.badgeRemoteOnly')}
        </span>
      );
    }
    switch (proj.syncStatus) {
      case 'dirty':
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
            {t('hub.badgeLocalChanges')}
          </span>
        );
      case 'syncing':
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px]">
            {t('hub.badgeSyncing')}
          </span>
        );
      case 'conflict':
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 text-[10px] inline-flex items-center gap-0.5">
            <AlertTriangle className="w-2.5 h-2.5" />
            <span>{t('sidebar.statusConflict')}</span>
          </span>
        );
      case 'error':
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 text-[10px]">
            {t('sidebar.statusSyncError')}
          </span>
        );
      default:
        return (
          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px]">
            {t('hub.badgeSynced')}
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
              <div className="text-sm font-bold text-slate-100">{t('hub.title')}</div>
              <div className="text-[11px] text-slate-400">
                {t('hub.subtitle')}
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
              <span>{t('hub.newProject')}</span>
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
                  {driveAuth.user?.email || t('hub.driveConnectedFallback')}
                </span>
                <span className="text-slate-500 mx-1.5">•</span>
                <span className="text-cyan-300 font-mono text-[11px]">
                  /{driveConfig.rootFolderName || t('hub.driveRootFallback')}
                </span>
              </div>
            ) : driveAuth.isSignedIn ? (
              <span className="text-amber-300 font-medium">
                {t('hub.driveNeedsRoot')}
              </span>
            ) : (
              <span className="text-slate-400">
                {t('hub.driveNotConnected')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {driveReady && (
              <button
                type="button"
                onClick={() => onRefreshProjects()}
                disabled={isDiscoveringDrive}
                title={t('hub.refreshDriveTitle')}
                className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isDiscoveringDrive ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">{t('hub.refreshDrive')}</span>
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
              <span>{driveReady ? t('common.settings') : t('hub.setupDrive')}</span>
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
                <span className="text-slate-200 font-medium truncate">{t('hub.githubConnected')}</span>
                <span className="text-emerald-300 font-mono text-[11px] ml-1.5">
                  @{githubAuth.user.login}
                </span>
              </div>
            ) : (
              <span className="text-slate-400 truncate">
                {t('hub.githubNotSignedIn')}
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
              <span>{t('hub.importRepo')}</span>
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
              <span>{githubAuth.isSignedIn ? t('hub.tokenButton') : t('hub.setupGitHub')}</span>
            </button>
          </div>
        </div>

        {/* Transfer progress banner */}
        {(loadingProjectId || transferMessage) && (
          <div className="px-4 py-2 bg-cyan-500/15 border-b border-cyan-500/30 flex items-center gap-2 text-xs text-cyan-200 shrink-0">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
            <span className="truncate">{transferMessage || t('hub.loadingProject')}</span>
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
                  {t('hub.createTitle')}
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
                  <label className="block text-[11px] text-slate-400 mb-1">{t('hub.projectNameLabel')}</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={
                      startKind === 'template'
                        ? selectedTemplate.name.replace(/\s+/g, '')
                        : t('hub.projectNamePlaceholder')
                    }
                    className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl px-3 text-xs text-slate-100 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{t('hub.storageLabel')}</label>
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
                      <span>{t('common.browser')}</span>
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
                      <span>{t('common.drive')}</span>
                    </button>
                  </div>
                </div>
              </div>

              {newStorage === 'gdrive' && !driveReady && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 text-[11px] text-amber-200">
                  <span>{t('hub.driveRequiredHint')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDriveSettings();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold shrink-0"
                  >
                    {t('hub.setupAction')}
                  </button>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">{t('hub.startContentLabel')}</label>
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
                    <span>{t('hub.startBlank')}</span>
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
                    <span>{t('hub.startTemplate')}</span>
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
                    <span>{t('hub.startFolder')}</span>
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
                    <span>{t('hub.startFile')}</span>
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
                    <span>{t('hub.startGitHub')}</span>
                  </button>
                </div>
              </div>

              {startKind === 'template' && (
                <div className="space-y-1.5">
                  {templates.map((tmpl) => (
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
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="h-9 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isCreating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {startKind === 'github'
                      ? t('hub.submitGitHub')
                      : startKind === 'folder'
                      ? t('hub.submitFolder')
                      : startKind === 'file'
                      ? t('hub.submitFile')
                      : t('hub.submitCreate')}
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
                {t('hub.filterAll', { count: counts.all })}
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
                <span>{t('hub.filterBrowser', { count: counts.browser })}</span>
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
                <span>{t('hub.filterDrive', { count: counts.gdrive })}</span>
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
                <span>{t('hub.filterGitHub', { count: counts.github })}</span>
              </button>
            </div>

            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('hub.searchPlaceholder')}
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
                <div>{t('hub.noProjectsFound')}</div>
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
                                  <span>{t('hub.activeBadge')}</span>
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
                                  ? t('common.googleDrive')
                                  : isGitHub && proj.github
                                  ? `${proj.github.owner}/${proj.github.repo} @ ${proj.github.branch}`
                                  : isGitHub
                                  ? t('common.github')
                                  : t('common.browser')}
                              </span>
                              {renderSyncBadge(proj)}
                            </div>
                          )}

                          <div className="text-[11px] text-slate-400 font-mono truncate">
                            {proj.isRemoteOnly
                              ? t('hub.remoteOnlyHint')
                              : `${proj.fileCount} ${tPlural(
                                  proj.fileCount,
                                  'common.fileOne',
                                  'common.fileOther'
                                )} (${proj.scadCount} .scad)`}
                            {proj.activeFilePath ? ` • ${proj.activeFilePath}` : ''}
                            {proj.updatedAt ? ` • ${formatRelativeTime(proj.updatedAt, locale)}` : ''}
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
                            title={t('hub.shareTitle')}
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
                            title={t('hub.gitStatusTitle')}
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
                            title={t('hub.linkGitHubTitle')}
                            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center transition-colors"
                          >
                            <Link2 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onExportProjectZip(proj)}
                          title={t('hub.exportZipTitle')}
                          className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 flex items-center justify-center transition-colors"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenMoveModal(proj)}
                          title={
                            isGDrive
                              ? t('hub.moveToBrowserTitle')
                              : isGitHub
                              ? t('hub.moveFromGitHubTitle')
                              : t('hub.moveToDriveTitle')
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
                          title={t('hub.renameTitle')}
                          className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateProject(proj)}
                          title={t('hub.duplicateTitle')}
                          className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const dirtyWarn =
                              isGitHub && isGitHubProjectDirty(proj)
                                ? t('hub.deleteGitHubDirtyWarning')
                                : '';
                            const msg = isGDrive
                              ? t('hub.deleteDriveConfirm', { name: proj.name })
                              : isGitHub
                              ? t('hub.deleteGitHubConfirm', {
                                  name: proj.name,
                                  owner: proj.github?.owner || '',
                                  repo: proj.github?.repo || '',
                                  warning: dirtyWarn
                                })
                              : t('hub.deleteBrowserConfirm', { name: proj.name });
                            if (confirm(msg)) {
                              onDeleteProject(proj);
                            }
                          }}
                          title={t('hub.deleteTitle')}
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
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onImportFolderForNewProject('browser');
              }}
              className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
              <span>{t('hub.footerFolder')}</span>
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
              <span>{t('hub.footerFile')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLibraries();
              }}
              title={t('hub.footerLibrariesTitle')}
              className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <BookOpen className="w-4 h-4 text-indigo-400" />
              <span className="hidden sm:inline">{t('hub.footerLibraries')}</span>
            </button>
          </div>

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
