import { sha1Hex } from './gitUtils';
import { isFontFile } from './fontUtils';
import { formatWorkerMessage, getWorkerLocale } from '../i18n/workerTranslations';

export type RemoteUrlResolveMode = 'compile' | 'extract-params';

export interface RemoteUrlSummary {
  url: string;
  fetchUrl: string;
  vfsPath: string;
  bytes: number;
  fromCache: boolean;
}

export type RemoteUrlFetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface ScadToken {
  type: 'ident' | 'string' | 'angle' | 'number' | 'punct';
  value: string;
  start: number;
  end: number;
}

export interface ScadUrlSpan {
  start: number;
  end: number;
  rawUrl: string;
  kind: 'angle' | 'string';
}

export interface ScadUrlScanResult {
  spans: ScadUrlSpan[];
  fileVarNames: Set<string>;
}

interface CachedRemoteAsset {
  rawUrl: string;
  normalizedUrl: string;
  vfsRelPath: string;
  bytes: Uint8Array;
  isScad: boolean;
  isFont: boolean;
}

export const MAX_REMOTE_FILE_BYTES = 25 * 1024 * 1024;
export const REMOTE_FETCH_TIMEOUT_MS = 15_000;
export const MAX_REMOTE_URLS_PER_COMPILE = 50;
export const MAX_REMOTE_SCAD_DEPTH = 5;

const RECOGNIZED_EXT_RE =
  /\.(svg|dxf|stl|3mf|off|amf|obj|png|dat|txt|csv|scad|json|ttf|otf|ttc)$/i;

const IGNORED_IDENTS = new Set([
  'true',
  'false',
  'undef',
  'PI',
  'str',
  'let',
  'each',
  'for',
  'if',
  'else',
  'file',
  'center',
  'convexity',
  'layer',
  'origin',
  'scale',
  'invert',
  'timestamp',
  'dpi',
  'id'
]);

const textEncoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/**
 * Validates an HTTP(S) URL suitable for OpenSCAD file import/include references.
 */
export function isHttpUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  if (/[\s"'<>]/.test(raw)) return false;
  if (!/^https?:\/\//i.test(raw)) return false;
  try {
    const parsed = new URL(raw);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Rewrites common web-viewer URLs (GitHub blob, GitLab blob) to direct raw file URLs
 * and strips `#fragment` identifiers for deterministic deduplication and caching.
 */
export function normalizeFetchUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.hash = '';

  // GitHub file page: https://github.com/<owner>/<repo>/blob/<ref>/<path>?raw=1
  if (/(^|\.)github\.com$/i.test(url.hostname)) {
    const ghBlobMatch = /^\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(url.pathname);
    if (ghBlobMatch) {
      const [, owner, repo, rest] = ghBlobMatch;
      const rewritten = new URL(`https://raw.githubusercontent.com/${owner}/${repo}/${rest}`);
      url.searchParams.forEach((val, key) => {
        if (key === 'raw' && (val === '1' || val.toLowerCase() === 'true' || val === '')) {
          return;
        }
        rewritten.searchParams.append(key, val);
      });
      return rewritten.toString();
    }
  }

  // GitLab file page: https://gitlab.com/<group>/<project>/-/blob/<ref>/<path>
  if (/(^|\.)gitlab\.com$/i.test(url.hostname)) {
    const glBlobMatch = /^(\/.+?)\/-\/blob\/(.+)$/.exec(url.pathname);
    if (glBlobMatch) {
      const [, prefix, rest] = glBlobMatch;
      url.pathname = `${prefix}/-/raw/${rest}`;
      if (url.searchParams.get('inline') === 'false') {
        url.searchParams.delete('inline');
      }
      return url.toString();
    }
  }

  return url.toString();
}

function unescapeScadString(rawInner: string): string {
  let out = '';
  for (let i = 0; i < rawInner.length; i++) {
    const ch = rawInner[i];
    if (ch !== '\\' || i + 1 >= rawInner.length) {
      out += ch;
      continue;
    }
    const next = rawInner[++i];
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else out += next;
  }
  return out;
}

/**
 * Character-level OpenSCAD lexer skipping comments while preserving exact string/angle byte offsets.
 */
function tokenizeScad(scadCode: string): ScadToken[] {
  const tokens: ScadToken[] = [];
  const len = scadCode.length;
  let i = 0;

  while (i < len) {
    const ch = scadCode[i];

    // Skip whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    // Line comment //
    if (ch === '/' && scadCode[i + 1] === '/') {
      i += 2;
      while (i < len && scadCode[i] !== '\n') i++;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && scadCode[i + 1] === '*') {
      i += 2;
      while (i + 1 < len && !(scadCode[i] === '*' && scadCode[i + 1] === '/')) {
        i++;
      }
      i = i + 1 < len ? i + 2 : len;
      continue;
    }

    // Angle include/use path only immediately after `include` or `use`
    const prevTok = tokens.length > 0 ? tokens[tokens.length - 1] : null;
    if (
      ch === '<' &&
      prevTok &&
      prevTok.type === 'ident' &&
      (prevTok.value === 'include' || prevTok.value === 'use')
    ) {
      const contentStart = i + 1;
      let j = contentStart;
      while (j < len && scadCode[j] !== '>' && scadCode[j] !== '\n' && scadCode[j] !== '\r') {
        j++;
      }
      if (j < len && scadCode[j] === '>') {
        tokens.push({
          type: 'angle',
          value: scadCode.slice(contentStart, j).trim(),
          start: contentStart,
          end: j
        });
        i = j + 1;
        continue;
      }
    }

    // String literal "..."
    if (ch === '"') {
      const strStart = i;
      i++;
      let rawInner = '';
      while (i < len) {
        const sc = scadCode[i];
        if (sc === '\\' && i + 1 < len) {
          rawInner += sc + scadCode[i + 1];
          i += 2;
          continue;
        }
        if (sc === '"') {
          i++;
          break;
        }
        rawInner += sc;
        i++;
      }
      tokens.push({
        type: 'string',
        value: unescapeScadString(rawInner),
        start: strStart,
        end: i
      });
      continue;
    }

    // Identifier or special `$...` variable
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      i++;
      while (i < len && /[a-zA-Z0-9_$]/.test(scadCode[i])) i++;
      tokens.push({
        type: 'ident',
        value: scadCode.slice(start, i),
        start,
        end: i
      });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch)) {
      const start = i;
      i++;
      while (i < len && /[0-9.eE+-]/.test(scadCode[i])) {
        if ((scadCode[i] === '+' || scadCode[i] === '-') && !/[eE]/.test(scadCode[i - 1])) {
          break;
        }
        i++;
      }
      tokens.push({
        type: 'number',
        value: scadCode.slice(start, i),
        start,
        end: i
      });
      continue;
    }

    // Multi-char comparison / logical punctuation so `==` is never mistaken for `=`
    const two = scadCode.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '<=' || two === '>=' || two === '&&' || two === '||') {
      tokens.push({ type: 'punct', value: two, start: i, end: i + 2 });
      i += 2;
      continue;
    }

    tokens.push({ type: 'punct', value: ch, start: i, end: i + 1 });
    i++;
  }

  return tokens;
}

function findMatchingToken(
  tokens: ScadToken[],
  openIdx: number,
  openCh: string,
  closeCh: string
): number {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'punct') {
      if (t.value === openCh) depth++;
      else if (t.value === closeCh) {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return tokens.length - 1;
}

function splitTopLevelArgs(tokens: ScadToken[], startIdx: number, endIdx: number): ScadToken[][] {
  const args: ScadToken[][] = [];
  let cur: ScadToken[] = [];
  let p = 0;
  let b = 0;
  let c = 0;

  for (let i = startIdx; i < endIdx; i++) {
    const tok = tokens[i];
    if (tok.type === 'punct') {
      if (tok.value === '(') p++;
      else if (tok.value === ')') p = Math.max(0, p - 1);
      else if (tok.value === '[') b++;
      else if (tok.value === ']') b = Math.max(0, b - 1);
      else if (tok.value === '{') c++;
      else if (tok.value === '}') c = Math.max(0, c - 1);
      else if (tok.value === ',' && p === 0 && b === 0 && c === 0) {
        args.push(cur);
        cur = [];
        continue;
      }
    }
    cur.push(tok);
  }
  if (cur.length > 0 || args.length > 0) {
    args.push(cur);
  }
  return args;
}

function normalizeLocalRelPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\/+/, '');
}

function resolveCandidateUrl(
  raw: string,
  remoteBaseUrl?: string,
  existingLocalPaths?: Set<string>
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isHttpUrl(trimmed)) return trimmed;

  if (remoteBaseUrl && !trimmed.startsWith('/')) {
    const cleanRel = normalizeLocalRelPath(trimmed);
    if (cleanRel && existingLocalPaths?.has(cleanRel)) {
      return null;
    }
    try {
      const resolved = new URL(trimmed, remoteBaseUrl).href;
      return isHttpUrl(resolved) ? resolved : null;
    } catch {
      return null;
    }
  }

  return null;
}

function findNamedArgAssignment(argTokens: ScadToken[]): { name: string; rhs: ScadToken[] } | null {
  if (
    argTokens.length >= 2 &&
    argTokens[0].type === 'ident' &&
    argTokens[1].type === 'punct' &&
    argTokens[1].value === '='
  ) {
    return { name: argTokens[0].value, rhs: argTokens.slice(2) };
  }
  return null;
}

function extractBodyRangeAfterModuleParams(
  tokens: ScadToken[],
  closeParenIdx: number
): { start: number; end: number } | null {
  let i = closeParenIdx + 1;
  if (i >= tokens.length) return null;
  if (tokens[i].type === 'punct' && tokens[i].value === '{') {
    const closeBrace = findMatchingToken(tokens, i, '{', '}');
    return { start: i + 1, end: closeBrace };
  }
  let p = 0;
  let b = 0;
  for (; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'punct') {
      if (t.value === '(') p++;
      else if (t.value === ')') p = Math.max(0, p - 1);
      else if (t.value === '[') b++;
      else if (t.value === ']') b = Math.max(0, b - 1);
      else if (t.value === ';' && p === 0 && b === 0) {
        return { start: closeParenIdx + 1, end: i + 1 };
      }
    }
  }
  return { start: closeParenIdx + 1, end: tokens.length };
}

/**
 * Scans OpenSCAD source for `http(s)://` URL references used in file-loading contexts
 * (`import`, `surface`, `include <...>`, `use <...>`, variables/Customizer params, 1-hop modules).
 * Ignores comments and non-file string literals such as `text("https://...")`.
 */
export function scanScadUrlReferences(
  scadCode: string,
  options?: {
    mode?: RemoteUrlResolveMode;
    remoteBaseUrl?: string;
    existingLocalPaths?: Set<string>;
  }
): ScadUrlScanResult {
  const mode = options?.mode ?? 'compile';
  const remoteBaseUrl = options?.remoteBaseUrl;
  const existingLocalPaths = options?.existingLocalPaths;

  const spans: ScadUrlSpan[] = [];
  const fileVarNames = new Set<string>();
  if (!scadCode) {
    return { spans, fileVarNames };
  }

  const tokens = tokenizeScad(scadCode);

  // 1. Always collect angle directives (`include <...>` / `use <...>`)
  for (const tok of tokens) {
    if (tok.type === 'angle') {
      const resolved = resolveCandidateUrl(tok.value, remoteBaseUrl, existingLocalPaths);
      if (resolved) {
        spans.push({
          start: tok.start,
          end: tok.end,
          rawUrl: resolved,
          kind: 'angle'
        });
      }
    }
  }

  if (mode === 'extract-params') {
    return { spans, fileVarNames };
  }

  const pushFileExprTokens = (exprTokens: ScadToken[], targetVarSet: Set<string>) => {
    for (let k = 0; k < exprTokens.length; k++) {
      const tok = exprTokens[k];
      if (tok.type === 'string') {
        const resolved = resolveCandidateUrl(tok.value, remoteBaseUrl, existingLocalPaths);
        if (resolved) {
          spans.push({
            start: tok.start,
            end: tok.end,
            rawUrl: resolved,
            kind: 'string'
          });
        }
      } else if (tok.type === 'ident') {
        const prev = k > 0 ? exprTokens[k - 1] : null;
        const next = k + 1 < exprTokens.length ? exprTokens[k + 1] : null;
        // Skip member access `.foo` and function calls `foo(...)`
        if (prev?.type === 'punct' && prev.value === '.') continue;
        if (next?.type === 'punct' && next.value === '(') continue;
        if (IGNORED_IDENTS.has(tok.value)) continue;
        targetVarSet.add(tok.value);
      }
    }
  };

  // Helper scanning import(...)/surface(...) calls in a slice `[rangeStart, rangeEnd)`
  const scanFileCallsInRange = (
    rangeStart: number,
    rangeEnd: number,
    targetVarSet: Set<string>
  ) => {
    for (let i = rangeStart; i < rangeEnd; i++) {
      const tok = tokens[i];
      if (tok.type !== 'ident' || (tok.value !== 'import' && tok.value !== 'surface')) {
        continue;
      }
      const prev = i > 0 ? tokens[i - 1] : null;
      if (
        prev &&
        ((prev.type === 'punct' && prev.value === '.') ||
          (prev.type === 'ident' && (prev.value === 'module' || prev.value === 'function')))
      ) {
        continue;
      }
      const openIdx = i + 1;
      if (openIdx >= rangeEnd || tokens[openIdx].type !== 'punct' || tokens[openIdx].value !== '(') {
        continue;
      }
      const closeIdx = findMatchingToken(tokens, openIdx, '(', ')');
      const args = splitTopLevelArgs(tokens, openIdx + 1, closeIdx);
      if (args.length === 0) continue;

      let chosenExpr: ScadToken[] | null = null;
      for (const arg of args) {
        const named = findNamedArgAssignment(arg);
        if (named && named.name === 'file') {
          chosenExpr = named.rhs;
          break;
        }
      }
      if (!chosenExpr) {
        const firstNamed = findNamedArgAssignment(args[0]);
        if (!firstNamed) {
          chosenExpr = args[0];
        }
      }

      if (chosenExpr && chosenExpr.length > 0) {
        pushFileExprTokens(chosenExpr, targetVarSet);
      }
    }
  };

  // 2. Collect direct import(...) and surface(...) calls
  scanFileCallsInRange(0, tokens.length, fileVarNames);

  // 3. Detect 1-hop module definitions forwarding a parameter into import(...)/surface(...)
  interface ModuleForwardInfo {
    paramNames: string[];
    forwardedIndices: Set<number>;
  }
  const moduleForwardMap = new Map<string, ModuleForwardInfo>();

  for (let i = 0; i + 2 < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type !== 'ident' || tok.value !== 'module') continue;
    const nameTok = tokens[i + 1];
    const openTok = tokens[i + 2];
    if (
      nameTok.type !== 'ident' ||
      openTok.type !== 'punct' ||
      openTok.value !== '('
    ) {
      continue;
    }
    const closeIdx = findMatchingToken(tokens, i + 2, '(', ')');
    const rawParams = splitTopLevelArgs(tokens, i + 3, closeIdx);
    const paramNames = rawParams.map((p) => (p[0]?.type === 'ident' ? p[0].value : ''));
    const bodyRange = extractBodyRangeAfterModuleParams(tokens, closeIdx);
    if (!bodyRange) continue;

    const bodyVars = new Set<string>();
    scanFileCallsInRange(bodyRange.start, bodyRange.end, bodyVars);

    const forwardedIndices = new Set<number>();
    paramNames.forEach((pName, idx) => {
      if (pName && bodyVars.has(pName)) {
        forwardedIndices.add(idx);
      }
    });

    if (forwardedIndices.size > 0) {
      moduleForwardMap.set(nameTok.value, { paramNames, forwardedIndices });
    }
  }

  if (moduleForwardMap.size > 0) {
    for (let i = 0; i + 1 < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type !== 'ident') continue;
      const forwardInfo = moduleForwardMap.get(tok.value);
      if (!forwardInfo) continue;

      const prev = i > 0 ? tokens[i - 1] : null;
      if (
        prev &&
        ((prev.type === 'punct' && prev.value === '.') ||
          (prev.type === 'ident' && (prev.value === 'module' || prev.value === 'function')))
      ) {
        continue;
      }
      if (tokens[i + 1].type !== 'punct' || tokens[i + 1].value !== '(') continue;
      const closeIdx = findMatchingToken(tokens, i + 1, '(', ')');
      const callArgs = splitTopLevelArgs(tokens, i + 2, closeIdx);

      callArgs.forEach((arg, argIdx) => {
        const named = findNamedArgAssignment(arg);
        if (named) {
          const matchedParamIdx = forwardInfo.paramNames.indexOf(named.name);
          if (matchedParamIdx >= 0 && forwardInfo.forwardedIndices.has(matchedParamIdx)) {
            pushFileExprTokens(named.rhs, fileVarNames);
          }
        } else if (forwardInfo.forwardedIndices.has(argIdx)) {
          pushFileExprTokens(arg, fileVarNames);
        }
      });
    }
  }

  // 4. Resolve variable & ternary assignments for all referenced file variables (multi-pass for aliases)
  for (let pass = 0; pass < 4; pass++) {
    const prevVarCount = fileVarNames.size;
    for (let i = 0; i + 1 < tokens.length; i++) {
      const tok = tokens[i];
      const eqTok = tokens[i + 1];
      if (
        tok.type !== 'ident' ||
        eqTok.type !== 'punct' ||
        eqTok.value !== '=' ||
        !fileVarNames.has(tok.value)
      ) {
        continue;
      }
      const prev = i > 0 ? tokens[i - 1] : null;
      if (prev?.type === 'punct' && prev.value === '.') continue;

      const rhsTokens: ScadToken[] = [];
      let p = 0;
      let b = 0;
      let c = 0;
      for (let j = i + 2; j < tokens.length; j++) {
        const t = tokens[j];
        if (t.type === 'punct') {
          if (p === 0 && b === 0 && c === 0 && (t.value === ';' || t.value === ',' || t.value === ')')) {
            break;
          }
          if (t.value === '(') p++;
          else if (t.value === ')') p = Math.max(0, p - 1);
          else if (t.value === '[') b++;
          else if (t.value === ']') b = Math.max(0, b - 1);
          else if (t.value === '{') c++;
          else if (t.value === '}') c = Math.max(0, c - 1);
        }
        rhsTokens.push(t);
      }

      pushFileExprTokens(rhsTokens, fileVarNames);
    }
    if (fileVarNames.size === prevVarCount) break;
  }

  return { spans, fileVarNames };
}

/**
 * Rewrites matched URL spans inside OpenSCAD source to their mounted VFS paths
 * in descending offset order without altering line numbers.
 */
export function applyUrlRewrites(
  scadCode: string,
  spans: ScadUrlSpan[],
  urlToVfsPath: Map<string, string>
): string {
  if (spans.length === 0 || urlToVfsPath.size === 0) return scadCode;

  const uniqueSpans: ScadUrlSpan[] = [];
  const seenOffsets = new Set<string>();
  for (const s of spans) {
    const key = `${s.kind}:${s.start}:${s.end}`;
    if (!seenOffsets.has(key) && urlToVfsPath.has(s.rawUrl)) {
      seenOffsets.add(key);
      uniqueSpans.push(s);
    }
  }
  uniqueSpans.sort((a, b) => b.start - a.start);

  let out = scadCode;
  for (const span of uniqueSpans) {
    const vfsPath = urlToVfsPath.get(span.rawUrl);
    if (!vfsPath) continue;
    const replacement = span.kind === 'angle' ? vfsPath : JSON.stringify(vfsPath);
    out = out.slice(0, span.start) + replacement + out.slice(span.end);
  }
  return out;
}

function sanitizeFileSegment(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'asset';
}

function inferExtensionFromContentType(contentType: string): string | null {
  const lower = contentType.toLowerCase();
  if (lower.includes('image/svg+xml')) return '.svg';
  if (lower.includes('image/png')) return '.png';
  if (lower.includes('model/stl') || lower.includes('application/sla') || lower.includes('application/vnd.ms-pki.stl')) {
    return '.stl';
  }
  if (lower.includes('model/3mf') || lower.includes('application/vnd.ms-package.3dmanufacturing-3dmodel+xml')) {
    return '.3mf';
  }
  if (lower.includes('image/vnd.dxf') || lower.includes('application/dxf') || lower.includes('image/x-dxf')) {
    return '.dxf';
  }
  if (lower.includes('font/otf') || lower.includes('application/font-sfnt')) return '.otf';
  if (lower.includes('font/ttf') || lower.includes('application/x-font-ttf')) return '.ttf';
  if (lower.includes('font/collection')) return '.ttc';
  if (lower.includes('application/json')) return '.json';
  return null;
}

function inferExtensionFromBytes(bytes: Uint8Array, kind: 'angle' | 'string'): string {
  if (bytes.byteLength >= 4) {
    // PNG: 89 50 4E 47
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return '.png';
    }
    // OTF: 'OTTO'
    if (bytes[0] === 0x4f && bytes[1] === 0x54 && bytes[2] === 0x54 && bytes[3] === 0x4f) {
      return '.otf';
    }
    // TTC: 'ttcf'
    if (bytes[0] === 0x74 && bytes[1] === 0x74 && bytes[2] === 0x63 && bytes[3] === 0x66) {
      return '.ttc';
    }
    // TTF: 00 01 00 00 or 'true'
    if (
      (bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) ||
      (bytes[0] === 0x74 && bytes[1] === 0x72 && bytes[2] === 0x75 && bytes[3] === 0x65)
    ) {
      return '.ttf';
    }
    // 3MF / ZIP: 'PK\x03\x04'
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      return '.3mf';
    }
  }

  const head = utf8Decoder.decode(bytes.subarray(0, Math.min(bytes.byteLength, 1024))).trimStart();
  const headLower = head.toLowerCase();
  if (headLower.includes('<svg')) return '.svg';
  if (/^(c?off)(\s|$)/i.test(head)) return '.off';
  if (/^solid\s/i.test(head)) return '.stl';
  if (kind === 'angle') return '.scad';
  return '.dat';
}

function buildVfsAssetPath(
  normalizedUrl: string,
  contentType: string,
  bytes: Uint8Array,
  kind: 'angle' | 'string',
  rawUrl: string
): { vfsRelPath: string; isScad: boolean; isFont: boolean } {
  const head = utf8Decoder.decode(bytes.subarray(0, Math.min(bytes.byteLength, 1024))).trimStart();
  const headLower = head.toLowerCase();
  const looksLikeSvg = headLower.includes('<svg');
  const isHtmlMime = contentType.toLowerCase().includes('text/html');
  const looksLikeHtml =
    headLower.startsWith('<!doctype html') || headLower.startsWith('<html');

  if (!looksLikeSvg && (isHtmlMime || looksLikeHtml)) {
    throw new Error(
      formatWorkerMessage(getWorkerLocale(), 'remoteHtmlError', { url: rawUrl })
    );
  }

  const urlHash = sha1Hex(textEncoder.encode(normalizedUrl)).slice(0, 12);
  let baseName = 'asset';
  try {
    const parsed = new URL(normalizedUrl);
    const rawSeg = parsed.pathname.split('/').filter(Boolean).pop() || '';
    if (rawSeg) {
      try {
        baseName = decodeURIComponent(rawSeg);
      } catch {
        baseName = rawSeg;
      }
    }
  } catch {
    baseName = 'asset';
  }

  let filename = sanitizeFileSegment(baseName);
  if (!RECOGNIZED_EXT_RE.test(filename)) {
    const ext =
      inferExtensionFromContentType(contentType) || inferExtensionFromBytes(bytes, kind);
    filename = `${filename}${ext}`;
  }

  const vfsRelPath = `__webscad_url/${urlHash}/${filename}`;
  return {
    vfsRelPath,
    isScad: /\.scad$/i.test(filename),
    isFont: isFontFile(filename)
  };
}

async function runPool<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let nextIdx = 0;
  const count = Math.min(limit, items.length);
  const runners = Array.from({ length: count }, async () => {
    while (nextIdx < items.length) {
      const item = items[nextIdx++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

export class RemoteUrlResolver {
  private readonly fetchFn: RemoteUrlFetchLike;
  private readonly cache = new Map<string, CachedRemoteAsset>();
  private readonly inFlight = new Map<string, Promise<CachedRemoteAsset>>();

  constructor(fetchFn: RemoteUrlFetchLike = (input, init) => fetch(input, init)) {
    this.fetchFn = fetchFn;
  }

  public clearCache(): void {
    this.cache.clear();
  }

  private async fetchAsset(
    rawUrl: string,
    kind: 'angle' | 'string'
  ): Promise<{ asset: CachedRemoteAsset; fromCache: boolean }> {
    const normalizedUrl = normalizeFetchUrl(rawUrl);
    const cached = this.cache.get(normalizedUrl);
    if (cached) {
      return { asset: cached, fromCache: true };
    }

    let pending = this.inFlight.get(normalizedUrl);
    if (!pending) {
      pending = (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REMOTE_FETCH_TIMEOUT_MS);
        let res: Response;
        try {
          res = await this.fetchFn(normalizedUrl, {
            cache: 'no-store',
            signal: controller.signal
          });
        } catch (err: any) {
          clearTimeout(timer);
          const locale = getWorkerLocale();
          if (err?.name === 'AbortError') {
            throw new Error(
              formatWorkerMessage(locale, 'remoteTimeoutError', {
                seconds: REMOTE_FETCH_TIMEOUT_MS / 1000,
                url: rawUrl
              })
            );
          }
          throw new Error(
            formatWorkerMessage(locale, 'remoteCorsOrNetworkError', { url: rawUrl })
          );
        } finally {
          clearTimeout(timer);
        }

        if (!res.ok) {
          throw new Error(
            formatWorkerMessage(getWorkerLocale(), 'remoteHttpError', {
              status: res.status,
              url: rawUrl
            })
          );
        }

        const buf = await res.arrayBuffer();
        if (buf.byteLength > MAX_REMOTE_FILE_BYTES) {
          throw new Error(
            formatWorkerMessage(getWorkerLocale(), 'remoteTooLargeError', { url: rawUrl })
          );
        }

        const bytes = new Uint8Array(buf);
        const contentType = res.headers?.get('content-type') || '';
        const { vfsRelPath, isScad, isFont } = buildVfsAssetPath(
          normalizedUrl,
          contentType,
          bytes,
          kind,
          rawUrl
        );

        const asset: CachedRemoteAsset = {
          rawUrl,
          normalizedUrl,
          vfsRelPath,
          bytes,
          isScad,
          isFont
        };
        this.cache.set(normalizedUrl, asset);
        return asset;
      })().finally(() => {
        this.inFlight.delete(normalizedUrl);
      });

      this.inFlight.set(normalizedUrl, pending);
    }

    const asset = await pending;
    return { asset, fromCache: false };
  }

  /**
   * Scans the workspace, downloads any referenced HTTP(S) URLs, rewrites ephemeral
   * source/parameter references to `/__webscad_url/...`, and returns augmented VFS files.
   */
  public async resolveForWorkspace(options: {
    code: string;
    files?: Record<string, string | Uint8Array>;
    libraries?: Record<string, string>;
    mainPath?: string;
    parameterValues?: Record<string, string>;
    mode: RemoteUrlResolveMode;
  }): Promise<{
    code: string;
    files: Record<string, string | Uint8Array> | undefined;
    parameterValues: Record<string, string> | undefined;
    loadedUrls: RemoteUrlSummary[];
  }> {
    const { code, files, mainPath, parameterValues, mode } = options;
    const cleanMain = (mainPath || '').replace(/^\/+/, '');
    const existingLocalPaths = new Set<string>(
      Object.keys(files || {}).map((p) => normalizeLocalRelPath(p))
    );

    const activeScan = scanScadUrlReferences(code, { mode });
    const otherScadScans = new Map<string, { text: string; scan: ScadUrlScanResult }>();
    const combinedFileVars = new Set<string>(activeScan.fileVarNames);

    if (files) {
      for (const [relPath, content] of Object.entries(files)) {
        const cleanRel = normalizeLocalRelPath(relPath);
        if (!cleanRel || cleanRel === cleanMain || !/\.scad$/i.test(cleanRel)) continue;
        const text = typeof content === 'string' ? content : utf8Decoder.decode(content);
        const scan = scanScadUrlReferences(text, { mode });
        if (scan.spans.length > 0 || scan.fileVarNames.size > 0) {
          otherScadScans.set(relPath, { text, scan });
          for (const v of scan.fileVarNames) combinedFileVars.add(v);
        }
      }
    }

    const paramUrlEntries: Array<{ key: string; rawUrl: string }> = [];
    if (mode === 'compile' && parameterValues) {
      for (const [paramKey, paramVal] of Object.entries(parameterValues)) {
        if (
          combinedFileVars.has(paramKey) &&
          typeof paramVal === 'string' &&
          isHttpUrl(paramVal)
        ) {
          paramUrlEntries.push({ key: paramKey, rawUrl: paramVal });
        }
      }
    }

    const initialTargets = new Map<string, 'angle' | 'string'>();
    const recordSpanTarget = (span: ScadUrlSpan) => {
      const existing = initialTargets.get(span.rawUrl);
      if (!existing || (existing === 'string' && span.kind === 'angle')) {
        initialTargets.set(span.rawUrl, span.kind);
      }
    };
    activeScan.spans.forEach(recordSpanTarget);
    for (const entry of otherScadScans.values()) {
      entry.scan.spans.forEach(recordSpanTarget);
    }
    for (const p of paramUrlEntries) {
      if (!initialTargets.has(p.rawUrl)) {
        initialTargets.set(p.rawUrl, 'string');
      }
    }

    if (initialTargets.size === 0) {
      return {
        code,
        files,
        parameterValues,
        loadedUrls: []
      };
    }

    const rawToVfsAbsPath = new Map<string, string>();
    const fetchedNormAssets = new Map<string, CachedRemoteAsset>();
    const remoteScadQueue: Array<{
      asset: CachedRemoteAsset;
      depth: number;
      rewrittenText?: string;
    }> = [];
    const visitedNormUrls = new Set<string>();
    const queuedScadNorms = new Set<string>();
    const loadedUrls: RemoteUrlSummary[] = [];
    const seenSummaryUrl = new Set<string>();

    const enqueueBatch = async (
      targets: Array<{ rawUrl: string; kind: 'angle' | 'string' }>,
      depth: number
    ) => {
      const toFetch: Array<{ rawUrl: string; kind: 'angle' | 'string' }> = [];
      for (const t of targets) {
        const norm = normalizeFetchUrl(t.rawUrl);
        const already = fetchedNormAssets.get(norm);
        if (already) {
          rawToVfsAbsPath.set(t.rawUrl, `/${already.vfsRelPath}`);
          continue;
        }
        if (!visitedNormUrls.has(norm)) {
          if (visitedNormUrls.size >= MAX_REMOTE_URLS_PER_COMPILE) {
            throw new Error(
              formatWorkerMessage(getWorkerLocale(), 'remoteMaxUrlsError', {
                max: MAX_REMOTE_URLS_PER_COMPILE
              })
            );
          }
          visitedNormUrls.add(norm);
        }
        toFetch.push(t);
      }

      await runPool(toFetch, 6, async ({ rawUrl, kind }) => {
        const { asset, fromCache } = await this.fetchAsset(rawUrl, kind);
        rawToVfsAbsPath.set(rawUrl, `/${asset.vfsRelPath}`);
        fetchedNormAssets.set(asset.normalizedUrl, asset);

        if (!seenSummaryUrl.has(rawUrl)) {
          seenSummaryUrl.add(rawUrl);
          loadedUrls.push({
            url: rawUrl,
            fetchUrl: asset.normalizedUrl,
            vfsPath: `/${asset.vfsRelPath}`,
            bytes: asset.bytes.byteLength,
            fromCache
          });
        }

        if (asset.isScad && depth < MAX_REMOTE_SCAD_DEPTH && !queuedScadNorms.has(asset.normalizedUrl)) {
          queuedScadNorms.add(asset.normalizedUrl);
          remoteScadQueue.push({ asset, depth });
        }
      });
    };

    await enqueueBatch(
      Array.from(initialTargets.entries()).map(([rawUrl, kind]) => ({ rawUrl, kind })),
      0
    );

    const remoteScadContents = new Map<string, string>();
    while (remoteScadQueue.length > 0) {
      const batch = remoteScadQueue.splice(0, remoteScadQueue.length);
      const nestedTargets: Array<{ rawUrl: string; kind: 'angle' | 'string' }> = [];
      const parsedBatch: Array<{
        asset: CachedRemoteAsset;
        depth: number;
        text: string;
        scan: ScadUrlScanResult;
      }> = [];

      for (const item of batch) {
        const text = utf8Decoder.decode(item.asset.bytes);
        const scan = scanScadUrlReferences(text, {
          mode,
          remoteBaseUrl: item.asset.normalizedUrl,
          existingLocalPaths
        });
        parsedBatch.push({ asset: item.asset, depth: item.depth, text, scan });
        for (const s of scan.spans) {
          nestedTargets.push({ rawUrl: s.rawUrl, kind: s.kind });
        }
      }

      if (nestedTargets.length > 0) {
        await enqueueBatch(nestedTargets, (parsedBatch[0]?.depth ?? 0) + 1);
      }

      for (const entry of parsedBatch) {
        const rewritten = applyUrlRewrites(entry.text, entry.scan.spans, rawToVfsAbsPath);
        remoteScadContents.set(entry.asset.vfsRelPath, rewritten);
      }
    }

    const nextCode = applyUrlRewrites(code, activeScan.spans, rawToVfsAbsPath);

    const nextFiles: Record<string, string | Uint8Array> = { ...(files || {}) };
    for (const [relPath, entry] of otherScadScans.entries()) {
      if (entry.scan.spans.length > 0) {
        nextFiles[relPath] = applyUrlRewrites(entry.text, entry.scan.spans, rawToVfsAbsPath);
      }
    }
    for (const asset of fetchedNormAssets.values()) {
      nextFiles[asset.vfsRelPath] = asset.isScad
        ? (remoteScadContents.get(asset.vfsRelPath) ?? utf8Decoder.decode(asset.bytes))
        : asset.bytes;
    }

    let nextParameterValues = parameterValues;
    if (paramUrlEntries.length > 0 && parameterValues) {
      nextParameterValues = { ...parameterValues };
      for (const entry of paramUrlEntries) {
        const mapped = rawToVfsAbsPath.get(entry.rawUrl);
        if (mapped) {
          nextParameterValues[entry.key] = mapped;
        }
      }
    }

    return {
      code: nextCode,
      files: nextFiles,
      parameterValues: nextParameterValues,
      loadedUrls
    };
  }
}
