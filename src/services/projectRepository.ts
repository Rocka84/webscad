import {
  DriveFileRef,
  ProjectMeta,
  ProjectStorageType,
  SavedProjectKind,
  SavedProjectMeta,
  SavedProjectsStoreLike,
  githubProjectStateStorage,
  normalizeProjectMeta,
  savedProjectsStorage
} from './libraryStorage';
import {
  DriveApiAdapter,
  DriveAuthError,
  DriveFolderItem,
  DriveRemoteFile,
  googleDriveClient,
  runWithConcurrency
} from './googleDrive';
import {
  ProjectFileContent,
  countScadFiles,
  isBinaryProjectFile,
  makeProjectId,
  pickDefaultScadPath
} from './projectUtils';
import { normalizeRelativePath } from './fileTreeUtils';
import { exportProjectAsZip } from './projectExport';

export type ProjectListItem = ProjectMeta & {
  isRemoteOnly?: boolean;
};

export interface SyncConflictItem {
  path: string;
  localContent: ProjectFileContent;
  remoteFileId: string;
  remoteModifiedTime?: string;
}

export interface SyncResult {
  meta: ProjectMeta;
  files: Record<string, ProjectFileContent>;
  pulledCount: number;
  pushedCount: number;
  deletedRemoteCount: number;
  deletedLocalCount: number;
  conflicts: SyncConflictItem[];
}

export interface MoveProgress {
  stage: 'preparing' | 'pulling' | 'uploading' | 'verifying' | 'cleaning' | 'done';
  done: number;
  total: number;
  currentFile?: string;
}

export type ConflictResolution = 'local' | 'remote' | 'both';

export interface CreateProjectOptions {
  name: string;
  storageType: ProjectStorageType;
  kind: SavedProjectKind;
  files: Record<string, ProjectFileContent>;
  activeFilePath?: string;
  onProgress?: (done: number, total: number, currentFile?: string) => void;
}

export interface TransferProgressCallback {
  (done: number, total: number, currentFile?: string): void;
}

const DEFAULT_BLANK_SCAD =
  '// Neues OpenSCAD Modell\n$fn = 40;\n\ncube([20, 20, 20], center = true);\n';

function sanitizeFileMap(
  files: Record<string, ProjectFileContent>
): Record<string, ProjectFileContent> {
  const cleaned: Record<string, ProjectFileContent> = {};
  for (const [rawPath, content] of Object.entries(files)) {
    const clean = normalizeRelativePath(rawPath) || rawPath.replace(/^\/+/, '');
    if (clean) cleaned[clean] = content;
  }
  if (Object.keys(cleaned).length === 0) {
    cleaned['main.scad'] = DEFAULT_BLANK_SCAD;
  }
  return cleaned;
}

function getParentDir(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(0, idx) : '';
}

function getBaseName(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(idx + 1) : relPath;
}

function pickUniqueFolderName(desired: string, existingNames: Set<string>): string {
  const cleanDesired = desired.trim() || 'WebSCAD_Projekt';
  const lowerExisting = new Set(Array.from(existingNames).map((n) => n.toLowerCase()));
  if (!lowerExisting.has(cleanDesired.toLowerCase())) {
    return cleanDesired;
  }
  let counter = 2;
  while (lowerExisting.has(`${cleanDesired} (${counter})`.toLowerCase())) {
    counter++;
  }
  return `${cleanDesired} (${counter})`;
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

export class ProjectRepository {
  private readonly storage: SavedProjectsStoreLike;
  private readonly drive: DriveApiAdapter;
  private readonly remoteOnlyCache = new Map<string, ProjectListItem>();
  private readonly inFlightSyncs = new Map<string, Promise<SyncResult>>();

  constructor(storage: SavedProjectsStoreLike, drive: DriveApiAdapter) {
    this.storage = storage;
    this.drive = drive;
  }

  private async uploadFilesMapToDriveFolder(
    driveFolderId: string,
    files: Record<string, ProjectFileContent>,
    onProgress?: TransferProgressCallback
  ): Promise<{
    driveFileMap: Record<string, DriveFileRef>;
    driveSubfolderMap: Record<string, string>;
  }> {
    const entries = Object.entries(files);
    const total = entries.length;
    const driveSubfolderMap: Record<string, string> = {};
    const driveFileMap: Record<string, DriveFileRef> = {};
    let done = 0;

    onProgress?.(0, total);

    await runWithConcurrency(entries, 4, async ([relPath, content]) => {
      const dir = getParentDir(relPath);
      const fileName = getBaseName(relPath);
      const parentId = dir
        ? await this.drive.ensureFolderPath(driveFolderId, dir, driveSubfolderMap)
        : driveFolderId;

      const uploaded = await this.drive.uploadFile(parentId, fileName, content);
      if (!uploaded.fileId) {
        throw new Error(`Upload für "${relPath}" lieferte keine Google-Drive-Datei-ID.`);
      }
      driveFileMap[relPath] = uploaded;
      done++;
      onProgress?.(done, total, relPath);
    });

    if (Object.keys(driveFileMap).length !== entries.length) {
      throw new Error('Nicht alle Dateien konnten auf Google Drive verifiziert werden.');
    }

    return { driveFileMap, driveSubfolderMap };
  }

  /**
   * Lists all local Browser/cached Drive projects and optionally discovers uncached Drive project folders.
   */
  public async listAllProjects(options?: {
    discoverDrive?: boolean;
  }): Promise<ProjectListItem[]> {
    const localItems = await this.storage.list();
    const result: ProjectListItem[] = localItems.map((m) => ({ ...m, isRemoteOnly: false }));

    const cfg = this.drive.getConfig();
    if (options?.discoverDrive && this.drive.isSignedIn() && cfg.rootFolderId) {
      const remoteFolders = await this.drive.listProjectFolders(cfg.rootFolderId);
      const localByDriveId = new Map<string, ProjectListItem>();
      for (const item of result) {
        if (item.storageType === 'gdrive' && item.driveFolderId) {
          localByDriveId.set(item.driveFolderId, item);
        }
      }

      const freshRemoteIds = new Set<string>();
      for (const folder of remoteFolders) {
        const existingLocal = localByDriveId.get(folder.id);
        if (existingLocal) {
          if (folder.name && folder.name !== existingLocal.name) {
            existingLocal.name = folder.name;
            this.storage.updateMeta(existingLocal.id, { name: folder.name }).catch(() => {});
          }
          continue;
        }

        const remoteId = `gdrive_${folder.id}`;
        const ts = folder.modifiedTime ? Date.parse(folder.modifiedTime) || Date.now() : Date.now();
        const remoteItem: ProjectListItem = {
          id: remoteId,
          name: folder.name,
          kind: 'folder',
          storageType: 'gdrive',
          fileCount: 0,
          scadCount: 0,
          activeFilePath: '',
          createdAt: ts,
          updatedAt: ts,
          driveFolderId: folder.id,
          driveRootFolderId: cfg.rootFolderId,
          syncStatus: 'synced',
          isRemoteOnly: true
        };
        freshRemoteIds.add(remoteId);
        this.remoteOnlyCache.set(remoteId, remoteItem);
        result.push(remoteItem);
      }

      for (const cachedId of Array.from(this.remoteOnlyCache.keys())) {
        if (!freshRemoteIds.has(cachedId)) {
          this.remoteOnlyCache.delete(cachedId);
        }
      }
    }

    result.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return result;
  }

  /**
   * Creates a new project in either Browser IndexedDB or Google Drive (+ local offline cache).
   */
  public async createProject(
    options: CreateProjectOptions
  ): Promise<{ meta: ProjectMeta; files: Record<string, ProjectFileContent> }> {
    const cleanName = options.name.trim() || 'NeuesProjekt';
    const cleanedFiles = sanitizeFileMap(options.files);
    const activePath =
      options.activeFilePath && cleanedFiles[options.activeFilePath] !== undefined
        ? options.activeFilePath
        : pickDefaultScadPath(cleanedFiles);
    const now = Date.now();
    const projectId = makeProjectId(cleanName);

    if (options.storageType === 'browser') {
      const meta = normalizeProjectMeta({
        id: projectId,
        name: cleanName,
        kind: options.kind,
        storageType: 'browser',
        fileCount: Object.keys(cleanedFiles).length,
        scadCount: countScadFiles(cleanedFiles),
        activeFilePath: activePath,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'local'
      });
      await this.storage.saveProject(meta, cleanedFiles);
      return { meta, files: cleanedFiles };
    }

    if (!this.drive.isSignedIn()) {
      throw new DriveAuthError('Bitte zuerst bei Google Drive anmelden.');
    }
    const cfg = this.drive.getConfig();
    if (!cfg.rootFolderId) {
      throw new Error('Bitte zuerst einen Google-Drive-Basisordner in den Einstellungen auswählen.');
    }

    const existingFolders = await this.drive.listProjectFolders(cfg.rootFolderId);
    const finalName = pickUniqueFolderName(
      cleanName,
      new Set(existingFolders.map((f) => f.name))
    );

    const createdFolder = await this.drive.createFolder(finalName, cfg.rootFolderId);

    try {
      const { driveFileMap, driveSubfolderMap } = await this.uploadFilesMapToDriveFolder(
        createdFolder.id,
        cleanedFiles,
        options.onProgress
      );

      const meta = normalizeProjectMeta({
        id: projectId,
        name: finalName,
        kind: options.kind,
        storageType: 'gdrive',
        fileCount: Object.keys(cleanedFiles).length,
        scadCount: countScadFiles(cleanedFiles),
        activeFilePath: activePath,
        createdAt: now,
        updatedAt: now,
        driveFolderId: createdFolder.id,
        driveRootFolderId: cfg.rootFolderId,
        driveFileMap,
        driveSubfolderMap,
        dirtyPaths: [],
        deletedPaths: [],
        syncStatus: 'synced',
        lastSyncedAt: Date.now()
      });

      await this.storage.saveProject(meta, cleanedFiles);
      return { meta, files: cleanedFiles };
    } catch (err) {
      try {
        await this.drive.trashItem(createdFolder.id);
      } catch {
        // Ignore rollback cleanup failure
      }
      throw err;
    }
  }

  /**
   * Opens a project from local IndexedDB cache or downloads a remote-only Google Drive folder.
   */
  public async openProject(
    itemOrId: ProjectListItem | string,
    onProgress?: TransferProgressCallback
  ): Promise<{ meta: ProjectMeta; files: Record<string, ProjectFileContent> } | null> {
    const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.id;
    const localExisting = await this.storage.getProject(id);
    if (localExisting && Object.keys(localExisting.files).length > 0) {
      return localExisting;
    }

    const remoteCandidate: ProjectListItem | undefined =
      typeof itemOrId !== 'string' ? itemOrId : this.remoteOnlyCache.get(id);

    const driveFolderId =
      remoteCandidate?.driveFolderId ||
      (id.startsWith('gdrive_') ? id.slice('gdrive_'.length) : undefined);

    if (!driveFolderId) {
      return null;
    }

    // Check if this Drive folder is already cached under a different local ID
    const allLocal = await this.storage.list();
    const matchedLocal = allLocal.find(
      (p) => p.storageType === 'gdrive' && p.driveFolderId === driveFolderId
    );
    if (matchedLocal) {
      const fullLocal = await this.storage.getProject(matchedLocal.id);
      if (fullLocal && Object.keys(fullLocal.files).length > 0) {
        return fullLocal;
      }
    }

    if (!this.drive.isSignedIn()) {
      throw new DriveAuthError('Bitte zuerst bei Google Drive anmelden, um dieses Projekt zu laden.');
    }

    const tree = await this.drive.listFolderTreeRecursive(driveFolderId);
    const total = tree.files.length;
    const files: Record<string, ProjectFileContent> = {};
    const driveFileMap: Record<string, DriveFileRef> = {};
    let done = 0;

    onProgress?.(0, total);

    await runWithConcurrency(tree.files, 4, async (rf) => {
      const content = await this.drive.downloadFile(rf.id, isBinaryProjectFile(rf.relPath));
      files[rf.relPath] = content;
      driveFileMap[rf.relPath] = {
        fileId: rf.id,
        modifiedTime: rf.modifiedTime,
        md5Checksum: rf.md5Checksum
      };
      done++;
      onProgress?.(done, total, rf.relPath);
    });

    const now = Date.now();
    const cfg = this.drive.getConfig();
    const activeFilePath = pickDefaultScadPath(files);
    const meta = normalizeProjectMeta({
      id: matchedLocal?.id || id,
      name: remoteCandidate?.name || 'Drive-Projekt',
      kind: 'folder',
      storageType: 'gdrive',
      fileCount: Object.keys(files).length,
      scadCount: countScadFiles(files),
      activeFilePath,
      createdAt: remoteCandidate?.createdAt || now,
      updatedAt: now,
      driveFolderId,
      driveRootFolderId: remoteCandidate?.driveRootFolderId || cfg.rootFolderId,
      driveFileMap,
      driveSubfolderMap: tree.subfolderMap,
      dirtyPaths: [],
      deletedPaths: [],
      syncStatus: 'synced',
      lastSyncedAt: now
    });

    await this.storage.saveProject(meta, files);
    this.remoteOnlyCache.delete(id);
    return { meta, files };
  }

  public async saveFile(
    projectId: string,
    relPath: string,
    content: ProjectFileContent
  ): Promise<ProjectMeta | null> {
    return this.storage.saveFile(projectId, relPath, content);
  }

  public async saveFiles(
    projectId: string,
    filesToMerge: Record<string, ProjectFileContent>
  ): Promise<ProjectMeta | null> {
    return this.storage.saveFiles(projectId, filesToMerge);
  }

  public async deleteFile(
    projectId: string,
    relPath: string
  ): Promise<{ meta: ProjectMeta; files: Record<string, ProjectFileContent> } | null> {
    return this.storage.deleteFile(projectId, relPath);
  }

  /**
   * Renames a file path inside a project, immediately renaming on Drive when online & in the same directory.
   */
  public async renameFile(
    projectId: string,
    oldPath: string,
    newPath: string
  ): Promise<{ meta: ProjectMeta; files: Record<string, ProjectFileContent> } | null> {
    const cleanOld = normalizeRelativePath(oldPath);
    const cleanNew = normalizeRelativePath(newPath);
    if (!cleanOld || !cleanNew || cleanOld === cleanNew) return null;

    const prevMeta = await this.storage.getMeta(projectId);
    const res = await this.storage.renameFile(projectId, cleanOld, cleanNew);
    if (!res) return null;

    if (
      prevMeta?.storageType === 'gdrive' &&
      this.drive.isSignedIn() &&
      getParentDir(cleanOld) === getParentDir(cleanNew) &&
      prevMeta.driveFileMap?.[cleanOld]?.fileId
    ) {
      try {
        const ref = prevMeta.driveFileMap[cleanOld];
        await this.drive.renameItem(ref.fileId, getBaseName(cleanNew));

        const nextFileMap = { ...(res.meta.driveFileMap || {}) };
        delete nextFileMap[cleanOld];
        nextFileMap[cleanNew] = ref;

        const nextDirty = (res.meta.dirtyPaths || []).filter((p) => p !== cleanNew);
        const nextDeleted = (res.meta.deletedPaths || []).filter((p) => p !== cleanOld);
        const updatedMeta = await this.storage.updateMeta(projectId, {
          driveFileMap: nextFileMap,
          dirtyPaths: nextDirty,
          deletedPaths: nextDeleted,
          syncStatus:
            nextDirty.length === 0 && nextDeleted.length === 0 ? 'synced' : res.meta.syncStatus
        });
        if (updatedMeta) {
          return { meta: updatedMeta, files: res.files };
        }
      } catch {
        // Offline / network fallback: deletedPaths + dirtyPaths already tracked by storage.renameFile
      }
    }

    return res;
  }

  public async updateMeta(
    projectId: string,
    patch: Partial<Omit<SavedProjectMeta, 'id'>>
  ): Promise<ProjectMeta | null> {
    return this.storage.updateMeta(projectId, patch);
  }

  /**
   * Renames a project both locally and in Google Drive when backed by Drive.
   */
  public async renameProject(projectId: string, newName: string): Promise<ProjectMeta | null> {
    const cleanName = newName.trim();
    if (!cleanName) {
      throw new Error('Projektname darf nicht leer sein.');
    }

    const meta = await this.storage.getMeta(projectId);
    if (!meta) {
      const remote = this.remoteOnlyCache.get(projectId);
      if (remote?.driveFolderId) {
        if (!this.drive.isSignedIn()) {
          throw new DriveAuthError('Zum Umbenennen eines Google-Drive-Projekts bitte zuerst anmelden.');
        }
        await this.drive.renameItem(remote.driveFolderId, cleanName);
        const updated = { ...remote, name: cleanName, updatedAt: Date.now() };
        this.remoteOnlyCache.set(projectId, updated);
        return updated;
      }
      return null;
    }

    if (meta.storageType === 'gdrive' && meta.driveFolderId) {
      if (!this.drive.isSignedIn()) {
        throw new DriveAuthError('Zum Umbenennen eines Google-Drive-Projekts bitte zuerst anmelden.');
      }
      await this.drive.renameItem(meta.driveFolderId, cleanName);
    }

    return this.storage.updateMeta(projectId, {
      name: cleanName,
      updatedAt: Date.now()
    });
  }

  public async duplicateProject(
    itemOrId: ProjectListItem | string,
    newName: string,
    targetStorage?: ProjectStorageType,
    onProgress?: TransferProgressCallback
  ): Promise<{ meta: ProjectMeta; files: Record<string, ProjectFileContent> }> {
    const loaded = await this.openProject(itemOrId, onProgress);
    if (!loaded) {
      throw new Error('Quellprojekt konnte nicht geladen werden.');
    }
    const resolvedStorage: ProjectStorageType =
      targetStorage ??
      (loaded.meta.storageType === 'github' ? 'browser' : loaded.meta.storageType);
    const resolvedKind: SavedProjectKind =
      loaded.meta.kind === 'github' && resolvedStorage !== 'github' ? 'folder' : loaded.meta.kind;

    return this.createProject({
      name: newName,
      storageType: resolvedStorage,
      kind: resolvedKind,
      files: loaded.files,
      activeFilePath: loaded.meta.activeFilePath,
      onProgress
    });
  }

  /**
   * Deletes a Browser project or trashes a Google Drive project folder + clears local cache.
   */
  public async deleteProject(
    itemOrId: ProjectListItem | string,
    options?: { deleteRemote?: boolean }
  ): Promise<void> {
    const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.id;
    const localMeta = await this.storage.getMeta(id);
    const meta: ProjectListItem | null =
      localMeta ||
      (typeof itemOrId !== 'string' ? itemOrId : this.remoteOnlyCache.get(id) || null);

    if (meta?.storageType === 'gdrive' && meta.driveFolderId && options?.deleteRemote !== false) {
      if (!this.drive.isSignedIn()) {
        throw new DriveAuthError('Zum Löschen eines Google-Drive-Projekts bitte zuerst anmelden.');
      }
      await this.drive.trashItem(meta.driveFolderId);
    }

    await this.storage.deleteProject(id);
    this.remoteOnlyCache.delete(id);
  }

  /**
   * Synchronizes a cached Google Drive project (fast pushOnly auto-sync or full 2-way diff with conflict detection).
   */
  public async syncDriveProject(
    projectId: string,
    options?: { pushOnly?: boolean; onProgress?: TransferProgressCallback }
  ): Promise<SyncResult> {
    const existingSync = this.inFlightSyncs.get(projectId);
    if (existingSync) return existingSync;

    const run = this.executeDriveSync(projectId, options).finally(() => {
      this.inFlightSyncs.delete(projectId);
    });
    this.inFlightSyncs.set(projectId, run);
    return run;
  }

  private async executeDriveSync(
    projectId: string,
    options?: { pushOnly?: boolean; onProgress?: TransferProgressCallback }
  ): Promise<SyncResult> {
    const loaded = await this.storage.getProject(projectId);
    if (!loaded) {
      throw new Error('Projekt wurde im lokalen Speicher nicht gefunden.');
    }
    const { meta, files } = loaded;
    if (meta.storageType !== 'gdrive' || !meta.driveFolderId) {
      return {
        meta,
        files,
        pulledCount: 0,
        pushedCount: 0,
        deletedRemoteCount: 0,
        deletedLocalCount: 0,
        conflicts: []
      };
    }

    if (options?.pushOnly && meta.syncStatus === 'conflict') {
      return {
        meta,
        files,
        pulledCount: 0,
        pushedCount: 0,
        deletedRemoteCount: 0,
        deletedLocalCount: 0,
        conflicts: []
      };
    }

    if (!this.drive.isSignedIn()) {
      throw new DriveAuthError('Nicht bei Google Drive angemeldet.');
    }

    await this.storage.updateMeta(projectId, { syncStatus: 'syncing', lastSyncError: undefined });

    const driveFolderId = meta.driveFolderId;
    const nextFiles: Record<string, ProjectFileContent> = { ...files };
    const nextFileMap: Record<string, DriveFileRef> = { ...(meta.driveFileMap || {}) };
    let nextSubfolderMap: Record<string, string> = { ...(meta.driveSubfolderMap || {}) };
    const dirtySet = new Set(meta.dirtyPaths || []);
    const deletedSet = new Set(meta.deletedPaths || []);

    let pulledCount = 0;
    let pushedCount = 0;
    let deletedRemoteCount = 0;
    let deletedLocalCount = 0;
    const conflicts: SyncConflictItem[] = [];

    try {
      if (options?.pushOnly) {
        const pushPaths = Array.from(dirtySet).filter((p) => nextFiles[p] !== undefined);
        const trashPaths = Array.from(deletedSet);
        const total = pushPaths.length + trashPaths.length;
        let done = 0;
        options.onProgress?.(0, total);

        await runWithConcurrency(pushPaths, 4, async (relPath) => {
          const dir = getParentDir(relPath);
          const parentId = dir
            ? await this.drive.ensureFolderPath(driveFolderId, dir, nextSubfolderMap)
            : driveFolderId;
          const uploaded = await this.drive.uploadFile(
            parentId,
            getBaseName(relPath),
            nextFiles[relPath],
            nextFileMap[relPath]?.fileId
          );
          nextFileMap[relPath] = uploaded;
          dirtySet.delete(relPath);
          pushedCount++;
          done++;
          options.onProgress?.(done, total, relPath);
        });

        for (const delPath of trashPaths) {
          const existingRef = nextFileMap[delPath];
          if (existingRef?.fileId) {
            await this.drive.trashItem(existingRef.fileId);
            delete nextFileMap[delPath];
            deletedRemoteCount++;
          }
          deletedSet.delete(delPath);
          done++;
          options.onProgress?.(done, total, delPath);
        }

        const now = Date.now();
        const syncedMeta = normalizeProjectMeta({
          ...meta,
          fileCount: Object.keys(nextFiles).length,
          scadCount: countScadFiles(nextFiles),
          driveFileMap: nextFileMap,
          driveSubfolderMap: nextSubfolderMap,
          dirtyPaths: Array.from(dirtySet),
          deletedPaths: Array.from(deletedSet),
          syncStatus: dirtySet.size === 0 && deletedSet.size === 0 ? 'synced' : 'dirty',
          lastSyncedAt: now,
          lastSyncError: undefined
        });

        await this.storage.updateMeta(projectId, syncedMeta);
        return {
          meta: syncedMeta,
          files: nextFiles,
          pulledCount,
          pushedCount,
          deletedRemoteCount,
          deletedLocalCount,
          conflicts
        };
      }

      // Full 2-way synchronization
      const remoteTree = await this.drive.listFolderTreeRecursive(driveFolderId);
      nextSubfolderMap = { ...remoteTree.subfolderMap };
      const knownMap = meta.driveFileMap || {};
      const remoteByPath = new Map<string, DriveRemoteFile>();
      for (const rf of remoteTree.files) {
        remoteByPath.set(rf.relPath, rf);
      }

      const toPull: DriveRemoteFile[] = [];
      const conflictPaths = new Set<string>();

      for (const rf of remoteTree.files) {
        if (deletedSet.has(rf.relPath)) {
          // Locally deleted; queue for remote trash unless remote wasn't known at all (edge conflict)
          const known = knownMap[rf.relPath];
          if (known && rf.modifiedTime && known.modifiedTime && rf.modifiedTime !== known.modifiedTime) {
            // Remote was modified after last sync while deleted locally -> recreate/restore or flag?
            // Safe rule: treat remote update vs local delete as remote win or push delete?
            // Per plan: deletedSet paths are trashed on Drive unless they collide; keep delete queue consistent.
          }
          continue;
        }

        const known = knownMap[rf.relPath];
        const remoteChanged =
          !known ||
          (rf.modifiedTime !== undefined && rf.modifiedTime !== known.modifiedTime) ||
          rf.id !== known.fileId;

        if (remoteChanged) {
          if (dirtySet.has(rf.relPath) && nextFiles[rf.relPath] !== undefined) {
            conflicts.push({
              path: rf.relPath,
              localContent: nextFiles[rf.relPath],
              remoteFileId: rf.id,
              remoteModifiedTime: rf.modifiedTime
            });
            conflictPaths.add(rf.relPath);
          } else {
            toPull.push(rf);
          }
        }
      }

      // Detect remote deletions of previously known clean files
      for (const knownPath of Object.keys(knownMap)) {
        if (!remoteByPath.has(knownPath)) {
          if (dirtySet.has(knownPath)) {
            // Local edits exist on a remotely deleted file -> preserve local work & upload fresh copy
            delete nextFileMap[knownPath];
          } else {
            if (nextFiles[knownPath] !== undefined) {
              delete nextFiles[knownPath];
              deletedLocalCount++;
            }
            delete nextFileMap[knownPath];
            deletedSet.delete(knownPath);
          }
        }
      }

      const toPush = Array.from(dirtySet).filter(
        (p) => !conflictPaths.has(p) && nextFiles[p] !== undefined
      );
      const toTrashRemote = Array.from(deletedSet).filter((p) => !conflictPaths.has(p));

      const totalSteps = toPull.length + toPush.length + toTrashRemote.length;
      let doneSteps = 0;
      options?.onProgress?.(0, totalSteps);

      await runWithConcurrency(toPull, 4, async (rf) => {
        const downloaded = await this.drive.downloadFile(rf.id, isBinaryProjectFile(rf.relPath));
        nextFiles[rf.relPath] = downloaded;
        nextFileMap[rf.relPath] = {
          fileId: rf.id,
          modifiedTime: rf.modifiedTime,
          md5Checksum: rf.md5Checksum
        };
        pulledCount++;
        doneSteps++;
        options?.onProgress?.(doneSteps, totalSteps, rf.relPath);
      });

      await runWithConcurrency(toPush, 4, async (relPath) => {
        const dir = getParentDir(relPath);
        const parentId = dir
          ? await this.drive.ensureFolderPath(driveFolderId, dir, nextSubfolderMap)
          : driveFolderId;
        const existingId = remoteByPath.get(relPath)?.id || nextFileMap[relPath]?.fileId;
        const uploaded = await this.drive.uploadFile(
          parentId,
          getBaseName(relPath),
          nextFiles[relPath],
          existingId
        );
        nextFileMap[relPath] = uploaded;
        dirtySet.delete(relPath);
        pushedCount++;
        doneSteps++;
        options?.onProgress?.(doneSteps, totalSteps, relPath);
      });

      for (const delPath of toTrashRemote) {
        const targetId = remoteByPath.get(delPath)?.id || nextFileMap[delPath]?.fileId;
        if (targetId) {
          await this.drive.trashItem(targetId);
          delete nextFileMap[delPath];
          deletedRemoteCount++;
        }
        deletedSet.delete(delPath);
        doneSteps++;
        options?.onProgress?.(doneSteps, totalSteps, delPath);
      }

      const nextActive =
        nextFiles[meta.activeFilePath] !== undefined
          ? meta.activeFilePath
          : pickDefaultScadPath(nextFiles);

      const now = Date.now();
      const updatedMeta = normalizeProjectMeta({
        ...meta,
        activeFilePath: nextActive,
        fileCount: Object.keys(nextFiles).length,
        scadCount: countScadFiles(nextFiles),
        updatedAt: pulledCount > 0 || deletedLocalCount > 0 ? now : meta.updatedAt,
        driveFileMap: nextFileMap,
        driveSubfolderMap: nextSubfolderMap,
        dirtyPaths: Array.from(conflictPaths),
        deletedPaths: [],
        syncStatus: conflicts.length > 0 ? 'conflict' : 'synced',
        lastSyncedAt: now,
        lastSyncError: undefined
      });

      await this.storage.saveProject(updatedMeta, nextFiles);

      return {
        meta: updatedMeta,
        files: nextFiles,
        pulledCount,
        pushedCount,
        deletedRemoteCount,
        deletedLocalCount,
        conflicts
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      await this.storage
        .updateMeta(projectId, {
          syncStatus: 'error',
          lastSyncError: msg
        })
        .catch(() => {});
      throw err;
    }
  }

  /**
   * Resolves 2-way sync conflicts per file ('local', 'remote', or 'both').
   */
  public async resolveSyncConflicts(
    projectId: string,
    resolutions: Record<string, ConflictResolution>,
    conflicts: SyncConflictItem[]
  ): Promise<{ meta: ProjectMeta; files: Record<string, ProjectFileContent> }> {
    const loaded = await this.storage.getProject(projectId);
    if (!loaded || loaded.meta.storageType !== 'gdrive' || !loaded.meta.driveFolderId) {
      throw new Error('Google-Drive-Projekt nicht gefunden.');
    }
    if (!this.drive.isSignedIn()) {
      throw new DriveAuthError('Nicht bei Google Drive angemeldet.');
    }

    const { meta } = loaded;
    const driveFolderId = meta.driveFolderId!;
    const nextFiles: Record<string, ProjectFileContent> = { ...loaded.files };
    const nextFileMap: Record<string, DriveFileRef> = { ...(meta.driveFileMap || {}) };
    const nextSubfolders: Record<string, string> = { ...(meta.driveSubfolderMap || {}) };
    const remainingDirty = new Set(meta.dirtyPaths || []);

    for (const conflict of conflicts) {
      const choice = resolutions[conflict.path] || 'local';
      const dir = getParentDir(conflict.path);
      const parentId = dir
        ? await this.drive.ensureFolderPath(driveFolderId, dir, nextSubfolders)
        : driveFolderId;

      if (choice === 'local') {
        const uploaded = await this.drive.uploadFile(
          parentId,
          getBaseName(conflict.path),
          conflict.localContent,
          conflict.remoteFileId
        );
        nextFiles[conflict.path] = conflict.localContent;
        nextFileMap[conflict.path] = uploaded;
      } else if (choice === 'remote') {
        const remoteContent = await this.drive.downloadFile(
          conflict.remoteFileId,
          isBinaryProjectFile(conflict.path)
        );
        nextFiles[conflict.path] = remoteContent;
        nextFileMap[conflict.path] = {
          fileId: conflict.remoteFileId,
          modifiedTime: conflict.remoteModifiedTime
        };
      } else {
        // 'both': keep remote at original path & save local copy under conflict filename
        const copyPath = makeConflictCopyPath(conflict.path, nextFiles);
        const copyDir = getParentDir(copyPath);
        const copyParentId = copyDir
          ? await this.drive.ensureFolderPath(driveFolderId, copyDir, nextSubfolders)
          : driveFolderId;

        const uploadedCopy = await this.drive.uploadFile(
          copyParentId,
          getBaseName(copyPath),
          conflict.localContent
        );
        nextFiles[copyPath] = conflict.localContent;
        nextFileMap[copyPath] = uploadedCopy;

        const remoteContent = await this.drive.downloadFile(
          conflict.remoteFileId,
          isBinaryProjectFile(conflict.path)
        );
        nextFiles[conflict.path] = remoteContent;
        nextFileMap[conflict.path] = {
          fileId: conflict.remoteFileId,
          modifiedTime: conflict.remoteModifiedTime
        };
      }

      remainingDirty.delete(conflict.path);
    }

    const now = Date.now();
    const updatedMeta = normalizeProjectMeta({
      ...meta,
      fileCount: Object.keys(nextFiles).length,
      scadCount: countScadFiles(nextFiles),
      updatedAt: now,
      driveFileMap: nextFileMap,
      driveSubfolderMap: nextSubfolders,
      dirtyPaths: Array.from(remainingDirty),
      deletedPaths: [],
      syncStatus: remainingDirty.size > 0 ? 'dirty' : 'synced',
      lastSyncedAt: now,
      lastSyncError: undefined
    });

    await this.storage.saveProject(updatedMeta, nextFiles);
    return { meta: updatedMeta, files: nextFiles };
  }

  /**
   * Moves or copies a project safely between Browser storage and Google Drive.
   * Browser -> Drive verifies full upload before modifying IndexedDB (full rollback on failure).
   * Drive -> Browser writes IndexedDB completely before moving the Drive folder to Trash.
   */
  public async moveProjectStorage(
    itemOrId: ProjectListItem | string,
    targetStorage: ProjectStorageType,
    options?: {
      keepCopy?: boolean;
      targetName?: string;
      onProgress?: (progress: MoveProgress) => void;
    }
  ): Promise<{ meta: ProjectMeta; files: Record<string, ProjectFileContent> }> {
    const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.id;
    const isRemoteOnlyInput =
      typeof itemOrId !== 'string'
        ? Boolean(itemOrId.isRemoteOnly)
        : id.startsWith('gdrive_') && !(await this.storage.getMeta(id));

    options?.onProgress?.({ stage: 'preparing', done: 0, total: 1 });

    const loaded = await this.openProject(itemOrId, (done, total, currentFile) => {
      options?.onProgress?.({ stage: 'pulling', done, total, currentFile });
    });

    if (!loaded) {
      throw new Error('Quellprojekt konnte nicht gefunden werden.');
    }

    let { meta, files } = loaded;
    const desiredName = (options?.targetName || meta.name).trim() || meta.name;
    const keepCopy = Boolean(options?.keepCopy);

    if (meta.storageType === targetStorage && !keepCopy) {
      options?.onProgress?.({ stage: 'done', done: 1, total: 1 });
      return { meta, files };
    }

    if (targetStorage === 'gdrive') {
      if (!this.drive.isSignedIn()) {
        throw new DriveAuthError(
          'Bitte zuerst bei Google Drive anmelden, um das Projekt hochzuladen.'
        );
      }
      const cfg = this.drive.getConfig();
      if (!cfg.rootFolderId) {
        throw new Error(
          'Bitte zuerst einen Google-Drive-Basisordner in den Drive-Einstellungen festlegen.'
        );
      }

      const existingFolders: DriveFolderItem[] = await this.drive.listProjectFolders(
        cfg.rootFolderId
      );
      const finalName = pickUniqueFolderName(
        desiredName,
        new Set(existingFolders.map((f) => f.name))
      );

      const newFolder = await this.drive.createFolder(finalName, cfg.rootFolderId);

      try {
        const { driveFileMap, driveSubfolderMap } = await this.uploadFilesMapToDriveFolder(
          newFolder.id,
          files,
          (done, total, currentFile) => {
            options?.onProgress?.({ stage: 'uploading', done, total, currentFile });
          }
        );

        options?.onProgress?.({
          stage: 'verifying',
          done: Object.keys(files).length,
          total: Object.keys(files).length
        });

        const now = Date.now();
        const targetId = keepCopy ? makeProjectId(finalName) : meta.id;
        const targetMeta = normalizeProjectMeta({
          ...meta,
          id: targetId,
          name: finalName,
          storageType: 'gdrive',
          fileCount: Object.keys(files).length,
          scadCount: countScadFiles(files),
          createdAt: keepCopy ? now : meta.createdAt,
          updatedAt: now,
          driveFolderId: newFolder.id,
          driveRootFolderId: cfg.rootFolderId,
          driveFileMap,
          driveSubfolderMap,
          dirtyPaths: [],
          deletedPaths: [],
          syncStatus: 'synced',
          lastSyncedAt: now,
          lastSyncError: undefined
        });

        await this.storage.saveProject(targetMeta, files);
        if (!keepCopy && meta.storageType === 'github') {
          await githubProjectStateStorage.delete(meta.id);
        }
        options?.onProgress?.({
          stage: 'done',
          done: Object.keys(files).length,
          total: Object.keys(files).length
        });
        return { meta: targetMeta, files };
      } catch (err) {
        // Roll back remote partial folder cleanly; Browser source project stays untouched
        try {
          await this.drive.trashItem(newFolder.id);
        } catch {
          // Ignore rollback cleanup failure
        }
        throw err;
      }
    }

    // Target storage === 'browser' (Google Drive / GitHub -> Browser)
    if (!keepCopy && meta.storageType === 'gdrive' && !this.drive.isSignedIn()) {
      throw new DriveAuthError(
        'Zum Verschieben aus Google Drive ist eine aktive Anmeldung nötig. Alternativ kannst du eine lokale Kopie im Browser behalten.'
      );
    }

    // If project was already cached and clean, refresh latest cloud changes before migrating locally
    if (
      !isRemoteOnlyInput &&
      meta.storageType === 'gdrive' &&
      meta.driveFolderId &&
      this.drive.isSignedIn() &&
      (meta.dirtyPaths?.length || 0) === 0 &&
      (meta.deletedPaths?.length || 0) === 0 &&
      meta.syncStatus !== 'conflict'
    ) {
      const synced = await this.syncDriveProject(meta.id, {
        onProgress: (done, total, currentFile) => {
          options?.onProgress?.({ stage: 'pulling', done, total, currentFile });
        }
      });
      meta = synced.meta;
      files = synced.files;
    }

    const oldDriveFolderId = meta.driveFolderId;
    const now = Date.now();
    const targetId = keepCopy ? makeProjectId(desiredName) : meta.id;

    const browserMeta = normalizeProjectMeta({
      id: targetId,
      name: desiredName,
      kind: meta.kind === 'github' ? 'folder' : meta.kind,
      storageType: 'browser',
      fileCount: Object.keys(files).length,
      scadCount: countScadFiles(files),
      activeFilePath:
        files[meta.activeFilePath] !== undefined
          ? meta.activeFilePath
          : pickDefaultScadPath(files),
      createdAt: keepCopy ? now : meta.createdAt,
      updatedAt: now,
      syncStatus: 'local'
    });

    options?.onProgress?.({ stage: 'verifying', done: 1, total: 1 });
    await this.storage.saveProject(browserMeta, files);

    if (!keepCopy && meta.storageType === 'github') {
      await githubProjectStateStorage.delete(meta.id);
    }

    if (!keepCopy && meta.storageType === 'gdrive' && oldDriveFolderId) {
      options?.onProgress?.({ stage: 'cleaning', done: 1, total: 1 });
      await this.drive.trashItem(oldDriveFolderId);
      this.remoteOnlyCache.delete(`gdrive_${oldDriveFolderId}`);
    }

    options?.onProgress?.({ stage: 'done', done: 1, total: 1 });
    return { meta: browserMeta, files };
  }

  /**
   * Exports any project (active, cached, or remote-only Drive folder) as a compressed ZIP archive.
   */
  public async exportProjectZip(
    itemOrId: ProjectListItem | string,
    onProgress?: TransferProgressCallback
  ): Promise<{ filename: string; fileCount: number; byteSize: number }> {
    const loaded = await this.openProject(itemOrId, onProgress);
    if (!loaded) {
      throw new Error('Projektdateien konnten für den Export nicht geladen werden.');
    }
    return exportProjectAsZip(loaded.meta.name, loaded.files);
  }
}

export const projectRepository = new ProjectRepository(savedProjectsStorage, googleDriveClient);
