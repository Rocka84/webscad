import { ProjectFileContent } from './projectUtils';

export const GITHUB_CONFIG_STORAGE_KEY = 'webscad_github_config';
export const GITHUB_TOKEN_STORAGE_KEY = 'webscad_github_token';

const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_API_HEADERS: Record<string, string> = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28'
};

export type GitHubTokenType = 'fine-grained' | 'classic' | 'unknown';

export interface GitHubUserInfo {
  login: string;
  name: string;
  avatarUrl: string;
  htmlUrl: string;
}

export interface GitHubConfig {
  rememberToken: boolean;
  lastUserLogin?: string;
  lastUserName?: string;
  lastAvatarUrl?: string;
}

export interface GitHubAuthState {
  isSignedIn: boolean;
  tokenType: GitHubTokenType;
  rememberToken: boolean;
  user: GitHubUserInfo | null;
}

export interface GitHubRepoInfo {
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
  htmlUrl: string;
  description?: string;
  updatedAt?: string;
  permissions?: {
    push?: boolean;
    pull?: boolean;
  };
}

export interface GitHubBranchInfo {
  name: string;
  commitSha: string;
  isProtected?: boolean;
}

export interface GitHubTreeEntry {
  path: string;
  mode: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  size?: number;
}

export interface GitHubCreateTreeEntry {
  path: string;
  mode: '100644' | '100755' | '040000' | '160000' | '120000';
  type: 'blob';
  sha: string | null;
}

export interface GitHubCompareResult {
  status: 'identical' | 'ahead' | 'behind' | 'diverged';
  aheadBy: number;
  behindBy: number;
  totalCommits: number;
  headCommitSha: string;
}

export class GitHubAuthError extends Error {
  public readonly status?: number;

  constructor(
    message = 'GitHub-Token fehlt, ist abgelaufen oder besitzt keine ausreichenden Rechte.',
    status?: number
  ) {
    super(message);
    this.name = 'GitHubAuthError';
    this.status = status;
  }
}

export class GitHubApiError extends Error {
  public readonly status: number;
  public readonly rateLimitRemaining?: number;

  constructor(message: string, status: number, rateLimitRemaining?: number) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.rateLimitRemaining = rateLimitRemaining;
  }
}

export interface GitHubApiAdapter {
  getConfig(): GitHubConfig;
  saveConfig(patch: Partial<GitHubConfig>): GitHubConfig;
  isSignedIn(): boolean;
  getAuthState(): GitHubAuthState;
  getUserInfo(): GitHubUserInfo | null;
  signInWithToken(token: string, rememberToken?: boolean): Promise<GitHubUserInfo>;
  verifyConnection(): Promise<GitHubUserInfo>;
  signOut(): void;
  listUserRepos(): Promise<GitHubRepoInfo[]>;
  getRepo(owner: string, repo: string): Promise<GitHubRepoInfo>;
  createRepo(options: {
    name: string;
    description?: string;
    isPrivate?: boolean;
    autoInit?: boolean;
  }): Promise<GitHubRepoInfo>;
  forkRepo(
    owner: string,
    repo: string,
    options?: { name?: string; defaultBranchOnly?: boolean }
  ): Promise<GitHubRepoInfo>;
  listBranches(owner: string, repo: string): Promise<GitHubBranchInfo[]>;
  getBranchHead(
    owner: string,
    repo: string,
    branch: string
  ): Promise<{ commitSha: string; treeSha: string } | null>;
  resolveRefCommit(
    owner: string,
    repo: string,
    ref: string
  ): Promise<{ commitSha: string; treeSha: string } | null>;
  compareCommits(
    owner: string,
    repo: string,
    baseSha: string,
    headRef: string
  ): Promise<GitHubCompareResult | null>;
  getRecursiveTree(
    owner: string,
    repo: string,
    treeSha: string
  ): Promise<{ sha: string; truncated: boolean; entries: GitHubTreeEntry[] }>;
  downloadBlob(
    owner: string,
    repo: string,
    blobSha: string,
    isBinary: boolean
  ): Promise<ProjectFileContent>;
  downloadRawFile(
    owner: string,
    repo: string,
    commitSha: string,
    repoPath: string,
    isBinary: boolean
  ): Promise<ProjectFileContent>;
  createBlob(owner: string, repo: string, content: ProjectFileContent): Promise<string>;
  createTree(
    owner: string,
    repo: string,
    baseTreeSha: string | undefined,
    entries: GitHubCreateTreeEntry[]
  ): Promise<string>;
  createCommit(
    owner: string,
    repo: string,
    message: string,
    treeSha: string,
    parents: string[]
  ): Promise<{ sha: string; treeSha: string }>;
  updateBranchRef(
    owner: string,
    repo: string,
    branch: string,
    sha: string,
    force?: boolean
  ): Promise<void>;
  initializeEmptyRepoFile(
    owner: string,
    repo: string,
    branch: string,
    repoPath: string,
    content: ProjectFileContent,
    message: string
  ): Promise<{ commitSha: string; treeSha: string }>;
}

interface StoredGitHubTokenSession {
  token: string;
  tokenType: GitHubTokenType;
  rememberToken: boolean;
  user: GitHubUserInfo | null;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
const BASE64_CHUNK_SIZE = 8192;

/**
 * Encodes a byte buffer to Base64 in safe chunks (avoids stack overflow on large binaries).
 */
export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return '';
  const chunks: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += BASE64_CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + BASE64_CHUNK_SIZE, bytes.byteLength));
    let binary = '';
    for (let j = 0; j < slice.length; j++) {
      binary += String.fromCharCode(slice[j]);
    }
    chunks.push(binary);
  }
  return btoa(chunks.join(''));
}

/**
 * Decodes a Base64 string (including GitHub API newline-wrapped base64) to a Uint8Array.
 */
export function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '');
  if (!cleaned) return new Uint8Array(0);
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes UTF-8 text or binary Uint8Array project content to Base64.
 */
export function encodeContentToBase64(content: ProjectFileContent): string {
  const bytes = typeof content === 'string' ? textEncoder.encode(content) : content;
  return bytesToBase64(bytes);
}

/**
 * Decodes GitHub Base64 blob content to UTF-8 text or raw Uint8Array bytes.
 */
export function decodeBase64ToContent(b64: string, isBinary: boolean): ProjectFileContent {
  const bytes = base64ToBytes(b64);
  return isBinary ? bytes : textDecoder.decode(bytes);
}

export function detectTokenType(token: string): GitHubTokenType {
  const trimmed = token.trim();
  if (trimmed.startsWith('github_pat_')) return 'fine-grained';
  if (/^(ghp_|gho_|ghu_|ghs_)/.test(trimmed)) return 'classic';
  return 'unknown';
}

function encodePathSegments(relPath: string): string {
  return relPath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function parseNextPageUrl(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  const parts = linkHeader.split(',');
  for (const part of parts) {
    const match = /<([^>]+)>\s*;\s*rel="next"/i.exec(part);
    if (match) return match[1];
  }
  return null;
}

interface RawGitHubRepo {
  name: string;
  full_name: string;
  private: boolean;
  html_url: string;
  description?: string | null;
  default_branch: string;
  updated_at?: string;
  owner?: { login?: string };
  permissions?: { push?: boolean; pull?: boolean };
}

function mapRepoInfo(raw: RawGitHubRepo): GitHubRepoInfo {
  const owner = raw.owner?.login || raw.full_name.split('/')[0] || '';
  return {
    owner,
    name: raw.name,
    fullName: raw.full_name,
    defaultBranch: raw.default_branch || 'main',
    isPrivate: Boolean(raw.private),
    htmlUrl: raw.html_url,
    ...(raw.description ? { description: raw.description } : {}),
    ...(raw.updated_at ? { updatedAt: raw.updated_at } : {}),
    ...(raw.permissions ? { permissions: raw.permissions } : {})
  };
}

export class GitHubClient implements GitHubApiAdapter {
  private tokenSession: StoredGitHubTokenSession | null = null;

  constructor() {
    this.tokenSession = this.readTokenSession();
  }

  private parseTokenSession(
    raw: string | null,
    rememberToken: boolean
  ): StoredGitHubTokenSession | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<StoredGitHubTokenSession>;
      if (!parsed.token || typeof parsed.token !== 'string') return null;
      return {
        token: parsed.token.trim(),
        tokenType: parsed.tokenType || detectTokenType(parsed.token),
        rememberToken,
        user: parsed.user || null
      };
    } catch {
      return null;
    }
  }

  private readTokenSession(): StoredGitHubTokenSession | null {
    try {
      if (typeof localStorage !== 'undefined') {
        const rawLocal = localStorage.getItem(GITHUB_TOKEN_STORAGE_KEY);
        const parsed = this.parseTokenSession(rawLocal, true);
        if (parsed) return parsed;
      }
    } catch {
      // Ignore storage read errors
    }

    try {
      if (typeof sessionStorage !== 'undefined') {
        const rawSession = sessionStorage.getItem(GITHUB_TOKEN_STORAGE_KEY);
        const parsed = this.parseTokenSession(rawSession, false);
        if (parsed) return parsed;
      }
    } catch {
      // Ignore storage read errors
    }

    return null;
  }

  private writeTokenSession(session: StoredGitHubTokenSession | null): void {
    this.tokenSession = session;
    try {
      if (typeof localStorage !== 'undefined') {
        if (session && session.rememberToken) {
          localStorage.setItem(GITHUB_TOKEN_STORAGE_KEY, JSON.stringify(session));
        } else {
          localStorage.removeItem(GITHUB_TOKEN_STORAGE_KEY);
        }
      }
    } catch {
      // Ignore storage errors
    }
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (session && !session.rememberToken) {
          sessionStorage.setItem(GITHUB_TOKEN_STORAGE_KEY, JSON.stringify(session));
        } else {
          sessionStorage.removeItem(GITHUB_TOKEN_STORAGE_KEY);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  public getConfig(): GitHubConfig {
    const fallback: GitHubConfig = {
      rememberToken: true,
      lastUserLogin: '',
      lastUserName: '',
      lastAvatarUrl: ''
    };
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const raw = localStorage.getItem(GITHUB_CONFIG_STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<GitHubConfig>;
      return {
        rememberToken: parsed.rememberToken !== false,
        lastUserLogin: typeof parsed.lastUserLogin === 'string' ? parsed.lastUserLogin.trim() : '',
        lastUserName: typeof parsed.lastUserName === 'string' ? parsed.lastUserName.trim() : '',
        lastAvatarUrl: typeof parsed.lastAvatarUrl === 'string' ? parsed.lastAvatarUrl.trim() : ''
      };
    } catch {
      return fallback;
    }
  }

  public saveConfig(patch: Partial<GitHubConfig>): GitHubConfig {
    const current = this.getConfig();
    const next: GitHubConfig = {
      rememberToken:
        patch.rememberToken !== undefined ? Boolean(patch.rememberToken) : current.rememberToken,
      lastUserLogin: (
        patch.lastUserLogin !== undefined ? patch.lastUserLogin : current.lastUserLogin || ''
      ).trim(),
      lastUserName: (
        patch.lastUserName !== undefined ? patch.lastUserName : current.lastUserName || ''
      ).trim(),
      lastAvatarUrl: (
        patch.lastAvatarUrl !== undefined ? patch.lastAvatarUrl : current.lastAvatarUrl || ''
      ).trim()
    };
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(GITHUB_CONFIG_STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // Ignore storage errors
    }
    return next;
  }

  public isSignedIn(): boolean {
    const fromStorage = this.readTokenSession();
    if (fromStorage) {
      this.tokenSession = fromStorage;
      return true;
    }
    if (this.tokenSession && typeof localStorage === 'undefined' && typeof sessionStorage === 'undefined') {
      return true;
    }
    this.tokenSession = null;
    return false;
  }

  public getUserInfo(): GitHubUserInfo | null {
    return this.isSignedIn() ? this.tokenSession?.user || null : null;
  }

  public getAuthState(): GitHubAuthState {
    const signedIn = this.isSignedIn();
    const cfg = this.getConfig();
    return {
      isSignedIn: signedIn,
      tokenType: signedIn && this.tokenSession ? this.tokenSession.tokenType : 'unknown',
      rememberToken:
        signedIn && this.tokenSession ? this.tokenSession.rememberToken : cfg.rememberToken,
      user: signedIn ? this.tokenSession?.user || null : null
    };
  }

  private getStoredToken(): string | null {
    if (!this.isSignedIn()) return null;
    return this.tokenSession?.token || null;
  }

  private async request(
    pathOrUrl: string,
    options: RequestInit & { requireAuth?: boolean; tokenOverride?: string } = {},
    retries = 2
  ): Promise<Response> {
    const { requireAuth = false, tokenOverride, ...fetchInit } = options;
    const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${GITHUB_API_BASE}${pathOrUrl}`;
    const method = (fetchInit.method || 'GET').toUpperCase();

    let attempt = 0;
    while (true) {
      const token = tokenOverride !== undefined ? tokenOverride : this.getStoredToken();
      if (requireAuth && !token) {
        throw new GitHubAuthError(
          'Bitte zuerst in den GitHub-Einstellungen ein Personal Access Token hinterlegen.'
        );
      }

      const headers = new Headers(fetchInit.headers);
      for (const [k, v] of Object.entries(GITHUB_API_HEADERS)) {
        if (!headers.has(k)) headers.set(k, v);
      }
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (fetchInit.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(url, {
        ...fetchInit,
        headers,
        ...(method === 'GET' ? { cache: 'no-store' as RequestCache } : {})
      });

      if (res.status >= 500 && attempt < retries) {
        const delayMs = 400 * Math.pow(2, attempt);
        attempt++;
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let detail = errText;
        try {
          const parsed = JSON.parse(errText) as { message?: string };
          if (parsed?.message) detail = parsed.message;
        } catch {
          // Keep raw response text
        }

        const rateRemainingRaw = res.headers.get('X-RateLimit-Remaining');
        const rateRemaining =
          rateRemainingRaw !== null ? Number(rateRemainingRaw) : undefined;
        const rateResetRaw = res.headers.get('X-RateLimit-Reset');

        if (res.status === 401) {
          if (token && tokenOverride === undefined) {
            this.writeTokenSession(null);
          }
          throw new GitHubAuthError(
            'GitHub-Token ist ungültig oder widerrufen. Bitte in den GitHub-Einstellungen erneuern.',
            401
          );
        }

        if (res.status === 403) {
          if (rateRemaining === 0) {
            const resetTime = rateResetRaw
              ? new Date(Number(rateResetRaw) * 1000).toLocaleTimeString('de-DE', {
                  hour: '2-digit',
                  minute: '2-digit'
                })
              : '';
            throw new GitHubApiError(
              `GitHub API-Rate-Limit erreicht${resetTime ? ` (erneut ab ${resetTime} Uhr)` : ''}. ${
                token
                  ? 'Bitte kurz warten und erneut versuchen.'
                  : 'Mit einem GitHub-Token steht ein höheres Limit zur Verfügung.'
              }`,
              403,
              0
            );
          }
          throw new GitHubAuthError(
            `Zugriff verweigert (403): Prüfe die Token-Berechtigung „Contents: Read and write“${
              detail ? ` (${detail})` : ''
            }.`,
            403
          );
        }

        throw new GitHubApiError(
          `GitHub API Fehler (${res.status}): ${detail || res.statusText}`,
          res.status,
          rateRemaining
        );
      }

      return res;
    }
  }

  private async fetchUserWithToken(token: string): Promise<GitHubUserInfo> {
    const res = await this.request('/user', { tokenOverride: token, requireAuth: true });
    const data = (await res.json()) as {
      login?: string;
      name?: string | null;
      avatar_url?: string;
      html_url?: string;
    };
    if (!data.login) {
      throw new GitHubAuthError('GitHub-Benutzerprofil konnte nicht abgerufen werden.');
    }
    return {
      login: data.login,
      name: data.name || data.login,
      avatarUrl: data.avatar_url || '',
      htmlUrl: data.html_url || `https://github.com/${data.login}`
    };
  }

  public async signInWithToken(token: string, rememberToken = true): Promise<GitHubUserInfo> {
    const cleanToken = token.trim();
    if (!cleanToken) {
      throw new GitHubAuthError('Bitte ein gültiges GitHub Personal Access Token eingeben.');
    }
    const user = await this.fetchUserWithToken(cleanToken);
    const tokenType = detectTokenType(cleanToken);
    this.writeTokenSession({
      token: cleanToken,
      tokenType,
      rememberToken,
      user
    });
    this.saveConfig({
      rememberToken,
      lastUserLogin: user.login,
      lastUserName: user.name,
      lastAvatarUrl: user.avatarUrl
    });
    return user;
  }

  public async verifyConnection(): Promise<GitHubUserInfo> {
    const token = this.getStoredToken();
    if (!token || !this.tokenSession) {
      throw new GitHubAuthError('Nicht mit GitHub verbunden.');
    }
    const user = await this.fetchUserWithToken(token);
    this.writeTokenSession({
      ...this.tokenSession,
      user
    });
    this.saveConfig({
      lastUserLogin: user.login,
      lastUserName: user.name,
      lastAvatarUrl: user.avatarUrl
    });
    return user;
  }

  public signOut(): void {
    this.writeTokenSession(null);
    this.saveConfig({
      lastUserLogin: '',
      lastUserName: '',
      lastAvatarUrl: ''
    });
  }

  public async listUserRepos(): Promise<GitHubRepoInfo[]> {
    const repos: GitHubRepoInfo[] = [];
    let nextUrl: string | null =
      '/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member';
    let pages = 0;

    while (nextUrl && pages < 5) {
      const res = await this.request(nextUrl, { requireAuth: true });
      const data = (await res.json()) as RawGitHubRepo[];
      for (const raw of data) {
        repos.push(mapRepoInfo(raw));
      }
      nextUrl = parseNextPageUrl(res.headers.get('Link'));
      pages++;
    }

    return repos;
  }

  public async getRepo(owner: string, repo: string): Promise<GitHubRepoInfo> {
    try {
      const res = await this.request(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
      );
      const data = (await res.json()) as RawGitHubRepo;
      return mapRepoInfo(data);
    } catch (err) {
      if (err instanceof GitHubApiError && err.status === 404) {
        throw new GitHubApiError(
          `Repository "${owner}/${repo}" wurde nicht gefunden (oder ist privat ohne passendes Token).`,
          404
        );
      }
      throw err;
    }
  }

  public async createRepo(options: {
    name: string;
    description?: string;
    isPrivate?: boolean;
    autoInit?: boolean;
  }): Promise<GitHubRepoInfo> {
    const cleanName = options.name.trim();
    if (!cleanName) {
      throw new Error('Repository-Name darf nicht leer sein.');
    }
    const res = await this.request('/user/repos', {
      method: 'POST',
      requireAuth: true,
      body: JSON.stringify({
        name: cleanName,
        ...(options.description?.trim() ? { description: options.description.trim() } : {}),
        private: options.isPrivate !== false,
        auto_init: Boolean(options.autoInit)
      })
    });
    const data = (await res.json()) as RawGitHubRepo;
    return mapRepoInfo(data);
  }

  public async forkRepo(
    owner: string,
    repo: string,
    options?: { name?: string; defaultBranchOnly?: boolean }
  ): Promise<GitHubRepoInfo> {
    try {
      const res = await this.request(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/forks`,
        {
          method: 'POST',
          requireAuth: true,
          body: JSON.stringify({
            default_branch_only: Boolean(options?.defaultBranchOnly),
            ...(options?.name?.trim() ? { name: options.name.trim() } : {})
          })
        }
      );
      const data = (await res.json()) as RawGitHubRepo;
      return mapRepoInfo(data);
    } catch (err) {
      if (err instanceof GitHubAuthError && err.status === 403) {
        throw new GitHubAuthError(
          'Fork konnte nicht erstellt werden (403). Für Forks wird ein Classic PAT (Scope „repo“) oder ein Fine-Grained PAT mit Zugriff auf alle Repositories („Administration: Read and write“) benötigt.',
          403
        );
      }
      throw err;
    }
  }

  public async listBranches(owner: string, repo: string): Promise<GitHubBranchInfo[]> {
    const branches: GitHubBranchInfo[] = [];
    let nextUrl: string | null = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/branches?per_page=100`;
    let pages = 0;

    try {
      while (nextUrl && pages < 5) {
        const res = await this.request(nextUrl);
        const data = (await res.json()) as Array<{
          name: string;
          commit?: { sha?: string };
          protected?: boolean;
        }>;
        for (const b of data) {
          if (b.name && b.commit?.sha) {
            branches.push({
              name: b.name,
              commitSha: b.commit.sha,
              isProtected: Boolean(b.protected)
            });
          }
        }
        nextUrl = parseNextPageUrl(res.headers.get('Link'));
        pages++;
      }
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 404 || err.status === 409)) {
        return [];
      }
      throw err;
    }

    return branches;
  }

  public async getBranchHead(
    owner: string,
    repo: string,
    branch: string
  ): Promise<{ commitSha: string; treeSha: string } | null> {
    const encodedBranch = encodePathSegments(branch);
    try {
      const refRes = await this.request(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/git/ref/heads/${encodedBranch}`
      );
      const refData = (await refRes.json()) as {
        object?: { sha?: string; type?: string };
      };
      const commitSha = refData.object?.sha;
      if (!commitSha) return null;

      const commitRes = await this.request(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/git/commits/${encodeURIComponent(commitSha)}`
      );
      const commitData = (await commitRes.json()) as {
        sha: string;
        tree?: { sha?: string };
      };
      const treeSha = commitData.tree?.sha;
      if (!treeSha) {
        throw new Error('Git-Commit enthält keine Tree-SHA.');
      }
      return { commitSha, treeSha };
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 404 || err.status === 409)) {
        return null;
      }
      throw err;
    }
  }

  /**
   * Resolves a branch name, tag, or commit SHA to `{ commitSha, treeSha }` in a single API call.
   */
  public async resolveRefCommit(
    owner: string,
    repo: string,
    ref: string
  ): Promise<{ commitSha: string; treeSha: string } | null> {
    const cleanRef = ref.trim();
    if (!cleanRef) return null;
    try {
      const res = await this.request(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodePathSegments(
          cleanRef
        )}`
      );
      const data = (await res.json()) as {
        sha?: string;
        commit?: { tree?: { sha?: string } };
      };
      const commitSha = data.sha;
      const treeSha = data.commit?.tree?.sha;
      if (!commitSha || !treeSha) {
        return null;
      }
      return { commitSha, treeSha };
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 404 || err.status === 409 || err.status === 422)) {
        return null;
      }
      throw err;
    }
  }

  public async compareCommits(
    owner: string,
    repo: string,
    baseSha: string,
    headRef: string
  ): Promise<GitHubCompareResult | null> {
    if (!baseSha || !headRef) return null;
    try {
      const res = await this.request(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/compare/${encodeURIComponent(baseSha)}...${encodePathSegments(headRef)}`
      );
      const data = (await res.json()) as {
        status?: 'identical' | 'ahead' | 'behind' | 'diverged';
        ahead_by?: number;
        behind_by?: number;
        total_commits?: number;
        commits?: Array<{ sha: string }>;
        base_commit?: { sha: string };
      };
      const commits = data.commits || [];
      return {
        status: data.status || 'diverged',
        aheadBy: data.ahead_by || 0,
        behindBy: data.behind_by || 0,
        totalCommits: data.total_commits || 0,
        headCommitSha:
          commits.length > 0
            ? commits[commits.length - 1].sha
            : data.base_commit?.sha || baseSha
      };
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 404 || err.status === 409)) {
        return null;
      }
      throw err;
    }
  }

  public async getRecursiveTree(
    owner: string,
    repo: string,
    treeSha: string
  ): Promise<{ sha: string; truncated: boolean; entries: GitHubTreeEntry[] }> {
    const res = await this.request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`
    );
    const data = (await res.json()) as {
      sha: string;
      truncated?: boolean;
      tree?: GitHubTreeEntry[];
    };
    return {
      sha: data.sha || treeSha,
      truncated: Boolean(data.truncated),
      entries: data.tree || []
    };
  }

  public async downloadBlob(
    owner: string,
    repo: string,
    blobSha: string,
    isBinary: boolean
  ): Promise<ProjectFileContent> {
    const res = await this.request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/git/blobs/${encodeURIComponent(blobSha)}`
    );
    const data = (await res.json()) as {
      content?: string;
      encoding?: string;
    };
    if (data.encoding === 'base64' && typeof data.content === 'string') {
      return decodeBase64ToContent(data.content, isBinary);
    }
    if (typeof data.content === 'string') {
      return isBinary ? textEncoder.encode(data.content) : data.content;
    }
    return isBinary ? new Uint8Array(0) : '';
  }

  /**
   * Downloads a file from a public repository via raw.githubusercontent.com without consuming GitHub API quota.
   */
  public async downloadRawFile(
    owner: string,
    repo: string,
    commitSha: string,
    repoPath: string,
    isBinary: boolean
  ): Promise<ProjectFileContent> {
    const url = `https://raw.githubusercontent.com/${encodeURIComponent(
      owner
    )}/${encodeURIComponent(repo)}/${encodeURIComponent(commitSha)}/${encodePathSegments(repoPath)}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      throw new GitHubApiError(
        `Raw-Download fehlgeschlagen (${res.status}): ${repoPath}`,
        res.status
      );
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return isBinary ? bytes : textDecoder.decode(bytes);
  }

  public async createBlob(
    owner: string,
    repo: string,
    content: ProjectFileContent
  ): Promise<string> {
    const res = await this.request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs`,
      {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          content: encodeContentToBase64(content),
          encoding: 'base64'
        })
      }
    );
    const data = (await res.json()) as { sha: string };
    if (!data.sha) {
      throw new Error('GitHub Blob-Upload lieferte keine SHA.');
    }
    return data.sha;
  }

  public async createTree(
    owner: string,
    repo: string,
    baseTreeSha: string | undefined,
    entries: GitHubCreateTreeEntry[]
  ): Promise<string> {
    const payload: {
      base_tree?: string;
      tree: GitHubCreateTreeEntry[];
    } = {
      tree: entries
    };
    if (baseTreeSha) {
      payload.base_tree = baseTreeSha;
    }
    const res = await this.request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
      {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify(payload)
      }
    );
    const data = (await res.json()) as { sha: string };
    if (!data.sha) {
      throw new Error('GitHub Tree-Erstellung lieferte keine SHA.');
    }
    return data.sha;
  }

  public async createCommit(
    owner: string,
    repo: string,
    message: string,
    treeSha: string,
    parents: string[]
  ): Promise<{ sha: string; treeSha: string }> {
    const res = await this.request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
      {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          message,
          tree: treeSha,
          parents
        })
      }
    );
    const data = (await res.json()) as { sha: string; tree?: { sha?: string } };
    if (!data.sha) {
      throw new Error('GitHub Commit-Erstellung lieferte keine SHA.');
    }
    return {
      sha: data.sha,
      treeSha: data.tree?.sha || treeSha
    };
  }

  public async updateBranchRef(
    owner: string,
    repo: string,
    branch: string,
    sha: string,
    force = false
  ): Promise<void> {
    await this.request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/git/refs/heads/${encodePathSegments(branch)}`,
      {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ sha, force })
      }
    );
  }

  public async initializeEmptyRepoFile(
    owner: string,
    repo: string,
    branch: string,
    repoPath: string,
    content: ProjectFileContent,
    message: string
  ): Promise<{ commitSha: string; treeSha: string }> {
    const res = await this.request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/contents/${encodePathSegments(repoPath)}`,
      {
        method: 'PUT',
        requireAuth: true,
        body: JSON.stringify({
          message,
          content: encodeContentToBase64(content),
          branch
        })
      }
    );
    const data = (await res.json()) as {
      commit?: { sha?: string; tree?: { sha?: string } };
    };
    const commitSha = data.commit?.sha;
    const treeSha = data.commit?.tree?.sha;
    if (!commitSha || !treeSha) {
      throw new Error('Initialisierung des leeren Repositories lieferte keine Commit-Daten.');
    }
    return { commitSha, treeSha };
  }
}

export const githubClient = new GitHubClient();
