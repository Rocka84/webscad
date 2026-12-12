import { OpenScadPresetJson } from '../components/Customizer';
import { isFontFile } from './fontUtils';

export { isFontFile };
export type ProjectFileContent = string | Uint8Array;

const utf8Decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/**
 * Checks whether a project file should be stored and mounted losslessly as raw binary bytes
 */
export function isBinaryProjectFile(relPath: string): boolean {
  return /\.(stl|3mf|amf|off|obj|png|ttf|otf|ttc)$/i.test(relPath);
}

/**
 * Returns the byte/character length of a project file's content
 */
export function getFileByteLength(content: ProjectFileContent): number {
  return typeof content === 'string' ? content.length : content.byteLength;
}

/**
 * Converts a project file's content to UTF-8 text safely
 */
export function fileContentToString(content: ProjectFileContent): string {
  return typeof content === 'string' ? content : utf8Decoder.decode(content);
}

/**
 * Filters out repository metadata and binary junk while allowing OpenSCAD project files
 */
export function isSupportedProjectFile(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return false;

  const lower = normalized.toLowerCase();
  if (
    lower.startsWith('.git/') ||
    lower.includes('/.git/') ||
    lower.startsWith('node_modules/') ||
    lower.includes('/node_modules/') ||
    lower.endsWith('/.ds_store') ||
    lower === '.ds_store' ||
    lower.endsWith('/thumbs.db') ||
    lower === 'thumbs.db'
  ) {
    return false;
  }

  return /\.(scad|json|svg|dxf|txt|dat|csv|off|stl|3mf|amf|obj|png|ttf|otf|ttc)$/i.test(normalized);
}

/**
 * Parses an OpenSCAD Customizer JSON string (`fileFormatVersion: "1"`) and returns its parameterSets
 */
export function tryParsePresetJson(
  jsonString: string
): Record<string, Record<string, string>> | null {
  try {
    const data = JSON.parse(jsonString.replace(/^\uFEFF/, '')) as Partial<OpenScadPresetJson>;
    if (
      data &&
      typeof data === 'object' &&
      data.parameterSets &&
      typeof data.parameterSets === 'object' &&
      !Array.isArray(data.parameterSets)
    ) {
      return data.parameterSets;
    }
  } catch {
    // Not a valid OpenSCAD preset JSON
  }
  return null;
}

/**
 * Picks a sensible default entry-point .scad file from a project file map
 * (prefers root main.scad -> any root .scad -> /main.scad -> alphabetical)
 */
export function pickDefaultScadPath(files: Record<string, ProjectFileContent>): string {
  const scadKeys = Object.keys(files)
    .filter((k) => /\.scad$/i.test(k))
    .sort((a, b) => a.localeCompare(b));

  if (scadKeys.length === 0) return '';

  const rootMain = scadKeys.find((k) => k.toLowerCase() === 'main.scad');
  if (rootMain) return rootMain;

  const firstRoot = scadKeys.find((k) => !k.includes('/'));
  if (firstRoot) return firstRoot;

  const nestedMain = scadKeys.find((k) => k.toLowerCase().endsWith('/main.scad'));
  if (nestedMain) return nestedMain;

  return scadKeys[0];
}

/**
 * Finds the matching OpenSCAD companion preset JSON for a given .scad file path.
 * Checks exact sibling (<dir>/<name>.json), root basename (<name>.json),
 * case-insensitive equivalents, and suffix /<name>.json.
 */
export function findCompanionPresetJson(
  scadPath: string,
  files: Record<string, ProjectFileContent>
): { jsonPath: string; parameterSets: Record<string, Record<string, string>> } | null {
  const cleanScad = scadPath.replace(/^\/+/, '');
  if (!cleanScad || !/\.scad$/i.test(cleanScad)) return null;

  const fileName = cleanScad.split('/').pop() || '';
  const basename = fileName.replace(/\.scad$/i, '');
  if (!basename) return null;

  const siblingPath = cleanScad.replace(/\.scad$/i, '.json');
  const rootPath = `${basename}.json`;
  const siblingLower = siblingPath.toLowerCase();
  const rootLower = rootPath.toLowerCase();
  const suffixLower = `/${rootLower}`;

  const jsonKeys = Object.keys(files).filter((k) => /\.json$/i.test(k));

  const candidates: string[] = [];
  const pushUnique = (key: string | undefined) => {
    if (key && files[key] !== undefined && !candidates.includes(key)) {
      candidates.push(key);
    }
  };

  // 1. Exact sibling path
  pushUnique(siblingPath);
  // 2. Exact root basename path (handles combined/foo.scad -> foo.json)
  pushUnique(rootPath);
  // 3. Case-insensitive sibling
  pushUnique(jsonKeys.find((k) => k.toLowerCase() === siblingLower));
  // 4. Case-insensitive root basename
  pushUnique(jsonKeys.find((k) => k.toLowerCase() === rootLower));
  // 5. Any nested path ending with /<basename>.json
  for (const k of jsonKeys) {
    if (k.toLowerCase().endsWith(suffixLower)) {
      pushUnique(k);
    }
  }

  for (const jsonPath of candidates) {
    const raw = files[jsonPath];
    if (typeof raw !== 'string') continue;
    const sets = tryParsePresetJson(raw);
    if (sets) {
      return { jsonPath, parameterSets: sets };
    }
  }

  return null;
}

/**
 * Strips a single common wrapper folder if all paths share it (e.g. GitHub ZIP exports).
 */
export function stripCommonRootFolder<T = ProjectFileContent>(
  filesMap: Record<string, T>
): Record<string, T> {
  const keys = Object.keys(filesMap);
  if (keys.length === 0) return filesMap;

  const firstParts = new Set<string>();
  for (const k of keys) {
    const slashIdx = k.indexOf('/');
    if (slashIdx <= 0) {
      // Has a top-level file without a folder -> no single wrapper folder
      return filesMap;
    }
    firstParts.add(k.slice(0, slashIdx));
    if (firstParts.size > 1) return filesMap;
  }

  const prefix = `${Array.from(firstParts)[0]}/`;
  const stripped: Record<string, T> = {};
  for (const [k, v] of Object.entries(filesMap)) {
    stripped[k.slice(prefix.length)] = v;
  }
  return stripped;
}

/**
 * Generates a unique URL-safe identifier for a saved project
 */
export function makeProjectId(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28) || 'project';
  return `proj_${slug}_${Date.now().toString(36)}`;
}

/**
 * Finds an existing saved project ID by case-insensitive name & kind to avoid duplicates on re-upload
 */
export function findExistingProjectId(
  existing: { id: string; name: string; kind: string }[],
  name: string,
  kind: string
): string | null {
  const cleanName = name.trim().toLowerCase();
  const match = existing.find(
    (p) => p.name.trim().toLowerCase() === cleanName && p.kind === kind
  );
  return match ? match.id : null;
}

/**
 * Normalizes a project-relative path (forward slashes, collapsed separators, no traversal).
 * Returns an empty string if the path contains traversal segments ('.' or '..').
 */
export function normalizeRelativePath(raw: string): string {
  const replaced = raw.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  if (!replaced) return '';
  const segments = replaced.split('/');
  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!trimmed || trimmed === '.' || trimmed === '..') {
      return '';
    }
  }
  return segments.map((s) => s.trim()).join('/');
}

/**
 * Counts .scad files in a project file map
 */
export function countScadFiles(files: Record<string, ProjectFileContent>): number {
  return Object.keys(files).filter((k) => /\.scad$/i.test(k)).length;
}
