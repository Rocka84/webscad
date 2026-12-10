import { ProjectFileContent, isSupportedProjectFile } from './projectUtils';
import { DriveFileRef } from './libraryStorage';

export interface GoogleDriveConfig {
  clientId: string;
  apiKey?: string;
  rootFolderId: string;
  rootFolderName: string;
  autoSync: boolean;
  lastUserEmail?: string;
  lastUserName?: string;
}

export type DriveAuthMode = 'oauth' | 'apikey';

export interface DriveItemMetadata {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: number;
  canShare?: boolean;
  canEdit?: boolean;
}

export interface DrivePublicSharingStatus {
  isPublicAnyone: boolean;
  permissionId?: string;
  canShare: boolean;
}

export class DriveApiError extends Error {
  public readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

export interface DriveSignInOptions {
  interactive?: boolean;
  forceAccountPicker?: boolean;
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
  hasDefaultApiKey(): boolean;
  getEffectiveApiKey(config?: GoogleDriveConfig): string;
  isGisLoaded(): boolean;
  preloadGis(): Promise<void>;
  cancelSignIn(): void;
  isSignedIn(): boolean;
  getUserInfo(): DriveUserInfo | null;
  getAuthState(): DriveAuthState;
  signIn(options?: boolean | DriveSignInOptions): Promise<DriveUserInfo>;
  signOut(): void;
  listFolders(parentId?: string): Promise<DriveFolderItem[]>;
  listProjectFolders(rootFolderId: string): Promise<DriveFolderItem[]>;
  findFolderByName(parentId: string, name: string): Promise<DriveFolderItem | null>;
  createFolder(name: string, parentId?: string): Promise<DriveFolderItem>;
  getItemMetadata(itemId: string, authMode?: DriveAuthMode): Promise<DriveItemMetadata>;
  listFolderTreeRecursive(folderId: string): Promise<{
    files: DriveRemoteFile[];
    subfolderMap: Record<string, string>;
  }>;
  listFolderTreeRecursiveWithAuth(
    folderId: string,
    authMode: DriveAuthMode
  ): Promise<{
    files: DriveRemoteFile[];
    subfolderMap: Record<string, string>;
  }>;
  downloadFile(fileId: string, isBinary: boolean): Promise<ProjectFileContent>;
  downloadFileWithAuth(
    fileId: string,
    isBinary: boolean,
    authMode: DriveAuthMode
  ): Promise<ProjectFileContent>;
  getPublicSharingStatus(itemId: string): Promise<DrivePublicSharingStatus>;
  setPublicReadOnlySharing(itemId: string, enabled: boolean): Promise<DrivePublicSharingStatus>;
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
const GIS_LOAD_TIMEOUT_MS = 12_000;
const SIGN_IN_TIMEOUT_MS = 180_000;
const USER_INFO_TIMEOUT_MS = 15_000;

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

function getEnvDefaultApiKey(): string {
  try {
    return ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_GOOGLE_API_KEY || '').trim();
  } catch {
    return '';
  }
}

/**
 * Strips whitespace and clears values that match the build-time API key default so the UI stays blank.
 */
export function normalizeCustomApiKey(rawApiKey: string, envDefault = getEnvDefaultApiKey()): string {
  const trimmed = rawApiKey.trim();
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
        hint?: string;
        include_granted_scopes?: boolean;
        callback: (response: GisTokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }): {
        requestAccessToken(options?: { prompt?: string; hint?: string }): void;
      };
      revoke?(token: string, done?: () => void): void;
    };
  };
}

export class GoogleDriveClient implements DriveApiAdapter {
  private tokenSession: StoredTokenSession | null = null;
  private gisLoadPromise: Promise<void> | null = null;
  private cancelActiveTokenRequest: (() => void) | null = null;
  private folderEnsureLocks = new Map<string, Promise<string>>();

  constructor() {
    this.tokenSession = this.readTokenSession();
  }

  private parseTokenSession(raw: string | null): StoredTokenSession | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<StoredTokenSession>;
      if (!parsed.accessToken || typeof parsed.expiresAt !== 'number') return null;
      if (parsed.expiresAt <= Date.now() + 15_000) return null;
      return {
        accessToken: parsed.accessToken,
        expiresAt: parsed.expiresAt,
        user: parsed.user || null
      };
    } catch {
      return null;
    }
  }

  private readTokenSession(): StoredTokenSession | null {
    try {
      if (typeof localStorage !== 'undefined') {
        const rawLocal = localStorage.getItem(TOKEN_STORAGE_KEY);
        if (rawLocal) {
          const valid = this.parseTokenSession(rawLocal);
          if (valid) return valid;
          localStorage.removeItem(TOKEN_STORAGE_KEY);
        }
      }
    } catch {
      // Ignore storage errors
    }

    // Migrate valid legacy sessionStorage tokens into localStorage once
    try {
      if (typeof sessionStorage !== 'undefined') {
        const rawLegacy = sessionStorage.getItem(TOKEN_STORAGE_KEY);
        if (rawLegacy) {
          sessionStorage.removeItem(TOKEN_STORAGE_KEY);
          const validLegacy = this.parseTokenSession(rawLegacy);
          if (validLegacy) {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(validLegacy));
            }
            return validLegacy;
          }
        }
      }
    } catch {
      // Ignore storage errors
    }

    return null;
  }

  private writeTokenSession(session: StoredTokenSession | null): void {
    this.tokenSession = session;
    try {
      if (typeof localStorage !== 'undefined') {
        if (session) {
          localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(session));
        } else {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
        }
      }
    } catch {
      // Ignore storage errors
    }
    try {
      if (typeof sessionStorage !== 'undefined') {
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

  public hasDefaultApiKey(): boolean {
    return Boolean(getEnvDefaultApiKey());
  }

  public getEffectiveApiKey(config?: GoogleDriveConfig): string {
    const cfg = config ?? this.getConfig();
    return (cfg.apiKey || '').trim() || getEnvDefaultApiKey();
  }

  public getConfig(): GoogleDriveConfig {
    const fallback: GoogleDriveConfig = {
      clientId: '',
      apiKey: '',
      rootFolderId: '',
      rootFolderName: '',
      autoSync: true,
      lastUserEmail: '',
      lastUserName: ''
    };
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<GoogleDriveConfig>;
      return {
        clientId: normalizeCustomClientId(typeof parsed.clientId === 'string' ? parsed.clientId : ''),
        apiKey: normalizeCustomApiKey(typeof parsed.apiKey === 'string' ? parsed.apiKey : ''),
        rootFolderId: (parsed.rootFolderId ?? '').trim(),
        rootFolderName: (parsed.rootFolderName ?? '').trim(),
        autoSync: parsed.autoSync !== false,
        lastUserEmail: typeof parsed.lastUserEmail === 'string' ? parsed.lastUserEmail.trim() : '',
        lastUserName: typeof parsed.lastUserName === 'string' ? parsed.lastUserName.trim() : ''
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
      apiKey: normalizeCustomApiKey(
        patch.apiKey !== undefined ? patch.apiKey : current.apiKey || ''
      ),
      rootFolderId: (patch.rootFolderId !== undefined ? patch.rootFolderId : current.rootFolderId).trim(),
      rootFolderName: (
        patch.rootFolderName !== undefined ? patch.rootFolderName : current.rootFolderName
      ).trim(),
      autoSync: patch.autoSync !== undefined ? Boolean(patch.autoSync) : current.autoSync,
      lastUserEmail: (
        patch.lastUserEmail !== undefined ? patch.lastUserEmail : current.lastUserEmail || ''
      ).trim(),
      lastUserName: (
        patch.lastUserName !== undefined ? patch.lastUserName : current.lastUserName || ''
      ).trim()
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
    const fromStorage = this.readTokenSession();
    if (fromStorage) {
      this.tokenSession = fromStorage;
      return true;
    }
    if (this.tokenSession && this.tokenSession.expiresAt > Date.now() + 15_000) {
      if (typeof localStorage === 'undefined' && typeof sessionStorage === 'undefined') {
        return true;
      }
      try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem(TOKEN_STORAGE_KEY) === null) {
          this.tokenSession = null;
          return false;
        }
      } catch {
        return true;
      }
      return true;
    }
    this.tokenSession = null;
    return false;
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

  private getLoadedOauth2() {
    if (typeof window === 'undefined') return null;
    return (window as unknown as { google?: GisGlobal }).google?.accounts?.oauth2 || null;
  }

  public isGisLoaded(): boolean {
    return Boolean(this.getLoadedOauth2());
  }

  public preloadGis(): Promise<void> {
    return this.ensureGisLoaded();
  }

  public cancelSignIn(): void {
    this.cancelActiveTokenRequest?.();
  }

  private removeScriptElement(script: HTMLScriptElement): void {
    if (typeof script.remove === 'function') {
      script.remove();
    } else {
      script.parentNode?.removeChild(script);
    }
  }

  private async ensureGisLoaded(): Promise<void> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      throw new Error('Google Sign-In ist nur im Browser verfügbar.');
    }
    if (this.getLoadedOauth2()) return;
    if (this.gisLoadPromise) return this.gisLoadPromise;

    // Remove stale script tags left behind by a failed/timed-out earlier attempt
    const staleScripts = document.querySelectorAll?.<HTMLScriptElement>(`script[src="${GIS_SCRIPT_URL}"]`);
    staleScripts?.forEach((el) => this.removeScriptElement(el));

    this.gisLoadPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;

      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        script.onload = null;
        script.onerror = null;
      };

      const fail = (message: string, removeTag = true) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (removeTag) {
          this.removeScriptElement(script);
        }
        this.gisLoadPromise = null;
        reject(new Error(message));
      };

      const timer = setTimeout(() => {
        fail(
          'Zeitüberschreitung beim Laden des Google-Anmeldeskripts (accounts.google.com). Prüfe Internetverbindung oder Blocker.'
        );
      }, GIS_LOAD_TIMEOUT_MS);

      script.onload = () => {
        if (settled) return;
        if (this.getLoadedOauth2()) {
          settled = true;
          cleanup();
          this.gisLoadPromise = null;
          resolve();
          return;
        }
        fail(
          'Google-Anmeldeskript wurde geladen, aber Google OAuth ist nicht verfügbar (evtl. durch Blocker eingeschränkt).'
        );
      };

      script.onerror = () => {
        fail(
          'Google-Anmeldeskript (accounts.google.com) konnte nicht geladen werden (Offline oder Werbe-/Tracking-Blocker?).'
        );
      };

      document.head.appendChild(script);
    });

    return this.gisLoadPromise;
  }

  private requestTokenInteractive(
    oauth2: NonNullable<NonNullable<GisGlobal['accounts']>['oauth2']>,
    clientId: string,
    interactive: boolean,
    loadedDuringClick: boolean,
    hint?: string
  ): Promise<{ accessToken: string; expiresAt: number }> {
    this.cancelActiveTokenRequest?.();

    return new Promise<{ accessToken: string; expiresAt: number }>((resolve, reject) => {
      let settled = false;

      const cancelFn = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DriveAuthError('Google-Anmeldung abgebrochen.'));
      };

      const cleanup = () => {
        clearTimeout(timeoutId);
        if (this.cancelActiveTokenRequest === cancelFn) {
          this.cancelActiveTokenRequest = null;
        }
      };

      const timeoutId = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(
          new DriveAuthError(
            'Zeitüberschreitung bei der Google-Anmeldung. Bitte erneut versuchen.'
          )
        );
      }, SIGN_IN_TIMEOUT_MS);

      this.cancelActiveTokenRequest = cancelFn;

      try {
        const client = oauth2.initTokenClient({
          client_id: clientId,
          scope: DRIVE_SCOPE,
          ...(hint ? { hint } : {}),
          include_granted_scopes: true,
          callback: (resp: GisTokenResponse) => {
            if (settled) return;
            settled = true;
            cleanup();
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
            cleanup();
            let message = err?.message || 'Google-Anmeldung abgebrochen.';
            if (err?.type === 'popup_closed') {
              message = 'Google-Anmeldefenster wurde geschlossen.';
            } else if (err?.type === 'popup_failed_to_open') {
              message = loadedDuringClick
                ? 'Google-Anmeldeskript wurde gerade erst geladen – bitte noch einmal auf „Mit Google anmelden“ tippen.'
                : 'Das Google-Anmeldefenster wurde vom Browser blockiert. Bitte Pop-ups für diese Seite erlauben und erneut versuchen.';
            }
            reject(new DriveAuthError(message));
          }
        });

        client.requestAccessToken({
          prompt: hint ? '' : interactive ? 'select_account' : '',
          ...(hint ? { hint } : {})
        });
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
        }
      }
    });
  }

  public async signIn(options: boolean | DriveSignInOptions = true): Promise<DriveUserInfo> {
    const originCheck = checkOAuthOriginCompatibility();
    if (!originCheck.compatible) {
      throw new Error(originCheck.reason || 'Aktuelle URL wird von Google OAuth nicht unterstützt.');
    }

    const interactive = typeof options === 'boolean' ? options : (options?.interactive ?? true);
    const forceAccountPicker =
      typeof options === 'object' && Boolean(options?.forceAccountPicker);

    const cfg = this.getConfig();
    const effectiveClientId = this.getEffectiveClientId(cfg);
    if (!effectiveClientId) {
      throw new Error('Bitte zuerst eine Google OAuth Client-ID in den Drive-Einstellungen eintragen.');
    }

    const rawHint = (cfg.lastUserEmail || '').trim();
    const savedHint = !forceAccountPicker && rawHint.includes('@') ? rawHint : undefined;

    // Keep requestAccessToken strictly synchronous when GIS is preloaded so mobile browsers preserve user activation.
    let oauth2 = this.getLoadedOauth2();
    let loadedDuringClick = false;
    if (!oauth2) {
      loadedDuringClick = true;
      await this.ensureGisLoaded();
      oauth2 = this.getLoadedOauth2();
    }
    if (!oauth2) {
      throw new Error('Google OAuth Client nicht verfügbar.');
    }

    const tokenData = await this.requestTokenInteractive(
      oauth2,
      effectiveClientId,
      interactive,
      loadedDuringClick,
      savedHint
    );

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
    this.saveConfig({
      lastUserEmail: user.email.includes('@') ? user.email.trim() : '',
      lastUserName: user.displayName.trim()
    });
    return user;
  }

  public signOut(): void {
    const token = this.tokenSession?.accessToken;
    this.writeTokenSession(null);
    this.saveConfig({ lastUserEmail: '', lastUserName: '' });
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
        throw new DriveApiError(
          `Google Drive API Fehler (${res.status}): ${detail || res.statusText}`,
          res.status
        );
      }

      return res;
    }
  }

  private async fetchWithAuthMode(
    url: string,
    authMode: DriveAuthMode,
    init: RequestInit = {},
    retries = 3
  ): Promise<Response> {
    if (authMode === 'oauth') {
      return this.fetchWithRetry(url, init, retries);
    }

    const apiKey = this.getEffectiveApiKey();
    if (!apiKey) {
      throw new DriveApiError('Kein Google Drive API-Key konfiguriert.', 401);
    }
    const sep = url.includes('?') ? '&' : '?';
    const authedUrl = `${url}${sep}key=${encodeURIComponent(apiKey)}`;

    let attempt = 0;
    while (true) {
      const res = await fetch(authedUrl, init);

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
        throw new DriveApiError(
          `Google Drive API Fehler (${res.status}): ${detail || res.statusText}`,
          res.status
        );
      }

      return res;
    }
  }

  private async fetchCurrentUser(): Promise<DriveUserInfo> {
    const url = 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)';
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), USER_INFO_TIMEOUT_MS) : null;
    try {
      const res = await this.fetchWithRetry(
        url,
        controller ? { signal: controller.signal } : {}
      );
      const data = (await res.json()) as {
        user?: { emailAddress?: string; displayName?: string };
      };
      return {
        email: data.user?.emailAddress || 'Google-Konto',
        displayName: data.user?.displayName || data.user?.emailAddress || 'Verbunden'
      };
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') {
        throw new Error('Zeitüberschreitung beim Abrufen des Google-Kontos.');
      }
      throw err;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  private async queryFiles(
    q: string,
    fields: string,
    orderBy = 'name_natural',
    authMode: DriveAuthMode = 'oauth'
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
        spaces: 'drive',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true'
      });
      if (orderBy) params.set('orderBy', orderBy);
      if (pageToken) params.set('pageToken', pageToken);

      const res = await this.fetchWithAuthMode(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
        authMode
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

  public async getItemMetadata(
    itemId: string,
    authMode: DriveAuthMode = 'oauth'
  ): Promise<DriveItemMetadata> {
    const res = await this.fetchWithAuthMode(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        itemId
      )}?fields=id,name,mimeType,modifiedTime,size,capabilities(canEdit,canShare)&supportsAllDrives=true`,
      authMode
    );
    const data = (await res.json()) as {
      id: string;
      name: string;
      mimeType?: string;
      modifiedTime?: string;
      size?: string;
      capabilities?: { canEdit?: boolean; canShare?: boolean };
    };
    return {
      id: data.id,
      name: data.name,
      mimeType: data.mimeType || 'application/octet-stream',
      modifiedTime: data.modifiedTime,
      size: data.size ? Number(data.size) : undefined,
      canShare: data.capabilities?.canShare,
      canEdit: data.capabilities?.canEdit
    };
  }

  public async listFolderTreeRecursive(folderId: string): Promise<{
    files: DriveRemoteFile[];
    subfolderMap: Record<string, string>;
  }> {
    return this.listFolderTreeRecursiveWithAuth(folderId, 'oauth');
  }

  public async listFolderTreeRecursiveWithAuth(
    folderId: string,
    authMode: DriveAuthMode
  ): Promise<{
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
        'name_natural',
        authMode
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
    return this.downloadFileWithAuth(fileId, isBinary, 'oauth');
  }

  public async downloadFileWithAuth(
    fileId: string,
    isBinary: boolean,
    authMode: DriveAuthMode
  ): Promise<ProjectFileContent> {
    const res = await this.fetchWithAuthMode(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        fileId
      )}?alt=media&supportsAllDrives=true`,
      authMode
    );
    if (isBinary) {
      return new Uint8Array(await res.arrayBuffer());
    }
    return res.text();
  }

  public async getPublicSharingStatus(itemId: string): Promise<DrivePublicSharingStatus> {
    const res = await this.fetchWithRetry(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        itemId
      )}?fields=id,capabilities(canShare),permissions(id,type,role)&supportsAllDrives=true`
    );
    const data = (await res.json()) as {
      capabilities?: { canShare?: boolean };
      permissions?: Array<{ id?: string; type?: string; role?: string }>;
    };
    const anyonePerm = (data.permissions || []).find(
      (p) =>
        p.type === 'anyone' &&
        (p.role === 'reader' ||
          p.role === 'commenter' ||
          p.role === 'writer' ||
          p.role === 'organizer')
    );
    return {
      isPublicAnyone: Boolean(anyonePerm),
      permissionId: anyonePerm?.id,
      canShare: data.capabilities?.canShare !== false
    };
  }

  public async setPublicReadOnlySharing(
    itemId: string,
    enabled: boolean
  ): Promise<DrivePublicSharingStatus> {
    if (enabled) {
      const current = await this.getPublicSharingStatus(itemId);
      if (current.isPublicAnyone) return current;
      const res = await this.fetchWithRetry(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          itemId
        )}/permissions?supportsAllDrives=true&fields=id,type,role`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'reader', type: 'anyone' })
        }
      );
      const created = (await res.json()) as { id?: string };
      return {
        isPublicAnyone: true,
        permissionId: created.id || current.permissionId,
        canShare: current.canShare
      };
    }

    const res = await this.fetchWithRetry(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        itemId
      )}?fields=id,capabilities(canShare),permissions(id,type,role)&supportsAllDrives=true`
    );
    const data = (await res.json()) as {
      capabilities?: { canShare?: boolean };
      permissions?: Array<{ id?: string; type?: string; role?: string }>;
    };
    const anyonePerms = (data.permissions || []).filter((p) => p.type === 'anyone' && p.id);
    for (const perm of anyonePerms) {
      if (!perm.id) continue;
      await this.fetchWithRetry(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          itemId
        )}/permissions/${encodeURIComponent(perm.id)}?supportsAllDrives=true`,
        { method: 'DELETE' }
      );
    }
    return {
      isPublicAnyone: false,
      canShare: data.capabilities?.canShare !== false
    };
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
