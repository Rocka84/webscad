// OpenSCAD WASM Web Worker
// Supports pre-compiled WebAssembly.Module caching, recursive VFS directories,
// dynamic community libraries, multi-file projects with relative includes,
// native Customizer parameter extraction (-o .param), and non-destructive presets (-p/-P).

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
  files?: Record<string, string | Uint8Array>;
  libraries?: Record<string, string>;
  mainPath?: string;
  parameterValues?: Record<string, string>;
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
  buffer: ArrayBuffer;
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
    // 1. Fetch and compile WASM binary (once)
    const wasmRes = await fetch('/openscad/openscad.wasm');
    try {
      compiledModule = await WebAssembly.compileStreaming(wasmRes);
    } catch {
      const buffer = await wasmRes.arrayBuffer();
      compiledModule = await WebAssembly.compile(buffer);
    }

    // 2. Load Emscripten factory function
    // @ts-ignore
    const importUrl = '/openscad/openscad.js';
    const mod = await import(/* @vite-ignore */ importUrl);
    factoryFn = mod.default || mod;

    (self as unknown as Worker).postMessage({ type: 'ready' } as WorkerReady);
  })();

  return initPromise;
}

/**
 * Recursively creates all parent directories for a path in Emscripten FS
 */
function ensureDirectory(fs: any, fullPath: string) {
  const parts = fullPath.split('/').filter(Boolean);
  let current = '';
  // iterate up to parent directory of the file
  for (let i = 0; i < parts.length - 1; i++) {
    current += '/' + parts[i];
    try {
      fs.mkdir(current);
    } catch (e: any) {
      // Ignore EEXIST if directory already exists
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
  onStderr: (text: string) => void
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

  return { instance, fs, inPath };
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
    files,
    libraries,
    mainPath,
    parameterValues
  } = data;
  const startTime = performance.now();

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

    const outPath = `/output_${id}.${format}`;
    const args = [inPath, '-o', outPath, '--enable=textmetrics'];

    if (backend === 'manifold') {
      args.push('--backend=manifold');
    }

    // Pass Customizer preset/override values natively via OpenSCAD -p/-P flags
    // so the .scad source file is NEVER mutated
    if (parameterValues && Object.keys(parameterValues).length > 0) {
      const presetJsonPath = `/webscad_params_${id}.json`;
      const presetPayload = JSON.stringify({
        fileFormatVersion: '1',
        parameterSets: {
          __webscad_active__: parameterValues
        }
      });
      safeWriteFile(fs, presetJsonPath, presetPayload);
      args.push('-p', presetJsonPath, '-P', '__webscad_active__');
    }

    const exitCode = instance.callMain(args);

    if (exitCode !== 0) {
      throw new Error(capturedStderr || `OpenSCAD compilation failed with exit code ${exitCode}`);
    }

    // Read generated output
    const outputData: Uint8Array = fs.readFile(outPath);
    const durationMs = Math.round(performance.now() - startTime);

    // Transfer binary buffer to main thread
    const buffer = outputData.buffer.slice(
      outputData.byteOffset,
      outputData.byteOffset + outputData.byteLength
    );

    (self as unknown as Worker).postMessage(
      {
        type: 'success',
        id,
        format,
        buffer,
        stdout: capturedStdout,
        stderr: capturedStderr,
        durationMs
      } as CompileSuccess,
      [buffer] // Zero-copy transfer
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
