import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  X,
  Search,
  Lock,
  Globe,
  GitBranch,
  FolderGit2,
  Link2,
  Plus,
  Loader2,
  AlertTriangle,
  Settings,
  Download,
  RefreshCw,
  CheckCircle2,
  Info
} from 'lucide-react';
import { GitHubIcon } from './GitHubIcon';
import {
  GitHubAuthState,
  GitHubBranchInfo,
  GitHubRepoInfo,
  githubClient
} from '../services/githubClient';
import {
  GitHubLinkPreview,
  githubSyncService,
  normalizeGitHubRepoNameInput
} from '../services/githubSync';
import { parseGitHubRepoUrl } from '../services/gitUtils';
import { ProjectListItem } from '../services/projectRepository';

interface GitHubRepoModalProps {
  isOpen: boolean;
  mode: 'import' | 'link';
  sourceProject?: ProjectListItem | null;
  githubAuth: GitHubAuthState;
  onClose: () => void;
  onOpenGitHubSettings: () => void;
  onImportRepo: (options: {
    owner: string;
    repo: string;
    branch: string;
    subPath?: string;
    projectName?: string;
    onProgress: (done: number, total: number, currentFile?: string) => void;
  }) => Promise<void>;
  onLinkProject: (
    sourceProject: ProjectListItem,
    options: {
      owner: string;
      repo: string;
      branch: string;
      subPath?: string;
      includeRemoteOnlyFiles: boolean;
      keepCopy: boolean;
      targetName?: string;
      onProgress: (done: number, total: number, currentFile?: string) => void;
    }
  ) => Promise<void>;
}

type SourceTab = 'own' | 'url' | 'create';

export const GitHubRepoModal: React.FC<GitHubRepoModalProps> = ({
  isOpen,
  mode,
  sourceProject,
  githubAuth,
  onClose,
  onOpenGitHubSettings,
  onImportRepo,
  onLinkProject
}) => {
  const [tab, setTab] = useState<SourceTab>('own');

  // Own repositories
  const [userRepos, setUserRepos] = useState<GitHubRepoInfo[]>([]);
  const [isLoadingRepos, setIsLoadingRepos] = useState(false);
  const [reposError, setReposError] = useState<string | null>(null);
  const [repoSearch, setRepoSearch] = useState('');

  // URL / owner/repo input
  const [urlInput, setUrlInput] = useState('');
  const [isResolvingUrl, setIsResolvingUrl] = useState(false);

  // Selected repo & branch/subpath config
  const [selectedRepo, setSelectedRepo] = useState<GitHubRepoInfo | null>(null);
  const [branches, setBranches] = useState<GitHubBranchInfo[]>([]);
  const [selectedBranch, setSelectedBranch] = useState('main');
  const [subPathInput, setSubPathInput] = useState('');
  const [projectNameInput, setProjectNameInput] = useState('');
  const [isLoadingBranches, setIsLoadingBranches] = useState(false);

  // Create new repo tab (link mode only)
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDesc, setNewRepoDesc] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [newRepoBranch, setNewRepoBranch] = useState('main');

  // Link preview & options
  const [linkPreview, setLinkPreview] = useState<GitHubLinkPreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [includeRemoteOnlyFiles, setIncludeRemoteOnlyFiles] = useState(false);
  const [keepDriveCopy, setKeepDriveCopy] = useState(false);

  // Execution state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [progressInfo, setProgressInfo] = useState<{
    done: number;
    total: number;
    currentFile?: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadUserRepos = useCallback(async () => {
    if (!githubAuth.isSignedIn) {
      setUserRepos([]);
      return;
    }
    setIsLoadingRepos(true);
    setReposError(null);
    try {
      const list = await githubClient.listUserRepos();
      setUserRepos(list);
    } catch (err: unknown) {
      setReposError(err instanceof Error ? err.message : 'Repositories konnten nicht geladen werden.');
    } finally {
      setIsLoadingRepos(false);
    }
  }, [githubAuth.isSignedIn]);

  useEffect(() => {
    if (!isOpen) return;
    setTab(githubAuth.isSignedIn ? 'own' : 'url');
    setRepoSearch('');
    setUrlInput('');
    setSelectedRepo(null);
    setBranches([]);
    setSelectedBranch('main');
    setSubPathInput('');
    setProjectNameInput(mode === 'link' && sourceProject ? sourceProject.name : '');
    setNewRepoName(
      sourceProject ? normalizeGitHubRepoNameInput(sourceProject.name) || 'webscad-projekt' : ''
    );
    setNewRepoDesc('');
    setNewRepoPrivate(true);
    setNewRepoBranch('main');
    setLinkPreview(null);
    setIncludeRemoteOnlyFiles(false);
    setKeepDriveCopy(sourceProject?.storageType === 'gdrive');
    setIsSubmitting(false);
    setProgressInfo(null);
    setErrorMsg(null);
    if (githubAuth.isSignedIn) {
      void loadUserRepos();
    }
  }, [isOpen, mode, sourceProject, githubAuth.isSignedIn, loadUserRepos]);

  const selectRepoAndLoadBranches = useCallback(
    async (repoInfo: GitHubRepoInfo, preferredBranch?: string, preferredSubPath?: string) => {
      setSelectedRepo(repoInfo);
      setErrorMsg(null);
      setLinkPreview(null);
      if (preferredSubPath !== undefined) {
        setSubPathInput(preferredSubPath);
      }
      if (mode === 'import' && !projectNameInput.trim()) {
        setProjectNameInput(repoInfo.name);
      }

      const fallbackBranch = preferredBranch || repoInfo.defaultBranch || 'main';
      setSelectedBranch(fallbackBranch);
      setIsLoadingBranches(true);
      try {
        const list = await githubClient.listBranches(repoInfo.owner, repoInfo.name);
        setBranches(list);
        if (list.length > 0 && !list.some((b) => b.name === fallbackBranch)) {
          const def = list.find((b) => b.name === repoInfo.defaultBranch) || list[0];
          setSelectedBranch(def.name);
        }
      } catch {
        setBranches([]);
      } finally {
        setIsLoadingBranches(false);
      }
    },
    [mode, projectNameInput]
  );

  const loadLinkPreview = useCallback(
    async (repoInfo: GitHubRepoInfo, branch: string, subPath: string) => {
      if (mode !== 'link' || !sourceProject) return;
      setIsLoadingPreview(true);
      setErrorMsg(null);
      try {
        const prev = await githubSyncService.previewLinkExistingProject(sourceProject.id, {
          owner: repoInfo.owner,
          repo: repoInfo.name,
          branch,
          subPath
        });
        setLinkPreview(prev);
      } catch (err: unknown) {
        setLinkPreview(null);
        setErrorMsg(err instanceof Error ? err.message : 'Vorschau konnte nicht geladen werden.');
      } finally {
        setIsLoadingPreview(false);
      }
    },
    [mode, sourceProject]
  );

  useEffect(() => {
    if (!isOpen || mode !== 'link' || tab === 'create' || !selectedRepo || !selectedBranch) {
      return;
    }
    const timer = window.setTimeout(() => {
      void loadLinkPreview(selectedRepo, selectedBranch, subPathInput);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [isOpen, mode, tab, selectedRepo, selectedBranch, subPathInput, loadLinkPreview]);

  const filteredRepos = useMemo(() => {
    const q = repoSearch.trim().toLowerCase();
    if (!q) return userRepos;
    return userRepos.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        (r.description && r.description.toLowerCase().includes(q))
    );
  }, [userRepos, repoSearch]);

  if (!isOpen) return null;

  const handleResolveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseGitHubRepoUrl(urlInput);
    if (!parsed) {
      setErrorMsg('Bitte eine gültige GitHub-URL oder „owner/repo“ eingeben.');
      return;
    }
    setIsResolvingUrl(true);
    setErrorMsg(null);
    try {
      const repoInfo = await githubClient.getRepo(parsed.owner, parsed.repo);
      if (mode === 'import') {
        setProjectNameInput(
          parsed.subPath ? `${repoInfo.name}-${parsed.subPath.split('/').pop()}` : repoInfo.name
        );
      }
      await selectRepoAndLoadBranches(repoInfo, parsed.branch, parsed.subPath ?? '');
    } catch (err: unknown) {
      setSelectedRepo(null);
      setErrorMsg(err instanceof Error ? err.message : 'Repository konnte nicht geladen werden.');
    } finally {
      setIsResolvingUrl(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg(null);

    if (mode === 'link' && tab === 'create') {
      if (!sourceProject) return;
      if (!githubAuth.isSignedIn) {
        setErrorMsg('Zum Erstellen eines GitHub-Repositories bitte zuerst ein Token hinterlegen.');
        return;
      }
      const cleanRepoName = newRepoName.trim();
      if (!cleanRepoName) {
        setErrorMsg('Bitte einen Repository-Namen eingeben.');
        return;
      }

      setIsSubmitting(true);
      setProgressInfo({ done: 0, total: 1, currentFile: 'Erstelle Repository…' });
      try {
        const created = await githubClient.createRepo({
          name: cleanRepoName,
          description: newRepoDesc.trim() || undefined,
          isPrivate: newRepoPrivate,
          autoInit: false
        });
        await onLinkProject(sourceProject, {
          owner: created.owner,
          repo: created.name,
          branch: newRepoBranch.trim() || created.defaultBranch || 'main',
          subPath: subPathInput.trim() || undefined,
          includeRemoteOnlyFiles: false,
          keepCopy: keepDriveCopy,
          targetName: projectNameInput.trim() || sourceProject.name,
          onProgress: (done, total, cur) => setProgressInfo({ done, total, currentFile: cur })
        });
        onClose();
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Repository konnte nicht erstellt werden.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!selectedRepo) {
      setErrorMsg('Bitte zuerst ein Repository auswählen oder per URL laden.');
      return;
    }

    const branch = selectedBranch.trim() || selectedRepo.defaultBranch || 'main';
    setIsSubmitting(true);
    setProgressInfo({ done: 0, total: 1 });

    try {
      if (mode === 'import') {
        await onImportRepo({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          branch,
          subPath: subPathInput.trim() || undefined,
          projectName: projectNameInput.trim() || undefined,
          onProgress: (done, total, cur) => setProgressInfo({ done, total, currentFile: cur })
        });
      } else if (sourceProject) {
        await onLinkProject(sourceProject, {
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          branch,
          subPath: subPathInput.trim() || undefined,
          includeRemoteOnlyFiles,
          keepCopy: keepDriveCopy,
          targetName: projectNameInput.trim() || sourceProject.name,
          onProgress: (done, total, cur) => setProgressInfo({ done, total, currentFile: cur })
        });
      }
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Vorgang fehlgeschlagen.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              {mode === 'link' ? <Link2 className="w-4 h-4" /> : <FolderGit2 className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-100 truncate">
                {mode === 'link'
                  ? `„${sourceProject?.name || 'Projekt'}“ mit GitHub verknüpfen`
                  : 'GitHub-Repository importieren'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {mode === 'link'
                  ? 'Verknüpft lokal ohne automatisches Pushen'
                  : 'Lädt ein GitHub-Repo als WebSCAD-Projekt in den Browser'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGitHubSettings();
              }}
              title="GitHub-Einstellungen"
              className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5"
            >
              <Settings className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">
                {githubAuth.isSignedIn ? `@${githubAuth.user?.login}` : 'Token'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="w-8 h-8 hover:bg-slate-800 text-slate-400 rounded-lg flex items-center justify-center disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Source Tabs */}
        <div className="px-4 pt-3 pb-2 border-b border-slate-800/70 flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTab('own');
              setErrorMsg(null);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              tab === 'own'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            <GitHubIcon className="w-3.5 h-3.5" />
            <span>Eigene Repos</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('url');
              setErrorMsg(null);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              tab === 'url'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>URL / owner/repo</span>
          </button>

          {mode === 'link' && (
            <button
              type="button"
              onClick={() => {
                setTab('create');
                setErrorMsg(null);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                tab === 'create'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Neues Repo</span>
            </button>
          )}
        </div>

        {/* Body */}
        <form onSubmit={handleConfirm} className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Tab: Own Repos */}
          {tab === 'own' && (
            <div className="space-y-2.5">
              {!githubAuth.isSignedIn ? (
                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-slate-300 text-[11px] leading-relaxed">
                    Für deine eigenen oder privaten Repositories bitte ein GitHub-Token
                    hinterlegen. Öffentliche Repos kannst du direkt im Tab{' '}
                    <strong>„URL / owner/repo“</strong> laden.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenGitHubSettings();
                    }}
                    className="h-9 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold shrink-0"
                  >
                    Token einrichten
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={repoSearch}
                        onChange={(e) => setRepoSearch(e.target.value)}
                        placeholder="Repository filtern..."
                        className="w-full h-9 bg-slate-950/70 border border-slate-800 focus:border-emerald-400 rounded-xl pl-8 pr-3 text-xs text-slate-100 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadUserRepos()}
                      disabled={isLoadingRepos}
                      title="Liste aktualisieren"
                      className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRepos ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  {reposError && (
                    <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300">
                      {reposError}
                    </div>
                  )}

                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
                    {isLoadingRepos ? (
                      <div className="py-6 text-center text-slate-400 flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Lade Repositories…</span>
                      </div>
                    ) : filteredRepos.length === 0 ? (
                      <div className="py-6 text-center text-slate-500">
                        Keine passenden Repositories gefunden.
                      </div>
                    ) : (
                      filteredRepos.map((repo) => {
                        const isSelected = selectedRepo?.fullName === repo.fullName;
                        return (
                          <button
                            key={repo.fullName}
                            type="button"
                            onClick={() => void selectRepoAndLoadBranches(repo)}
                            className={`w-full p-2.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-100'
                                : 'bg-slate-950/60 hover:bg-slate-800/80 border-slate-800 text-slate-200'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 font-semibold truncate">
                                {repo.isPrivate ? (
                                  <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                                ) : (
                                  <Globe className="w-3 h-3 text-cyan-400 shrink-0" />
                                )}
                                <span className="truncate">{repo.fullName}</span>
                              </div>
                              {repo.description && (
                                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                                  {repo.description}
                                </div>
                              )}
                            </div>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                              {repo.defaultBranch}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Tab: URL / owner/repo */}
          {tab === 'url' && (
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
              <label className="block font-semibold text-slate-200">
                Repository-URL oder <code className="text-cyan-300">owner/repo</code>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleResolveUrl(e);
                    }
                  }}
                  placeholder="z. B. https://github.com/user/projekt oder owner/repo"
                  className="flex-1 min-w-0 h-9 bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-xl px-3 font-mono text-[11px] text-slate-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleResolveUrl}
                  disabled={!urlInput.trim() || isResolvingUrl}
                  className="h-9 px-3.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-40"
                >
                  {isResolvingUrl ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>Prüfen</span>
                </button>
              </div>
              <div className="text-[11px] text-slate-400">
                Unterstützt GitHub-URLs inkl. Branch- und Unterordner-Links (
                <code className="text-slate-300">/tree/main/cad</code>).
              </div>
            </div>
          )}

          {/* Tab: Create New Repo (Link mode only) */}
          {tab === 'create' && mode === 'link' && (
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
              {!githubAuth.isSignedIn ? (
                <div className="flex items-center justify-between gap-2 text-amber-200">
                  <span>Zum Anlegen eines neuen Repositories bitte zuerst ein Token hinterlegen.</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenGitHubSettings();
                    }}
                    className="h-8 px-3 rounded-lg bg-amber-500 text-slate-950 font-bold shrink-0"
                  >
                    Token einrichten
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Repository-Name
                      </label>
                      <input
                        type="text"
                        value={newRepoName}
                        onChange={(e) => setNewRepoName(e.target.value)}
                        placeholder="mein-openscad-projekt"
                        className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 font-mono text-xs text-slate-100 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Sichtbarkeit</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setNewRepoPrivate(true)}
                          className={`h-9 rounded-xl border font-medium flex items-center justify-center gap-1.5 ${
                            newRepoPrivate
                              ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                              : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Privat</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewRepoPrivate(false)}
                          className={`h-9 rounded-xl border font-medium flex items-center justify-center gap-1.5 ${
                            !newRepoPrivate
                              ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                              : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Öffentlich</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Beschreibung (optional)
                      </label>
                      <input
                        type="text"
                        value={newRepoDesc}
                        onChange={(e) => setNewRepoDesc(e.target.value)}
                        placeholder="OpenSCAD 3D-Modell"
                        className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 text-xs text-slate-100 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Standard-Branch</label>
                      <input
                        type="text"
                        value={newRepoBranch}
                        onChange={(e) => setNewRepoBranch(e.target.value)}
                        placeholder="main"
                        className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 font-mono text-xs text-slate-100 focus:outline-none"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Selected Repo Branch / SubPath / Name Configuration */}
          {(selectedRepo || (tab === 'create' && mode === 'link')) && (
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
              {selectedRepo && tab !== 'create' && (
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="font-semibold text-slate-100 truncate">
                      {selectedRepo.fullName}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 shrink-0">
                      {selectedRepo.isPrivate ? 'Privat' : 'Öffentlich'}
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {tab !== 'create' && (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1 flex items-center gap-1">
                      <GitBranch className="w-3 h-3" />
                      <span>Branch</span>
                    </label>
                    {isLoadingBranches ? (
                      <div className="h-9 px-3 rounded-xl bg-slate-900 border border-slate-700 flex items-center gap-1.5 text-slate-400">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Lade…</span>
                      </div>
                    ) : branches.length > 0 ? (
                      <select
                        value={selectedBranch}
                        onChange={(e) => setSelectedBranch(e.target.value)}
                        className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-2.5 font-mono text-xs text-slate-100 focus:outline-none"
                      >
                        {branches.map((b) => (
                          <option key={b.name} value={b.name}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={selectedBranch}
                        onChange={(e) => setSelectedBranch(e.target.value)}
                        placeholder="main"
                        className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 font-mono text-xs text-slate-100 focus:outline-none"
                      />
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Unterordner im Repo (optional)
                  </label>
                  <input
                    type="text"
                    value={subPathInput}
                    onChange={(e) => setSubPathInput(e.target.value)}
                    placeholder="z. B. cad/"
                    className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 font-mono text-xs text-slate-100 focus:outline-none"
                  />
                </div>

                <div className={tab === 'create' ? 'sm:col-span-2' : ''}>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Lokaler Projektname
                  </label>
                  <input
                    type="text"
                    value={projectNameInput}
                    onChange={(e) => setProjectNameInput(e.target.value)}
                    placeholder={selectedRepo?.name || sourceProject?.name || 'Projektname'}
                    className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 text-xs text-slate-100 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Link Preview & Drive Copy Choice */}
          {mode === 'link' && sourceProject && (
            <div className="space-y-3">
              {tab !== 'create' && selectedRepo && (
                <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">Abgleich-Vorschau</span>
                    {isLoadingPreview && (
                      <span className="text-[11px] text-cyan-300 flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Vergleiche…</span>
                      </span>
                    )}
                  </div>

                  {linkPreview && (
                    <>
                      {linkPreview.isEmptyRepo ? (
                        <div className="text-[11px] text-amber-200">
                          Das Ziel-Repository ist noch leer. Alle{' '}
                          <strong>{linkPreview.localOnlyPaths.length}</strong> lokalen Dateien
                          werden als neue Änderungen markiert.
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-200">
                            <div className="font-mono font-bold text-sm">
                              {linkPreview.identicalPaths.length}
                            </div>
                            <div className="text-slate-400">Identisch</div>
                          </div>
                          <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-200">
                            <div className="font-mono font-bold text-sm">
                              {linkPreview.modifiedPaths.length}
                            </div>
                            <div className="text-slate-400">Geändert</div>
                          </div>
                          <div className="p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-200">
                            <div className="font-mono font-bold text-sm">
                              {linkPreview.localOnlyPaths.length}
                            </div>
                            <div className="text-slate-400">Nur lokal</div>
                          </div>
                          <div className="p-2 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-200">
                            <div className="font-mono font-bold text-sm">
                              {linkPreview.remoteOnlyPaths.length}
                            </div>
                            <div className="text-slate-400">Nur im Repo</div>
                          </div>
                        </div>
                      )}

                      {linkPreview.remoteOnlyPaths.length > 0 && (
                        <label className="flex items-start gap-2 pt-1 cursor-pointer select-none text-[11px] text-slate-300">
                          <input
                            type="checkbox"
                            checked={includeRemoteOnlyFiles}
                            onChange={(e) => setIncludeRemoteOnlyFiles(e.target.checked)}
                            className="mt-0.5 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0"
                          />
                          <span>
                            Die {linkPreview.remoteOnlyPaths.length} nur im Repo vorhandenen
                            Dateien zusätzlich in dieses Projekt herunterladen
                          </span>
                        </label>
                      )}
                    </>
                  )}
                </div>
              )}

              {sourceProject.storageType === 'gdrive' && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 cursor-pointer select-none text-[11px] text-slate-200">
                  <input
                    type="checkbox"
                    checked={keepDriveCopy}
                    onChange={(e) => setKeepDriveCopy(e.target.checked)}
                    className="mt-0.5 rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-0"
                  />
                  <div>
                    <div className="font-semibold">
                      Als neue GitHub-Kopie anlegen (Google-Drive-Projekt beibehalten)
                    </div>
                    <div className="text-slate-400 mt-0.5">
                      Deaktivieren, um dieses Projekt lokal von Google Drive auf GitHub
                      umzustellen (der Google-Drive-Ordner wird dabei nicht gelöscht).
                    </div>
                  </div>
                </label>
              )}

              <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-start gap-2 text-[11px] text-slate-300">
                <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <span>
                  Beim Verknüpfen wird noch nichts automatisch zu GitHub gepusht. Du entscheidest
                  danach selbst, wann du Änderungen committest und pushst.
                </span>
              </div>
            </div>
          )}

          {/* Progress */}
          {isSubmitting && progressInfo && (
            <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-1.5">
              <div className="flex items-center justify-between text-emerald-200">
                <span className="truncate">
                  {progressInfo.currentFile
                    ? `Lade: ${progressInfo.currentFile}`
                    : 'Synchronisiere Dateien…'}
                </span>
                {progressInfo.total > 0 && (
                  <span className="font-mono shrink-0">
                    {progressInfo.done}/{progressInfo.total}
                  </span>
                )}
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all duration-200"
                  style={{
                    width:
                      progressInfo.total > 0
                        ? `${Math.min(100, Math.round((progressInfo.done / progressInfo.total) * 100))}%`
                        : '20%'
                  }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="h-10 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium disabled:opacity-40"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting ||
                (tab === 'create'
                  ? !githubAuth.isSignedIn || !newRepoName.trim()
                  : !selectedRepo)
              }
              className="h-10 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : mode === 'link' ? (
                <Link2 className="w-4 h-4" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {isSubmitting
                  ? 'Bitte warten…'
                  : mode === 'link'
                  ? tab === 'create'
                    ? 'Repo anlegen & verknüpfen'
                    : 'Jetzt verknüpfen'
                  : 'Repo importieren'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
