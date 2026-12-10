import {
  GitHubLocalCommit,
  GitHubLocalCommitChange,
  GitHubProjectMeta,
  GitHubProjectStateRecord,
  GitHubProjectStateStoreLike,
  ProjectMeta,
  SavedProjectMeta,
  SavedProjectsStoreLike,
  githubProjectStateStorage,
  normalizeProjectMeta,
  savedProjectsStorage,
  syncGitHubMetaFromWorkingTree
} from './libraryStorage';
import {
  GitHubApiAdapter,
  GitHubAuthError,
  GitHubCreateTreeEntry,
  GitHubRepoInfo,
  githubClient
} from './githubClient';
import { runWithConcurrency } from './googleDrive';
import {
  ProjectFileContent,
  countScadFiles,
  isBinaryProjectFile,
  isSupportedProjectFile,
  makeProjectId,
  pickDefaultScadPath
} from './projectUtils';
import {
  computeGitBlobSha1,
  computeWorkingTreeChanges,
  fromRepoPath,
  normalizeSubPath,
  toRepoPath
} from './gitUtils';
import { normalizeRelativePath } from './fileTreeUtils';

const DEFAULT_STARTER_SCAD =
  '// Neues OpenSCAD Modell\n$fn = 40;\n\ncube([20, 20, 20], center = true);\n';

export class GitHubDivergedError extends Error {
  public readonly remoteHeadSha?: string;
  public readonly remoteBehindBy?: number;

  constructor(
    message = 'Auf GitHub liegen neuere Commits vor. Bitte zuerst Pull ausführen.',
    remoteHeadSha?: string,
    remoteBehindBy?: number
  ) {
    super(message);
    this.name = 'GitHubDivergedError';
    this.remoteHeadSha = remoteHeadSha;
    this.remoteBehindBy = remoteBehindBy;
  }
}

export interface GitHubConflictItem {
  path: string;
  localContent?: ProjectFileContent;
  localDeleted?: boolean;
  remoteBlobSha?: string;
  remoteDeleted?: boolean;
  remoteHeadSha?: string;
  remoteModifiedTime?: string;
}

export type GitHubConflictResolution = 'local' | 'remote' | 'both';

export interface GitHubPendingRemoteHead {
  commitSha: string;
  treeSha: string;
  remoteTreeMap: Record<string, string>;
}

export interface GitHubLinkPreview {
  owner: string;
  repo: string;
  branch: string;
  subPath: string;
  isPrivate: boolean;
  htmlUrl: string;
  canPush?: boolean;
  isEmptyRepo: boolean;
  remoteCommitSha: string;
  remoteTreeSha: string;
  identicalPaths: string[];
  localOnlyPaths: string[];
  modifiedPaths: string[];
  remoteOnlyPaths: string[];
  remoteBlobMap: Record<string, string>;
}

export interface GitHubPushResult {
  meta: ProjectMeta;
  gitState: GitHubProjectStateRecord;
  pushedCommitCount: number;
  newBaseCommitSha: string;
}

export interface GitHubPullResult {
  meta: ProjectMeta;
  files: Record<string, ProjectFileContent>;
  gitState: GitHubProjectStateRecord;
  pulledCount: number;
  deletedLocalCount: number;
  conflicts: GitHubConflictItem[];
  pendingRemoteHead?: GitHubPendingRemoteHead;
}

export interface GitHubTransferProgressCallback {
  (done: number, total: number, currentFile?: string): void;
}

function getParentDir(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(0, idx) : '';
}

function getBaseName(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(idx + 1) : relPath;
}

function resolveCanPush(api: GitHubApiAdapter, repoInfo: GitHubRepoInfo): boolean | undefined {
  if (!api.isSignedIn()) return false;
  if (typeof repoInfo.permissions?.push === 'boolean') return repoInfo.permissions.push;
  return undefined;
}

function makeConflictCopyPath(
  relPath: string,
  existingFiles: Record<string, ProjectFileContent>
): string {
  const dir = getParentDir(relPath);
  const name = getBaseName(relPath);
  const dotIdx = name.lastIndexOf('.');
  const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name;
  const ext = dotIdx > 0 ? name.slice(dotIdx) : '';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  let candidate = `${dir ? `${dir}/` : ''}${stem}.conflict-${stamp}${ext}`;
  let idx = 2;
  while (existingFiles[candidate] !== undefined) {
    candidate = `${dir ? `${dir}/` : ''}${stem}.conflict-${stamp}-${idx}${ext}`;
    idx++;
  }
  return candidate;
}

function replayCommitsFromBase(
  remoteBaseFiles: Record<string, ProjectFileContent>,
  remoteBaseShas: Record<string, string>,
  commits: GitHubLocalCommit[]
): {
  headFiles: Record<string, ProjectFileContent>;
  headShas: Record<string, string>;
  rebasedCommits: GitHubLocalCommit[];
} {
  const headFiles: Record<string, ProjectFileContent> = { ...remoteBaseFiles };
  const headShas: Record<string, string> = { ...remoteBaseShas };
  const rebasedCommits: GitHubLocalCommit[] = [];

  for (const commit of commits) {
    for (const ch of commit.changes) {
      if (ch.action === 'delete') {
        delete headFiles[ch.path];
        delete headShas[ch.path];
      } else if (ch.content !== undefined) {
        const sha = ch.blobSha || computeGitBlobSha1(ch.content);
        headFiles[ch.path] = ch.content;
        headShas[ch.path] = sha;
      }
    }
    rebasedCommits.push({
      ...commit,
      snapshotShas: { ...headShas }
    });
  }

  return { headFiles, headShas, rebasedCommits };
}

function stripPathFromCommits(
  commits: GitHubLocalCommit[],
  targetPath: string
): GitHubLocalCommit[] {
  const next: GitHubLocalCommit[] = [];
  for (const c of commits) {
    const filtered = c.changes.filter((ch) => ch.path !== targetPath);
    if (filtered.length > 0) {
      next.push({
        ...c,
        changes: filtered
      });
    }
  }
  return next;
}

export class GitHubSyncService {
  private readonly storage: SavedProjectsStoreLike;
  private readonly gitStateStore: GitHubProjectStateStoreLike;
  private readonly api: GitHubApiAdapter;

  constructor(
    storage: SavedProjectsStoreLike,
    gitStateStore: GitHubProjectStateStoreLike,
    api: GitHubApiAdapter
  ) {
    this.storage = storage;
    this.gitStateStore = gitStateStore;
    this.api = api;
  }

  private async getSupportedRemoteTreeMap(
    owner: string,
    repo: string,
    treeSha: string,
    subPath: string
  ): Promise<Record<string, string>> {
    const tree = await this.api.getRecursiveTree(owner, repo, treeSha);
    const map: Record<string, string> = {};
    for (const entry of tree.entries) {
      if (entry.type !== 'blob') continue;
      const relPath = fromRepoPath(entry.path, subPath);
      if (!relPath || !isSupportedProjectFile(relPath)) continue;
      map[relPath] = entry.sha;
    }
    return map;
  }

  private async loadGitProjectOrThrow(projectId: string): Promise<{
    meta: SavedProjectMeta;
    gh: GitHubProjectMeta;
    files: Record<string, ProjectFileContent>;
    gitState: GitHubProjectStateRecord;
  }> {
    const loaded = await this.storage.getProject(projectId);
    if (!loaded || loaded.meta.storageType !== 'github' || !loaded.meta.github) {
      throw new Error('GitHub-verknüpftes Projekt wurde nicht gefunden.');
    }
    const gitState = (await this.gitStateStore.get(projectId)) || {
      id: projectId,
      headFiles: {},
      headShas: {},
      remoteBaseFiles: {},
      remoteBaseShas: {},
      unpushedCommits: []
    };
    return {
      meta: loaded.meta,
      gh: loaded.meta.github,
      files: loaded.files,
      gitState
    };
  }

  /**
   * Imports a GitHub repository (or a subfolder of it) as a new local WebSCAD project.
   * Works without a token for public repositories.
   */
  public async importRepoAsProject(options: {
    owner: string;
    repo: string;
    branch?: string;
    subPath?: string;
    projectName?: string;
    onProgress?: GitHubTransferProgressCallback;
  }): Promise<{
    meta: ProjectMeta;
    files: Record<string, ProjectFileContent>;
    gitState: GitHubProjectStateRecord;
  }> {
    const repoInfo = await this.api.getRepo(options.owner.trim(), options.repo.trim());
    const branch = (options.branch || repoInfo.defaultBranch || 'main').trim();
    const subPath = normalizeSubPath(options.subPath);
    const cleanName =
      (options.projectName || (subPath ? `${repoInfo.name}-${getBaseName(subPath)}` : repoInfo.name)).trim() ||
      repoInfo.name;

    const head = await this.api.getBranchHead(repoInfo.owner, repoInfo.name, branch);
    const downloadedFiles: Record<string, ProjectFileContent> = {};
    const downloadedShas: Record<string, string> = {};

    if (head) {
      const remoteTreeMap = await this.getSupportedRemoteTreeMap(
        repoInfo.owner,
        repoInfo.name,
        head.treeSha,
        subPath
      );
      const entries = Object.entries(remoteTreeMap);
      const total = entries.length;
      let done = 0;
      options.onProgress?.(0, total);

      await runWithConcurrency(entries, 4, async ([relPath, blobSha]) => {
        const content = await this.api.downloadBlob(
          repoInfo.owner,
          repoInfo.name,
          blobSha,
          isBinaryProjectFile(relPath)
        );
        downloadedFiles[relPath] = content;
        downloadedShas[relPath] = blobSha;
        done++;
        options.onProgress?.(done, total, relPath);
      });
    }

    const workingFiles: Record<string, ProjectFileContent> = { ...downloadedFiles };
    if (countScadFiles(workingFiles) === 0) {
      // Ensure project has an editable .scad entry point without marking it as committed
      let starterPath = 'main.scad';
      if (workingFiles[starterPath] !== undefined) {
        starterPath = 'webscad_main.scad';
      }
      workingFiles[starterPath] = DEFAULT_STARTER_SCAD;
    }

    const now = Date.now();
    const projectId = makeProjectId(cleanName);
    const gitState: GitHubProjectStateRecord = {
      id: projectId,
      headFiles: { ...downloadedFiles },
      headShas: { ...downloadedShas },
      remoteBaseFiles: { ...downloadedFiles },
      remoteBaseShas: { ...downloadedShas },
      unpushedCommits: []
    };

    const baseMeta = normalizeProjectMeta({
      id: projectId,
      name: cleanName,
      kind: 'github',
      storageType: 'github',
      fileCount: Object.keys(workingFiles).length,
      scadCount: countScadFiles(workingFiles),
      activeFilePath: pickDefaultScadPath(workingFiles),
      createdAt: now,
      updatedAt: now,
      lastSyncedAt: now,
      github: {
        owner: repoInfo.owner,
        repo: repoInfo.name,
        branch,
        ...(subPath ? { subPath } : {}),
        isPrivate: repoInfo.isPrivate,
        htmlUrl: repoInfo.htmlUrl,
        canPush: resolveCanPush(this.api, repoInfo),
        baseCommitSha: head?.commitSha || '',
        baseTreeSha: head?.treeSha || '',
        remoteHeadSha: head?.commitSha || '',
        remoteBehindBy: 0,
        remoteState: head ? 'up-to-date' : 'empty',
        uncommittedCount: 0,
        unpushedCount: 0,
        lastCheckedAt: now
      }
    });

    const finalMeta = normalizeProjectMeta(
      syncGitHubMetaFromWorkingTree(baseMeta, workingFiles, gitState)
    );

    await this.gitStateStore.save(gitState);
    await this.storage.saveProject(finalMeta, workingFiles);

    return { meta: finalMeta, files: workingFiles, gitState };
  }

  /**
   * Performs a read-only comparison between a local project and a target GitHub repo/branch.
   */
  public async previewLinkExistingProject(
    projectId: string,
    options: { owner: string; repo: string; branch?: string; subPath?: string }
  ): Promise<GitHubLinkPreview> {
    const loaded = await this.storage.getProject(projectId);
    if (!loaded) {
      throw new Error('Ausgangsprojekt konnte nicht geladen werden.');
    }

    const repoInfo = await this.api.getRepo(options.owner.trim(), options.repo.trim());
    const branch = (options.branch || repoInfo.defaultBranch || 'main').trim();
    const subPath = normalizeSubPath(options.subPath);

    const head = await this.api.getBranchHead(repoInfo.owner, repoInfo.name, branch);
    const remoteBlobMap = head
      ? await this.getSupportedRemoteTreeMap(repoInfo.owner, repoInfo.name, head.treeSha, subPath)
      : {};

    const identicalPaths: string[] = [];
    const localOnlyPaths: string[] = [];
    const modifiedPaths: string[] = [];
    const remoteOnlyPaths: string[] = [];

    for (const [relPath, content] of Object.entries(loaded.files)) {
      const remoteSha = remoteBlobMap[relPath];
      if (!remoteSha) {
        localOnlyPaths.push(relPath);
      } else {
        const localSha = computeGitBlobSha1(content);
        if (localSha === remoteSha) {
          identicalPaths.push(relPath);
        } else {
          modifiedPaths.push(relPath);
        }
      }
    }

    for (const remotePath of Object.keys(remoteBlobMap)) {
      if (loaded.files[remotePath] === undefined) {
        remoteOnlyPaths.push(remotePath);
      }
    }

    identicalPaths.sort((a, b) => a.localeCompare(b));
    localOnlyPaths.sort((a, b) => a.localeCompare(b));
    modifiedPaths.sort((a, b) => a.localeCompare(b));
    remoteOnlyPaths.sort((a, b) => a.localeCompare(b));

    return {
      owner: repoInfo.owner,
      repo: repoInfo.name,
      branch,
      subPath,
      isPrivate: repoInfo.isPrivate,
      htmlUrl: repoInfo.htmlUrl,
      canPush: resolveCanPush(this.api, repoInfo),
      isEmptyRepo: !head,
      remoteCommitSha: head?.commitSha || '',
      remoteTreeSha: head?.treeSha || '',
      identicalPaths,
      localOnlyPaths,
      modifiedPaths,
      remoteOnlyPaths,
      remoteBlobMap
    };
  }

  /**
   * Links an existing Browser or Google Drive project to a GitHub repository.
   * Never pushes automatically: local differences are preserved as uncommitted changes.
   */
  public async linkExistingProject(
    projectId: string,
    options: {
      owner: string;
      repo: string;
      branch?: string;
      subPath?: string;
      includeRemoteOnlyFiles?: boolean;
      keepCopy?: boolean;
      targetName?: string;
      onProgress?: GitHubTransferProgressCallback;
    }
  ): Promise<{
    meta: ProjectMeta;
    files: Record<string, ProjectFileContent>;
    gitState: GitHubProjectStateRecord;
  }> {
    const loaded = await this.storage.getProject(projectId);
    if (!loaded) {
      throw new Error('Quellprojekt konnte nicht geladen werden.');
    }

    const preview = await this.previewLinkExistingProject(projectId, options);
    const includeRemoteOnly = Boolean(options.includeRemoteOnlyFiles);
    const keepCopy = Boolean(options.keepCopy);
    const finalName = (options.targetName || loaded.meta.name).trim() || loaded.meta.name;

    const headFiles: Record<string, ProjectFileContent> = {};
    const headShas: Record<string, string> = {};

    // Identical files already have exact matching bytes locally — avoid redundant downloads
    for (const path of preview.identicalPaths) {
      headFiles[path] = loaded.files[path];
      headShas[path] = preview.remoteBlobMap[path];
    }

    // Download modified overlapping files (for real diff & discard) + optionally remote-only files
    const pathsToDownload = [
      ...preview.modifiedPaths,
      ...(includeRemoteOnly ? preview.remoteOnlyPaths : [])
    ];
    const downloadedRemote: Record<string, ProjectFileContent> = {};
    const total = pathsToDownload.length;
    let done = 0;
    options.onProgress?.(0, total);

    await runWithConcurrency(pathsToDownload, 4, async (relPath) => {
      const blobSha = preview.remoteBlobMap[relPath];
      if (!blobSha) return;
      const content = await this.api.downloadBlob(
        preview.owner,
        preview.repo,
        blobSha,
        isBinaryProjectFile(relPath)
      );
      downloadedRemote[relPath] = content;
      headFiles[relPath] = content;
      headShas[relPath] = blobSha;
      done++;
      options.onProgress?.(done, total, relPath);
    });

    // IMPORTANT: Remote-only paths that are NOT downloaded stay absent from headShas so they
    // are never treated as locally deleted on future pushes.
    const workingFiles: Record<string, ProjectFileContent> = { ...loaded.files };
    if (includeRemoteOnly) {
      for (const relPath of preview.remoteOnlyPaths) {
        if (downloadedRemote[relPath] !== undefined) {
          workingFiles[relPath] = downloadedRemote[relPath];
        }
      }
    }

    const now = Date.now();
    const targetId = keepCopy ? makeProjectId(finalName) : loaded.meta.id;
    const gitState: GitHubProjectStateRecord = {
      id: targetId,
      headFiles: { ...headFiles },
      headShas: { ...headShas },
      remoteBaseFiles: { ...headFiles },
      remoteBaseShas: { ...headShas },
      unpushedCommits: []
    };

    const nextActive =
      workingFiles[loaded.meta.activeFilePath] !== undefined
        ? loaded.meta.activeFilePath
        : pickDefaultScadPath(workingFiles);

    const baseMeta = normalizeProjectMeta({
      id: targetId,
      name: finalName,
      kind: loaded.meta.kind === 'github' ? 'github' : loaded.meta.kind,
      storageType: 'github',
      fileCount: Object.keys(workingFiles).length,
      scadCount: countScadFiles(workingFiles),
      activeFilePath: nextActive,
      createdAt: keepCopy ? now : loaded.meta.createdAt,
      updatedAt: now,
      lastSyncedAt: now,
      github: {
        owner: preview.owner,
        repo: preview.repo,
        branch: preview.branch,
        ...(preview.subPath ? { subPath: preview.subPath } : {}),
        isPrivate: preview.isPrivate,
        htmlUrl: preview.htmlUrl,
        ...(typeof preview.canPush === 'boolean' ? { canPush: preview.canPush } : {}),
        baseCommitSha: preview.remoteCommitSha,
        baseTreeSha: preview.remoteTreeSha,
        remoteHeadSha: preview.remoteCommitSha,
        remoteBehindBy: 0,
        remoteState: preview.isEmptyRepo ? 'empty' : 'up-to-date',
        uncommittedCount: 0,
        unpushedCount: 0,
        lastCheckedAt: now
      }
    });

    const finalMeta = normalizeProjectMeta(
      syncGitHubMetaFromWorkingTree(baseMeta, workingFiles, gitState)
    );

    await this.gitStateStore.save(gitState);
    await this.storage.saveProject(finalMeta, workingFiles);

    return { meta: finalMeta, files: workingFiles, gitState };
  }

  /**
   * Unlinks a GitHub project and converts it back into a pure local Browser project.
   * Never modifies the remote GitHub repository.
   */
  public async unlinkGitHubProject(projectId: string): Promise<{
    meta: ProjectMeta;
    files: Record<string, ProjectFileContent>;
  }> {
    const loaded = await this.storage.getProject(projectId);
    if (!loaded) {
      throw new Error('Projekt wurde nicht gefunden.');
    }

    const now = Date.now();
    const browserMeta = normalizeProjectMeta({
      id: loaded.meta.id,
      name: loaded.meta.name,
      kind: loaded.meta.kind === 'github' ? 'folder' : loaded.meta.kind,
      storageType: 'browser',
      fileCount: Object.keys(loaded.files).length,
      scadCount: countScadFiles(loaded.files),
      activeFilePath:
        loaded.files[loaded.meta.activeFilePath] !== undefined
          ? loaded.meta.activeFilePath
          : pickDefaultScadPath(loaded.files),
      createdAt: loaded.meta.createdAt,
      updatedAt: now,
      syncStatus: 'local'
    });

    await this.storage.saveProject(browserMeta, loaded.files);
    await this.gitStateStore.delete(projectId);
    return { meta: browserMeta, files: loaded.files };
  }

  /**
   * Performs a read-only check against GitHub to see if the remote branch moved ahead or diverged.
   */
  public async checkRemoteStatus(projectId: string): Promise<ProjectMeta> {
    const { meta, gh, files, gitState } = await this.loadGitProjectOrThrow(projectId);
    const [head, repoInfo] = await Promise.all([
      this.api.getBranchHead(gh.owner, gh.repo, gh.branch),
      this.api.getRepo(gh.owner, gh.repo).catch(() => null)
    ]);
    const now = Date.now();
    const nextCanPush = !this.api.isSignedIn()
      ? false
      : repoInfo
      ? resolveCanPush(this.api, repoInfo)
      : gh.canPush;

    let remoteState = gh.remoteState;
    let remoteHeadSha = '';
    let remoteBehindBy = 0;

    if (!head) {
      remoteState = gh.baseCommitSha ? 'diverged' : 'empty';
      remoteHeadSha = '';
      remoteBehindBy = 0;
    } else if (!gh.baseCommitSha) {
      remoteState = 'diverged';
      remoteHeadSha = head.commitSha;
      remoteBehindBy = 1;
    } else if (head.commitSha === gh.baseCommitSha) {
      remoteState = 'up-to-date';
      remoteHeadSha = head.commitSha;
      remoteBehindBy = 0;
    } else {
      const cmp = await this.api.compareCommits(gh.owner, gh.repo, gh.baseCommitSha, head.commitSha);
      remoteHeadSha = head.commitSha;
      if (cmp && cmp.status === 'ahead') {
        remoteState = 'behind';
        remoteBehindBy = Math.max(1, cmp.aheadBy);
      } else {
        remoteState = 'diverged';
        remoteBehindBy = Math.max(1, cmp?.aheadBy || 1);
      }
    }

    const updatedMeta = normalizeProjectMeta(
      syncGitHubMetaFromWorkingTree(
        {
          ...meta,
          syncStatus: remoteState === 'diverged' ? 'conflict' : meta.syncStatus === 'conflict' ? 'synced' : meta.syncStatus,
          lastSyncError: undefined,
          github: {
            ...gh,
            ...(typeof nextCanPush === 'boolean' ? { canPush: nextCanPush } : {}),
            remoteHeadSha,
            remoteBehindBy,
            remoteState,
            lastCheckedAt: now
          }
        },
        files,
        gitState
      )
    );

    await this.storage.updateMeta(projectId, updatedMeta);
    return updatedMeta;
  }

  /**
   * Commits selected (or all) working-tree changes locally into the offline commit queue.
   */
  public async commitLocalChanges(
    projectId: string,
    options: { message: string; paths?: string[] }
  ): Promise<{ meta: ProjectMeta; gitState: GitHubProjectStateRecord; commit: GitHubLocalCommit }> {
    const cleanMessage = options.message.trim();
    if (!cleanMessage) {
      throw new Error('Bitte eine Commit-Nachricht eingeben.');
    }

    const { meta, files, gitState } = await this.loadGitProjectOrThrow(projectId);
    const diff = computeWorkingTreeChanges(files, gitState.headShas);
    const pathFilter = options.paths ? new Set(options.paths) : null;

    const selectedChanges = diff.changes.filter((c) => !pathFilter || pathFilter.has(c.path));
    if (selectedChanges.length === 0) {
      throw new Error('Keine ausgewählten Änderungen zum Committen vorhanden.');
    }

    const nextHeadFiles: Record<string, ProjectFileContent> = { ...gitState.headFiles };
    const nextHeadShas: Record<string, string> = { ...gitState.headShas };
    const commitChanges: GitHubLocalCommitChange[] = [];

    for (const change of selectedChanges) {
      if (change.status === 'deleted') {
        delete nextHeadFiles[change.path];
        delete nextHeadShas[change.path];
        commitChanges.push({ path: change.path, action: 'delete' });
      } else {
        const content = files[change.path];
        if (content === undefined) continue;
        const sha = change.localSha || computeGitBlobSha1(content);
        nextHeadFiles[change.path] = content;
        nextHeadShas[change.path] = sha;
        commitChanges.push({
          path: change.path,
          action: change.status === 'added' ? 'add' : 'modify',
          content,
          blobSha: sha
        });
      }
    }

    if (commitChanges.length === 0) {
      throw new Error('Keine gültigen Änderungen für den Commit gefunden.');
    }

    const commit: GitHubLocalCommit = {
      id: `lc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      message: cleanMessage,
      createdAt: Date.now(),
      changes: commitChanges,
      snapshotShas: { ...nextHeadShas }
    };

    const nextGitState: GitHubProjectStateRecord = {
      ...gitState,
      headFiles: nextHeadFiles,
      headShas: nextHeadShas,
      unpushedCommits: [...gitState.unpushedCommits, commit]
    };

    const nextMeta = normalizeProjectMeta(
      syncGitHubMetaFromWorkingTree(
        {
          ...meta,
          updatedAt: Date.now(),
          lastSyncError: undefined
        },
        files,
        nextGitState
      )
    );

    await this.gitStateStore.save(nextGitState);
    await this.storage.updateMeta(projectId, nextMeta);

    return { meta: nextMeta, gitState: nextGitState, commit };
  }

  /**
   * Soft-resets the most recent unpushed local commit while keeping all files in the working tree.
   */
  public async undoLastLocalCommit(projectId: string): Promise<{
    meta: ProjectMeta;
    gitState: GitHubProjectStateRecord;
  }> {
    const { meta, files, gitState } = await this.loadGitProjectOrThrow(projectId);
    if (gitState.unpushedCommits.length === 0) {
      throw new Error('Es gibt keinen unpushten lokalen Commit zum Zurücknehmen.');
    }

    const remaining = gitState.unpushedCommits.slice(0, -1);
    const replayed = replayCommitsFromBase(
      gitState.remoteBaseFiles,
      gitState.remoteBaseShas,
      remaining
    );

    const nextGitState: GitHubProjectStateRecord = {
      ...gitState,
      headFiles: replayed.headFiles,
      headShas: replayed.headShas,
      unpushedCommits: replayed.rebasedCommits
    };

    const nextMeta = normalizeProjectMeta(
      syncGitHubMetaFromWorkingTree(
        {
          ...meta,
          updatedAt: Date.now(),
          lastSyncError: undefined
        },
        files,
        nextGitState
      )
    );

    await this.gitStateStore.save(nextGitState);
    await this.storage.updateMeta(projectId, nextMeta);

    return { meta: nextMeta, gitState: nextGitState };
  }

  /**
   * Reverts selected (or all) uncommitted working-tree changes back to the last local commit (`headFiles`).
   */
  public async discardLocalChanges(
    projectId: string,
    paths?: string[]
  ): Promise<{ meta: ProjectMeta; files: Record<string, ProjectFileContent> }> {
    const { meta, files, gitState } = await this.loadGitProjectOrThrow(projectId);
    const diff = computeWorkingTreeChanges(files, gitState.headShas);
    const pathFilter = paths ? new Set(paths) : null;
    const targets = diff.changes.filter((c) => !pathFilter || pathFilter.has(c.path));

    if (targets.length === 0) {
      return { meta, files };
    }

    const nextFiles: Record<string, ProjectFileContent> = { ...files };
    for (const change of targets) {
      if (change.status === 'added') {
        delete nextFiles[change.path];
      } else if (gitState.headFiles[change.path] !== undefined) {
        nextFiles[change.path] = gitState.headFiles[change.path];
      }
    }

    if (Object.keys(nextFiles).length === 0) {
      throw new Error(
        'Die letzte Datei kann nicht verworfen werden, solange kein Basis-Commit existiert.'
      );
    }

    const nextActive =
      nextFiles[meta.activeFilePath] !== undefined
        ? meta.activeFilePath
        : pickDefaultScadPath(nextFiles);

    const nextMeta = normalizeProjectMeta(
      syncGitHubMetaFromWorkingTree(
        {
          ...meta,
          activeFilePath: nextActive,
          fileCount: Object.keys(nextFiles).length,
          scadCount: countScadFiles(nextFiles),
          updatedAt: Date.now(),
          lastSyncError: undefined
        },
        nextFiles,
        gitState
      )
    );

    await this.storage.saveProject(nextMeta, nextFiles);
    return { meta: nextMeta, files: nextFiles };
  }

  /**
   * Pushes all queued local commits explicitly to GitHub using the Git Data API.
   * Never force-pushes on diverged branches and always preserves non-WebSCAD repo files via `base_tree`.
   */
  public async pushCommits(
    projectId: string,
    options?: { onProgress?: GitHubTransferProgressCallback }
  ): Promise<GitHubPushResult> {
    if (!this.api.isSignedIn()) {
      throw new GitHubAuthError(
        'Zum Pushen bitte zuerst ein GitHub-Token in den GitHub-Einstellungen hinterlegen.'
      );
    }

    const { meta, gh, files, gitState } = await this.loadGitProjectOrThrow(projectId);
    const commits = gitState.unpushedCommits;
    if (commits.length === 0) {
      return {
        meta,
        gitState,
        pushedCommitCount: 0,
        newBaseCommitSha: gh.baseCommitSha
      };
    }

    const remoteHead = await this.api.getBranchHead(gh.owner, gh.repo, gh.branch);

    if (!gh.baseCommitSha) {
      if (remoteHead !== null) {
        const divergedMeta = normalizeProjectMeta(
          syncGitHubMetaFromWorkingTree(
            {
              ...meta,
              syncStatus: 'conflict',
              github: {
                ...gh,
                remoteHeadSha: remoteHead.commitSha,
                remoteBehindBy: 1,
                remoteState: 'diverged',
                lastCheckedAt: Date.now()
              }
            },
            files,
            gitState
          )
        );
        await this.storage.updateMeta(projectId, divergedMeta);
        throw new GitHubDivergedError(
          'Das GitHub-Repository enthält bereits Commits. Bitte zuerst Pull ausführen.',
          remoteHead.commitSha,
          1
        );
      }
    } else if (!remoteHead || remoteHead.commitSha !== gh.baseCommitSha) {
      let behindBy = 1;
      if (remoteHead) {
        const cmp = await this.api
          .compareCommits(gh.owner, gh.repo, gh.baseCommitSha, remoteHead.commitSha)
          .catch(() => null);
        behindBy = Math.max(1, cmp?.aheadBy || 1);
      }
      const divergedMeta = normalizeProjectMeta(
        syncGitHubMetaFromWorkingTree(
          {
            ...meta,
            syncStatus: 'conflict',
            github: {
              ...gh,
              remoteHeadSha: remoteHead?.commitSha || '',
              remoteBehindBy: behindBy,
              remoteState: 'diverged',
              lastCheckedAt: Date.now()
            }
          },
          files,
          gitState
        )
      );
      await this.storage.updateMeta(projectId, divergedMeta);
      throw new GitHubDivergedError(
        `Auf GitHub gibt es ${behindBy} neuere(n) Commit(s). Bitte zuerst Pull ausführen, bevor du pushst.`,
        remoteHead?.commitSha,
        behindBy
      );
    }

    await this.storage.updateMeta(projectId, { syncStatus: 'syncing', lastSyncError: undefined });

    const totalBlobs = commits.reduce(
      (acc, c) => acc + c.changes.filter((ch) => ch.action !== 'delete').length,
      0
    );
    const totalSteps = totalBlobs + commits.length;
    let doneSteps = 0;
    options?.onProgress?.(0, totalSteps);

    try {
      let parentCommitSha = gh.baseCommitSha;
      let parentTreeSha = gh.baseTreeSha;
      let refAlreadyUpdatedOnEmptyInit = false;

      for (let idx = 0; idx < commits.length; idx++) {
        const commit = commits[idx];

        if (idx === 0 && !parentCommitSha) {
          // Bootstrap an empty GitHub repository via Contents API first
          const firstAdd = commit.changes.find(
            (ch) => ch.action !== 'delete' && ch.content !== undefined
          );
          if (!firstAdd || firstAdd.content === undefined) {
            throw new Error(
              'Der erste Commit in ein leeres Repository muss mindestens eine Datei enthalten.'
            );
          }

          const init = await this.api.initializeEmptyRepoFile(
            gh.owner,
            gh.repo,
            gh.branch,
            toRepoPath(firstAdd.path, gh.subPath),
            firstAdd.content,
            commit.message
          );
          doneSteps++;
          options?.onProgress?.(doneSteps, totalSteps, firstAdd.path);

          const remainingChanges = commit.changes.filter((ch) => ch !== firstAdd);
          if (remainingChanges.length === 0) {
            parentCommitSha = init.commitSha;
            parentTreeSha = init.treeSha;
            refAlreadyUpdatedOnEmptyInit = commits.length === 1;
          } else {
            const uploadedEntries: GitHubCreateTreeEntry[] = [];
            const uploads = remainingChanges.filter(
              (ch) => ch.action !== 'delete' && ch.content !== undefined
            );
            await runWithConcurrency(uploads, 4, async (ch) => {
              const sha = await this.api.createBlob(gh.owner, gh.repo, ch.content!);
              uploadedEntries.push({
                path: toRepoPath(ch.path, gh.subPath),
                mode: '100644',
                type: 'blob',
                sha
              });
              doneSteps++;
              options?.onProgress?.(doneSteps, totalSteps, ch.path);
            });
            for (const ch of remainingChanges) {
              if (ch.action === 'delete') {
                uploadedEntries.push({
                  path: toRepoPath(ch.path, gh.subPath),
                  mode: '100644',
                  type: 'blob',
                  sha: null
                });
              }
            }

            const treeSha = await this.api.createTree(
              gh.owner,
              gh.repo,
              init.treeSha,
              uploadedEntries
            );
            const rootCommit = await this.api.createCommit(
              gh.owner,
              gh.repo,
              commit.message,
              treeSha,
              []
            );
            try {
              await this.api.updateBranchRef(gh.owner, gh.repo, gh.branch, rootCommit.sha, true);
              parentCommitSha = rootCommit.sha;
              parentTreeSha = rootCommit.treeSha;
              refAlreadyUpdatedOnEmptyInit = commits.length === 1;
            } catch {
              const childCommit = await this.api.createCommit(
                gh.owner,
                gh.repo,
                commit.message,
                treeSha,
                [init.commitSha]
              );
              parentCommitSha = childCommit.sha;
              parentTreeSha = childCommit.treeSha;
              refAlreadyUpdatedOnEmptyInit = false;
            }
          }
          doneSteps++;
          options?.onProgress?.(doneSteps, totalSteps);
          continue;
        }

        // Standard fast-forward commit preserving non-WebSCAD repo files via base_tree
        const treeEntries: GitHubCreateTreeEntry[] = [];
        const uploads = commit.changes.filter(
          (ch) => ch.action !== 'delete' && ch.content !== undefined
        );
        await runWithConcurrency(uploads, 4, async (ch) => {
          const sha = await this.api.createBlob(gh.owner, gh.repo, ch.content!);
          treeEntries.push({
            path: toRepoPath(ch.path, gh.subPath),
            mode: '100644',
            type: 'blob',
            sha
          });
          doneSteps++;
          options?.onProgress?.(doneSteps, totalSteps, ch.path);
        });

        for (const ch of commit.changes) {
          if (ch.action === 'delete') {
            treeEntries.push({
              path: toRepoPath(ch.path, gh.subPath),
              mode: '100644',
              type: 'blob',
              sha: null
            });
          }
        }

        const nextTreeSha = await this.api.createTree(
          gh.owner,
          gh.repo,
          parentTreeSha || undefined,
          treeEntries
        );
        const createdCommit = await this.api.createCommit(
          gh.owner,
          gh.repo,
          commit.message,
          nextTreeSha,
          parentCommitSha ? [parentCommitSha] : []
        );
        parentCommitSha = createdCommit.sha;
        parentTreeSha = createdCommit.treeSha;
        refAlreadyUpdatedOnEmptyInit = false;
        doneSteps++;
        options?.onProgress?.(doneSteps, totalSteps);
      }

      if (!refAlreadyUpdatedOnEmptyInit) {
        await this.api.updateBranchRef(gh.owner, gh.repo, gh.branch, parentCommitSha, false);
      }

      const now = Date.now();
      const nextGitState: GitHubProjectStateRecord = {
        ...gitState,
        remoteBaseFiles: { ...gitState.headFiles },
        remoteBaseShas: { ...gitState.headShas },
        unpushedCommits: []
      };

      const nextMeta = normalizeProjectMeta(
        syncGitHubMetaFromWorkingTree(
          {
            ...meta,
            syncStatus: 'synced',
            lastSyncedAt: now,
            lastSyncError: undefined,
            github: {
              ...gh,
              canPush: true,
              baseCommitSha: parentCommitSha,
              baseTreeSha: parentTreeSha,
              remoteHeadSha: parentCommitSha,
              remoteBehindBy: 0,
              remoteState: 'up-to-date',
              unpushedCount: 0,
              lastCheckedAt: now,
              lastPushedAt: now
            }
          },
          files,
          nextGitState
        )
      );

      await this.gitStateStore.save(nextGitState);
      await this.storage.updateMeta(projectId, nextMeta);

      return {
        meta: nextMeta,
        gitState: nextGitState,
        pushedCommitCount: commits.length,
        newBaseCommitSha: parentCommitSha
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const nextCanPush =
        err instanceof GitHubAuthError && err.status === 403 ? false : gh.canPush;
      const restoredMeta = normalizeProjectMeta(
        syncGitHubMetaFromWorkingTree(
          {
            ...meta,
            syncStatus: meta.syncStatus === 'conflict' ? 'conflict' : 'error',
            lastSyncError: msg,
            github: {
              ...gh,
              ...(typeof nextCanPush === 'boolean' ? { canPush: nextCanPush } : {})
            }
          },
          files,
          gitState
        )
      );
      await this.storage.updateMeta(projectId, restoredMeta).catch(() => {});
      throw err;
    }
  }

  /**
   * Commits selected (or all) working-tree changes locally and pushes immediately.
   * If pushing fails (e.g. offline or diverged), the local commit remains safely persisted.
   */
  public async commitAndPush(
    projectId: string,
    options: { message: string; paths?: string[]; onProgress?: GitHubTransferProgressCallback }
  ): Promise<GitHubPushResult> {
    await this.commitLocalChanges(projectId, {
      message: options.message,
      paths: options.paths
    });
    return this.pushCommits(projectId, { onProgress: options.onProgress });
  }

  private analyzeThreeWayMerge(
    remoteBaseShas: Record<string, string>,
    headShas: Record<string, string>,
    workingFiles: Record<string, ProjectFileContent>,
    remoteTreeMap: Record<string, string>,
    remoteHeadCommitSha: string
  ): {
    identicalNoDownload: Array<{ path: string; sha: string }>;
    toPull: Array<{ path: string; sha: string }>;
    toDeleteLocal: string[];
    conflicts: GitHubConflictItem[];
  } {
    const workingShas: Record<string, string> = {};
    for (const [p, content] of Object.entries(workingFiles)) {
      workingShas[p] = computeGitBlobSha1(content);
    }

    const allPaths = new Set<string>([
      ...Object.keys(remoteBaseShas),
      ...Object.keys(headShas),
      ...Object.keys(workingShas),
      ...Object.keys(remoteTreeMap)
    ]);

    const identicalNoDownload: Array<{ path: string; sha: string }> = [];
    const toPull: Array<{ path: string; sha: string }> = [];
    const toDeleteLocal: string[] = [];
    const conflicts: GitHubConflictItem[] = [];

    for (const path of Array.from(allPaths).sort((a, b) => a.localeCompare(b))) {
      const baseSha = remoteBaseShas[path];
      const remoteSha = remoteTreeMap[path];
      const committedSha = headShas[path];
      const workingSha = workingShas[path];
      const workingExists = workingFiles[path] !== undefined;

      const remoteChanged = baseSha !== remoteSha;
      if (!remoteChanged) continue;

      const localChangedCommitted = committedSha !== baseSha;
      const localChangedWorking = workingSha !== baseSha;
      const localChanged = localChangedCommitted || localChangedWorking;

      if (!localChanged) {
        if (remoteSha) {
          toPull.push({ path, sha: remoteSha });
        } else {
          toDeleteLocal.push(path);
        }
        continue;
      }

      // Convergent changes (both sides made identical edits or both deleted)
      if (remoteSha && workingSha === remoteSha && committedSha === remoteSha) {
        identicalNoDownload.push({ path, sha: remoteSha });
        continue;
      }
      if (!remoteSha && !workingExists && !committedSha) {
        continue;
      }

      conflicts.push({
        path,
        ...(workingExists ? { localContent: workingFiles[path] } : { localDeleted: true }),
        ...(remoteSha ? { remoteBlobSha: remoteSha } : { remoteDeleted: true }),
        remoteHeadSha: remoteHeadCommitSha
      });
    }

    return { identicalNoDownload, toPull, toDeleteLocal, conflicts };
  }

  /**
   * Pulls remote commits from GitHub using a 3-way merge.
   * Non-conflicting updates rebase queued local commits cleanly; conflicts pause for explicit resolution.
   */
  public async pullFromRemote(
    projectId: string,
    options?: { onProgress?: GitHubTransferProgressCallback }
  ): Promise<GitHubPullResult> {
    const { meta, gh, files, gitState } = await this.loadGitProjectOrThrow(projectId);
    const remoteHead = await this.api.getBranchHead(gh.owner, gh.repo, gh.branch);
    const now = Date.now();

    if (!remoteHead) {
      const nextMeta = normalizeProjectMeta(
        syncGitHubMetaFromWorkingTree(
          {
            ...meta,
            github: {
              ...gh,
              remoteHeadSha: '',
              remoteBehindBy: 0,
              remoteState: gh.baseCommitSha ? 'diverged' : 'empty',
              lastCheckedAt: now
            }
          },
          files,
          gitState
        )
      );
      await this.storage.updateMeta(projectId, nextMeta);
      return {
        meta: nextMeta,
        files,
        gitState,
        pulledCount: 0,
        deletedLocalCount: 0,
        conflicts: []
      };
    }

    if (remoteHead.commitSha === gh.baseCommitSha) {
      const nextMeta = normalizeProjectMeta(
        syncGitHubMetaFromWorkingTree(
          {
            ...meta,
            github: {
              ...gh,
              remoteHeadSha: remoteHead.commitSha,
              remoteBehindBy: 0,
              remoteState: 'up-to-date',
              lastCheckedAt: now
            }
          },
          files,
          gitState
        )
      );
      await this.storage.updateMeta(projectId, nextMeta);
      return {
        meta: nextMeta,
        files,
        gitState,
        pulledCount: 0,
        deletedLocalCount: 0,
        conflicts: []
      };
    }

    const remoteTreeMap = await this.getSupportedRemoteTreeMap(
      gh.owner,
      gh.repo,
      remoteHead.treeSha,
      normalizeSubPath(gh.subPath)
    );

    const analysis = this.analyzeThreeWayMerge(
      gitState.remoteBaseShas,
      gitState.headShas,
      files,
      remoteTreeMap,
      remoteHead.commitSha
    );

    if (analysis.conflicts.length > 0) {
      const conflictMeta = normalizeProjectMeta(
        syncGitHubMetaFromWorkingTree(
          {
            ...meta,
            syncStatus: 'conflict',
            github: {
              ...gh,
              remoteHeadSha: remoteHead.commitSha,
              remoteState: 'diverged',
              lastCheckedAt: now
            }
          },
          files,
          gitState
        )
      );
      await this.storage.updateMeta(projectId, conflictMeta);
      return {
        meta: conflictMeta,
        files,
        gitState,
        pulledCount: 0,
        deletedLocalCount: 0,
        conflicts: analysis.conflicts,
        pendingRemoteHead: {
          commitSha: remoteHead.commitSha,
          treeSha: remoteHead.treeSha,
          remoteTreeMap
        }
      };
    }

    const nextRemoteBaseFiles: Record<string, ProjectFileContent> = { ...gitState.remoteBaseFiles };
    const nextRemoteBaseShas: Record<string, string> = { ...gitState.remoteBaseShas };
    const nextWorkingFiles: Record<string, ProjectFileContent> = { ...files };

    for (const item of analysis.identicalNoDownload) {
      if (files[item.path] !== undefined) {
        nextRemoteBaseFiles[item.path] = files[item.path];
        nextRemoteBaseShas[item.path] = item.sha;
      }
    }

    const total = analysis.toPull.length + analysis.toDeleteLocal.length;
    let done = 0;
    let pulledCount = 0;
    let deletedLocalCount = 0;
    options?.onProgress?.(0, total);

    await runWithConcurrency(analysis.toPull, 4, async (item) => {
      const content = await this.api.downloadBlob(
        gh.owner,
        gh.repo,
        item.sha,
        isBinaryProjectFile(item.path)
      );
      nextRemoteBaseFiles[item.path] = content;
      nextRemoteBaseShas[item.path] = item.sha;
      nextWorkingFiles[item.path] = content;
      pulledCount++;
      done++;
      options?.onProgress?.(done, total, item.path);
    });

    for (const delPath of analysis.toDeleteLocal) {
      delete nextRemoteBaseFiles[delPath];
      delete nextRemoteBaseShas[delPath];
      if (nextWorkingFiles[delPath] !== undefined) {
        delete nextWorkingFiles[delPath];
        deletedLocalCount++;
      }
      done++;
      options?.onProgress?.(done, total, delPath);
    }

    if (Object.keys(nextWorkingFiles).length === 0) {
      nextWorkingFiles['main.scad'] = DEFAULT_STARTER_SCAD;
    }

    const rebased = replayCommitsFromBase(
      nextRemoteBaseFiles,
      nextRemoteBaseShas,
      gitState.unpushedCommits
    );

    const nextGitState: GitHubProjectStateRecord = {
      id: projectId,
      headFiles: rebased.headFiles,
      headShas: rebased.headShas,
      remoteBaseFiles: nextRemoteBaseFiles,
      remoteBaseShas: nextRemoteBaseShas,
      unpushedCommits: rebased.rebasedCommits
    };

    const nextActive =
      nextWorkingFiles[meta.activeFilePath] !== undefined
        ? meta.activeFilePath
        : pickDefaultScadPath(nextWorkingFiles);

    const nextMeta = normalizeProjectMeta(
      syncGitHubMetaFromWorkingTree(
        {
          ...meta,
          activeFilePath: nextActive,
          fileCount: Object.keys(nextWorkingFiles).length,
          scadCount: countScadFiles(nextWorkingFiles),
          updatedAt: pulledCount > 0 || deletedLocalCount > 0 ? now : meta.updatedAt,
          lastSyncedAt: now,
          lastSyncError: undefined,
          syncStatus: 'synced',
          github: {
            ...gh,
            baseCommitSha: remoteHead.commitSha,
            baseTreeSha: remoteHead.treeSha,
            remoteHeadSha: remoteHead.commitSha,
            remoteBehindBy: 0,
            remoteState: 'up-to-date',
            lastCheckedAt: now
          }
        },
        nextWorkingFiles,
        nextGitState
      )
    );

    await this.gitStateStore.save(nextGitState);
    await this.storage.saveProject(nextMeta, nextWorkingFiles);

    return {
      meta: nextMeta,
      files: nextWorkingFiles,
      gitState: nextGitState,
      pulledCount,
      deletedLocalCount,
      conflicts: []
    };
  }

  /**
   * Resolves 3-way Pull conflicts per file ('local' | 'remote' | 'both') and advances baseCommitSha
   * without auto-pushing to GitHub.
   */
  public async resolveGitHubConflicts(
    projectId: string,
    resolutions: Record<string, GitHubConflictResolution>,
    conflicts: GitHubConflictItem[],
    pendingRemoteHead: GitHubPendingRemoteHead
  ): Promise<{
    meta: ProjectMeta;
    files: Record<string, ProjectFileContent>;
    gitState: GitHubProjectStateRecord;
  }> {
    const { meta, gh, files, gitState } = await this.loadGitProjectOrThrow(projectId);
    const analysis = this.analyzeThreeWayMerge(
      gitState.remoteBaseShas,
      gitState.headShas,
      files,
      pendingRemoteHead.remoteTreeMap,
      pendingRemoteHead.commitSha
    );

    const nextRemoteBaseFiles: Record<string, ProjectFileContent> = { ...gitState.remoteBaseFiles };
    const nextRemoteBaseShas: Record<string, string> = { ...gitState.remoteBaseShas };
    const nextWorkingFiles: Record<string, ProjectFileContent> = { ...files };
    let nextUnpushedCommits = [...gitState.unpushedCommits];

    for (const item of analysis.identicalNoDownload) {
      if (files[item.path] !== undefined) {
        nextRemoteBaseFiles[item.path] = files[item.path];
        nextRemoteBaseShas[item.path] = item.sha;
      }
    }

    await runWithConcurrency(analysis.toPull, 4, async (item) => {
      const content = await this.api.downloadBlob(
        gh.owner,
        gh.repo,
        item.sha,
        isBinaryProjectFile(item.path)
      );
      nextRemoteBaseFiles[item.path] = content;
      nextRemoteBaseShas[item.path] = item.sha;
      nextWorkingFiles[item.path] = content;
    });

    for (const delPath of analysis.toDeleteLocal) {
      delete nextRemoteBaseFiles[delPath];
      delete nextRemoteBaseShas[delPath];
      delete nextWorkingFiles[delPath];
    }

    // Download remote blobs for conflicts so remoteBaseFiles stays accurate even when 'local' wins
    const conflictRemoteBlobs: Record<string, ProjectFileContent> = {};
    const remoteConflictTargets = conflicts.filter((c) => Boolean(c.remoteBlobSha));
    await runWithConcurrency(remoteConflictTargets, 4, async (c) => {
      if (!c.remoteBlobSha) return;
      conflictRemoteBlobs[c.path] = await this.api.downloadBlob(
        gh.owner,
        gh.repo,
        c.remoteBlobSha,
        isBinaryProjectFile(c.path)
      );
    });

    for (const conflict of conflicts) {
      const choice = resolutions[conflict.path] || 'both';

      if (conflict.remoteBlobSha && conflictRemoteBlobs[conflict.path] !== undefined) {
        nextRemoteBaseFiles[conflict.path] = conflictRemoteBlobs[conflict.path];
        nextRemoteBaseShas[conflict.path] = conflict.remoteBlobSha;
      } else if (conflict.remoteDeleted) {
        delete nextRemoteBaseFiles[conflict.path];
        delete nextRemoteBaseShas[conflict.path];
      }

      if (choice === 'local') {
        if (conflict.localDeleted) {
          delete nextWorkingFiles[conflict.path];
        } else if (conflict.localContent !== undefined) {
          nextWorkingFiles[conflict.path] = conflict.localContent;
        }
      } else if (choice === 'remote') {
        if (conflict.remoteDeleted) {
          delete nextWorkingFiles[conflict.path];
        } else if (conflictRemoteBlobs[conflict.path] !== undefined) {
          nextWorkingFiles[conflict.path] = conflictRemoteBlobs[conflict.path];
        }
        nextUnpushedCommits = stripPathFromCommits(nextUnpushedCommits, conflict.path);
      } else {
        // 'both': keep remote version at original path & save local copy under conflict filename
        if (!conflict.localDeleted && conflict.localContent !== undefined) {
          const copyPath = makeConflictCopyPath(conflict.path, nextWorkingFiles);
          nextWorkingFiles[copyPath] = conflict.localContent;
        }
        if (conflict.remoteDeleted) {
          delete nextWorkingFiles[conflict.path];
        } else if (conflictRemoteBlobs[conflict.path] !== undefined) {
          nextWorkingFiles[conflict.path] = conflictRemoteBlobs[conflict.path];
        }
        nextUnpushedCommits = stripPathFromCommits(nextUnpushedCommits, conflict.path);
      }
    }

    if (Object.keys(nextWorkingFiles).length === 0) {
      nextWorkingFiles['main.scad'] = DEFAULT_STARTER_SCAD;
    }

    const rebased = replayCommitsFromBase(
      nextRemoteBaseFiles,
      nextRemoteBaseShas,
      nextUnpushedCommits
    );

    const nextGitState: GitHubProjectStateRecord = {
      id: projectId,
      headFiles: rebased.headFiles,
      headShas: rebased.headShas,
      remoteBaseFiles: nextRemoteBaseFiles,
      remoteBaseShas: nextRemoteBaseShas,
      unpushedCommits: rebased.rebasedCommits
    };

    const now = Date.now();
    const nextActive =
      nextWorkingFiles[meta.activeFilePath] !== undefined
        ? meta.activeFilePath
        : pickDefaultScadPath(nextWorkingFiles);

    const nextMeta = normalizeProjectMeta(
      syncGitHubMetaFromWorkingTree(
        {
          ...meta,
          activeFilePath: nextActive,
          fileCount: Object.keys(nextWorkingFiles).length,
          scadCount: countScadFiles(nextWorkingFiles),
          updatedAt: now,
          lastSyncedAt: now,
          lastSyncError: undefined,
          syncStatus: 'synced',
          github: {
            ...gh,
            baseCommitSha: pendingRemoteHead.commitSha,
            baseTreeSha: pendingRemoteHead.treeSha,
            remoteHeadSha: pendingRemoteHead.commitSha,
            remoteBehindBy: 0,
            remoteState: 'up-to-date',
            lastCheckedAt: now
          }
        },
        nextWorkingFiles,
        nextGitState
      )
    );

    await this.gitStateStore.save(nextGitState);
    await this.storage.saveProject(nextMeta, nextWorkingFiles);

    return { meta: nextMeta, files: nextWorkingFiles, gitState: nextGitState };
  }

  /**
   * Forks a read-only GitHub repository into the signed-in user's own GitHub account
   * and repoints the project while preserving all uncommitted edits and local commits.
   * Never pushes automatically.
   */
  public async forkProjectToOwnAccount(
    projectId: string,
    options?: {
      forkName?: string;
      waitForReadyMs?: number;
      pollIntervalMs?: number;
      onProgress?: (stageText: string) => void;
    }
  ): Promise<{
    meta: ProjectMeta;
    gitState: GitHubProjectStateRecord;
    forkRepo: GitHubRepoInfo;
    divergedFromUpstream: boolean;
  }> {
    if (!this.api.isSignedIn()) {
      throw new GitHubAuthError(
        'Zum Anlegen eines Forks bitte zuerst ein GitHub-Token in den GitHub-Einstellungen hinterlegen.'
      );
    }

    const { meta, gh, files, gitState } = await this.loadGitProjectOrThrow(projectId);
    const user = this.api.getUserInfo() || (await this.api.verifyConnection());

    if (gh.owner.toLowerCase() === user.login.toLowerCase()) {
      throw new Error(
        `Dieses Repository gehört bereits deinem Konto (@${user.login}). Prüfe stattdessen die Schreibrechte deines Tokens („Contents: Read and write“).`
      );
    }

    options?.onProgress?.(`Erstelle Fork von ${gh.owner}/${gh.repo}…`);
    const forkRepo = await this.api.forkRepo(gh.owner, gh.repo, {
      name: options?.forkName,
      defaultBranchOnly: false
    });

    const waitMs = options?.waitForReadyMs ?? 15_000;
    const pollMs = options?.pollIntervalMs ?? 1_200;
    const deadline = Date.now() + waitMs;

    let forkHead: { commitSha: string; treeSha: string } | null = null;
    while (true) {
      forkHead = await this.api.getBranchHead(forkRepo.owner, forkRepo.name, gh.branch);
      if (forkHead || Date.now() >= deadline) break;
      options?.onProgress?.('Warte auf Bereitstellung des GitHub-Forks…');
      const remaining = Math.max(0, deadline - Date.now());
      if (remaining <= 0) break;
      await new Promise((r) => setTimeout(r, Math.min(pollMs, remaining)));
    }

    if (!forkHead && gh.baseCommitSha && forkRepo.defaultBranch !== gh.branch) {
      await this.api
        .getBranchHead(forkRepo.owner, forkRepo.name, forkRepo.defaultBranch)
        .catch(() => null);
    }

    const divergedFromUpstream = Boolean(
      gh.baseCommitSha && forkHead && forkHead.commitSha !== gh.baseCommitSha
    );

    const updatedMeta = normalizeProjectMeta(
      syncGitHubMetaFromWorkingTree(
        {
          ...meta,
          lastSyncError: undefined,
          syncStatus: divergedFromUpstream ? 'conflict' : undefined,
          github: {
            ...gh,
            owner: forkRepo.owner,
            repo: forkRepo.name,
            htmlUrl: forkRepo.htmlUrl,
            isPrivate: forkRepo.isPrivate,
            canPush: true,
            upstreamOwner: gh.upstreamOwner || gh.owner,
            upstreamRepo: gh.upstreamRepo || gh.repo,
            remoteHeadSha: forkHead?.commitSha ?? gh.baseCommitSha,
            remoteState: !forkHead
              ? gh.baseCommitSha
                ? 'unknown'
                : 'empty'
              : divergedFromUpstream
              ? 'diverged'
              : 'up-to-date',
            remoteBehindBy: divergedFromUpstream ? 1 : 0,
            lastCheckedAt: Date.now()
          }
        },
        files,
        gitState
      )
    );

    await this.storage.updateMeta(projectId, updatedMeta);
    return {
      meta: updatedMeta,
      gitState,
      forkRepo,
      divergedFromUpstream
    };
  }
}

export function normalizeGitHubRepoNameInput(raw: string): string {
  return normalizeRelativePath(raw).replace(/\//g, '-');
}

export const githubSyncService = new GitHubSyncService(
  savedProjectsStorage,
  githubProjectStateStorage,
  githubClient
);
