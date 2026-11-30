// IndexedDB persistent storage for libraries and multi-file projects

export interface StoredLibraryFile {
  path: string; // e.g., "Chamfers-for-OpenSCAD/Chamfer.scad"
  content: string;
  source?: string; // e.g., "github:SebiTimeWaster/Chamfers-for-OpenSCAD" or "local"
  size: number;
  updatedAt: number;
}

const DB_NAME = 'webscad_db';
const DB_VERSION = 1;
const STORE_LIBRARIES = 'libraries';

class LibraryStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_LIBRARIES)) {
          db.createObjectStore(STORE_LIBRARIES, { keyPath: 'path' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    return this.dbPromise;
  }

  public async saveFile(path: string, content: string, source: string = 'local'): Promise<void> {
    const db = await this.getDB();
    const cleanPath = path.replace(/^\/+/, '');
    const entry: StoredLibraryFile = {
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
        const entry: StoredLibraryFile = {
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
        const items = req.result as StoredLibraryFile[];
        const map: Record<string, string> = {};
        for (const item of items) {
          map[item.path] = item.content;
        }
        resolve(map);
      };
      req.onerror = () => reject(req.error);
    });
  }

  public async getList(): Promise<StoredLibraryFile[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARIES, 'readonly');
      const store = tx.objectStore(STORE_LIBRARIES);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result as StoredLibraryFile[]);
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

  public async deletePrefix(prefix: string): Promise<void> {
    const cleanPrefix = prefix.replace(/^\/+/, '');
    const list = await this.getList();
    const toDelete = list.filter((item) => item.path.startsWith(cleanPrefix));

    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARIES, 'readwrite');
      const store = tx.objectStore(STORE_LIBRARIES);
      for (const item of toDelete) {
        store.delete(item.path);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export const libraryStorage = new LibraryStorage();
