import JSZip from 'jszip';
import { GitHubApiAdapter, GitHubApiError, GitHubAuthError, githubClient } from './githubClient';
import {
  DriveApiAdapter,
  DriveApiError,
  DriveAuthError,
  DriveAuthMode,
  DriveItemMetadata,
  googleDriveClient,
  runWithConcurrency
} from './googleDrive';
import { fromRepoPath, normalizeSubPath } from './gitUtils';
import {
  ProjectFileContent,
  countScadFiles,
  isBinaryProjectFile,
  isSupportedProjectFile,
  pickDefaultScadPath,
  stripCommonRootFolder
} from './projectUtils';
import { ShareSourceType, ShareTarget } from './shareLinks';

const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

export type SharedAuthRequiredReason = 'no_api_key' | 'forbidden_or_private' | 'missing_auth';

export class SharedLoadAuthRequiredError extends Error {
  public readonly source: ShareSourceType;
  public readonly reason: SharedAuthRequiredReason;

  constructor(source: ShareSourceType, reason: SharedAuthRequiredReason, message: string) {
    super(message);
    this.name = 'SharedLoadAuthRequiredError';
    this.source = source;
    this.reason = reason;
  }
}

export interface ResolvedSharedGitHubInfo {
  owner: string;
  repo: string;
  branch: string;
  subPath?: string;
  commitSha: string;
  treeSha: string;
  isPrivate: boolean;
  htmlUrl: string;
  canPush?: boolean;
  blobShas: Record<string, string>;
}

export interface ResolvedSharedDriveInfo {
  driveId: string;
  itemType: 'folder' | 'file';
  name: string;
  usedApiKey: boolean;
}

export interface LoadedSharedProject {
  target: ShareTarget;
  displayName: string;
  files: Record<string, ProjectFileContent>;
  remoteFilesSnapshot: Record<string, ProjectFileContent>;
  activeFilePath: string;
  requestedFileMissing?: boolean;
  resolvedGitHub?: ResolvedSharedGitHubInfo;
  resolvedDrive?: ResolvedSharedDriveInfo;
}

export interface SharedProjectLoaderDeps {
  github?: GitHubApiAdapter;
  drive?: DriveApiAdapter;
}

function getBaseName(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(idx + 1) : relPath;
}

function resolveTargetFilePath(
  files: Record<string, ProjectFileContent>,
  requestedFile?: string,
  subPath?: string
): { path: string; requestedFileMissing: boolean } {
  const keys = Object.keys(files);
  if (requestedFile) {
    if (files[requestedFile] !== undefined) {
      return { path: requestedFile, requestedFileMissing: false };
    }

    if (subPath && requestedFile.startsWith(`${subPath}/`)) {
      const stripped = requestedFile.slice(subPath.length + 1);
      if (files[stripped] !== undefined) {
        return { path: stripped, requestedFileMissing: false };
      }
    }

    const reqLower = requestedFile.toLowerCase();
    const ciMatch = keys.find((k) => k.toLowerCase() === reqLower);
    if (ciMatch) {
      return { path: ciMatch, requestedFileMissing: false };
    }

    return { path: pickDefaultScadPath(files), requestedFileMissing: true };
  }

  return { path: pickDefaultScadPath(files), requestedFileMissing: false };
}

async function loadSharedFromGitHub(
  target: Extract<ShareTarget, { source: 'github' }>,
  api: GitHubApiAdapter,
  onProgress?: (stage: string, done?: number, total?: number) => void
): Promise<LoadedSharedProject> {
  onProgress?.('Lade Repository-Informationen…');
  let repoInfo;
  try {
    repoInfo = await api.getRepo(target.owner.trim(), target.repo.trim());
  } catch (err) {
    if (err instanceof GitHubAuthError) {
      throw new SharedLoadAuthRequiredError(
        'github',
        api.isSignedIn() ? 'forbidden_or_private' : 'missing_auth',
        err.message
      );
    }
    if (err instanceof GitHubApiError && (err.status === 403 || err.status === 404)) {
      if (err.rateLimitRemaining === 0) {
        throw err;
      }
      if (!api.isSignedIn()) {
        throw new SharedLoadAuthRequiredError(
          'github',
          'forbidden_or_private',
          'Repository wurde nicht gefunden oder ist privat. Falls du Zugriff hast, hinterlege ein GitHub-Token.'
        );
      }
    }
    throw err;
  }

  const ref = (target.ref || repoInfo.defaultBranch || 'main').trim();
  const subPath = normalizeSubPath(target.subPath);

  onProgress?.(`Prüfe Stand (${ref})…`);
  const head = await api.resolveRefCommit(repoInfo.owner, repoInfo.name, ref);
  if (!head) {
    throw new Error(
      `Branch, Tag oder Commit „${ref}“ wurde in ${repoInfo.owner}/${repoInfo.name} nicht gefunden.`
    );
  }

  const tree = await api.getRecursiveTree(repoInfo.owner, repoInfo.name, head.treeSha);
  const candidates: Array<{ relPath: string; repoPath: string; blobSha: string }> = [];
  for (const entry of tree.entries) {
    if (entry.type !== 'blob') continue;
    const relPath = fromRepoPath(entry.path, subPath);
    if (!relPath || !isSupportedProjectFile(relPath)) continue;
    candidates.push({ relPath, repoPath: entry.path, blobSha: entry.sha });
  }

  const files: Record<string, ProjectFileContent> = {};
  const blobShas: Record<string, string> = {};
  const total = candidates.length;
  let done = 0;

  onProgress?.('Lade Projektdateien von GitHub…', 0, total);

  await runWithConcurrency(candidates, 6, async (item) => {
    const isBinary = isBinaryProjectFile(item.relPath);
    let content: ProjectFileContent;
    if (!repoInfo.isPrivate) {
      try {
        content = await api.downloadRawFile(
          repoInfo.owner,
          repoInfo.name,
          head.commitSha,
          item.repoPath,
          isBinary
        );
      } catch {
        content = await api.downloadBlob(repoInfo.owner, repoInfo.name, item.blobSha, isBinary);
      }
    } else {
      content = await api.downloadBlob(repoInfo.owner, repoInfo.name, item.blobSha, isBinary);
    }

    files[item.relPath] = content;
    blobShas[item.relPath] = item.blobSha;
    done++;
    onProgress?.(item.relPath, done, total);
  });

  if (countScadFiles(files) === 0) {
    throw new Error(
      'In diesem GitHub-Repository (bzw. dem gewählten Unterordner) wurden keine .scad-Dateien gefunden.'
    );
  }

  const resolvedFile = resolveTargetFilePath(files, target.file, subPath);
  const displayName =
    target.name?.trim() ||
    (subPath ? `${repoInfo.name}-${getBaseName(subPath)}` : repoInfo.name) ||
    repoInfo.name;

  return {
    target: {
      ...target,
      ref,
      ...(subPath ? { subPath } : {})
    },
    displayName,
    files,
    remoteFilesSnapshot: { ...files },
    activeFilePath: resolvedFile.path,
    requestedFileMissing: resolvedFile.requestedFileMissing,
    resolvedGitHub: {
      owner: repoInfo.owner,
      repo: repoInfo.name,
      branch: ref,
      ...(subPath ? { subPath } : {}),
      commitSha: head.commitSha,
      treeSha: head.treeSha,
      isPrivate: repoInfo.isPrivate,
      htmlUrl: repoInfo.htmlUrl,
      canPush: api.isSignedIn() ? repoInfo.permissions?.push : false,
      blobShas
    }
  };
}

async function loadSharedFromDrive(
  target: Extract<ShareTarget, { source: 'gdrive' }>,
  drive: DriveApiAdapter,
  onProgress?: (stage: string, done?: number, total?: number) => void
): Promise<LoadedSharedProject> {
  const effectiveApiKey = drive.getEffectiveApiKey();
  let authMode: DriveAuthMode;
  if (drive.isSignedIn()) {
    authMode = 'oauth';
  } else if (effectiveApiKey) {
    authMode = 'apikey';
  } else {
    throw new SharedLoadAuthRequiredError(
      'gdrive',
      'no_api_key',
      'Um diesen Google-Drive-Link zu öffnen, melde dich kurz mit Google an (oder hinterlege einen Google Drive API-Key).'
    );
  }

  onProgress?.('Lade Google-Drive-Metadaten…');
  let meta: DriveItemMetadata;
  try {
    meta = await drive.getItemMetadata(target.driveId, authMode);
  } catch (err) {
    if (err instanceof DriveAuthError && authMode === 'oauth') {
      if (effectiveApiKey) {
        authMode = 'apikey';
        try {
          meta = await drive.getItemMetadata(target.driveId, 'apikey');
        } catch (fallbackErr) {
          if (
            fallbackErr instanceof DriveApiError &&
            (fallbackErr.status === 401 || fallbackErr.status === 403 || fallbackErr.status === 404)
          ) {
            throw new SharedLoadAuthRequiredError(
              'gdrive',
              'forbidden_or_private',
              'Dieser Google-Drive-Ordner bzw. diese Datei ist nicht öffentlich freigegeben. Melde dich erneut mit Google an, um darauf zuzugreifen.'
            );
          }
          throw fallbackErr;
        }
      } else {
        throw new SharedLoadAuthRequiredError(
          'gdrive',
          'missing_auth',
          'Google-Drive-Sitzung abgelaufen. Bitte melde dich erneut mit Google an.'
        );
      }
    } else if (
      authMode === 'apikey' &&
      err instanceof DriveApiError &&
      (err.status === 401 || err.status === 403 || err.status === 404)
    ) {
      throw new SharedLoadAuthRequiredError(
        'gdrive',
        'forbidden_or_private',
        'Dieser Google-Drive-Ordner bzw. diese Datei ist nicht öffentlich freigegeben. Melde dich mit Google an, falls der Zugriff für dein Konto freigegeben wurde.'
      );
    } else {
      throw err;
    }
  }

  let files: Record<string, ProjectFileContent> = {};
  const isFolder = meta.mimeType === DRIVE_FOLDER_MIME;

  if (isFolder) {
    onProgress?.(`Durchsuche Ordner „${meta.name}“…`);
    const tree = await drive.listFolderTreeRecursiveWithAuth(meta.id, authMode);
    const total = tree.files.length;
    let done = 0;
    onProgress?.('Lade Dateien von Google Drive…', 0, total);

    await runWithConcurrency(tree.files, 4, async (rf) => {
      const content = await drive.downloadFileWithAuth(
        rf.id,
        isBinaryProjectFile(rf.relPath),
        authMode
      );
      files[rf.relPath] = content;
      done++;
      onProgress?.(rf.relPath, done, total);
    });
  } else if (/\.zip$/i.test(meta.name)) {
    onProgress?.(`Lade Archiv „${meta.name}“…`, 0, 1);
    const rawZip = await drive.downloadFileWithAuth(meta.id, true, authMode);
    const zipBytes = rawZip instanceof Uint8Array ? rawZip : new Uint8Array(0);
    const zip = await JSZip.loadAsync(zipBytes);
    const rawFilesMap: Record<string, ProjectFileContent> = {};

    for (const [rawPath, zipEntry] of Object.entries(zip.files)) {
      if (!zipEntry.dir && isSupportedProjectFile(rawPath)) {
        const cleanPath = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
        rawFilesMap[cleanPath] = isBinaryProjectFile(cleanPath)
          ? await zipEntry.async('uint8array')
          : await zipEntry.async('string');
      }
    }
    files = stripCommonRootFolder(rawFilesMap);
    onProgress?.(meta.name, 1, 1);
  } else if (isSupportedProjectFile(meta.name)) {
    onProgress?.(`Lade Datei „${meta.name}“…`, 0, 1);
    const content = await drive.downloadFileWithAuth(
      meta.id,
      isBinaryProjectFile(meta.name),
      authMode
    );
    files[meta.name] = content;
    onProgress?.(meta.name, 1, 1);
  } else {
    throw new Error(
      `Die verlinkte Google-Drive-Datei „${meta.name}“ ist weder ein Ordner noch eine unterstützte .scad- oder .zip-Datei.`
    );
  }

  if (countScadFiles(files) === 0) {
    throw new Error('In diesem Google-Drive-Projekt wurden keine .scad-Dateien gefunden.');
  }

  const resolvedFile = resolveTargetFilePath(files, target.file);
  const displayName =
    target.name?.trim() || meta.name.replace(/\.(scad|zip)$/i, '') || 'Geteiltes Projekt';

  return {
    target,
    displayName,
    files,
    remoteFilesSnapshot: { ...files },
    activeFilePath: resolvedFile.path,
    requestedFileMissing: resolvedFile.requestedFileMissing,
    resolvedDrive: {
      driveId: meta.id,
      itemType: isFolder ? 'folder' : 'file',
      name: meta.name,
      usedApiKey: authMode === 'apikey'
    }
  };
}

/**
 * Loads a shared WebSCAD project from GitHub or Google Drive strictly in-memory without writing to IndexedDB.
 */
export async function loadSharedProject(
  target: ShareTarget,
  options?: {
    onProgress?: (stage: string, done?: number, total?: number) => void;
    deps?: SharedProjectLoaderDeps;
  }
): Promise<LoadedSharedProject> {
  const gh = options?.deps?.github || githubClient;
  const drive = options?.deps?.drive || googleDriveClient;

  if (target.source === 'github') {
    return loadSharedFromGitHub(target, gh, options?.onProgress);
  }
  return loadSharedFromDrive(target, drive, options?.onProgress);
}
