import { normalizeRelativePath } from './fileTreeUtils';
import { normalizeSubPath } from './gitUtils';

export type ShareViewMode = 'editor' | 'customizer' | 'code' | '3d';
export type ShareSourceType = 'github' | 'gdrive';
export type AppMode = 'full' | 'customizer';

export interface GitHubShareTarget {
  source: 'github';
  owner: string;
  repo: string;
  ref?: string;
  subPath?: string;
  file?: string;
  view: ShareViewMode;
  mode?: AppMode;
  preset?: string;
  name?: string;
}

export interface GoogleDriveShareTarget {
  source: 'gdrive';
  driveId: string;
  file?: string;
  view: ShareViewMode;
  mode?: AppMode;
  preset?: string;
  name?: string;
}

export type ShareTarget = GitHubShareTarget | GoogleDriveShareTarget;

const SHARE_QUERY_KEYS = [
  'gh',
  'ref',
  'branch',
  'path',
  'subpath',
  'gdrive',
  'drive',
  'file',
  'view',
  'mode',
  'preset',
  'name'
] as const;

/**
 * Normalizes a relative project file path for share links, returning `undefined` on invalid/traversal paths.
 */
export function normalizeShareFilePath(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const norm = normalizeRelativePath(trimmed);
  return norm || undefined;
}

/**
 * Parses URL `mode` parameter into canonical `AppMode` (`full` default).
 */
export function parseAppModeFromSearch(search: string): AppMode {
  const cleanSearch = search.startsWith('?') ? search.slice(1) : search;
  if (!cleanSearch) return 'full';
  const params = new URLSearchParams(cleanSearch);
  const raw = (params.get('mode') || '').trim().toLowerCase();
  if (raw === 'customizer' || raw === 'custom' || raw === 'customizer-only') {
    return 'customizer';
  }
  return 'full';
}

/**
 * Parses URL `view` parameter into canonical `ShareViewMode` (`editor` default).
 */
export function parseShareViewMode(raw?: string | null): ShareViewMode {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'customizer' || val === 'custom') return 'customizer';
  if (val === 'code') return 'code';
  if (val === '3d' || val === 'preview') return '3d';
  return 'editor';
}

/**
 * Maps `ShareViewMode` onto WebSCAD's `App` `ViewMode`.
 */
export function shareViewToAppView(view: ShareViewMode): 'split' | 'customizer' | 'code' | '3d' {
  return view === 'editor' ? 'split' : view;
}

/**
 * Extracts a Google Drive file/folder ID from folder URLs, file URLs, query-id URLs, or raw IDs.
 */
export function parseGoogleDriveInput(
  input: string
): { id: string; hintType?: 'folder' | 'file' } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Raw Drive ID (alphanumeric, -, _) without slashes or URL schemes
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) {
    return { id: trimmed };
  }

  let candidateUrl = trimmed;
  if (/^(?:drive|docs)\.google\.com\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  try {
    const parsedUrl = new URL(candidateUrl);
    const host = parsedUrl.hostname.toLowerCase();
    if (host.endsWith('.google.com') || host === 'google.com') {
      const folderMatch = /\/folders\/([a-zA-Z0-9_-]{10,})/.exec(parsedUrl.pathname);
      if (folderMatch) {
        return { id: folderMatch[1], hintType: 'folder' };
      }

      const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]{10,})/.exec(parsedUrl.pathname);
      if (fileMatch) {
        return { id: fileMatch[1], hintType: 'file' };
      }

      const docMatch = /\/d\/([a-zA-Z0-9_-]{10,})/.exec(parsedUrl.pathname);
      if (docMatch) {
        return { id: docMatch[1], hintType: 'file' };
      }

      const queryId = parsedUrl.searchParams.get('id')?.trim();
      if (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId)) {
        return { id: queryId };
      }
    }
  } catch {
    // Also check partial paths pasted without protocol
    const folderMatch = /\/folders\/([a-zA-Z0-9_-]{10,})/.exec(trimmed);
    if (folderMatch) return { id: folderMatch[1], hintType: 'folder' };
    const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]{10,})/.exec(trimmed);
    if (fileMatch) return { id: fileMatch[1], hintType: 'file' };
  }

  return null;
}

/**
 * Parses GitHub repo identifiers (`owner/repo`), full repo URLs, `/tree/<ref>(/<subpath>)`,
 * `/blob/<ref>/<file>`, and SSH URLs for share links.
 */
export function parseGitHubShareInput(input: string): {
  owner: string;
  repo: string;
  ref?: string;
  subPath?: string;
  file?: string;
} | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const sshMatch = /^git@github\.com:([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i.exec(trimmed);
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }

  let pathPart = trimmed;
  if (/^https?:\/\//i.test(trimmed) || /^github\.com\//i.test(trimmed)) {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const url = new URL(withProto);
      if (!/(^|\.)github\.com$/i.test(url.hostname)) {
        return null;
      }
      pathPart = url.pathname;
    } catch {
      return null;
    }
  } else {
    pathPart = pathPart.split(/[?#]/)[0];
  }

  const segments = pathPart
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);

  if (segments.length < 2) return null;

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!owner || !repo || owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    return null;
  }

  if (segments.length >= 4 && (segments[2] === 'tree' || segments[2] === 'blob')) {
    const ref = decodeURIComponent(segments[3]).trim();
    const rawTail = segments
      .slice(4)
      .map((s) => decodeURIComponent(s))
      .join('/');

    if (segments[2] === 'tree') {
      const subPath = normalizeSubPath(rawTail);
      return {
        owner,
        repo,
        ...(ref ? { ref } : {}),
        ...(subPath ? { subPath } : {})
      };
    }

    const file = normalizeShareFilePath(rawTail);
    return {
      owner,
      repo,
      ...(ref ? { ref } : {}),
      ...(file ? { file } : {})
    };
  }

  return { owner, repo };
}

function getFirstNonEmptyParam(params: URLSearchParams, keys: string[]): string | undefined {
  for (const key of keys) {
    const raw = params.get(key);
    if (raw && raw.trim()) {
      return raw.trim();
    }
  }
  return undefined;
}

/**
 * Parses URL query parameters into a `ShareTarget` (`?gh=...` or `?gdrive=...`), or returns `null`.
 */
export function parseShareLinkFromSearch(search: string): ShareTarget | null {
  const cleanSearch = search.startsWith('?') ? search.slice(1) : search;
  if (!cleanSearch) return null;

  const params = new URLSearchParams(cleanSearch);
  const appMode = parseAppModeFromSearch(cleanSearch);
  const view: ShareViewMode =
    appMode === 'customizer' ? 'customizer' : parseShareViewMode(params.get('view'));
  const explicitFile = normalizeShareFilePath(params.get('file'));
  const preset = getFirstNonEmptyParam(params, ['preset']);
  const name = getFirstNonEmptyParam(params, ['name']);

  const ghRaw = params.get('gh');
  if (ghRaw && ghRaw.trim()) {
    const parsed = parseGitHubShareInput(ghRaw);
    if (!parsed) return null;
    const explicitRef = getFirstNonEmptyParam(params, ['ref', 'branch']);
    const explicitSubPath = normalizeSubPath(getFirstNonEmptyParam(params, ['path', 'subpath']));
    const ref = explicitRef || parsed.ref;
    const subPath = explicitSubPath || parsed.subPath;
    const file = explicitFile || parsed.file;

    return {
      source: 'github',
      owner: parsed.owner,
      repo: parsed.repo,
      ...(ref ? { ref } : {}),
      ...(subPath ? { subPath } : {}),
      ...(file ? { file } : {}),
      view,
      ...(appMode === 'customizer' ? { mode: 'customizer' as const } : {}),
      ...(preset ? { preset } : {}),
      ...(name ? { name } : {})
    };
  }

  const driveRaw = getFirstNonEmptyParam(params, ['gdrive', 'drive']);
  if (driveRaw) {
    const parsed = parseGoogleDriveInput(driveRaw);
    if (!parsed) return null;
    return {
      source: 'gdrive',
      driveId: parsed.id,
      ...(explicitFile ? { file: explicitFile } : {}),
      view,
      ...(appMode === 'customizer' ? { mode: 'customizer' as const } : {}),
      ...(preset ? { preset } : {}),
      ...(name ? { name } : {})
    };
  }

  return null;
}

/**
 * Builds a clean, subpath-safe WebSCAD share URL from a `ShareTarget`.
 */
export function buildShareUrl(target: ShareTarget, baseUrl?: string): string {
  const resolvedBase =
    baseUrl ||
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://webscad.local/');

  const url = new URL(resolvedBase);
  url.hash = '';

  const queryParts: string[] = [];
  const otherParams = new URLSearchParams();

  if (target.source === 'github') {
    queryParts.push(`gh=${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`);
    if (target.ref?.trim()) otherParams.set('ref', target.ref.trim());
    const cleanSub = normalizeSubPath(target.subPath);
    if (cleanSub) otherParams.set('path', cleanSub);
  } else {
    queryParts.push(`gdrive=${encodeURIComponent(target.driveId.trim())}`);
  }

  const cleanFile = normalizeShareFilePath(target.file);
  if (cleanFile) otherParams.set('file', cleanFile);
  if (target.mode === 'customizer') {
    otherParams.set('mode', 'customizer');
  } else {
    otherParams.set('view', target.view);
  }
  if (target.preset?.trim()) otherParams.set('preset', target.preset.trim());
  if (target.name?.trim()) otherParams.set('name', target.name.trim());

  const restQuery = otherParams.toString();
  if (restQuery) queryParts.push(restQuery);

  url.search = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
  return url.toString();
}

/**
 * Returns a clean preliminary display name from URL share params before remote metadata loads.
 */
export function getShareTargetDisplayHint(target: ShareTarget): string {
  if (target.name?.trim()) return target.name.trim();
  if (target.file?.trim()) {
    const fileBase = target.file.split('/').pop()?.replace(/\.scad$/i, '').trim();
    if (fileBase) return fileBase;
  }
  if (target.source === 'github') {
    if (target.subPath?.trim()) {
      const subBase = target.subPath.split('/').pop()?.trim();
      if (subBase) return `${target.repo}-${subBase}`;
    }
    return target.repo;
  }
  return '';
}

/**
 * Removes only the `mode` query parameter from a URL while preserving share target, subpath, hash, and other params.
 */
export function stripAppModeFromUrl(urlStr?: string): string {
  const raw =
    urlStr ||
    (typeof window !== 'undefined' ? window.location.href : 'https://webscad.local/');
  const url = new URL(raw);
  url.searchParams.delete('mode');
  return url.toString();
}

/**
 * Removes WebSCAD share query parameters from a URL while preserving subpath, hash, and unrelated params.
 */
export function stripShareParamsFromUrl(urlStr?: string): string {
  const raw =
    urlStr ||
    (typeof window !== 'undefined' ? window.location.href : 'https://webscad.local/');
  const url = new URL(raw);
  for (const key of SHARE_QUERY_KEYS) {
    url.searchParams.delete(key);
  }
  return url.toString();
}
