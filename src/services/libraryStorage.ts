// IndexedDB persistent storage for libraries and multi-file projects
import { ProjectFileContent, countScadFiles } from './projectUtils';

export interface StoredFile {
  path: string; // e.g., "Chamfers-for-OpenSCAD/Chamfer.scad" or "parts/arm.scad"
  content: string;
  source?: string;
  size: number;
  updatedAt: number;
}

const DB_NAME = 'webscad_db';
const DB_VERSION = 3;
const STORE_LIBRARIES = 'libraries';
const STORE_PROJECT_FILES = 'project_files';
const STORE_SAVED_PROJECTS = 'saved_projects';
const STORE_SAVED_PROJECT_DATA = 'saved_project_data';

export type SavedProjectKind = 'folder' | 'zip' | 'file';

export interface SavedProjectMeta {
  id: string;
  name: string;
  kind: SavedProjectKind;
  fileCount: number;
  scadCount: number;
  activeFilePath: string;
  updatedAt: number;
}

interface SavedProjectDataRecord {
  id: string;
  files: Record<string, ProjectFileContent>;
}

class StorageBase {
  private dbPromise: Promise<IDBDatabase> | null = null;

  protected getDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_LIBRARIES)) {
          db.createObjectStore(STORE_LIBRARIES, { keyPath: 'path' });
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
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    return this.dbPromise;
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

class SavedProjectsStorage extends StorageBase {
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
        const items = (req.result as SavedProjectMeta[]) || [];
        items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(items);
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
        const meta = metaReq.result as SavedProjectMeta | undefined;
        const data = dataReq.result as SavedProjectDataRecord | undefined;
        if (!meta || !data) {
          resolve(null);
          return;
        }
        resolve({ meta, files: data.files || {} });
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
      cleanedFiles[rawPath.replace(/^\/+/, '')] = content;
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SAVED_PROJECTS, STORE_SAVED_PROJECT_DATA], 'readwrite');
      tx.objectStore(STORE_SAVED_PROJECTS).put(meta);
      tx.objectStore(STORE_SAVED_PROJECT_DATA).put({
        id: meta.id,
        files: cleanedFiles
      } as SavedProjectDataRecord);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Merges one or more added/updated files into an existing saved project in one transaction
   */
  public async saveFiles(
    projectId: string,
    filesToMerge: Record<string, ProjectFileContent>
  ): Promise<void> {
    const db = await this.getDB();
    const normalizedEntries = Object.entries(filesToMerge).map(([rawPath, content]) => [
      rawPath.replace(/^\/+/, ''),
      content
    ] as const);

    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SAVED_PROJECTS, STORE_SAVED_PROJECT_DATA], 'readwrite');
      const metaStore = tx.objectStore(STORE_SAVED_PROJECTS);
      const dataStore = tx.objectStore(STORE_SAVED_PROJECT_DATA);

      const metaReq = metaStore.get(projectId);
      const dataReq = dataStore.get(projectId);

      metaReq.onsuccess = () => {
        // Wait for both reads via dataReq
      };
      dataReq.onsuccess = () => {
        const meta = metaReq.result as SavedProjectMeta | undefined;
        const data = dataReq.result as SavedProjectDataRecord | undefined;
        if (!meta || !data) return;

        const nextFiles: Record<string, ProjectFileContent> = { ...(data.files || {}) };
        for (const [cleanPath, content] of normalizedEntries) {
          nextFiles[cleanPath] = content;
        }

        const nextMeta: SavedProjectMeta = {
          ...meta,
          fileCount: Object.keys(nextFiles).length,
          scadCount: countScadFiles(nextFiles),
          updatedAt: Date.now()
        };

        metaStore.put(nextMeta);
        dataStore.put({ id: projectId, files: nextFiles } as SavedProjectDataRecord);
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Updates or adds a single file inside an existing saved project
   */
  public async saveFile(
    projectId: string,
    relPath: string,
    content: ProjectFileContent
  ): Promise<void> {
    return this.saveFiles(projectId, { [relPath]: content });
  }

  /**
   * Partially updates saved project metadata (e.g. active file path or last-used timestamp)
   */
  public async updateMeta(
    projectId: string,
    patch: Partial<Pick<SavedProjectMeta, 'name' | 'activeFilePath' | 'updatedAt'>>
  ): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SAVED_PROJECTS, 'readwrite');
      const store = tx.objectStore(STORE_SAVED_PROJECTS);
      const req = store.get(projectId);

      req.onsuccess = () => {
        const existing = req.result as SavedProjectMeta | undefined;
        if (!existing) return;
        store.put({ ...existing, ...patch });
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Deletes a saved project and all of its stored files
   */
  public async deleteProject(projectId: string): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SAVED_PROJECTS, STORE_SAVED_PROJECT_DATA], 'readwrite');
      tx.objectStore(STORE_SAVED_PROJECTS).delete(projectId);
      tx.objectStore(STORE_SAVED_PROJECT_DATA).delete(projectId);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export type StoredLibraryFile = StoredFile;
export const libraryStorage = new LibraryStorage();
export const projectStorage = new ProjectStorage();
export const savedProjectsStorage = new SavedProjectsStorage();
