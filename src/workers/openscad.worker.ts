// OpenSCAD WASM Web Worker
// Supports pre-compiled WebAssembly.Module caching, recursive VFS directories,
// dynamic community libraries, multi-file projects with relative includes,
// native Customizer parameter extraction (-o .param), non-destructive presets (-p/-P),
// colored OFF output, and Preview (F5: $preview=true + #/% modifiers) vs Render (F6: $preview=false).

import { extractCsgDebugScad } from '../services/csgModifiers';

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
  mainPath?: string;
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

let compiledModule: WebAssembly.Module | null = null;
let factoryFn: any = null;
let initPromise: Promise<void> | null = null;

async function ensureInitialized(): Promise<void> {
  if (compiledModule && factoryFn) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const rawBase = import.meta.env.BASE_URL || '/';
    const basePath = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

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

    (self as unknown as Worker).postMessage({ type: 'ready' } as WorkerReady);
  })();

  return initPromise;
}

function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Recursively creates all parent directories for a path in Emscripten FS
 */
function ensureDirectory(fs: any, fullPath: string) {
  const parts = fullPath.split('/').filter(Boolean);
  let current = '';
  for (let i = 0; i < parts.length - 1; i++) {
    current += '/' + parts[i];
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
 * Safely writes a file to Emscripten FS, creating parent folders automatically
 */
function safeWriteFile(fs: any, filePath: string, content: string | Uint8Array) {
  const normalized = filePath.startsWith('/') ? filePath : '/' + filePath;
  ensureDirectory(fs, normalized);
  fs.writeFile(normalized, content);
}

/**
 * Creates a fresh Emscripten OpenSCAD instance and mounts libraries, project files, and main input
 */
async function createMountedInstance(
  libraries: Record<string, string> | undefined,
  files: Record<string, string | Uint8Array> | undefined,
  mainPath: string | undefined,
  code: string,
  id: string,
  onStdout: (text: string) => void,
  onStderr: (text: string) => void,
  parameterValues?: Record<string, string>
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

  // 1. Mount persistent / cached libraries
  if (libraries) {
    for (const [libPath, libContent] of Object.entries(libraries)) {
      safeWriteFile(fs, `/libraries/${libPath}`, libContent);
      safeWriteFile(fs, `/${libPath}`, libContent);
    }
  }

  // 2. Mount project files (with their exact relative paths, e.g. /parts/xyz.scad)
  if (files) {
    for (const [relPath, fileContent] of Object.entries(files)) {
      safeWriteFile(fs, `/${relPath}`, fileContent);
    }
  }

  // 3. Write active main input file (overriding any stale copy in files with live editor code)
  const inPath = mainPath
    ? mainPath.startsWith('/')
      ? mainPath
      : `/${mainPath}`
    : `/input_${id}.scad`;
  safeWriteFile(fs, inPath, code);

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

/**
 * Prepends `$preview` and optional `$t` on line 1 of the ephemeral Emscripten VFS copy
 * (without adding a newline, preserving error line numbers and Customizer `-p/-P` presets).
 * OpenSCAD CLI's `-D` appends assignments at the end of the AST, after top-level variables evaluate.
 */
function prependRuntimeSpecialVars(
  code: string,
  options: { preview: boolean; animationTime?: number }
): string {
  const assignments: string[] = [`$preview = ${options.preview ? 'true' : 'false'};`];
  if (typeof options.animationTime === 'number' && Number.isFinite(options.animationTime)) {
    const clamped = Math.max(0, Math.min(1, options.animationTime));
    const formatted = Number(clamped.toFixed(6));
    assignments.push(`$t = ${formatted};`);
  }
  const cleanCode = code.startsWith('\uFEFF') ? code.slice(1) : code;
  return `${assignments.join(' ')} ${cleanCode}`;
}

async function compileSnippetToStl(
  scadSnippet: string,
  libraries: Record<string, string> | undefined,
  files: Record<string, string | Uint8Array> | undefined,
  baseDir: string,
  id: string,
  animationTime?: number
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
      () => {}
    );
    const outPath = `/debug_${id}.stl`;
    const rc = instance.callMain([
      inPath,
      '-o',
      outPath,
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

self.onmessage = async (e: MessageEvent<CompileRequest | ExtractParamsRequest>) => {
  const data = e.data;
  if (!data) return;

  if (data.type === 'extract-params') {
    const { id, code, files, libraries, mainPath } = data;
    let capturedStdout = '';
    let capturedStderr = '';

    try {
      const { instance, fs, inPath } = await createMountedInstance(
        libraries,
        files,
        mainPath,
        code,
        id,
        (text) => {
          capturedStdout += text + '\n';
        },
        (text) => {
          capturedStderr += text + '\n';
        }
      );

      const paramOutPath = `/params_${id}.param`;
      // Extract parameters WITHOUT -p/-P so Design Defaults match initial code values
      const exitCode = instance.callMain([inPath, '-o', paramOutPath, '--enable=textmetrics']);

      if (exitCode !== 0) {
        throw new Error(
          capturedStderr || `OpenSCAD parameter extraction failed with exit code ${exitCode}`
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
    mainPath,
    parameterValues,
    animationTime
  } = data;
  const startTime = performance.now();

  let capturedStdout = '';
  let capturedStderr = '';

  try {
    const isPreview = mode === 'preview' && format === 'stl';

    if (isPreview) {
      // Combined single WASM pass emitting both CSG tree (for #/% debug modifiers) and colored OFF
      const runtimeCode = prependRuntimeSpecialVars(code, {
        preview: true,
        animationTime
      });
      let offText: string | null = null;
      let csgText: string | null = null;
      let mainPreviewErr: string | null = null;

      {
        const { instance, fs, inPath, presetArgs } = await createMountedInstance(
          libraries,
          files,
          mainPath,
          runtimeCode,
          `${id}_main`,
          (text) => {
            capturedStdout += text + '\n';
          },
          (text) => {
            capturedStderr += text + '\n';
          },
          parameterValues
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
            capturedStderr || `OpenSCAD preview failed with exit code ${exitCode}`;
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
            files,
            baseDir,
            `${id}_hl`,
            animationTime
          );
        }
        if (extracted.hasBackground) {
          backgroundStl = await compileSnippetToStl(
            extracted.backgroundScad,
            libraries,
            files,
            baseDir,
            `${id}_bg`,
            animationTime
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
          durationMs
        } as CompileSuccess,
        transfers
      );
      return;
    }

    // Full Render (F6) or 3MF/STL export ($preview=false, no debug modifiers)
    const runtimeCode = prependRuntimeSpecialVars(code, {
      preview: false,
      animationTime
    });
    const { instance, fs, inPath, presetArgs } = await createMountedInstance(
      libraries,
      files,
      mainPath,
      runtimeCode,
      id,
      (text) => {
        capturedStdout += text + '\n';
      },
      (text) => {
        capturedStderr += text + '\n';
      },
      parameterValues
    );

    if (format === '3mf') {
      const outPath = `/output_${id}.3mf`;
      const args = [inPath, '-o', outPath, '--enable=textmetrics', ...presetArgs];
      if (backend === 'manifold') args.push('--backend=manifold');

      const exitCode = instance.callMain(args);
      if (exitCode !== 0) {
        throw new Error(capturedStderr || `OpenSCAD compilation failed with exit code ${exitCode}`);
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
          durationMs
        } as CompileSuccess,
        [buffer]
      );
      return;
    }

    // format === 'stl' in Full Render mode: emit both colored OFF (for viewport) and binary/ASCII STL (for export/fallback)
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
      throw new Error(capturedStderr || `OpenSCAD compilation failed with exit code ${exitCode}`);
    }

    const offText: string = fs.readFile(outOffPath, { encoding: 'utf8' });
    const stlBytes: Uint8Array = fs.readFile(outStlPath);
    const stlBuffer = copyToArrayBuffer(stlBytes);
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
        durationMs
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
