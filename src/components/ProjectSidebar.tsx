import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Plus,
  Search,
  Folder,
  FolderOpen,
  FileCode,
  Sliders,
  Box,
  FileText,
  Cloud,
  HardDrive,
  RefreshCw,
  Download,
  Trash2,
  Pencil,
  ArrowLeftRight,
  ChevronRight,
  ChevronDown,
  Upload,
  MoreVertical,
  Code2,
  AlertTriangle,
  CheckCircle2,
  Check,
  Type,
  GitBranch,
  GitCommitHorizontal,
  Link2,
  RotateCcw,
  Share2
} from 'lucide-react';
import { GitHubIcon } from './GitHubIcon';
import { useI18n } from '../i18n/useI18n';
import { ProjectMeta } from '../services/libraryStorage';
import { WorkingTreeDiff } from '../services/gitUtils';
import { ProjectFileContent, fileContentToString, getFileByteLength } from '../services/projectUtils';
import {
  FileTreeNode,
  buildFileTree,
  validateRelativePath
} from '../services/fileTreeUtils';

interface ProjectSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  projectMeta: ProjectMeta | null;
  projectFiles: Record<string, ProjectFileContent>;
  activeFilePath: string;
  isSyncing: boolean;
  gitWorkingDiff?: WorkingTreeDiff | null;
  gitUnpushedCount?: number;
  onSelectFile: (path: string) => void;
  onImportPresetFile: (path: string, content: string) => void;
  onInsertImportSnippet: (relPath: string) => void;
  onCreateFile: (relPath: string) => Promise<void> | void;
  onRenameFile: (oldPath: string, newPath: string) => Promise<void> | void;
  onDeleteFile: (relPath: string) => Promise<void> | void;
  onDownloadFile: (relPath: string) => void;
  onAddFilesClick: () => void;
  onSyncNow: () => void;
  onMoveProject: () => void;
  onOpenGitHubSync?: () => void;
  onLinkGitHub?: () => void;
  onRestoreGitFile?: (relPath: string) => void;
  isSharedSession?: boolean;
  onShareProject?: () => void;
  onShareFile?: (relPath: string) => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const ProjectSidebar: React.FC<ProjectSidebarProps> = ({
  isOpen,
  onClose,
  projectMeta,
  projectFiles,
  activeFilePath,
  isSyncing,
  gitWorkingDiff,
  gitUnpushedCount,
  onSelectFile,
  onImportPresetFile,
  onInsertImportSnippet,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
  onDownloadFile,
  onAddFilesClick,
  onSyncNow,
  onMoveProject,
  onOpenGitHubSync,
  onLinkGitHub,
  onRestoreGitFile,
  isSharedSession = false,
  onShareProject,
  onShareFile
}) => {
  const { t, tPlural } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [scadOnly, setScadOnly] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());

  const [isCreatingFile, setIsCreatingFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [openMenuPath, setOpenMenuPath] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);

  const treeNodes = useMemo(
    () => buildFileTree(projectFiles, { searchQuery, scadOnly }),
    [projectFiles, searchQuery, scadOnly]
  );

  // Auto-expand ancestor folders of the active file and auto-expand search results
  useEffect(() => {
    if (!activeFilePath) return;
    const parts = activeFilePath.split('/');
    if (parts.length <= 1) return;
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      for (let i = 1; i < parts.length; i++) {
        next.add(parts.slice(0, i).join('/'));
      }
      return next;
    });
  }, [activeFilePath]);

  useEffect(() => {
    if (!searchQuery.trim()) return;
    const allDirs = new Set<string>();
    const collect = (nodes: FileTreeNode[]) => {
      for (const n of nodes) {
        if (n.type === 'folder') {
          allDirs.add(n.path);
          collect(n.children);
        }
      }
    };
    collect(treeNodes);
    setExpandedFolders((prev) => new Set([...prev, ...allDirs]));
  }, [searchQuery, treeNodes]);

  const isGitHub = projectMeta?.storageType === 'github';
  const isGDrive = projectMeta?.storageType === 'gdrive';
  const ghAddedSet = useMemo(
    () => new Set(gitWorkingDiff ? gitWorkingDiff.addedPaths : projectMeta?.github?.addedPaths || []),
    [gitWorkingDiff, projectMeta?.github?.addedPaths]
  );
  const ghModifiedSet = useMemo(
    () =>
      new Set(
        gitWorkingDiff ? gitWorkingDiff.modifiedPaths : projectMeta?.github?.dirtyPaths || []
      ),
    [gitWorkingDiff, projectMeta?.github?.dirtyPaths]
  );
  const ghDeletedList = useMemo(
    () =>
      isGitHub
        ? gitWorkingDiff
          ? gitWorkingDiff.deletedPaths
          : projectMeta?.github?.deletedPaths || []
        : [],
    [isGitHub, gitWorkingDiff, projectMeta?.github?.deletedPaths]
  );

  const dirtyFolderStatus = useMemo(() => {
    const folderMap = new Map<string, 'modified' | 'added'>();
    const markAncestors = (relPath: string, kind: 'modified' | 'added') => {
      const parts = relPath.split('/');
      for (let i = 1; i < parts.length; i++) {
        const folderPath = parts.slice(0, i).join('/');
        const existing = folderMap.get(folderPath);
        if (!existing || (existing === 'added' && kind === 'modified')) {
          folderMap.set(folderPath, kind);
        }
      }
    };

    if (isGitHub) {
      for (const p of ghAddedSet) markAncestors(p, 'added');
      for (const p of ghModifiedSet) markAncestors(p, 'modified');
      for (const p of ghDeletedList) markAncestors(p, 'modified');
    } else if (isGDrive && projectMeta?.dirtyPaths) {
      for (const p of projectMeta.dirtyPaths) markAncestors(p, 'modified');
    }

    return folderMap;
  }, [isGitHub, isGDrive, ghAddedSet, ghModifiedSet, ghDeletedList, projectMeta?.dirtyPaths]);

  const ghUncommitted =
    isGitHub && projectMeta?.github
      ? gitWorkingDiff
        ? gitWorkingDiff.changes.length
        : projectMeta.github.uncommittedCount || 0
      : 0;
  const ghUnpushed =
    isGitHub && projectMeta?.github
      ? gitUnpushedCount !== undefined
        ? gitUnpushedCount
        : projectMeta.github.unpushedCount || 0
      : 0;
  const ghHasPendingChanges = ghUncommitted > 0 || ghUnpushed > 0;

  if (!isOpen) return null;

  const totalCount = Object.keys(projectFiles).length;

  const closeOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      onClose();
    }
  };

  const toggleFolder = (folderPath: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const handleConfirmCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const check = validateRelativePath(newFilePath);
    if (!check.valid) {
      setCreateError(check.error || t('sidebar.invalidPath'));
      return;
    }
    const lastSeg = check.normalized.split('/').pop() || '';
    const targetPath = lastSeg.includes('.') ? check.normalized : `${check.normalized}.scad`;
    if (projectFiles[targetPath] !== undefined) {
      setCreateError(t('sidebar.fileExists', { path: targetPath }));
      return;
    }
    try {
      await onCreateFile(targetPath);
      setNewFilePath('');
      setIsCreatingFile(false);
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : t('sidebar.createFileError'));
    }
  };

  const handleConfirmRename = async (e: React.FormEvent, oldPath: string) => {
    e.preventDefault();
    setRenameError(null);
    const check = validateRelativePath(renameValue);
    if (!check.valid) {
      setRenameError(check.error || t('sidebar.invalidName'));
      return;
    }
    if (check.normalized === oldPath) {
      setRenamingPath(null);
      return;
    }
    if (projectFiles[check.normalized] !== undefined) {
      setRenameError(t('sidebar.fileExists', { path: check.normalized }));
      return;
    }
    try {
      await onRenameFile(oldPath, check.normalized);
      setRenamingPath(null);
      setOpenMenuPath(null);
    } catch (err: unknown) {
      setRenameError(err instanceof Error ? err.message : t('sidebar.renameError'));
    }
  };

  const renderSyncStatus = () => {
    if (isSharedSession) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px] font-medium">
          <Link2 className="w-3 h-3" />
          <span>{t('header.sharedPreview')}</span>
        </span>
      );
    }

    if (isGitHub && projectMeta?.github) {
      const gh = projectMeta.github;
      const isConflict = projectMeta.syncStatus === 'conflict' || gh.remoteState === 'diverged';
      const isBehind = gh.remoteState === 'behind';

      return (
        <div className="flex items-center gap-1 flex-wrap min-w-0">
          <span
            title={`${gh.owner}/${gh.repo} (${gh.branch})`}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-800 text-slate-200 border border-slate-700 text-[10px] font-medium max-w-full truncate"
          >
            <GitHubIcon className="w-3 h-3 shrink-0" />
            <span className="truncate font-mono">
              {gh.repo} @ {gh.branch}
            </span>
          </span>

          {isConflict ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-red-500/20 text-red-300 text-[10px]">
              <AlertTriangle className="w-2.5 h-2.5" />
              <span>{t('sidebar.statusConflict')}</span>
            </span>
          ) : ghHasPendingChanges ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-[10px] font-mono">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>
                {ghUncommitted > 0 ? t('sidebar.statusModifiedShort', { count: ghUncommitted }) : ''}
                {ghUncommitted > 0 && ghUnpushed > 0 ? ' • ' : ''}
                {ghUnpushed > 0 ? `↑${ghUnpushed}` : ''}
              </span>
            </span>
          ) : isBehind ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 text-[10px] font-mono">
              <span>{t('sidebar.statusBehind', { count: gh.remoteBehindBy || 1 })}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-[10px]">
              <CheckCircle2 className="w-2.5 h-2.5" />
              <span>{t('sidebar.statusSynced')}</span>
            </span>
          )}
        </div>
      );
    }

    if (!isGDrive) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-medium">
          <HardDrive className="w-3 h-3 text-slate-400" />
          <span>{t('common.browser')}</span>
        </span>
      );
    }

    const status = isSyncing ? 'syncing' : projectMeta?.syncStatus || 'synced';
    return (
      <div className="flex items-center gap-1 flex-wrap">
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px] font-medium">
          <Cloud className="w-3 h-3" />
          <span>{t('common.googleDrive')}</span>
        </span>
        {status === 'syncing' && (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-[10px]">
            <RefreshCw className="w-2.5 h-2.5 animate-spin" />
            <span>{t('sidebar.statusSyncing')}</span>
          </span>
        )}
        {status === 'synced' && (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-[10px]">
            <CheckCircle2 className="w-2.5 h-2.5" />
            <span>{t('sidebar.statusSyncShort')}</span>
          </span>
        )}
        {status === 'dirty' && (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-[10px]">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            <span>{t('sidebar.statusLocal')}</span>
          </span>
        )}
        {status === 'conflict' && (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-red-500/20 text-red-300 text-[10px]">
            <AlertTriangle className="w-2.5 h-2.5" />
            <span>{t('sidebar.statusConflict')}</span>
          </span>
        )}
        {status === 'error' && (
          <span
            title={projectMeta?.lastSyncError || t('sidebar.statusSyncFailedFallback')}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-red-500/20 text-red-300 text-[10px]"
          >
            <AlertTriangle className="w-2.5 h-2.5" />
            <span>{t('sidebar.statusSyncError')}</span>
          </span>
        )}
      </div>
    );
  };

  const renderNode = (node: FileTreeNode, depth: number): React.ReactNode => {
    if (node.type === 'folder') {
      const isExpanded = expandedFolders.has(node.path);
      const folderChangeKind = dirtyFolderStatus.get(node.path);
      return (
        <div key={`folder:${node.path}`}>
          <button
            type="button"
            onClick={() => toggleFolder(node.path)}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            className="w-full flex items-center justify-between pr-2 py-1.5 rounded-lg hover:bg-slate-800/70 text-slate-300 text-xs transition-colors text-left"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )}
              {isExpanded ? (
                <FolderOpen className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-cyan-400/80 shrink-0" />
              )}
              <span
                className={`truncate font-mono text-[11px] font-medium ${
                  folderChangeKind === 'modified'
                    ? 'text-amber-300'
                    : folderChangeKind === 'added'
                    ? 'text-emerald-300'
                    : 'text-slate-300'
                }`}
              >
                {node.name}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 ml-1">
              {folderChangeKind && (
                <span
                  title={
                    folderChangeKind === 'modified'
                      ? t('sidebar.folderModifiedTitle')
                      : t('sidebar.folderAddedTitle')
                  }
                  className={`w-1.5 h-1.5 rounded-full ${
                    folderChangeKind === 'modified' ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                />
              )}
              <span className="text-[10px] text-slate-500 font-mono">
                {node.fileCount}
              </span>
            </div>
          </button>

          {isExpanded && (
            <div className="space-y-0.5">
              {node.children.map((child) => renderNode(child, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    const isActive = node.path === activeFilePath;
    const isMenuOpen = openMenuPath === node.path;
    const isRenaming = renamingPath === node.path;
    const isDirty = Boolean(projectMeta?.dirtyPaths?.includes(node.path));
    const isGitAdded = isGitHub && ghAddedSet.has(node.path);
    const isGitModified = isGitHub && ghModifiedSet.has(node.path);
    const isDriveDirty = isGDrive && isDirty;
    const isFileModified = isGitModified || isDriveDirty;

    if (isRenaming) {
      return (
        <form
          key={`rename:${node.path}`}
          onSubmit={(e) => handleConfirmRename(e, node.path)}
          style={{ paddingLeft: `${8 + depth * 12}px` }}
          className="pr-1.5 py-1 space-y-1"
        >
          <div className="flex items-center gap-1">
            <input
              type="text"
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="flex-1 min-w-0 bg-slate-950 border border-amber-500/60 rounded-lg px-2 py-1 text-xs font-mono text-slate-100 focus:outline-none"
            />
            <button
              type="submit"
              title={t('common.save')}
              className="w-7 h-7 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setRenamingPath(null);
                setRenameError(null);
              }}
              title={t('common.cancel')}
              className="w-7 h-7 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {renameError && <div className="text-[10px] text-red-400">{renameError}</div>}
        </form>
      );
    }

    const canInsertImport =
      !isActive &&
      (node.isScad || node.isFont || /\.(stl|3mf|amf|off|obj|svg|dxf|png)$/i.test(node.path));

    return (
      <div key={`file:${node.path}`} className="group">
        <div
          style={{ paddingLeft: `${8 + depth * 12}px` }}
          onClick={() => {
            if (node.isScad) {
              onSelectFile(node.path);
              closeOnMobile();
            } else if (node.isJson && projectFiles[node.path] !== undefined) {
              const raw = projectFiles[node.path];
              onImportPresetFile(node.path, fileContentToString(raw));
              closeOnMobile();
            }
          }}
          className={`flex items-center justify-between pr-1 py-1.5 rounded-lg text-xs transition-colors ${
            node.isScad || node.isJson ? 'cursor-pointer' : 'cursor-default'
          } ${
            isGitAdded
              ? isActive
                ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/60'
                : 'bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              : isFileModified
              ? isActive
                ? 'bg-amber-500/15 text-amber-200 border border-amber-400/60'
                : 'bg-amber-500/10 hover:bg-amber-500/15 text-amber-300 border border-amber-500/30'
              : isActive
              ? 'bg-slate-800/90 text-slate-100 border border-cyan-500/45'
              : 'hover:bg-slate-800/70 text-slate-300 border border-transparent'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {node.isScad ? (
              <FileCode
                className={`w-3.5 h-3.5 shrink-0 ${
                  isGitAdded
                    ? 'text-emerald-400'
                    : isFileModified
                    ? 'text-amber-400'
                    : isActive
                    ? 'text-cyan-300'
                    : 'text-sky-400/80'
                }`}
              />
            ) : node.isJson ? (
              <Sliders className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            ) : node.isFont ? (
              <Type className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : node.isBinary ? (
              <Box className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            ) : (
              <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span
                  className={`truncate font-mono text-[11px] ${
                    isGitAdded
                      ? isActive
                        ? 'font-bold text-emerald-200'
                        : 'font-semibold text-emerald-300'
                      : isFileModified
                      ? isActive
                        ? 'font-bold text-amber-200'
                        : 'font-semibold text-amber-300'
                      : isActive
                      ? 'font-bold text-slate-100'
                      : 'font-medium text-slate-300'
                  }`}
                >
                  {node.name}
                </span>
                {isGitAdded ? (
                  <span
                    title={t('sidebar.gitAddedTitle')}
                    className="text-[9px] font-mono font-bold px-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0"
                  >
                    A
                  </span>
                ) : isGitModified ? (
                  <span
                    title={t('sidebar.gitModifiedTitle')}
                    className="text-[9px] font-mono font-bold px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0"
                  >
                    M
                  </span>
                ) : !isGitHub && isDirty ? (
                  <span
                    title={t('sidebar.driveDirtyTitle')}
                    className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                  />
                ) : null}
              </div>
              {(node.profileCount > 0 || node.isBinary || (node.isFont && node.fontFamily)) && (
                <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono truncate">
                  {node.profileCount > 0 && (
                    <span className="text-purple-300">
                      {tPlural(node.profileCount, 'sidebar.profileCountOne', 'sidebar.profileCountOther', {
                        count: node.profileCount
                      })}
                    </span>
                  )}
                  {node.isFont && node.fontFamily && (
                    <span className="text-emerald-300 truncate">{node.fontFamily}</span>
                  )}
                  {node.isBinary && (
                    <span className="shrink-0">
                      {formatSize(getFileByteLength(projectFiles[node.path] || ''))}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div
            className="flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {canInsertImport && (
              <button
                type="button"
                onClick={() => {
                  onInsertImportSnippet(node.path);
                  closeOnMobile();
                }}
                title={
                  node.isScad
                    ? t('sidebar.insertIncludeTitle', { path: node.path })
                    : node.isFont
                    ? t('sidebar.insertUseTitle', { path: node.path })
                    : t('sidebar.insertImportTitle', { path: node.path })
                }
                className="w-7 h-7 rounded-lg hover:bg-cyan-500/20 text-slate-400 hover:text-cyan-300 flex items-center justify-center transition-colors"
              >
                <Code2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpenMenuPath(isMenuOpen ? null : node.path)}
              title={t('sidebar.fileActionsTitle')}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                isMenuOpen
                  ? 'bg-slate-700 text-slate-100'
                  : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800'
              }`}
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {isMenuOpen && (
          <div
            style={{ marginLeft: `${12 + depth * 12}px` }}
            className="mt-0.5 mb-1 mr-1 p-1 rounded-lg bg-slate-950 border border-slate-800 flex items-center gap-1 text-[11px]"
          >
            <button
              type="button"
              onClick={() => {
                setRenameValue(node.path);
                setRenameError(null);
                setRenamingPath(node.path);
                setOpenMenuPath(null);
              }}
              className="flex-1 px-2 py-1.5 rounded hover:bg-slate-800 text-slate-300 flex items-center justify-center gap-1"
            >
              <Pencil className="w-3 h-3" />
              <span>{t('sidebar.renameButton')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onDownloadFile(node.path);
                setOpenMenuPath(null);
              }}
              title={t('sidebar.downloadFileTitle')}
              className="px-2 py-1.5 rounded hover:bg-slate-800 text-slate-300 flex items-center justify-center"
            >
              <Download className="w-3 h-3" />
            </button>
            {node.isScad && onShareFile && (
              <button
                type="button"
                onClick={() => {
                  setOpenMenuPath(null);
                  onShareFile(node.path);
                  closeOnMobile();
                }}
                title={t('sidebar.createDirectLinkTitle')}
                className="px-2 py-1.5 rounded hover:bg-cyan-500/20 text-cyan-300 flex items-center justify-center gap-1"
              >
                <Link2 className="w-3 h-3" />
                <span>{t('sidebar.linkButton')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setOpenMenuPath(null);
                if (confirm(t('sidebar.deleteFileConfirm', { path: node.path }))) {
                  onDeleteFile(node.path);
                }
              }}
              title={t('sidebar.deleteFileTitle')}
              className="px-2 py-1.5 rounded hover:bg-red-500/20 text-red-400 flex items-center justify-center"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] bg-slate-950/70 backdrop-blur-xs z-30 lg:hidden"
      />

      {/* IDE Project Explorer Sidebar */}
      <aside className="fixed top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] left-0 lg:static lg:top-auto lg:h-auto lg:z-auto z-40 w-72 max-w-[86vw] lg:w-64 lg:shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col min-h-0 shadow-2xl lg:shadow-none pl-[var(--sal)]">
        {/* Project Header */}
        <div className="p-3 border-b border-slate-800 space-y-2 shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] uppercase tracking-wider font-mono text-slate-500">
                {t('sidebar.activeProject')}
              </div>
              <div className="text-sm font-bold text-slate-100 truncate">
                {projectMeta?.name || t('common.projectFallback')}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {onShareProject && !isSharedSession && (
                <button
                  type="button"
                  onClick={() => {
                    onShareProject();
                    closeOnMobile();
                  }}
                  title={t('sidebar.shareProjectLinkTitle')}
                  className="w-8 h-8 rounded-lg hover:bg-slate-800 text-cyan-300 flex items-center justify-center shrink-0 transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                title={t('sidebar.closeTitle')}
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-1.5">
            {renderSyncStatus()}
            {isGDrive && (
              <button
                type="button"
                onClick={onSyncNow}
                disabled={isSyncing}
                title={t('sidebar.syncDriveTitle')}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isSharedSession ? null : isGitHub && onOpenGitHubSync ? (
              <button
                type="button"
                onClick={() => {
                  onOpenGitHubSync();
                  closeOnMobile();
                }}
                title={t('sidebar.gitSyncTitle')}
                className={`flex-1 min-w-0 h-8 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors border ${
                  ghHasPendingChanges
                    ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/45 text-amber-200'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700/70 text-slate-200'
                }`}
              >
                <GitCommitHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t('sidebar.commitAndPush')}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onMoveProject();
                    closeOnMobile();
                  }}
                  title={t('sidebar.moveStorageTitle')}
                  className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/60 text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">{isGDrive ? t('sidebar.toBrowser') : t('sidebar.toDrive')}</span>
                </button>
                {onLinkGitHub && (
                  <button
                    type="button"
                    onClick={() => {
                      onLinkGitHub();
                      closeOnMobile();
                    }}
                    title={t('sidebar.linkGitHubTitle')}
                    className="h-8 px-2 rounded-lg bg-slate-800 hover:bg-emerald-500/20 border border-slate-700/60 text-emerald-300 text-[11px] font-medium flex items-center justify-center gap-1 transition-colors shrink-0"
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('common.github')}</span>
                  </button>
                )}
              </>
            )}
            {isSharedSession && onShareProject && (
              <button
                type="button"
                onClick={() => {
                  onShareProject();
                  closeOnMobile();
                }}
                title={t('sidebar.shareProjectLinkTitle')}
                className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/60 text-cyan-300 text-[11px] font-medium flex items-center justify-center gap-1 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t('sidebar.shareLink')}</span>
              </button>
            )}
          </div>
        </div>

        {/* File Creation & Upload Toolbar */}
        <div className="px-3 pt-2.5 pb-2 border-b border-slate-800/70 space-y-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setIsCreatingFile((prev) => !prev);
                setCreateError(null);
              }}
              className="flex-1 h-9 px-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('sidebar.newFile')}</span>
            </button>
            <button
              type="button"
              onClick={onAddFilesClick}
              title={t('sidebar.addFilesTitle')}
              className="h-9 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/70 text-xs font-medium flex items-center justify-center gap-1 transition-colors shrink-0"
            >
              <Upload className="w-3.5 h-3.5 text-cyan-400" />
              <span>{t('sidebar.addFiles')}</span>
            </button>
          </div>

          {isCreatingFile && (
            <form
              onSubmit={handleConfirmCreateFile}
              className="p-2 rounded-xl bg-slate-950/90 border border-slate-700 space-y-1.5"
            >
              <div className="text-[10px] text-slate-400">
                {t('sidebar.newFileHintPrefix')} <code className="text-amber-300">parts/cover.scad</code>{t('sidebar.newFileHintSuffix')}
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  autoFocus
                  value={newFilePath}
                  onChange={(e) => setNewFilePath(e.target.value)}
                  placeholder={t('sidebar.newFilePlaceholder')}
                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-lg px-2 py-1.5 text-xs font-mono text-slate-100 focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shrink-0"
                >
                  {t('common.ok')}
                </button>
              </div>
              {createError && <div className="text-[10px] text-red-400">{createError}</div>}
            </form>
          )}

          {/* Search & Filter */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('sidebar.searchPlaceholder', { count: totalCount })}
                className="w-full bg-slate-950/70 border border-slate-800 focus:border-amber-400/70 rounded-lg pl-8 pr-6 py-1.5 text-[11px] text-slate-200 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setScadOnly((prev) => !prev)}
              title={t('sidebar.scadOnlyTitle')}
              className={`px-2 py-1.5 rounded-lg text-[10px] font-mono font-bold border transition-colors shrink-0 ${
                scadOnly
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
              }`}
            >
              .scad
            </button>
          </div>
        </div>

        {/* File Tree */}
        <div className="flex-1 overflow-y-auto p-2 pb-[max(0.5rem,var(--sab))] space-y-0.5">
          {treeNodes.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {t('sidebar.noMatchingFiles')}
            </div>
          ) : (
            treeNodes.map((node) => renderNode(node, 0))
          )}

          {ghDeletedList.length > 0 && (
            <div className="mt-3 pt-2 border-t border-slate-800/80 space-y-1">
              <div className="px-2 text-[10px] font-mono uppercase tracking-wider text-red-300/90 flex items-center gap-1">
                <GitBranch className="w-3 h-3" />
                <span>{t('sidebar.deletedHeading')}</span>
              </div>
              {ghDeletedList.map((delPath) => (
                <div
                  key={`deleted:${delPath}`}
                  className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-red-500/10 border border-red-500/25 text-[11px]"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[9px] font-mono font-bold px-1 rounded bg-red-500/25 text-red-300 shrink-0">
                      D
                    </span>
                    <span className="font-mono text-red-200/90 line-through truncate">
                      {delPath}
                    </span>
                  </div>
                  {onRestoreGitFile && (
                    <button
                      type="button"
                      onClick={() => onRestoreGitFile(delPath)}
                      title={t('sidebar.restoreFileTitle', { path: delPath })}
                      className="w-6 h-6 rounded hover:bg-red-500/20 text-red-300 flex items-center justify-center shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
