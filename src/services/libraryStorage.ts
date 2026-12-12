// IndexedDB persistent storage for libraries, fonts, and multi-file projects
import { ProjectFileContent, countScadFiles, pickDefaultScadPath } from './projectUtils';
import { ParsedFontMetadata, parseFontMetadata, sanitizeFontPath } from './fontUtils';
import { computeWorkingTreeChanges } from './gitUtils';
import { t } from '../i18n';

export interface StoredFile {
  path: string; // e.g., "Chamfers-for-OpenSCAD/Chamfer.scad" or "parts/arm.scad"
  content: string;
  source?: string;
  size: number;
  updatedAt: number;
}

export interface StoredFontFile {
  path: string;
  content: Uint8Array;
  family: string;
  style: string;
  altFamily?: string;
  faceCount?: number;
  faces?: Array<{ family: string; style: string; altFamily?: string }>;
  size: number;
  updatedAt: number;
}

const DB_NAME = 'webscad_db';
const DB_VERSION = 6;
const STORE_LIBRARIES = 'libraries';
const STORE_FONTS = 'fonts';
const STORE_PROJECT_FILES = 'project_files';
const STORE_SAVED_PROJECTS = 'saved_projects';
const STORE_SAVED_PROJECT_DATA = 'saved_project_data';
const STORE_GITHUB_PROJECT_STATE = 'github_project_state';

export type SavedProjectKind = 'folder' | 'zip' | 'file' | 'blank' | 'template' | 'github';
export type ProjectStorageType = 'browser' | 'gdrive' | 'github';
export type ProjectSyncStatus = 'local' | 'synced' | 'dirty' | 'syncing' | 'conflict' | 'error';

export type GitHubRemoteState = 'unknown' | 'up-to-date' | 'behind' | 'diverged' | 'empty';

export interface GitHubProjectMeta {
  owner: string;
  repo: string;
  branch: string;
  subPath?: string;
  isPrivate?: boolean;
  htmlUrl?: string;
  baseCommitSha: string;
  baseTreeSha: string;
  remoteHeadSha?: string;
  remoteBehindBy?: number;
  remoteState: GitHubRemoteState;
  uncommittedCount: number;
  unpushedCount: number;
  dirtyPaths?: string[];
  addedPaths?: string[];
  deletedPaths?: string[];
  lastCheckedAt?: number;
  lastPushedAt?: number;
  canPush?: boolean;
  upstreamOwner?: string;
  upstreamRepo?: string;
}

export interface GitHubLocalCommitChange {
  path: string;
  action: 'add' | 'modify' | 'delete';
  content?: ProjectFileContent;
  blobSha?: string;
}

export interface GitHubLocalCommit {
  id: string;
  message: string;
  createdAt: number;
  changes: GitHubLocalCommitChange[];
  snapshotShas: Record<string, string>;
}

export interface GitHubProjectStateRecord {
  id: string;
  headFiles: Record<string, ProjectFileContent>;
  headShas: Record<string, string>;
  remoteBaseFiles: Record<string, ProjectFileContent>;
  remoteBaseShas: Record<string, string>;
  unpushedCommits: GitHubLocalCommit[];
}

export interface DriveFileRef {
  fileId: string;
  modifiedTime?: string;
  md5Checksum?: string;
}

export interface SavedProjectMeta {
  id: string;
  name: string;
  kind: SavedProjectKind;
  storageType: ProjectStorageType;
  fileCount: number;
  scadCount: number;
  activeFilePath: string;
  createdAt: number;
  updatedAt: number;

  // Google Drive metadata (only populated when storageType === 'gdrive')
  driveFolderId?: string;
  driveRootFolderId?: string;
  driveFileMap?: Record<string, DriveFileRef>;
  driveSubfolderMap?: Record<string, string>;

  // GitHub metadata (only populated when storageType === 'github')
  github?: GitHubProjectMeta;

  dirtyPaths?: string[];
  deletedPaths?: string[];
  syncStatus?: ProjectSyncStatus;
  lastSyncedAt?: number;
  lastSyncError?: string;
}

export type ProjectMeta = SavedProjectMeta;

function dedupeStrings(items?: string[]): string[] {
  return items ? Array.from(new Set(items)) : [];
}

/**
 * Recomputes GitHub working-tree dirty/added/deleted counts and sync status against `headShas`.
 */
export function syncGitHubMetaFromWorkingTree(
  meta: SavedProjectMeta,
  files: Record<string, ProjectFileContent>,
  gitState?: GitHubProjectStateRecord | null
): SavedProjectMeta {
  if (meta.storageType !== 'github' || !meta.github) return meta;
  const diff = computeWorkingTreeChanges(files, gitState?.headShas || {});
  const unpushedCount = gitState?.unpushedCommits
    ? gitState.unpushedCommits.length
    : meta.github.unpushedCount || 0;
  const uncommittedCount = diff.changes.length;
  const nextRemoteState = meta.github.remoteState || 'unknown';

  const nextSyncStatus: ProjectSyncStatus =
    meta.syncStatus === 'conflict' || nextRemoteState === 'diverged'
      ? 'conflict'
      : uncommittedCount > 0 || unpushedCount > 0
      ? 'dirty'
      : 'synced';

  return {
    ...meta,
    dirtyPaths: diff.dirtyPaths,
    deletedPaths: diff.deletedPaths,
    syncStatus: nextSyncStatus,
    github: {
      ...meta.github,
      uncommittedCount,
      unpushedCount,
      dirtyPaths: diff.modifiedPaths,
      addedPaths: diff.addedPaths,
      deletedPaths: diff.deletedPaths
    }
  };
}

/**
 * Normalizes legacy v3/v4/v5 or partial project metadata records to the v6 schema.
 */
export function normalizeProjectMeta(
  raw: Partial<SavedProjectMeta> & { id: string; name: string }
): SavedProjectMeta {
  const storageType: ProjectStorageType =
    raw.storageType === 'gdrive'
      ? 'gdrive'
      : raw.storageType === 'github'
      ? 'github'
      : 'browser';
  const now = Date.now();
  const updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : raw.createdAt || now;
  const createdAt = typeof raw.createdAt === 'number' ? raw.createdAt : updatedAt;
  const validStatuses: ProjectSyncStatus[] = ['local', 'synced', 'dirty', 'syncing', 'conflict', 'error'];

  let defaultSyncStatus: ProjectSyncStatus = 'local';
  if (storageType === 'gdrive') {
    defaultSyncStatus = 'synced';
  } else if (storageType === 'github') {
    if (raw.github?.remoteState === 'diverged') {
      defaultSyncStatus = 'conflict';
    } else if ((raw.github?.uncommittedCount || 0) > 0 || (raw.github?.unpushedCount || 0) > 0) {
      defaultSyncStatus = 'dirty';
    } else {
      defaultSyncStatus = 'synced';
    }
  }

  const syncStatus: ProjectSyncStatus =
    raw.syncStatus && validStatuses.includes(raw.syncStatus) ? raw.syncStatus : defaultSyncStatus;

  const normalized: SavedProjectMeta = {
    id: raw.id,
    name: raw.name,
    kind: raw.kind || 'blank',
    storageType,
    fileCount: typeof raw.fileCount === 'number' ? raw.fileCount : 0,
    scadCount: typeof raw.scadCount === 'number' ? raw.scadCount : 0,
    activeFilePath: raw.activeFilePath || '',
    createdAt,
    updatedAt,
    syncStatus
  };

  if (storageType === 'gdrive') {
    if (raw.driveFolderId) normalized.driveFolderId = raw.driveFolderId;
    if (raw.driveRootFolderId) normalized.driveRootFolderId = raw.driveRootFolderId;
    if (raw.driveFileMap) normalized.driveFileMap = raw.driveFileMap;
    if (raw.driveSubfolderMap) normalized.driveSubfolderMap = raw.driveSubfolderMap;
    if (raw.dirtyPaths) normalized.dirtyPaths = dedupeStrings(raw.dirtyPaths);
    if (raw.deletedPaths) normalized.deletedPaths = dedupeStrings(raw.deletedPaths);
    if (typeof raw.lastSyncedAt === 'number') normalized.lastSyncedAt = raw.lastSyncedAt;
    if (raw.lastSyncError) normalized.lastSyncError = raw.lastSyncError;
  } else if (storageType === 'github') {
    if (raw.github) {
      const gh = raw.github;
      normalized.github = {
        owner: gh.owner,
        repo: gh.repo,
        branch: gh.branch,
        ...(gh.subPath ? { subPath: gh.subPath } : {}),
        ...(gh.isPrivate !== undefined ? { isPrivate: gh.isPrivate } : {}),
        ...(gh.htmlUrl ? { htmlUrl: gh.htmlUrl } : {}),
        baseCommitSha: gh.baseCommitSha || '',
        baseTreeSha: gh.baseTreeSha || '',
        ...(gh.remoteHeadSha ? { remoteHeadSha: gh.remoteHeadSha } : {}),
        ...(typeof gh.remoteBehindBy === 'number' ? { remoteBehindBy: gh.remoteBehindBy } : {}),
        remoteState: gh.remoteState || 'unknown',
        uncommittedCount: typeof gh.uncommittedCount === 'number' ? gh.uncommittedCount : 0,
        unpushedCount: typeof gh.unpushedCount === 'number' ? gh.unpushedCount : 0,
        ...(gh.dirtyPaths ? { dirtyPaths: dedupeStrings(gh.dirtyPaths) } : {}),
        ...(gh.addedPaths ? { addedPaths: dedupeStrings(gh.addedPaths) } : {}),
        ...(gh.deletedPaths ? { deletedPaths: dedupeStrings(gh.deletedPaths) } : {}),
        ...(typeof gh.lastCheckedAt === 'number' ? { lastCheckedAt: gh.lastCheckedAt } : {}),
        ...(typeof gh.lastPushedAt === 'number' ? { lastPushedAt: gh.lastPushedAt } : {}),
        ...(typeof gh.canPush === 'boolean' ? { canPush: gh.canPush } : {}),
        ...(gh.upstreamOwner ? { upstreamOwner: gh.upstreamOwner } : {}),
        ...(gh.upstreamRepo ? { upstreamRepo: gh.upstreamRepo } : {})
      };
    }
    if (raw.dirtyPaths) normalized.dirtyPaths = dedupeStrings(raw.dirtyPaths);
    if (raw.deletedPaths) normalized.deletedPaths = dedupeStrings(raw.deletedPaths);
    if (typeof raw.lastSyncedAt === 'number') normalized.lastSyncedAt = raw.lastSyncedAt;
    if (raw.lastSyncError) normalized.lastSyncError = raw.lastSyncError;
  }

  return normalized;
}

export interface GitHubProjectStateStoreLike {
  get(projectId: string): Promise<GitHubProjectStateRecord | null>;
  save(record: GitHubProjectStateRecord): Promise<void>;
  delete(projectId: string): Promise<void>;
}

export interface SavedProjectsStoreLike {
  list(): Promise<SavedProjectMeta[]>;
  getMeta(projectId: string): Promise<SavedProjectMeta | null>;
  getProject(
    id: string
  ): Promise<{ meta: SavedProjectMeta; files: Record<string, ProjectFileContent> } | null>;
  saveProject(meta: SavedProjectMeta, files: Record<string, ProjectFileContent>): Promise<void>;
  saveFiles(
    projectId: string,
    filesToMerge: Record<string, ProjectFileContent>
  ): Promise<SavedProjectMeta | null>;
  saveFile(
    projectId: string,
    relPath: string,
    content: ProjectFileContent
  ): Promise<SavedProjectMeta | null>;
  deleteFile(
    projectId: string,
    relPath: string
  ): Promise<{ meta: SavedProjectMeta; files: Record<string, ProjectFileContent> } | null>;
  renameFile(
    projectId: string,
    oldPath: string,
    newPath: string
  ): Promise<{ meta: SavedProjectMeta; files: Record<string, ProjectFileContent> } | null>;
  updateMeta(
    projectId: string,
    patch: Partial<Omit<SavedProjectMeta, 'id'>>
  ): Promise<SavedProjectMeta | null>;
  deleteProject(projectId: string): Promise<void>;
}

interface SavedProjectDataRecord {
  id: string;
  files: Record<string, ProjectFileContent>;
}

let sharedDbPromise: Promise<IDBDatabase> | null = null;

function toUint8Array(val: unknown): Uint8Array {
  if (val instanceof Uint8Array) return val;
  if (val instanceof ArrayBuffer) return new Uint8Array(val);
  if (ArrayBuffer.isView(val)) {
    return new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
  }
  return new Uint8Array(0);
}

class StorageBase {
  protected getDB(): Promise<IDBDatabase> {
    if (sharedDbPromise) return sharedDbPromise;

    sharedDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_LIBRARIES)) {
          db.createObjectStore(STORE_LIBRARIES, { keyPath: 'path' });
        }
        if (!db.objectStoreNames.contains(STORE_FONTS)) {
          db.createObjectStore(STORE_FONTS, { keyPath: 'path' });
        }
        if (!db.objectStoreNames.contains(STORE_PROJECT_FILES)) {
          db.createObjectStore(STORE_PROJECT_FILES, { keyPath: 'path' });
        }
        if (!db.objectStoreNames.contains(STORE_SAVED_PROJECTS)) {
          db.createObjectStore(STORE_SAVED_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SAVED_PROJECT_DATA)) {
          db.createObjectStore(STORE_SAVED_PROJECT_DATA, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_GITHUB_PROJECT_STATE)) {
          db.createObjectStore(STORE_GITHUB_PROJECT_STATE, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          sharedDbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        sharedDbPromise = null;
        reject(request.error);
      };
    });

    return sharedDbPromise;
  }
}

class LibraryStorage extends StorageBase {
  public async saveFile(path: string, content: string, source: string = 'local'): Promise<void> {
    const db = await this.getDB();
    const cleanPath = path.replace(/^\/+/, '');
    const entry: StoredFile = {
      path: cleanPath,
      content,
      source,
      size: content.length,
      updatedAt: Date.now()
    };

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARIES, 'readwrite');
      const store = tx.objectStore(STORE_LIBRARIES);
      const req = store.put(entry);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  public async saveFiles(files: Record<string, string>, source: string = 'local'): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARIES, 'readwrite');
      const store = tx.objectStore(STORE_LIBRARIES);
      const now = Date.now();

      for (const [rawPath, content] of Object.entries(files)) {
        const path = rawPath.replace(/^\/+/, '');
        const entry: StoredFile = {
          path,
          content,
          source,
          size: content.length,
          updatedAt: now
        };
        store.put(entry);
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  public async getAllFiles(): Promise<Record<string, string>> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARIES, 'readonly');
      const store = tx.objectStore(STORE_LIBRARIES);
      const req = store.getAll();

      req.onsuccess = () => {
        const items = req.result as StoredFile[];
        const map: Record<string, string> = {};
        for (const item of items) {
          map[item.path] = item.content;
        }
        resolve(map);
      };
      req.onerror = () => reject(req.error);
    });
  }

  public async getList(): Promise<StoredFile[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARIES, 'readonly');
      const store = tx.objectStore(STORE_LIBRARIES);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result as StoredFile[]);
      req.onerror = () => reject(req.error);
    });
  }

  public async deleteFile(path: string): Promise<void> {
    const db = await this.getDB();
    const cleanPath = path.replace(/^\/+/, '');
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARIES, 'readwrite');
      const store = tx.objectStore(STORE_LIBRARIES);
      const req = store.delete(cleanPath);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }
}

class ProjectStorage extends StorageBase {
  /**
   * Replaces all project files in IndexedDB with the current set
   */
  public async setAllFiles(files: Record<string, string>): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECT_FILES, 'readwrite');
      const store = tx.objectStore(STORE_PROJECT_FILES);

      // Clear existing project files first
      store.clear();

      const now = Date.now();
      for (const [rawPath, content] of Object.entries(files)) {
        const path = rawPath.replace(/^\/+/, '');
        const entry: StoredFile = {
          path,
          content,
          size: content.length,
          updatedAt: now
        };
        store.put(entry);
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Retrieves all saved project files from IndexedDB
   */
  public async getAllFiles(): Promise<Record<string, string>> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECT_FILES, 'readonly');
      const store = tx.objectStore(STORE_PROJECT_FILES);
      const req = store.getAll();

      req.onsuccess = () => {
        const items = req.result as StoredFile[];
        const map: Record<string, string> = {};
        for (const item of items) {
          map[item.path] = item.content;
        }
        resolve(map);
      };
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Saves or updates a single project file in IndexedDB
   */
  public async saveFile(path: string, content: string): Promise<void> {
    const db = await this.getDB();
    const cleanPath = path.replace(/^\/+/, '');
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECT_FILES, 'readwrite');
      const store = tx.objectStore(STORE_PROJECT_FILES);
      const entry: StoredFile = {
        path: cleanPath,
        content,
        size: content.length,
        updatedAt: Date.now()
      };
      store.put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Clears all project files from IndexedDB (e.g. when starting a new project)
   */
  public async clearAll(): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECT_FILES, 'readwrite');
      const store = tx.objectStore(STORE_PROJECT_FILES);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }
}

class SavedProjectsStorage extends StorageBase implements SavedProjectsStoreLike {
  /**
   * Lists metadata of all saved projects sorted most recently used first
   */
  public async list(): Promise<SavedProjectMeta[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SAVED_PROJECTS, 'readonly');
      const store = tx.objectStore(STORE_SAVED_PROJECTS);
      const req = store.getAll();
      req.onsuccess = () => {
        const rawItems = (req.result as Partial<SavedProjectMeta>[]) || [];
        const items = rawItems
          .filter((item): item is Partial<SavedProjectMeta> & { id: string; name: string } =>
            Boolean(item && item.id && item.name)
          )
          .map((item) => normalizeProjectMeta(item));
        items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Loads normalized metadata for a single saved project
   */
  public async getMeta(projectId: string): Promise<SavedProjectMeta | null> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SAVED_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_SAVED_PROJECTS).get(projectId);
      req.onsuccess = () => {
        const raw = req.result as (Partial<SavedProjectMeta> & { id: string; name: string }) | undefined;
        resolve(raw ? normalizeProjectMeta(raw) : null);
      };
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Loads both metadata and file map for a saved project in one transaction
   */
  public async getProject(
    id: string
  ): Promise<{ meta: SavedProjectMeta; files: Record<string, ProjectFileContent> } | null> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SAVED_PROJECTS, STORE_SAVED_PROJECT_DATA], 'readonly');
      const metaReq = tx.objectStore(STORE_SAVED_PROJECTS).get(id);
      const dataReq = tx.objectStore(STORE_SAVED_PROJECT_DATA).get(id);

      tx.oncomplete = () => {
        const rawMeta = metaReq.result as
          | (Partial<SavedProjectMeta> & { id: string; name: string })
          | undefined;
        const data = dataReq.result as SavedProjectDataRecord | undefined;
        if (!rawMeta || !data) {
          resolve(null);
          return;
        }
        resolve({ meta: normalizeProjectMeta(rawMeta), files: data.files || {} });
      };
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Atomically saves/replaces a project's metadata and all of its files
   */
  public async saveProject(
    meta: SavedProjectMeta,
    files: Record<string, ProjectFileContent>
  ): Promise<void> {
    const db = await this.getDB();
    const cleanedFiles: Record<string, ProjectFileContent> = {};
    for (const [rawPath, content] of Object.entries(files)) {
      const cleanPath = rawPath.replace(/^\/+/, '');
      if (cleanPath) cleanedFiles[cleanPath] = content;
    }

    const normalizedMeta = normalizeProjectMeta({
      ...meta,
      fileCount: Object.keys(cleanedFiles).length,
      scadCount: countScadFiles(cleanedFiles)
    });

    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SAVED_PROJECTS, STORE_SAVED_PROJECT_DATA], 'readwrite');
      tx.objectStore(STORE_SAVED_PROJECTS).put(normalizedMeta);
      tx.objectStore(STORE_SAVED_PROJECT_DATA).put({
        id: normalizedMeta.id,
        files: cleanedFiles
      } as SavedProjectDataRecord);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Helper to mutate an existing saved project's meta + files in one readwrite transaction
   */
  private async mutateProject(
    projectId: string,
    mutator: (
      meta: SavedProjectMeta,
      files: Record<string, ProjectFileContent>,
      gitState: GitHubProjectStateRecord | null
    ) => { meta: SavedProjectMeta; files: Record<string, ProjectFileContent> } | null
  ): Promise<{ meta: SavedProjectMeta; files: Record<string, ProjectFileContent> } | null> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(
        [STORE_SAVED_PROJECTS, STORE_SAVED_PROJECT_DATA, STORE_GITHUB_PROJECT_STATE],
        'readwrite'
      );
      const metaStore = tx.objectStore(STORE_SAVED_PROJECTS);
      const dataStore = tx.objectStore(STORE_SAVED_PROJECT_DATA);
      const gitStore = tx.objectStore(STORE_GITHUB_PROJECT_STATE);

      const metaReq = metaStore.get(projectId);
      const dataReq = dataStore.get(projectId);
      const gitReq = gitStore.get(projectId);

      let metaReady = false;
      let dataReady = false;
      let gitReady = false;
      let result: { meta: SavedProjectMeta; files: Record<string, ProjectFileContent> } | null = null;

      const tryApply = () => {
        if (!metaReady || !dataReady || !gitReady) return;
        const rawMeta = metaReq.result as
          | (Partial<SavedProjectMeta> & { id: string; name: string })
          | undefined;
        const data = dataReq.result as SavedProjectDataRecord | undefined;
        if (!rawMeta || !data) {
          result = null;
          return;
        }
        const currentMeta = normalizeProjectMeta(rawMeta);
        const currentFiles: Record<string, ProjectFileContent> = { ...(data.files || {}) };
        const currentGitState = (gitReq.result as GitHubProjectStateRecord | undefined) || null;
        const mutated = mutator(currentMeta, currentFiles, currentGitState);
        if (!mutated) {
          result = null;
          return;
        }
        const finalMeta = normalizeProjectMeta({
          ...mutated.meta,
          fileCount: Object.keys(mutated.files).length,
          scadCount: countScadFiles(mutated.files)
        });
        metaStore.put(finalMeta);
        dataStore.put({ id: projectId, files: mutated.files } as SavedProjectDataRecord);
        result = { meta: finalMeta, files: mutated.files };
      };

      metaReq.onsuccess = () => {
        metaReady = true;
        tryApply();
      };
      dataReq.onsuccess = () => {
        dataReady = true;
        tryApply();
      };
      gitReq.onsuccess = () => {
        gitReady = true;
        tryApply();
      };

      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Merges one or more added/updated files into an existing saved project in one transaction
   */
  public async saveFiles(
    projectId: string,
    filesToMerge: Record<string, ProjectFileContent>
  ): Promise<SavedProjectMeta | null> {
    const normalizedEntries = Object.entries(filesToMerge)
      .map(([rawPath, content]) => [rawPath.replace(/^\/+/, ''), content] as const)
      .filter(([cleanPath]) => cleanPath.length > 0);

    const updated = await this.mutateProject(projectId, (meta, nextFiles, gitState) => {
      const touchedPaths: string[] = [];
      for (const [cleanPath, content] of normalizedEntries) {
        nextFiles[cleanPath] = content;
        touchedPaths.push(cleanPath);
      }

      let nextMeta: SavedProjectMeta = {
        ...meta,
        updatedAt: Date.now()
      };

      if (meta.storageType === 'gdrive' && touchedPaths.length > 0) {
        const touchedSet = new Set(touchedPaths);
        nextMeta.dirtyPaths = Array.from(new Set([...(meta.dirtyPaths || []), ...touchedPaths]));
        nextMeta.deletedPaths = (meta.deletedPaths || []).filter((p) => !touchedSet.has(p));
        nextMeta.syncStatus = meta.syncStatus === 'conflict' ? 'conflict' : 'dirty';
      } else if (meta.storageType === 'github' && touchedPaths.length > 0) {
        nextMeta = syncGitHubMetaFromWorkingTree(nextMeta, nextFiles, gitState);
      }

      return { meta: nextMeta, files: nextFiles };
    });

    return updated ? updated.meta : null;
  }

  /**
   * Updates or adds a single file inside an existing saved project
   */
  public async saveFile(
    projectId: string,
    relPath: string,
    content: ProjectFileContent
  ): Promise<SavedProjectMeta | null> {
    return this.saveFiles(projectId, { [relPath]: content });
  }

  /**
   * Deletes a single file inside an existing saved project
   */
  public async deleteFile(
    projectId: string,
    relPath: string
  ): Promise<{ meta: SavedProjectMeta; files: Record<string, ProjectFileContent> } | null> {
    const cleanPath = relPath.replace(/^\/+/, '');
    if (!cleanPath) return null;

    return this.mutateProject(projectId, (meta, nextFiles, gitState) => {
      if (nextFiles[cleanPath] === undefined) {
        return { meta, files: nextFiles };
      }

      delete nextFiles[cleanPath];

      const nextActive =
        meta.activeFilePath === cleanPath ? pickDefaultScadPath(nextFiles) : meta.activeFilePath;

      let nextMeta: SavedProjectMeta = {
        ...meta,
        activeFilePath: nextActive,
        updatedAt: Date.now()
      };

      if (meta.storageType === 'gdrive') {
        nextMeta.dirtyPaths = (meta.dirtyPaths || []).filter((p) => p !== cleanPath);
        const hadRemote = Boolean(meta.driveFileMap && meta.driveFileMap[cleanPath]);
        if (hadRemote) {
          nextMeta.deletedPaths = Array.from(new Set([...(meta.deletedPaths || []), cleanPath]));
        }
        nextMeta.syncStatus =
          meta.syncStatus === 'conflict'
            ? 'conflict'
            : (nextMeta.dirtyPaths.length > 0 || (nextMeta.deletedPaths?.length || 0) > 0)
            ? 'dirty'
            : meta.syncStatus || 'synced';
      } else if (meta.storageType === 'github') {
        nextMeta = syncGitHubMetaFromWorkingTree(nextMeta, nextFiles, gitState);
      }

      return { meta: nextMeta, files: nextFiles };
    });
  }

  /**
   * Renames or moves a file path inside an existing saved project
   */
  public async renameFile(
    projectId: string,
    oldPath: string,
    newPath: string
  ): Promise<{ meta: SavedProjectMeta; files: Record<string, ProjectFileContent> } | null> {
    const cleanOld = oldPath.replace(/^\/+/, '');
    const cleanNew = newPath.replace(/^\/+/, '');
    if (!cleanOld || !cleanNew || cleanOld === cleanNew) return null;

    return this.mutateProject(projectId, (meta, nextFiles, gitState) => {
      const content = nextFiles[cleanOld];
      if (content === undefined) return null;

      delete nextFiles[cleanOld];
      nextFiles[cleanNew] = content;

      let nextMeta: SavedProjectMeta = {
        ...meta,
        activeFilePath: meta.activeFilePath === cleanOld ? cleanNew : meta.activeFilePath,
        updatedAt: Date.now()
      };

      if (meta.storageType === 'gdrive') {
        const nextDirty = new Set((meta.dirtyPaths || []).filter((p) => p !== cleanOld));
        nextDirty.add(cleanNew);
        const nextDeleted = new Set((meta.deletedPaths || []).filter((p) => p !== cleanNew));
        if (meta.driveFileMap && meta.driveFileMap[cleanOld]) {
          nextDeleted.add(cleanOld);
        }
        nextMeta.dirtyPaths = Array.from(nextDirty);
        nextMeta.deletedPaths = Array.from(nextDeleted);
        nextMeta.syncStatus = meta.syncStatus === 'conflict' ? 'conflict' : 'dirty';
      } else if (meta.storageType === 'github') {
        nextMeta = syncGitHubMetaFromWorkingTree(nextMeta, nextFiles, gitState);
      }

      return { meta: nextMeta, files: nextFiles };
    });
  }

  /**
   * Partially updates saved project metadata (e.g. name, active file path, sync status)
   */
  public async updateMeta(
    projectId: string,
    patch: Partial<Omit<SavedProjectMeta, 'id'>>
  ): Promise<SavedProjectMeta | null> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SAVED_PROJECTS, 'readwrite');
      const store = tx.objectStore(STORE_SAVED_PROJECTS);
      const req = store.get(projectId);
      let updated: SavedProjectMeta | null = null;

      req.onsuccess = () => {
        const raw = req.result as
          | (Partial<SavedProjectMeta> & { id: string; name: string })
          | undefined;
        if (!raw) {
          updated = null;
          return;
        }
        const existing = normalizeProjectMeta(raw);
        updated = normalizeProjectMeta({
          ...existing,
          ...patch,
          id: existing.id
        });
        store.put(updated);
      };

      tx.oncomplete = () => resolve(updated);
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Deletes a saved project and all of its stored files and GitHub sync state
   */
  public async deleteProject(projectId: string): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(
        [STORE_SAVED_PROJECTS, STORE_SAVED_PROJECT_DATA, STORE_GITHUB_PROJECT_STATE],
        'readwrite'
      );
      tx.objectStore(STORE_SAVED_PROJECTS).delete(projectId);
      tx.objectStore(STORE_SAVED_PROJECT_DATA).delete(projectId);
      tx.objectStore(STORE_GITHUB_PROJECT_STATE).delete(projectId);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

class GitHubProjectStateStorage extends StorageBase implements GitHubProjectStateStoreLike {
  public async get(projectId: string): Promise<GitHubProjectStateRecord | null> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_GITHUB_PROJECT_STATE, 'readonly');
      const req = tx.objectStore(STORE_GITHUB_PROJECT_STATE).get(projectId);
      req.onsuccess = () => {
        const raw = req.result as GitHubProjectStateRecord | undefined;
        if (!raw) {
          resolve(null);
          return;
        }
        resolve({
          id: raw.id,
          headFiles: raw.headFiles || {},
          headShas: raw.headShas || {},
          remoteBaseFiles: raw.remoteBaseFiles || {},
          remoteBaseShas: raw.remoteBaseShas || {},
          unpushedCommits: Array.isArray(raw.unpushedCommits) ? raw.unpushedCommits : []
        });
      };
      req.onerror = () => reject(req.error);
    });
  }

  public async save(record: GitHubProjectStateRecord): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_GITHUB_PROJECT_STATE, 'readwrite');
      tx.objectStore(STORE_GITHUB_PROJECT_STATE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  public async delete(projectId: string): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_GITHUB_PROJECT_STATE, 'readwrite');
      tx.objectStore(STORE_GITHUB_PROJECT_STATE).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

function buildStoredFontRecord(
  rawPath: string,
  rawContent: Uint8Array,
  meta?: ParsedFontMetadata,
  updatedAt: number = Date.now()
): StoredFontFile {
  const cleanPath = sanitizeFontPath(rawPath) || rawPath.replace(/^\/+/, '');
  const content = toUint8Array(rawContent);
  const parsed = meta ?? parseFontMetadata(content, cleanPath, t('fonts.unknownFont'));
  const faces = parsed.faces.map((f) => ({
    family: f.family,
    style: f.style,
    ...(f.altFamily ? { altFamily: f.altFamily } : {})
  }));
  return {
    path: cleanPath,
    content,
    family: parsed.family,
    style: parsed.style,
    ...(parsed.altFamily ? { altFamily: parsed.altFamily } : {}),
    faceCount: faces.length > 0 ? faces.length : 1,
    faces,
    size: content.byteLength,
    updatedAt
  };
}

function normalizeStoredFontRecord(raw: Partial<StoredFontFile> & { path: string }): StoredFontFile {
  const bytes = toUint8Array(raw.content);
  const parsed =
    raw.family && raw.style
      ? null
      : parseFontMetadata(bytes, raw.path, t('fonts.unknownFont'));
  const faces = Array.isArray(raw.faces) && raw.faces.length > 0
    ? raw.faces
    : parsed?.faces.map((f) => ({
        family: f.family,
        style: f.style,
        ...(f.altFamily ? { altFamily: f.altFamily } : {})
      }));
  return {
    path: sanitizeFontPath(raw.path) || raw.path.replace(/^\/+/, ''),
    content: bytes,
    family: raw.family || parsed?.family || raw.path,
    style: raw.style || parsed?.style || 'Regular',
    ...(raw.altFamily || parsed?.altFamily ? { altFamily: raw.altFamily || parsed?.altFamily } : {}),
    faceCount: raw.faceCount || (faces ? faces.length : 1),
    ...(faces ? { faces } : {}),
    size: typeof raw.size === 'number' ? raw.size : bytes.byteLength,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now()
  };
}

class FontStorage extends StorageBase {
  public async saveFont(
    path: string,
    content: Uint8Array,
    meta?: ParsedFontMetadata
  ): Promise<StoredFontFile> {
    const db = await this.getDB();
    const entry = buildStoredFontRecord(path, content, meta);

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FONTS, 'readwrite');
      const store = tx.objectStore(STORE_FONTS);
      store.put(entry);
      tx.oncomplete = () => resolve(entry);
      tx.onerror = () => reject(tx.error);
    });
  }

  public async saveFonts(
    items: Array<{ path: string; content: Uint8Array; meta?: ParsedFontMetadata }>
  ): Promise<void> {
    if (items.length === 0) return;
    const db = await this.getDB();
    const now = Date.now();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FONTS, 'readwrite');
      const store = tx.objectStore(STORE_FONTS);
      for (const item of items) {
        const entry = buildStoredFontRecord(item.path, item.content, item.meta, now);
        if (entry.path) {
          store.put(entry);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  public async getAllFonts(): Promise<Record<string, Uint8Array>> {
    const list = await this.getList();
    const map: Record<string, Uint8Array> = {};
    for (const item of list) {
      if (item.path && item.content.byteLength > 0) {
        map[item.path] = item.content;
      }
    }
    return map;
  }

  public async getList(): Promise<StoredFontFile[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FONTS, 'readonly');
      const store = tx.objectStore(STORE_FONTS);
      const req = store.getAll();
      req.onsuccess = () => {
        const rawList = (req.result as Array<Partial<StoredFontFile> & { path?: string }>) || [];
        const list = rawList
          .filter((item): item is Partial<StoredFontFile> & { path: string } => Boolean(item?.path))
          .map((item) => normalizeStoredFontRecord(item));
        list.sort((a, b) => {
          const fam = a.family.localeCompare(b.family, undefined, { sensitivity: 'base' });
          if (fam !== 0) return fam;
          const sty = a.style.localeCompare(b.style, undefined, { sensitivity: 'base' });
          if (sty !== 0) return sty;
          return a.path.localeCompare(b.path, undefined, { sensitivity: 'base' });
        });
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  public async deleteFont(path: string): Promise<void> {
    const db = await this.getDB();
    const cleanPath = sanitizeFontPath(path) || path.replace(/^\/+/, '');
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FONTS, 'readwrite');
      const store = tx.objectStore(STORE_FONTS);
      store.delete(cleanPath);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export type StoredLibraryFile = StoredFile;
export const libraryStorage = new LibraryStorage();
export const fontStorage = new FontStorage();
export const projectStorage = new ProjectStorage();
export const savedProjectsStorage = new SavedProjectsStorage();
export const githubProjectStateStorage = new GitHubProjectStateStorage();
