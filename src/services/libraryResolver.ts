// Dynamic library resolver for OpenSCAD community libraries
import { TranslationKey, t } from '../i18n';

export interface KnownLibraryMapping {
  matchPrefix: string;
  githubOwner: string;
  githubRepo: string;
  defaultBranch?: string;
  description: string;
  descriptionKey: TranslationKey;
}

export const KNOWN_LIBRARIES: KnownLibraryMapping[] = [
  {
    matchPrefix: 'Chamfers-for-OpenSCAD',
    githubOwner: 'SebiTimeWaster',
    githubRepo: 'Chamfers-for-OpenSCAD',
    defaultBranch: 'master',
    description: '45° chamfers for clean 3D prints without support structures',
    descriptionKey: 'libs.desc.Chamfers-for-OpenSCAD'
  },
  {
    matchPrefix: 'BOSL2',
    githubOwner: 'BelfrySCAD',
    githubRepo: 'BOSL2',
    defaultBranch: 'master',
    description: 'Belfry OpenSCAD Library v2 (Powerful standard library)',
    descriptionKey: 'libs.desc.BOSL2'
  },
  {
    matchPrefix: 'MCAD',
    githubOwner: 'openscad',
    githubRepo: 'MCAD',
    defaultBranch: 'master',
    description: 'Classic OpenSCAD mechanical CAD library',
    descriptionKey: 'libs.desc.MCAD'
  },
  {
    matchPrefix: 'scad-utils',
    githubOwner: 'OskarLinde',
    githubRepo: 'scad-utils',
    defaultBranch: 'master',
    description: 'Mathematical & transformation utilities',
    descriptionKey: 'libs.desc.scad-utils'
  },
  {
    matchPrefix: 'round-anything',
    githubOwner: 'Irev-Dev',
    githubRepo: 'Round-Anything',
    defaultBranch: 'master',
    description: 'Fillets & Bézier curves for OpenSCAD',
    descriptionKey: 'libs.desc.round-anything'
  }
];

function normalizeSegments(raw: string): string {
  const parts = raw.replace(/\\/g, '/').replace(/^\/+/, '').split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (resolved.length > 0) resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

function startsWithKnownPrefix(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  return KNOWN_LIBRARIES.some((lib) => {
    const prefixLower = lib.matchPrefix.toLowerCase();
    return lower === prefixLower || lower.startsWith(`${prefixLower}/`);
  });
}

/**
 * Resolves a relative include/use target inside a library file to a normalized library path.
 */
export function resolveRelativeLibPath(baseFilePath: string, target: string): string {
  const raw = target.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!raw) return '';
  const normalizedTarget = normalizeSegments(raw);
  if (normalizedTarget && startsWithKnownPrefix(normalizedTarget)) {
    return normalizedTarget;
  }
  const cleanBase = normalizeSegments(baseFilePath);
  const slashIdx = cleanBase.lastIndexOf('/');
  const baseDir = slashIdx >= 0 ? cleanBase.slice(0, slashIdx) : '';
  return baseDir ? normalizeSegments(`${baseDir}/${raw}`) : normalizedTarget;
}

/**
 * Extracts deduplicated missing library/include paths from OpenSCAD stderr output.
 * Handles both `include <...>` ("Can't find include file") and `use <...>` ("Can't open library").
 */
export function extractMissingIncludesFromLog(log: string): string[] {
  if (!log) return [];
  const regex =
    /Can't\s+(?:find\s+include\s+file|open\s+(?:library|include\s+file))\s+['"]([^'"]+)['"](?:\.?\s+in\s+file\s+([^,\r\n]+))?/gi;
  const seen = new Set<string>();
  const results: string[] = [];

  let match: RegExpExecArray | null;
  while ((match = regex.exec(log)) !== null) {
    const rawTarget = (match[1] || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    const rawInFile = (match[2] || '').trim();
    if (!rawTarget || /^https?:\/\//i.test(rawTarget)) continue;

    let resolved = normalizeSegments(rawTarget);
    if (resolved.startsWith('__webscad_url/')) continue;
    if (rawInFile) {
      const inFileNorm = normalizeSegments(rawInFile);
      if (inFileNorm.startsWith('libraries/')) {
        const libBase = inFileNorm.slice('libraries/'.length);
        if (!startsWithKnownPrefix(resolved)) {
          resolved = resolveRelativeLibPath(libBase, rawTarget);
        }
      } else if (startsWithKnownPrefix(inFileNorm) && !startsWithKnownPrefix(resolved)) {
        resolved = resolveRelativeLibPath(inFileNorm, rawTarget);
      }
    }

    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      results.push(resolved);
    }
  }

  return results;
}

/**
 * Parses top-level and nested `include <...>` / `use <...>` paths from OpenSCAD code,
 * ignoring commented-out directives while keeping string literals intact and preserving `../`.
 */
export function parseScadIncludes(scadCode: string): string[] {
  if (!scadCode) return [];
  const stripped = scadCode.replace(
    /"(?:\\[\s\S]|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
    (m) => (m.startsWith('"') ? m : ' ')
  );
  const regex = /\b(?:include|use)\s*<([^>\r\n]+)>/g;
  const seen = new Set<string>();
  const results: string[] = [];

  let match: RegExpExecArray | null;
  while ((match = regex.exec(stripped)) !== null) {
    const clean = match[1].trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      results.push(clean);
    }
  }
  return results;
}

export interface FetchedLibraryFile {
  localPath: string;
  content: string;
  source: string;
}

class LibraryResolver {
  /**
   * Resolves a missing include/use path (e.g. "Chamfers-for-OpenSCAD/Chamfer.scad" or "BOSL2/std.scad")
   * into jsDelivr CDN URLs with @master / @main fallback.
   */
  public getDownloadUrl(includePath: string): {
    url: string;
    fallbackUrl?: string;
    localPath: string;
    repo: string;
  } | null {
    const cleanPath = normalizeSegments(includePath);
    if (!cleanPath) return null;
    const lower = cleanPath.toLowerCase();

    // Case-insensitive match against known community library prefixes
    for (const lib of KNOWN_LIBRARIES) {
      const prefixLower = lib.matchPrefix.toLowerCase();
      if (lower === prefixLower || lower.startsWith(`${prefixLower}/`)) {
        const subPath = cleanPath.slice(lib.matchPrefix.length).replace(/^\/+/, '');
        if (!subPath) return null;
        const branch = lib.defaultBranch || 'master';
        const altBranch = branch === 'master' ? 'main' : 'master';
        return {
          url: `https://cdn.jsdelivr.net/gh/${lib.githubOwner}/${lib.githubRepo}@${branch}/${subPath}`,
          fallbackUrl: `https://cdn.jsdelivr.net/gh/${lib.githubOwner}/${lib.githubRepo}@${altBranch}/${subPath}`,
          localPath: cleanPath,
          repo: `${lib.githubOwner}/${lib.githubRepo}`
        };
      }
    }

    // Check if the include path itself is formatted like "Owner/Repo/file.scad"
    const parts = cleanPath.split('/');
    if (parts.length >= 3) {
      const owner = parts[0];
      const repo = parts[1];
      const subPath = parts.slice(2).join('/');
      if (!subPath) return null;
      return {
        url: `https://cdn.jsdelivr.net/gh/${owner}/${repo}@master/${subPath}`,
        fallbackUrl: `https://cdn.jsdelivr.net/gh/${owner}/${repo}@main/${subPath}`,
        localPath: cleanPath,
        repo: `${owner}/${repo}`
      };
    }

    return null;
  }

  /**
   * Fetches the library file text from CDN, retrying fallbackUrl (@main/@master) on 404.
   */
  public async fetchLibraryFile(url: string, fallbackUrl?: string): Promise<string> {
    const response = await fetch(url);
    if (response.status === 404 && fallbackUrl) {
      const altResponse = await fetch(fallbackUrl);
      if (altResponse.ok) {
        return await altResponse.text();
      }
    }
    if (!response.ok) {
      throw new Error(
        t('libs.downloadError', {
          status: response.status,
          statusText: response.statusText
        })
      );
    }
    return await response.text();
  }

  /**
   * Resolves and downloads a single include file directly.
   */
  public async fetchInclude(
    includePath: string
  ): Promise<FetchedLibraryFile | null> {
    const resolved = this.getDownloadUrl(includePath);
    if (!resolved) return null;

    const content = await this.fetchLibraryFile(resolved.url, resolved.fallbackUrl);
    return {
      localPath: resolved.localPath,
      content,
      source: `github:${resolved.repo}`
    };
  }

  /**
   * Downloads a library entry file along with its transitive `include`/`use` dependencies.
   */
  public async fetchIncludeTree(
    includePath: string,
    options?: {
      existingPaths?: Set<string>;
      maxFiles?: number;
      onProgress?: (done: number, currentPath: string) => void;
    }
  ): Promise<FetchedLibraryFile[]> {
    const rootResolved = this.getDownloadUrl(includePath);
    if (!rootResolved) {
      throw new Error(t('libs.noAutoDownloadPath', { path: includePath }));
    }

    const existing = options?.existingPaths;
    const maxFiles = options?.maxFiles ?? 250;
    const visited = new Set<string>([rootResolved.localPath]);
    const queue: Array<{ path: string; isRoot: boolean }> = [
      { path: rootResolved.localPath, isRoot: true }
    ];
    const fetched: FetchedLibraryFile[] = [];

    while (queue.length > 0 && visited.size <= maxFiles) {
      const batch = queue.splice(0, 6);
      const batchResults = await Promise.allSettled(
        batch.map(async (item) => {
          const info = this.getDownloadUrl(item.path);
          if (!info) return null;
          const content = await this.fetchLibraryFile(info.url, info.fallbackUrl);
          return {
            item,
            file: {
              localPath: info.localPath,
              content,
              source: `github:${info.repo}`
            }
          };
        })
      );

      for (let i = 0; i < batchResults.length; i++) {
        const res = batchResults[i];
        const reqItem = batch[i];

        if (res.status === 'rejected') {
          if (reqItem.isRoot) {
            throw res.reason;
          }
          console.warn(`Optional library dependency skipped (${reqItem.path}):`, res.reason);
          continue;
        }

        if (!res.value) continue;
        const { file } = res.value;
        fetched.push(file);
        options?.onProgress?.(fetched.length, file.localPath);

        const deps = parseScadIncludes(file.content);
        for (const dep of deps) {
          const resolvedDep = resolveRelativeLibPath(file.localPath, dep);
          if (!resolvedDep || visited.has(resolvedDep)) continue;
          if (existing?.has(resolvedDep)) continue;
          if (!this.getDownloadUrl(resolvedDep)) continue;
          if (visited.size >= maxFiles) break;

          visited.add(resolvedDep);
          queue.push({ path: resolvedDep, isRoot: false });
        }
      }
    }

    return fetched;
  }
}

export const libraryResolver = new LibraryResolver();
