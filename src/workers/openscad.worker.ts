// OpenSCAD WASM Web Worker
// Supports pre-compiled WebAssembly.Module caching, recursive VFS directories,
// dynamic community libraries, multi-file projects with relative includes,
// native Customizer parameter extraction (-o .param), non-destructive presets (-p/-P),
// colored OFF output, and Preview (F5: $preview=true + #/% modifiers) vs Render (F6: $preview=false).

import { extractCsgDebugScad } from '../services/csgModifiers';
import { BUILTIN_FONT_FILES, isFontFile, sanitizeFontPath } from '../services/fontUtils';
import { RemoteUrlResolver, RemoteUrlSummary } from '../services/remoteUrlResolver';
import { normalizeScadForVfs, prependRuntimeSpecialVars } from '../services/runtimeVars';
import { ensureBinaryStl } from '../services/stlUtils';
import type { SupportedLocale } from '../i18n/locale';
import {
  formatWorkerMessage,
  getWorkerLocale,
  setWorkerLocale
} from '../i18n/workerTranslations';

export type RenderMode = 'preview' | 'render';

export interface OpenScadParamOption {
  name: string;
  value: string | number;
}

export interface OpenScadParamSchema {
  name: string;
  type: 'number' | 'string' | 'boolean';
  initial: number | string | boolean | number[];
  group?: string;
  caption?: string;
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
  options?: OpenScadParamOption[];
}

interface CompileRequest {
  type: 'compile';
  id: string;
  code: string;
  format?: 'stl' | '3mf';
  backend?: 'manifold' | 'cgal';
  mode?: RenderMode;
  files?: Record<string, string | Uint8Array>;
  libraries?: Record<string, string>;
  fonts?: Record<string, Uint8Array>;
  mainPath?: string;
  parameterValues?: Record<string, string>;
  animationTime?: number;
}

interface ExtractParamsRequest {
  type: 'extract-params';
  id: string;
  code: string;
  files?: Record<string, string | Uint8Array>;
  libraries?: Record<string, string>;
  fonts?: Record<string, Uint8Array>;
  mainPath?: string;
}

interface SetFontsRequest {
  type: 'set-fonts';
  fonts?: Record<string, Uint8Array>;
}

interface SetLocaleRequest {
  type: 'set-locale';
  locale: SupportedLocale;
}

interface ClearUrlCacheRequest {
  type: 'clear-url-cache';
}

interface CompileSuccess {
  type: 'success';
  id: string;
  format: 'stl' | '3mf';
  mode: RenderMode;
  buffer: ArrayBuffer;
  offText?: string | null;
  stlBuffer?: ArrayBuffer | null;
  highlightStl?: ArrayBuffer | null;
  backgroundStl?: ArrayBuffer | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  remoteUrls?: RemoteUrlSummary[];
}

interface ExtractParamsSuccess {
  type: 'params-success';
  id: string;
  parameters: OpenScadParamSchema[];
  stderr: string;
}

interface CompileError {
  type: 'error';
  id: string;
  error: string;
  stdout: string;
  stderr: string;
}

interface WorkerReady {
  type: 'ready';
}

const FONTCONFIG_XML = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>/fonts/project</dir>
  <dir>/fonts/user</dir>
  <dir>/fonts/builtin</dir>
  <cachedir>/tmp/fontconfig</cachedir>
  <alias>
    <family>sans-serif</family>
    <prefer><family>Liberation Sans</family></prefer>
  </alias>
</fontconfig>
`;

let compiledModule: WebAssembly.Module | null = null;
let factoryFn: any = null;
let initPromise: Promise<void> | null = null;
let bundledFonts: Array<{ name: string; bytes: Uint8Array }> = [];
let cachedUserFonts: Record<string, Uint8Array> = {};
const remoteUrlResolver = new RemoteUrlResolver();

function formatRemoteUrlLogLines(loadedUrls: RemoteUrlSummary[]): string {
  if (loadedUrls.length === 0) return '';
  const locale = getWorkerLocale();
  return (
    loadedUrls
      .map((u) => {
        const kbText = `${Math.max(0.1, u.bytes / 1024).toFixed(1)} KB`;
        const prefix = formatWorkerMessage(
          locale,
          u.fromCache ? 'urlCachePrefix' : 'urlLoadedPrefix'
        );
        const via = u.fetchUrl !== u.url ? ` → ${u.fetchUrl}` : '';
        return `${prefix}: ${u.url}${via} (${kbText})`;
      })
      .join('\n') + '\n'
  );
}

async function ensureInitialized(): Promise<void> {
  if (compiledModule && factoryFn) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const rawBase = import.meta.env.BASE_URL || '/';
    const basePath = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

    // Start preloading bundled LiberationSans fallback fonts in parallel with WASM init
    const fontsPromise = Promise.all(
      BUILTIN_FONT_FILES.map(async (name) => {
        try {
          const fontUrl = new URL(`${basePath}openscad/fonts/${name}`, self.location.origin).href;
          const res = await fetch(fontUrl);
          if (!res.ok) return null;
          const buf = await res.arrayBuffer();
          return { name: name as string, bytes: new Uint8Array(buf) };
        } catch {
          return null;
        }
      })
    );

    // 1. Fetch and compile WASM binary (once)
    const wasmUrl = new URL(`${basePath}openscad/openscad.wasm`, self.location.origin).href;
    const wasmRes = await fetch(wasmUrl);
    try {
      compiledModule = await WebAssembly.compileStreaming(wasmRes);
    } catch {
      const buffer = await wasmRes.arrayBuffer();
      compiledModule = await WebAssembly.compile(buffer);
    }

    // 2. Load Emscripten factory function
    const importUrl = new URL(`${basePath}openscad/openscad.js`, self.location.origin).href;
    const mod = await import(/* @vite-ignore */ importUrl);
    factoryFn = mod.default || mod;

    const loadedFonts = await fontsPromise;
    bundledFonts = loadedFonts.filter((item) => item !== null);

    (self as unknown as Worker).postMessage({ type: 'ready' } as WorkerReady);
  })();

  return initPromise;
}

function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function toUint8Array(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

/**
 * Recursively creates every segment of a directory path in Emscripten FS
 */
function ensureDirPath(fs: any, dirPath: string) {
  const parts = dirPath.split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    current += '/' + part;
    try {
      fs.mkdir(current);
    } catch (e: any) {
      if (e.code !== 'EEXIST' && e.errno !== 20) {
        // Ignored
      }
    }
  }
}

/**
 * Recursively creates all parent directories for a path in Emscripten FS
 */
function ensureDirectory(fs: any, fullPath: string) {
  const parts = fullPath.split('/').filter(Boolean);
  if (parts.length > 1) {
    ensureDirPath(fs, '/' + parts.slice(0, -1).join('/'));
  }
}

/**
 * Safely writes a file to Emscripten FS, creating parent folders automatically
 */
function safeWriteFile(fs: any, filePath: string, content: string | Uint8Array) {
  const normalized = filePath.startsWith('/') ? filePath : '/' + filePath;
  ensureDirectory(fs, normalized);
  fs.writeFile(normalized, content);
}

/**
 * Creates a fresh Emscripten OpenSCAD instance and mounts fonts, libraries, project files, and main input
 */
async function createMountedInstance(
  libraries: Record<string, string> | undefined,
  files: Record<string, string | Uint8Array> | undefined,
  mainPath: string | undefined,
  code: string,
  id: string,
  onStdout: (text: string) => void,
  onStderr: (text: string) => void,
  parameterValues?: Record<string, string>,
  userFontsOverride?: Record<string, Uint8Array>
) {
  await ensureInitialized();

  const instance = await factoryFn({
    noInitialRun: true,
    instantiateWasm: (imports: any, successCallback: (inst: any) => void) => {
      WebAssembly.instantiate(compiledModule!, imports)
        .then((inst) => successCallback(inst))
        .catch((err) => console.error('WASM instantiate error:', err));
      return {};
    },
    print: onStdout,
    printErr: onStderr
  });

  const fs = instance.FS;

  // 0. Mount Fontconfig configuration, bundled Liberation Sans, and global user fonts
  ensureDirPath(fs, '/fonts/project');
  ensureDirPath(fs, '/fonts/user');
  ensureDirPath(fs, '/fonts/builtin');
  ensureDirPath(fs, '/tmp/fontconfig');
  safeWriteFile(fs, '/fonts/fonts.conf', FONTCONFIG_XML);

  for (const f of bundledFonts) {
    safeWriteFile(fs, `/fonts/builtin/${f.name}`, f.bytes);
  }

  const effectiveUserFonts = userFontsOverride ?? cachedUserFonts;
  if (effectiveUserFonts) {
    for (const [rawPath, rawBytes] of Object.entries(effectiveUserFonts)) {
      const clean = sanitizeFontPath(rawPath);
      const bytes = toUint8Array(rawBytes);
      if (clean && bytes && bytes.byteLength > 0) {
        safeWriteFile(fs, `/fonts/user/${clean}`, bytes);
      }
    }
  }

  // 1. Mount persistent / cached libraries
  if (libraries) {
    for (const [libPath, libContent] of Object.entries(libraries)) {
      const mountedContent = /\.scad$/i.test(libPath) ? normalizeScadForVfs(libContent) : libContent;
      safeWriteFile(fs, `/libraries/${libPath}`, mountedContent);
      safeWriteFile(fs, `/${libPath}`, mountedContent);
    }
  }

  // 2. Mount project files (with their exact relative paths, e.g. /parts/xyz.scad)
  // and mirror project fonts into /fonts/project/ so Fontconfig finds them automatically
  if (files) {
    for (const [relPath, fileContent] of Object.entries(files)) {
      const mountedContent =
        typeof fileContent === 'string' && /\.scad$/i.test(relPath)
          ? normalizeScadForVfs(fileContent)
          : fileContent;
      safeWriteFile(fs, `/${relPath}`, mountedContent);
      if (isFontFile(relPath)) {
        const cleanFontRel = sanitizeFontPath(relPath);
        const bytes = toUint8Array(fileContent);
        if (cleanFontRel && bytes && bytes.byteLength > 0) {
          safeWriteFile(fs, `/fonts/project/${cleanFontRel}`, bytes);
        }
      }
    }
  }

  // 3. Write active main input file (overriding any stale copy in files with live editor code)
  const inPath = mainPath
    ? mainPath.startsWith('/')
      ? mainPath
      : `/${mainPath}`
    : `/input_${id}.scad`;
  safeWriteFile(fs, inPath, normalizeScadForVfs(code));

  // 4. Write Customizer preset overrides JSON if present
  const presetArgs: string[] = [];
  if (parameterValues && Object.keys(parameterValues).length > 0) {
    const presetJsonPath = `/webscad_params_${id}.json`;
    const presetPayload = JSON.stringify({
      fileFormatVersion: '1',
      parameterSets: {
        __webscad_active__: parameterValues
      }
    });
    safeWriteFile(fs, presetJsonPath, presetPayload);
    presetArgs.push('-p', presetJsonPath, '-P', '__webscad_active__');
  }

  return { instance, fs, inPath, presetArgs };
}

async function compileSnippetToStl(
  scadSnippet: string,
  libraries: Record<string, string> | undefined,
  files: Record<string, string | Uint8Array> | undefined,
  baseDir: string,
  id: string,
  animationTime?: number,
  userFontsOverride?: Record<string, Uint8Array>
): Promise<ArrayBuffer | null> {
  if (!scadSnippet.trim()) return null;
  try {
    const snippetRelPath = `${baseDir ? `${baseDir}/` : ''}__webscad_debug_${id}.scad`;
    const runtimeSnippet = prependRuntimeSpecialVars(scadSnippet, {
      preview: true,
      animationTime
    });
    const { instance, fs, inPath } = await createMountedInstance(
      libraries,
      files,
      snippetRelPath,
      runtimeSnippet,
      id,
      () => {},
      () => {},
      undefined,
      userFontsOverride
    );
    const outPath = `/debug_${id}.stl`;
    const rc = instance.callMain([
      inPath,
      '-o',
      outPath,
      '--export-format=binstl',
      '--backend=manifold',
      '--enable=textmetrics'
    ]);
    if (rc !== 0) return null;
    const raw: Uint8Array = fs.readFile(outPath);
    return raw.byteLength > 0 ? copyToArrayBuffer(raw) : null;
  } catch {
    return null;
  }
}

self.onmessage = async (
  e: MessageEvent<
    CompileRequest | ExtractParamsRequest | SetFontsRequest | SetLocaleRequest | ClearUrlCacheRequest
  >
) => {
  const data = e.data;
  if (!data) return;

  if (data.type === 'set-locale') {
    setWorkerLocale(data.locale);
    return;
  }

  if (data.type === 'clear-url-cache') {
    remoteUrlResolver.clearCache();
    return;
  }

  if (data.type === 'set-fonts') {
    const nextFonts: Record<string, Uint8Array> = {};
    if (data.fonts) {
      for (const [rawPath, rawBytes] of Object.entries(data.fonts)) {
        const clean = sanitizeFontPath(rawPath);
        const bytes = toUint8Array(rawBytes);
        if (clean && bytes && bytes.byteLength > 0) {
          nextFonts[clean] = bytes;
        }
      }
    }
    cachedUserFonts = nextFonts;
    return;
  }

  if (data.type === 'extract-params') {
    const { id, code, files, libraries, fonts, mainPath } = data;
    let capturedStdout = '';
    let capturedStderr = '';

    try {
      const resolved = await remoteUrlResolver.resolveForWorkspace({
        code,
        files,
        libraries,
        mainPath,
        mode: 'extract-params'
      });

      const { instance, fs, inPath } = await createMountedInstance(
        libraries,
        resolved.files,
        mainPath,
        resolved.code,
        id,
        (text) => {
          capturedStdout += text + '\n';
        },
        (text) => {
          capturedStderr += text + '\n';
        },
        undefined,
        fonts
      );

      const paramOutPath = `/params_${id}.param`;
      // Extract parameters WITHOUT -p/-P so Design Defaults match initial code values
      const exitCode = instance.callMain([inPath, '-o', paramOutPath, '--enable=textmetrics']);

      if (exitCode !== 0) {
        throw new Error(
          capturedStderr ||
            formatWorkerMessage(getWorkerLocale(), 'paramExtractionFailed', { exitCode })
        );
      }

      const rawJson = fs.readFile(paramOutPath, { encoding: 'utf8' });
      const parsed = JSON.parse(rawJson);
      const parameters: OpenScadParamSchema[] = Array.isArray(parsed?.parameters)
        ? parsed.parameters
        : [];

      (self as unknown as Worker).postMessage({
        type: 'params-success',
        id,
        parameters,
        stderr: capturedStderr
      } as ExtractParamsSuccess);
    } catch (err: any) {
      (self as unknown as Worker).postMessage({
        type: 'error',
        id,
        error: err?.message || String(err),
        stdout: capturedStdout,
        stderr: capturedStderr
      } as CompileError);
    }
    return;
  }

  if (data.type !== 'compile') return;

  const {
    id,
    code,
    format = 'stl',
    backend = 'manifold',
    mode = 'render',
    files,
    libraries,
    fonts,
    mainPath,
    parameterValues,
    animationTime
  } = data;
  const startTime = performance.now();

  let capturedStdout = '';
  let capturedStderr = '';

  try {
    const resolved = await remoteUrlResolver.resolveForWorkspace({
      code,
      files,
      libraries,
      mainPath,
      parameterValues,
      mode: 'compile'
    });
    if (resolved.loadedUrls.length > 0) {
      capturedStdout += formatRemoteUrlLogLines(resolved.loadedUrls);
    }

    const isPreview = mode === 'preview' && format === 'stl';

    if (isPreview) {
      // Combined single WASM pass emitting both CSG tree (for #/% debug modifiers) and colored OFF
      const runtimeCode = prependRuntimeSpecialVars(resolved.code, {
        preview: true,
        animationTime
      });
      let offText: string | null = null;
      let csgText: string | null = null;
      let mainPreviewErr: string | null = null;

      {
        const { instance, fs, inPath, presetArgs } = await createMountedInstance(
          libraries,
          resolved.files,
          mainPath,
          runtimeCode,
          `${id}_main`,
          (text) => {
            capturedStdout += text + '\n';
          },
          (text) => {
            capturedStderr += text + '\n';
          },
          resolved.parameterValues,
          fonts
        );

        const csgPath = `/tree_${id}.csg`;
        const outOffPath = `/preview_${id}.off`;
        const args = [
          inPath,
          '-o',
          csgPath,
          '-o',
          outOffPath,
          '--enable=textmetrics',
          ...presetArgs
        ];
        if (backend === 'manifold') args.push('--backend=manifold');

        const exitCode = instance.callMain(args);
        if (exitCode === 0) {
          offText = fs.readFile(outOffPath, { encoding: 'utf8' });
        } else {
          mainPreviewErr =
            capturedStderr ||
            formatWorkerMessage(getWorkerLocale(), 'previewFailed', { exitCode });
        }

        // If syntax/parse error occurred (not just an empty top-level object from `%`), abort immediately
        const isEmptyTopLevelOnly =
          mainPreviewErr !== null && /Current top level object is empty/i.test(mainPreviewErr);
        if (mainPreviewErr && !isEmptyTopLevelOnly) {
          throw new Error(mainPreviewErr);
        }

        try {
          csgText = fs.readFile(csgPath, { encoding: 'utf8' });
        } catch {
          csgText = null;
        }
      }

      // Extract `#` (highlight) & `%` (background/ghost) modifiers from the evaluated CSG tree
      let highlightStl: ArrayBuffer | null = null;
      let backgroundStl: ArrayBuffer | null = null;

      if (csgText) {
        const extracted = extractCsgDebugScad(csgText);
        const cleanMain = (mainPath || '').replace(/^\/+/, '');
        const baseDir = cleanMain.includes('/')
          ? cleanMain.slice(0, cleanMain.lastIndexOf('/'))
          : '';

        if (extracted.hasHighlight) {
          highlightStl = await compileSnippetToStl(
            extracted.highlightScad,
            libraries,
            resolved.files,
            baseDir,
            `${id}_hl`,
            animationTime,
            fonts
          );
        }
        if (extracted.hasBackground) {
          backgroundStl = await compileSnippetToStl(
            extracted.backgroundScad,
            libraries,
            resolved.files,
            baseDir,
            `${id}_bg`,
            animationTime,
            fonts
          );
        }
      }

      if (mainPreviewErr && !highlightStl && !backgroundStl) {
        throw new Error(mainPreviewErr);
      }

      const durationMs = Math.round(performance.now() - startTime);
      const transfers: Transferable[] = [];
      if (highlightStl) transfers.push(highlightStl);
      if (backgroundStl) transfers.push(backgroundStl);

      (self as unknown as Worker).postMessage(
        {
          type: 'success',
          id,
          format: 'stl',
          mode: 'preview',
          buffer: new ArrayBuffer(0),
          offText,
          stlBuffer: null,
          highlightStl,
          backgroundStl,
          stdout: capturedStdout,
          stderr: capturedStderr,
          durationMs,
          remoteUrls: resolved.loadedUrls
        } as CompileSuccess,
        transfers
      );
      return;
    }

    // Full Render (F6) or 3MF/STL export ($preview=false, no debug modifiers)
    const runtimeCode = prependRuntimeSpecialVars(resolved.code, {
      preview: false,
      animationTime
    });
    const { instance, fs, inPath, presetArgs } = await createMountedInstance(
      libraries,
      resolved.files,
      mainPath,
      runtimeCode,
      id,
      (text) => {
        capturedStdout += text + '\n';
      },
      (text) => {
        capturedStderr += text + '\n';
      },
      resolved.parameterValues,
      fonts
    );

    if (format === '3mf') {
      const outPath = `/output_${id}.3mf`;
      const args = [inPath, '-o', outPath, '--enable=textmetrics', ...presetArgs];
      if (backend === 'manifold') args.push('--backend=manifold');

      const exitCode = instance.callMain(args);
      if (exitCode !== 0) {
        throw new Error(
          capturedStderr ||
            formatWorkerMessage(getWorkerLocale(), 'compileFailed', { exitCode })
        );
      }

      const outputData: Uint8Array = fs.readFile(outPath);
      const buffer = copyToArrayBuffer(outputData);
      const durationMs = Math.round(performance.now() - startTime);

      (self as unknown as Worker).postMessage(
        {
          type: 'success',
          id,
          format: '3mf',
          mode: 'render',
          buffer,
          offText: null,
          stlBuffer: null,
          highlightStl: null,
          backgroundStl: null,
          stdout: capturedStdout,
          stderr: capturedStderr,
          durationMs,
          remoteUrls: resolved.loadedUrls
        } as CompileSuccess,
        [buffer]
      );
      return;
    }

    // format === 'stl' in Full Render mode: emit colored OFF (for viewport) + STL in a single pass,
    // then normalize STL to compact Binary STL (--export-format=binstl overrides -o .off globally)
    const outOffPath = `/output_${id}.off`;
    const outStlPath = `/output_${id}.stl`;
    const args = [
      inPath,
      '-o',
      outOffPath,
      '-o',
      outStlPath,
      '--enable=textmetrics',
      ...presetArgs
    ];
    if (backend === 'manifold') args.push('--backend=manifold');

    const exitCode = instance.callMain(args);
    if (exitCode !== 0) {
      throw new Error(
        capturedStderr ||
          formatWorkerMessage(getWorkerLocale(), 'compileFailed', { exitCode })
      );
    }

    const offText: string = fs.readFile(outOffPath, { encoding: 'utf8' });
    const stlBytes: Uint8Array = fs.readFile(outStlPath);
    const stlBuffer = ensureBinaryStl(stlBytes);
    const durationMs = Math.round(performance.now() - startTime);

    (self as unknown as Worker).postMessage(
      {
        type: 'success',
        id,
        format: 'stl',
        mode: 'render',
        buffer: stlBuffer,
        offText,
        stlBuffer,
        highlightStl: null,
        backgroundStl: null,
        stdout: capturedStdout,
        stderr: capturedStderr,
        durationMs,
        remoteUrls: resolved.loadedUrls
      } as CompileSuccess,
      [stlBuffer]
    );
  } catch (err: any) {
    (self as unknown as Worker).postMessage({
      type: 'error',
      id,
      error: err?.message || String(err),
      stdout: capturedStdout,
      stderr: capturedStderr
    } as CompileError);
  }
};

// Start preload immediately
ensureInitialized().catch((err) => {
  console.error('[OpenSCAD Worker] Preload error:', err);
});
