import { ProjectFileContent, isSupportedProjectFile } from './projectUtils';
import { DriveFileRef } from './libraryStorage';

export interface GoogleDriveConfig {
  clientId: string;
  rootFolderId: string;
  rootFolderName: string;
  autoSync: boolean;
}

export interface DriveFolderItem {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface DriveRemoteFile {
  id: string;
  relPath: string;
  name: string;
  parentId: string;
  mimeType: string;
  modifiedTime?: string;
  md5Checksum?: string;
  size?: number;
}

export interface DriveUserInfo {
  email: string;
  displayName: string;
}

export interface DriveAuthState {
  isSignedIn: boolean;
  expiresAt: number | null;
  user: DriveUserInfo | null;
}

export class DriveAuthError extends Error {
  constructor(message = 'Google-Drive-Sitzung abgelaufen. Bitte erneut anmelden.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export interface DriveApiAdapter {
  getConfig(): GoogleDriveConfig;
  saveConfig(patch: Partial<GoogleDriveConfig>): GoogleDriveConfig;
  hasDefaultClientId(): boolean;
  getEffectiveClientId(config?: GoogleDriveConfig): string;
  isSignedIn(): boolean;
  getUserInfo(): DriveUserInfo | null;
  getAuthState(): DriveAuthState;
  signIn(interactive?: boolean): Promise<DriveUserInfo>;
  signOut(): void;
  listFolders(parentId?: string): Promise<DriveFolderItem[]>;
  listProjectFolders(rootFolderId: string): Promise<DriveFolderItem[]>;
  findFolderByName(parentId: string, name: string): Promise<DriveFolderItem | null>;
  createFolder(name: string, parentId?: string): Promise<DriveFolderItem>;
  listFolderTreeRecursive(folderId: string): Promise<{
    files: DriveRemoteFile[];
    subfolderMap: Record<string, string>;
  }>;
  downloadFile(fileId: string, isBinary: boolean): Promise<ProjectFileContent>;
  uploadFile(
    parentId: string,
    name: string,
    content: ProjectFileContent,
    existingFileId?: string
  ): Promise<DriveFileRef>;
  renameItem(fileId: string, newName: string): Promise<void>;
  moveItem(
    fileId: string,
    addParentId: string,
    removeParentId: string,
    newName?: string
  ): Promise<void>;
  trashItem(fileId: string): Promise<void>;
  ensureFolderPath(
    rootProjectFolderId: string,
    relDir: string,
    cache: Record<string, string>
  ): Promise<string>;
}

const CONFIG_STORAGE_KEY = 'webscad_gdrive_config';
const TOKEN_STORAGE_KEY = 'webscad_gdrive_token';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

interface StoredTokenSession {
  accessToken: string;
  expiresAt: number;
  user: DriveUserInfo | null;
}

function getEnvDefaultClientId(): string {
  try {
    return ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_GOOGLE_CLIENT_ID || '').trim();
  } catch {
    return '';
  }
}

/**
 * Strips whitespace and clears values that match the build-time env default so the UI stays blank.
 */
function normalizeCustomClientId(rawClientId: string, envDefault = getEnvDefaultClientId()): string {
  const trimmed = rawClientId.trim();
  return envDefault && trimmed === envDefault ? '' : trimmed;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function inferMimeType(name: string, isBinary: boolean): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.svg')) return 'image/svg+xml; charset=utf-8';
  if (isBinary) return 'application/octet-stream';
  return 'text/plain; charset=utf-8';
}

/**
 * Runs async work across items with bounded concurrency while preserving output order.
 */
export async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const workerCount = Math.max(1, Math.min(limit, items.length));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const worker = async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

/**
 * Checks whether the current browser origin supports Google Identity Services OAuth.
 */
export function checkOAuthOriginCompatibility(origin?: string): {
  compatible: boolean;
  origin: string;
  reason?: string;
} {
  const resolved =
    origin !== undefined
      ? origin
      : typeof window !== 'undefined'
      ? window.location.origin
      : 'http://localhost';

  if (
    resolved.startsWith('https://') ||
    resolved.startsWith('http://localhost:') ||
    resolved === 'http://localhost' ||
    resolved.startsWith('http://127.0.0.1:') ||
    resolved === 'http://127.0.0.1'
  ) {
    return { compatible: true, origin: resolved };
  }

  return {
    compatible: false,
    origin: resolved,
    reason:
      `Google OAuth erlaubt kein unverschlüsseltes HTTP auf "${resolved}". ` +
      `Nutze http://localhost:4173 oder stelle WebSCAD per "tailscale serve --bg 4173" über HTTPS bereit.`
  };
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}

interface GisGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (response: GisTokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }): {
        requestAccessToken(options?: { prompt?: string }): void;
      };
      revoke?(token: string, done?: () => void): void;
    };
  };
}

export class GoogleDriveClient implements DriveApiAdapter {
  private tokenSession: StoredTokenSession | null = null;
  private gisLoadPromise: Promise<void> | null = null;
  private folderEnsureLocks = new Map<string, Promise<string>>();

  constructor() {
    this.tokenSession = this.readTokenSession();
  }

  private readTokenSession(): StoredTokenSession | null {
    try {
      if (typeof sessionStorage === 'undefined') return null;
      const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<StoredTokenSession>;
      if (!parsed.accessToken || typeof parsed.expiresAt !== 'number') return null;
      if (parsed.expiresAt <= Date.now() + 15_000) {
        sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        return null;
      }
      return {
        accessToken: parsed.accessToken,
        expiresAt: parsed.expiresAt,
        user: parsed.user || null
      };
    } catch {
      return null;
    }
  }

  private writeTokenSession(session: StoredTokenSession | null): void {
    this.tokenSession = session;
    try {
      if (typeof sessionStorage === 'undefined') return;
      if (session) {
        sessionStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(session));
      } else {
        sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  public hasDefaultClientId(): boolean {
    return Boolean(getEnvDefaultClientId());
  }

  public getEffectiveClientId(config?: GoogleDriveConfig): string {
    const cfg = config ?? this.getConfig();
    return cfg.clientId.trim() || getEnvDefaultClientId();
  }

  public getConfig(): GoogleDriveConfig {
    const fallback: GoogleDriveConfig = {
      clientId: '',
      rootFolderId: '',
      rootFolderName: '',
      autoSync: true
    };
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<GoogleDriveConfig>;
      return {
        clientId: normalizeCustomClientId(typeof parsed.clientId === 'string' ? parsed.clientId : ''),
        rootFolderId: (parsed.rootFolderId ?? '').trim(),
        rootFolderName: (parsed.rootFolderName ?? '').trim(),
        autoSync: parsed.autoSync !== false
      };
    } catch {
      return fallback;
    }
  }

  public saveConfig(patch: Partial<GoogleDriveConfig>): GoogleDriveConfig {
    const current = this.getConfig();
    const prevEffectiveClientId = this.getEffectiveClientId(current);
    const next: GoogleDriveConfig = {
      ...current,
      ...patch,
      clientId: normalizeCustomClientId(
        patch.clientId !== undefined ? patch.clientId : current.clientId
      ),
      rootFolderId: (patch.rootFolderId !== undefined ? patch.rootFolderId : current.rootFolderId).trim(),
      rootFolderName: (
        patch.rootFolderName !== undefined ? patch.rootFolderName : current.rootFolderName
      ).trim(),
      autoSync: patch.autoSync !== undefined ? Boolean(patch.autoSync) : current.autoSync
    };
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // Ignore storage errors
    }
    const nextEffectiveClientId = this.getEffectiveClientId(next);
    if (nextEffectiveClientId !== prevEffectiveClientId) {
      this.writeTokenSession(null);
    }
    return next;
  }

  public isSignedIn(): boolean {
    if (!this.tokenSession) {
      this.tokenSession = this.readTokenSession();
    }
    if (!this.tokenSession) return false;
    if (this.tokenSession.expiresAt <= Date.now() + 15_000) {
      this.writeTokenSession(null);
      return false;
    }
    return true;
  }

  public getUserInfo(): DriveUserInfo | null {
    return this.isSignedIn() ? this.tokenSession?.user || null : null;
  }

  public getAuthState(): DriveAuthState {
    const signedIn = this.isSignedIn();
    return {
      isSignedIn: signedIn,
      expiresAt: signedIn ? this.tokenSession?.expiresAt || null : null,
      user: signedIn ? this.tokenSession?.user || null : null
    };
  }

  private async ensureGisLoaded(): Promise<void> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      throw new Error('Google Sign-In ist nur im Browser verfügbar.');
    }
    const g = (window as unknown as { google?: GisGlobal }).google;
    if (g?.accounts?.oauth2) return;
    if (this.gisLoadPromise) return this.gisLoadPromise;

    this.gisLoadPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_URL}"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener(
          'error',
          () => reject(new Error('Google Identity Services Script konnte nicht geladen werden.')),
          { once: true }
        );
        return;
      }

      const script = document.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        this.gisLoadPromise = null;
        reject(new Error('Google Identity Services Script konnte nicht geladen werden (Offline?).'));
      };
      document.head.appendChild(script);
    });

    return this.gisLoadPromise;
  }

  public async signIn(interactive = true): Promise<DriveUserInfo> {
    const originCheck = checkOAuthOriginCompatibility();
    if (!originCheck.compatible) {
      throw new Error(originCheck.reason || 'Aktuelle URL wird von Google OAuth nicht unterstützt.');
    }

    const effectiveClientId = this.getEffectiveClientId();
    if (!effectiveClientId) {
      throw new Error('Bitte zuerst eine Google OAuth Client-ID in den Drive-Einstellungen eintragen.');
    }

    await this.ensureGisLoaded();
    const g = (window as unknown as { google?: GisGlobal }).google;
    const oauth2 = g?.accounts?.oauth2;
    if (!oauth2) {
      throw new Error('Google OAuth Client nicht verfügbar.');
    }

    const tokenData = await new Promise<{ accessToken: string; expiresAt: number }>((resolve, reject) => {
      let settled = false;
      const client = oauth2.initTokenClient({
        client_id: effectiveClientId,
        scope: DRIVE_SCOPE,
        callback: (resp: GisTokenResponse) => {
          if (settled) return;
          settled = true;
          if (resp.error || !resp.access_token) {
            reject(
              new DriveAuthError(
                resp.error_description || resp.error || 'Google-Anmeldung fehlgeschlagen.'
              )
            );
            return;
          }
          const expiresInSec = Number(resp.expires_in) || 3600;
          resolve({
            accessToken: resp.access_token,
            expiresAt: Date.now() + Math.max(60, expiresInSec - 60) * 1000
          });
        },
        error_callback: (err) => {
          if (settled) return;
          settled = true;
          reject(
            new DriveAuthError(
              err?.type === 'popup_closed'
                ? 'Google-Anmeldefenster wurde geschlossen.'
                : err?.message || 'Google-Anmeldung abgebrochen.'
            )
          );
        }
      });

      client.requestAccessToken({ prompt: interactive ? 'select_account' : '' });
    });

    this.writeTokenSession({
      accessToken: tokenData.accessToken,
      expiresAt: tokenData.expiresAt,
      user: null
    });

    const user = await this.fetchCurrentUser();
    this.writeTokenSession({
      accessToken: tokenData.accessToken,
      expiresAt: tokenData.expiresAt,
      user
    });
    return user;
  }

  public signOut(): void {
    const token = this.tokenSession?.accessToken;
    this.writeTokenSession(null);
    try {
      const g = (window as unknown as { google?: GisGlobal }).google;
      if (token && g?.accounts?.oauth2?.revoke) {
        g.accounts.oauth2.revoke(token);
      }
    } catch {
      // Ignore revoke failures
    }
  }

  private getAccessToken(): string {
    if (!this.isSignedIn() || !this.tokenSession) {
      throw new DriveAuthError('Nicht bei Google Drive angemeldet oder Sitzung abgelaufen.');
    }
    return this.tokenSession.accessToken;
  }

  private async fetchWithRetry(
    url: string,
    init: RequestInit = {},
    retries = 3
  ): Promise<Response> {
    let attempt = 0;
    while (true) {
      const token = this.getAccessToken();
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);

      const res = await fetch(url, { ...init, headers });

      if (res.status === 401) {
        this.writeTokenSession(null);
        throw new DriveAuthError('Google-Drive-Sitzung abgelaufen. Bitte erneut anmelden.');
      }

      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const delayMs = 400 * Math.pow(2, attempt);
        attempt++;
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let detail = errText;
        try {
          const parsed = JSON.parse(errText) as { error?: { message?: string } };
          if (parsed?.error?.message) detail = parsed.error.message;
        } catch {
          // Keep raw text
        }
        throw new Error(`Google Drive API Fehler (${res.status}): ${detail || res.statusText}`);
      }

      return res;
    }
  }

  private async fetchCurrentUser(): Promise<DriveUserInfo> {
    const url = 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)';
    const res = await this.fetchWithRetry(url);
    const data = (await res.json()) as {
      user?: { emailAddress?: string; displayName?: string };
    };
    return {
      email: data.user?.emailAddress || 'Google-Konto',
      displayName: data.user?.displayName || data.user?.emailAddress || 'Verbunden'
    };
  }

  private async queryFiles(
    q: string,
    fields: string,
    orderBy = 'name_natural'
  ): Promise<
    Array<{
      id: string;
      name: string;
      mimeType?: string;
      modifiedTime?: string;
      md5Checksum?: string;
      size?: string;
    }>
  > {
    const items: Array<{
      id: string;
      name: string;
      mimeType?: string;
      modifiedTime?: string;
      md5Checksum?: string;
      size?: string;
    }> = [];
    let pageToken = '';

    do {
      const params = new URLSearchParams({
        q,
        fields: `nextPageToken,files(${fields})`,
        pageSize: '200',
        spaces: 'drive'
      });
      if (orderBy) params.set('orderBy', orderBy);
      if (pageToken) params.set('pageToken', pageToken);

      const res = await this.fetchWithRetry(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`
      );
      const data = (await res.json()) as {
        nextPageToken?: string;
        files?: Array<{
          id: string;
          name: string;
          mimeType?: string;
          modifiedTime?: string;
          md5Checksum?: string;
          size?: string;
        }>;
      };
      if (data.files) items.push(...data.files);
      pageToken = data.nextPageToken || '';
    } while (pageToken);

    return items;
  }

  public async listFolders(parentId = 'root'): Promise<DriveFolderItem[]> {
    const safeParent = escapeDriveQueryValue(parentId);
    const q = `'${safeParent}' in parents and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`;
    const rows = await this.queryFiles(q, 'id,name,modifiedTime', 'name_natural');
    return rows.map((r) => ({ id: r.id, name: r.name, modifiedTime: r.modifiedTime }));
  }

  public async listProjectFolders(rootFolderId: string): Promise<DriveFolderItem[]> {
    return this.listFolders(rootFolderId);
  }

  public async findFolderByName(
    parentId: string,
    name: string
  ): Promise<DriveFolderItem | null> {
    const safeParent = escapeDriveQueryValue(parentId);
    const safeName = escapeDriveQueryValue(name);
    const q = `'${safeParent}' in parents and name = '${safeName}' and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`;
    const rows = await this.queryFiles(q, 'id,name,modifiedTime', '');
    if (rows.length === 0) return null;
    return { id: rows[0].id, name: rows[0].name, modifiedTime: rows[0].modifiedTime };
  }

  public async createFolder(name: string, parentId = 'root'): Promise<DriveFolderItem> {
    const res = await this.fetchWithRetry(
      'https://www.googleapis.com/drive/v3/files?fields=id,name,modifiedTime',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          mimeType: DRIVE_FOLDER_MIME,
          parents: [parentId]
        })
      }
    );
    const data = (await res.json()) as { id: string; name: string; modifiedTime?: string };
    return { id: data.id, name: data.name, modifiedTime: data.modifiedTime };
  }

  public async listFolderTreeRecursive(folderId: string): Promise<{
    files: DriveRemoteFile[];
    subfolderMap: Record<string, string>;
  }> {
    const files: DriveRemoteFile[] = [];
    const subfolderMap: Record<string, string> = {};
    const visitedFolders = new Set<string>();

    const walk = async (currentFolderId: string, prefix: string): Promise<void> => {
      if (visitedFolders.has(currentFolderId)) return;
      visitedFolders.add(currentFolderId);

      const safeParent = escapeDriveQueryValue(currentFolderId);
      const q = `'${safeParent}' in parents and trashed = false`;
      const entries = await this.queryFiles(
        q,
        'id,name,mimeType,modifiedTime,md5Checksum,size',
        'name_natural'
      );

      const subFolders: Array<{ id: string; relDir: string }> = [];

      for (const entry of entries) {
        const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.mimeType === DRIVE_FOLDER_MIME) {
          const lower = entry.name.toLowerCase();
          if (lower === '.git' || lower === 'node_modules') continue;
          subfolderMap[relPath] = entry.id;
          subFolders.push({ id: entry.id, relDir: relPath });
        } else {
          if (entry.mimeType?.startsWith('application/vnd.google-apps.')) continue;
          if (!isSupportedProjectFile(relPath)) continue;
          files.push({
            id: entry.id,
            relPath,
            name: entry.name,
            parentId: currentFolderId,
            mimeType: entry.mimeType || 'application/octet-stream',
            modifiedTime: entry.modifiedTime,
            md5Checksum: entry.md5Checksum,
            size: entry.size ? Number(entry.size) : undefined
          });
        }
      }

      if (subFolders.length > 0) {
        await runWithConcurrency(subFolders, 4, (sub) => walk(sub.id, sub.relDir));
      }
    };

    await walk(folderId, '');
    return { files, subfolderMap };
  }

  public async downloadFile(fileId: string, isBinary: boolean): Promise<ProjectFileContent> {
    const res = await this.fetchWithRetry(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
    );
    if (isBinary) {
      return new Uint8Array(await res.arrayBuffer());
    }
    return res.text();
  }

  public async uploadFile(
    parentId: string,
    name: string,
    content: ProjectFileContent,
    existingFileId?: string
  ): Promise<DriveFileRef> {
    const isBinary = content instanceof Uint8Array;
    const mimeType = inferMimeType(name, isBinary);
    const mediaPart: BlobPart = isBinary ? new Uint8Array(content) : content;

    if (existingFileId) {
      const bodyBlob = new Blob([mediaPart], { type: mimeType });
      const res = await this.fetchWithRetry(
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
          existingFileId
        )}?uploadType=media&fields=id,modifiedTime,md5Checksum`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': mimeType },
          body: bodyBlob
        }
      );
      const data = (await res.json()) as {
        id: string;
        modifiedTime?: string;
        md5Checksum?: string;
      };
      return {
        fileId: data.id,
        modifiedTime: data.modifiedTime,
        md5Checksum: data.md5Checksum
      };
    }

    const boundary = `webscad_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
    const metadataJson = JSON.stringify({
      name,
      parents: [parentId]
    });
    const bodyBlob = new Blob(
      [
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n` +
          `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        mediaPart,
        `\r\n--${boundary}--`
      ],
      { type: `multipart/related; boundary=${boundary}` }
    );

    const res = await this.fetchWithRetry(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime,md5Checksum',
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: bodyBlob
      }
    );
    const data = (await res.json()) as {
      id: string;
      modifiedTime?: string;
      md5Checksum?: string;
    };
    return {
      fileId: data.id,
      modifiedTime: data.modifiedTime,
      md5Checksum: data.md5Checksum
    };
  }

  public async renameItem(fileId: string, newName: string): Promise<void> {
    await this.fetchWithRetry(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName })
      }
    );
  }

  public async moveItem(
    fileId: string,
    addParentId: string,
    removeParentId: string,
    newName?: string
  ): Promise<void> {
    const params = new URLSearchParams({
      addParents: addParentId,
      removeParents: removeParentId,
      fields: 'id,name'
    });
    await this.fetchWithRetry(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${params.toString()}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newName ? { name: newName } : {})
      }
    );
  }

  public async trashItem(fileId: string): Promise<void> {
    await this.fetchWithRetry(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,trashed`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true })
      }
    );
  }

  public async ensureFolderPath(
    rootProjectFolderId: string,
    relDir: string,
    cache: Record<string, string>
  ): Promise<string> {
    const cleanDir = relDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!cleanDir) return rootProjectFolderId;
    if (cache[cleanDir]) return cache[cleanDir];

    const parts = cleanDir.split('/').filter(Boolean);
    let currentParentId = rootProjectFolderId;

    for (let i = 0; i < parts.length; i++) {
      const partName = parts[i];
      const partialPath = parts.slice(0, i + 1).join('/');

      if (cache[partialPath]) {
        currentParentId = cache[partialPath];
        continue;
      }

      const lockKey = `${rootProjectFolderId}:${partialPath}`;
      let lock = this.folderEnsureLocks.get(lockKey);
      if (!lock) {
        const parentForThisSegment = currentParentId;
        lock = (async () => {
          try {
            const existing = await this.findFolderByName(parentForThisSegment, partName);
            const resolved = existing || (await this.createFolder(partName, parentForThisSegment));
            cache[partialPath] = resolved.id;
            return resolved.id;
          } finally {
            this.folderEnsureLocks.delete(lockKey);
          }
        })();
        this.folderEnsureLocks.set(lockKey, lock);
      }

      currentParentId = await lock;
    }

    return currentParentId;
  }
}

export const googleDriveClient = new GoogleDriveClient();
