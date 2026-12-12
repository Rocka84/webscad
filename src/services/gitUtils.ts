import { ProjectFileContent, normalizeRelativePath } from './projectUtils';

export type GitFileChangeStatus = 'added' | 'modified' | 'deleted';

export interface GitFileChange {
  path: string;
  status: GitFileChangeStatus;
  localSha?: string;
  headSha?: string;
}

export interface WorkingTreeDiff {
  changes: GitFileChange[];
  addedPaths: string[];
  modifiedPaths: string[];
  deletedPaths: string[];
  dirtyPaths: string[];
  isClean: boolean;
}

export type ShaCache = Map<string, { content: ProjectFileContent; sha: string }>;

export interface DiffLine {
  type: 'context' | 'add' | 'remove' | 'info';
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface UnifiedDiffResult {
  lines: DiffLine[];
  truncated: boolean;
  additions: number;
  deletions: number;
}

const textEncoder = new TextEncoder();

function rotl(val: number, shift: number): number {
  return (val << shift) | (val >>> (32 - shift));
}

/**
 * Pure TypeScript RFC 3174 SHA-1 returning a 40-character lowercase hex digest.
 * Works across HTTP LAN origins and Node.js without WebCrypto secure-context requirements.
 */
export function sha1Hex(bytes: Uint8Array): string {
  const len = bytes.length;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[len] = 0x80;

  const bitLenHi = Math.floor(len / 0x20000000);
  const bitLenLo = (len * 8) >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Int32Array(80);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getInt32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i++) {
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }

      const temp = (rotl(a, 5) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  return [h0, h1, h2, h3, h4]
    .map((h) => (h >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Computes the Git blob SHA-1 hash (`sha1("blob " + byteLength + "\0" + bytes)`),
 * matching `git hash-object` byte-for-byte.
 */
export function computeGitBlobSha1(content: ProjectFileContent): string {
  const bodyBytes = typeof content === 'string' ? textEncoder.encode(content) : content;
  const headerBytes = textEncoder.encode(`blob ${bodyBytes.byteLength}\0`);
  const combined = new Uint8Array(headerBytes.byteLength + bodyBytes.byteLength);
  combined.set(headerBytes, 0);
  combined.set(bodyBytes, headerBytes.byteLength);
  return sha1Hex(combined);
}

/**
 * Compares working-tree project files against `headShas` using Git blob SHA-1 hashes.
 * Optionally reuses a `ShaCache` keyed by path + content identity.
 */
export function computeWorkingTreeChanges(
  workingFiles: Record<string, ProjectFileContent>,
  headShas: Record<string, string>,
  shaCache?: ShaCache
): WorkingTreeDiff {
  const changes: GitFileChange[] = [];
  const addedPaths: string[] = [];
  const modifiedPaths: string[] = [];
  const deletedPaths: string[] = [];

  if (shaCache) {
    for (const cachedKey of Array.from(shaCache.keys())) {
      if (workingFiles[cachedKey] === undefined) {
        shaCache.delete(cachedKey);
      }
    }
  }

  const workingKeys = Object.keys(workingFiles).sort((a, b) => a.localeCompare(b));
  for (const path of workingKeys) {
    const content = workingFiles[path];
    let localSha: string;
    const cached = shaCache?.get(path);
    if (cached && cached.content === content) {
      localSha = cached.sha;
    } else {
      localSha = computeGitBlobSha1(content);
      shaCache?.set(path, { content, sha: localSha });
    }

    const headSha = headShas[path];
    if (!headSha) {
      changes.push({ path, status: 'added', localSha });
      addedPaths.push(path);
    } else if (headSha !== localSha) {
      changes.push({ path, status: 'modified', localSha, headSha });
      modifiedPaths.push(path);
    }
  }

  const headKeys = Object.keys(headShas).sort((a, b) => a.localeCompare(b));
  for (const path of headKeys) {
    if (workingFiles[path] === undefined) {
      changes.push({ path, status: 'deleted', headSha: headShas[path] });
      deletedPaths.push(path);
    }
  }

  changes.sort((a, b) => a.path.localeCompare(b.path));
  const dirtyPaths = [...addedPaths, ...modifiedPaths].sort((a, b) => a.localeCompare(b));

  return {
    changes,
    addedPaths,
    modifiedPaths,
    deletedPaths,
    dirtyPaths,
    isClean: changes.length === 0
  };
}

/**
 * Normalizes an optional repository subfolder path; rejects traversal segments.
 */
export function normalizeSubPath(raw?: string): string {
  if (!raw) return '';
  return normalizeRelativePath(raw);
}

/**
 * Maps a project-relative path to its full path inside the GitHub repository.
 */
export function toRepoPath(projectRelPath: string, subPath?: string): string {
  const cleanRel = normalizeRelativePath(projectRelPath) || projectRelPath.replace(/^\/+/, '');
  const cleanSub = normalizeSubPath(subPath);
  if (!cleanSub) return cleanRel;
  return cleanRel ? `${cleanSub}/${cleanRel}` : cleanSub;
}

/**
 * Maps a repository-relative path back to a project-relative path under `subPath`,
 * returning `null` if the repository file lies outside `subPath`.
 */
export function fromRepoPath(repoPath: string, subPath?: string): string | null {
  const cleanRepo = normalizeRelativePath(repoPath);
  if (!cleanRepo) return null;
  const cleanSub = normalizeSubPath(subPath);
  if (!cleanSub) return cleanRepo;
  const prefix = `${cleanSub}/`;
  if (!cleanRepo.startsWith(prefix)) return null;
  const rel = cleanRepo.slice(prefix.length);
  return rel || null;
}

/**
 * Parses `owner/repo`, HTTPS URLs, `/tree/<branch>(/<subpath>)`, and `git@github.com:owner/repo.git`.
 */
export function parseGitHubRepoUrl(
  input: string
): { owner: string; repo: string; branch?: string; subPath?: string } | null {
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
    const branch = decodeURIComponent(segments[3]);
    const rawSub = segments.slice(4).map((s) => decodeURIComponent(s)).join('/');
    const subPath = segments[2] === 'tree' ? normalizeSubPath(rawSub) : undefined;
    return {
      owner,
      repo,
      ...(branch ? { branch } : {}),
      ...(subPath ? { subPath } : {})
    };
  }

  return { owner, repo };
}

function splitDiffLines(text: string): string[] {
  if (text === '') return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

export interface UnifiedDiffLabels {
  moreAddedHidden: (count: number) => string;
  moreRemovedHidden: (count: number) => string;
  unchangedBefore: (count: number) => string;
  moreRemoved: (count: number) => string;
  moreAdded: (count: number) => string;
  moreDiffHidden: (count: number) => string;
}

const DEFAULT_DIFF_LABELS: UnifiedDiffLabels = {
  moreAddedHidden: (count) => `… ${count} more added lines hidden`,
  moreRemovedHidden: (count) => `… ${count} more removed lines hidden`,
  unchangedBefore: (count) => `… ${count} unchanged lines before …`,
  moreRemoved: (count) => `… ${count} more removed lines …`,
  moreAdded: (count) => `… ${count} more added lines …`,
  moreDiffHidden: (count) => `… ${count} more diff lines hidden`
};

/**
 * Computes a compact unified-style text diff with context lines.
 * Falls back gracefully for very large files to keep UI responsive on mobile devices.
 */
export function computeUnifiedTextDiff(
  oldText: string,
  newText: string,
  contextLines = 3,
  labels: UnifiedDiffLabels = DEFAULT_DIFF_LABELS
): UnifiedDiffResult {
  const oldLines = splitDiffLines(oldText);
  const newLines = splitDiffLines(newText);

  if (oldLines.length === 0 && newLines.length === 0) {
    return { lines: [], truncated: false, additions: 0, deletions: 0 };
  }

  if (oldLines.length === 0) {
    const maxPreview = 400;
    const truncated = newLines.length > maxPreview;
    const shown = truncated ? newLines.slice(0, maxPreview) : newLines;
    const lines: DiffLine[] = shown.map((text, idx) => ({
      type: 'add',
      text,
      newLine: idx + 1
    }));
    if (truncated) {
      lines.push({
        type: 'info',
        text: labels.moreAddedHidden(newLines.length - maxPreview)
      });
    }
    return { lines, truncated, additions: newLines.length, deletions: 0 };
  }

  if (newLines.length === 0) {
    const maxPreview = 400;
    const truncated = oldLines.length > maxPreview;
    const shown = truncated ? oldLines.slice(0, maxPreview) : oldLines;
    const lines: DiffLine[] = shown.map((text, idx) => ({
      type: 'remove',
      text,
      oldLine: idx + 1
    }));
    if (truncated) {
      lines.push({
        type: 'info',
        text: labels.moreRemovedHidden(oldLines.length - maxPreview)
      });
    }
    return { lines, truncated, additions: 0, deletions: oldLines.length };
  }

  // Trim identical prefix & suffix before building DP matrix
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);

  if (midOld.length === 0 && midNew.length === 0) {
    return { lines: [], truncated: false, additions: 0, deletions: 0 };
  }

  const m = midOld.length;
  const n = midNew.length;

  // Guard against quadratic memory/CPU spike on huge files
  if (m * n > 400_000) {
    const maxSlice = 150;
    const lines: DiffLine[] = [];
    if (prefix > 0) {
      lines.push({ type: 'info', text: labels.unchangedBefore(prefix) });
    }
    for (let i = 0; i < Math.min(m, maxSlice); i++) {
      lines.push({ type: 'remove', text: midOld[i], oldLine: prefix + i + 1 });
    }
    if (m > maxSlice) {
      lines.push({ type: 'info', text: labels.moreRemoved(m - maxSlice) });
    }
    for (let j = 0; j < Math.min(n, maxSlice); j++) {
      lines.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
    }
    if (n > maxSlice) {
      lines.push({ type: 'info', text: labels.moreAdded(n - maxSlice) });
    }
    return { lines, truncated: true, additions: n, deletions: m };
  }

  const cols = n + 1;
  const dp = new Int32Array((m + 1) * cols);
  for (let i = m - 1; i >= 0; i--) {
    const rowOffset = i * cols;
    const nextRowOffset = (i + 1) * cols;
    for (let j = n - 1; j >= 0; j--) {
      if (midOld[i] === midNew[j]) {
        dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
      } else {
        const down = dp[nextRowOffset + j];
        const right = dp[rowOffset + j + 1];
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  const fullOps: DiffLine[] = [];
  for (let i = 0; i < prefix; i++) {
    fullOps.push({ type: 'context', text: oldLines[i], oldLine: i + 1, newLine: i + 1 });
  }

  let i = 0;
  let j = 0;
  let additions = 0;
  let deletions = 0;
  while (i < m && j < n) {
    if (midOld[i] === midNew[j]) {
      fullOps.push({
        type: 'context',
        text: midOld[i],
        oldLine: prefix + i + 1,
        newLine: prefix + j + 1
      });
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
      fullOps.push({ type: 'remove', text: midOld[i], oldLine: prefix + i + 1 });
      deletions++;
      i++;
    } else {
      fullOps.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
      additions++;
      j++;
    }
  }
  while (i < m) {
    fullOps.push({ type: 'remove', text: midOld[i], oldLine: prefix + i + 1 });
    deletions++;
    i++;
  }
  while (j < n) {
    fullOps.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
    additions++;
    j++;
  }

  for (let k = 0; k < suffix; k++) {
    const oldIdx = oldLines.length - suffix + k;
    const newIdx = newLines.length - suffix + k;
    fullOps.push({
      type: 'context',
      text: oldLines[oldIdx],
      oldLine: oldIdx + 1,
      newLine: newIdx + 1
    });
  }

  // Filter down to changed indices +/- contextLines
  const keep = new Uint8Array(fullOps.length);
  for (let idx = 0; idx < fullOps.length; idx++) {
    if (fullOps[idx].type === 'add' || fullOps[idx].type === 'remove') {
      const start = Math.max(0, idx - contextLines);
      const end = Math.min(fullOps.length - 1, idx + contextLines);
      for (let k = start; k <= end; k++) {
        keep[k] = 1;
      }
    }
  }

  const result: DiffLine[] = [];
  let skipping = false;
  for (let idx = 0; idx < fullOps.length; idx++) {
    if (keep[idx]) {
      if (skipping) {
        result.push({ type: 'info', text: '@@ … @@' });
        skipping = false;
      }
      result.push(fullOps[idx]);
    } else {
      skipping = true;
    }
  }

  const maxLines = 600;
  const truncated = result.length > maxLines;
  const finalLines = truncated
    ? [...result.slice(0, maxLines), { type: 'info' as const, text: labels.moreDiffHidden(result.length - maxLines) }]
    : result;

  return { lines: finalLines, truncated, additions, deletions };
}

/**
 * Returns true if a project is linked to GitHub and has uncommitted changes or unpushed commits.
 */
export function isGitHubProjectDirty(
  meta:
    | {
        storageType: string;
        github?: { uncommittedCount?: number; unpushedCount?: number };
      }
    | null
    | undefined
): boolean {
  if (!meta || meta.storageType !== 'github') return false;
  return (meta.github?.uncommittedCount || 0) > 0 || (meta.github?.unpushedCount || 0) > 0;
}
