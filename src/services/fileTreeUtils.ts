import {
  ProjectFileContent,
  findCompanionPresetJson,
  getFileByteLength,
  isBinaryProjectFile
} from './projectUtils';
import { isFontFile, parseFontMetadata } from './fontUtils';

export interface FolderTreeNode {
  type: 'folder';
  name: string;
  path: string;
  children: FileTreeNode[];
  fileCount: number;
  scadCount: number;
}

export interface FileTreeNodeItem {
  type: 'file';
  name: string;
  path: string;
  ext: string;
  isScad: boolean;
  isJson: boolean;
  isBinary: boolean;
  isFont: boolean;
  fontFamily?: string;
  sizeBytes: number;
  profileCount: number;
}

export type FileTreeNode = FolderTreeNode | FileTreeNodeItem;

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
 * Validates user-entered relative file paths (supports nested folders like "parts/lid.scad").
 */
export function validateRelativePath(
  raw: string
): { valid: boolean; normalized: string; error?: string } {
  const trimmedRaw = raw.trim();
  if (!trimmedRaw) {
    return { valid: false, normalized: '', error: 'Bitte einen Dateinamen eingeben.' };
  }
  if (/[<>:"|?*\x00-\x1f]/.test(trimmedRaw)) {
    return {
      valid: false,
      normalized: '',
      error: 'Der Pfad enthält unzulässige Sonderzeichen (< > : " | ? *).'
    };
  }
  const normalized = normalizeRelativePath(trimmedRaw);
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      error: 'Ungültiger Pfad (Ordnerwechsel wie ".." sind nicht erlaubt).'
    };
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (seg.endsWith('.') || seg.endsWith(' ')) {
      return {
        valid: false,
        normalized: '',
        error: 'Datei- und Ordnernamen dürfen nicht mit einem Punkt enden.'
      };
    }
  }
  return { valid: true, normalized };
}

interface MutableFolder {
  name: string;
  path: string;
  folders: Map<string, MutableFolder>;
  files: FileTreeNodeItem[];
}

function finalizeFolder(
  folder: MutableFolder,
  searchQueryLower: string,
  scadOnly: boolean
): FolderTreeNode | null {
  const childNodes: FileTreeNode[] = [];

  for (const sub of folder.folders.values()) {
    const finalizedSub = finalizeFolder(sub, searchQueryLower, scadOnly);
    if (finalizedSub) {
      childNodes.push(finalizedSub);
    }
  }

  for (const file of folder.files) {
    if (scadOnly && !file.isScad) continue;
    if (searchQueryLower && !file.path.toLowerCase().includes(searchQueryLower)) continue;
    childNodes.push(file);
  }

  if (childNodes.length === 0) {
    return null;
  }

  childNodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  let fileCount = 0;
  let scadCount = 0;
  for (const child of childNodes) {
    if (child.type === 'folder') {
      fileCount += child.fileCount;
      scadCount += child.scadCount;
    } else {
      fileCount += 1;
      if (child.isScad) scadCount += 1;
    }
  }

  return {
    type: 'folder',
    name: folder.name,
    path: folder.path,
    children: childNodes,
    fileCount,
    scadCount
  };
}

/**
 * Builds a sorted hierarchical folder/file tree from a flat path-to-content map.
 */
export function buildFileTree(
  files: Record<string, ProjectFileContent>,
  options?: { searchQuery?: string; scadOnly?: boolean }
): FileTreeNode[] {
  const root: MutableFolder = {
    name: '',
    path: '',
    folders: new Map(),
    files: []
  };

  for (const [rawPath, content] of Object.entries(files)) {
    const path = normalizeRelativePath(rawPath);
    if (!path) continue;

    const parts = path.split('/');
    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const folderName = parts[i];
      const folderPath = parts.slice(0, i + 1).join('/');
      let child = cursor.folders.get(folderName);
      if (!child) {
        child = {
          name: folderName,
          path: folderPath,
          folders: new Map(),
          files: []
        };
        cursor.folders.set(folderName, child);
      }
      cursor = child;
    }

    const name = parts[parts.length - 1];
    const dotIdx = name.lastIndexOf('.');
    const ext = dotIdx > 0 ? name.slice(dotIdx + 1).toLowerCase() : '';
    const isScad = ext === 'scad';
    const isJson = ext === 'json';
    const isFont = isFontFile(path);
    const isBinary = isBinaryProjectFile(path) || content instanceof Uint8Array;
    let fontFamily: string | undefined;
    if (isFont && content instanceof Uint8Array) {
      fontFamily = parseFontMetadata(content, name).family || undefined;
    }

    let profileCount = 0;
    if (isScad) {
      const companion = findCompanionPresetJson(path, files);
      if (companion) {
        profileCount = Object.keys(companion.parameterSets).length;
      }
    }

    cursor.files.push({
      type: 'file',
      name,
      path,
      ext,
      isScad,
      isJson,
      isBinary,
      isFont,
      ...(fontFamily ? { fontFamily } : {}),
      sizeBytes: getFileByteLength(content),
      profileCount
    });
  }

  const searchQueryLower = (options?.searchQuery || '').trim().toLowerCase();
  const scadOnly = Boolean(options?.scadOnly);
  const finalizedRoot = finalizeFolder(root, searchQueryLower, scadOnly);
  return finalizedRoot ? finalizedRoot.children : [];
}

/**
 * Collects all folder paths present in a built file tree.
 */
export function collectFolderPaths(nodes: FileTreeNode[]): string[] {
  const result: string[] = [];
  const walk = (list: FileTreeNode[]) => {
    for (const node of list) {
      if (node.type === 'folder') {
        result.push(node.path);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return result;
}

/**
 * Sanitizes a project or file name for safe browser download filenames.
 */
export function sanitizeDownloadName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/^\.+|\.+$/g, '');
  return cleaned || 'WebSCAD_Projekt';
}

/**
 * Generates an OpenSCAD import("...") or include <...> snippet depending on asset type.
 */
export function buildOpenScadImportSnippet(relPath: string): string {
  const clean = normalizeRelativePath(relPath) || relPath.replace(/^\/+/, '');
  if (/\.scad$/i.test(clean)) {
    return `include <${clean}>`;
  }
  if (isFontFile(clean)) {
    return `use <${clean}>`;
  }
  return `import("${clean}");`;
}
