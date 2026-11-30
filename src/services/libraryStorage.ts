// IndexedDB persistent storage for libraries and multi-file projects

export interface StoredFile {
  path: string; // e.g., "Chamfers-for-OpenSCAD/Chamfer.scad" or "parts/arm.scad"
  content: string;
  source?: string;
  size: number;
  updatedAt: number;
}

const DB_NAME = 'webscad_db';
const DB_VERSION = 2;
const STORE_LIBRARIES = 'libraries';
const STORE_PROJECT_FILES = 'project_files';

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

export type StoredLibraryFile = StoredFile;
export const libraryStorage = new LibraryStorage();
export const projectStorage = new ProjectStorage();
