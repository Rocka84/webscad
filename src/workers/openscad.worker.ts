// OpenSCAD WASM Web Worker
// Supports pre-compiled WebAssembly.Module caching, recursive VFS directories,
// dynamic community libraries, and multi-file projects with relative includes.

interface CompileRequest {
  type: 'compile';
  id: string;
  code: string;
  format?: 'stl' | '3mf';
  backend?: 'manifold' | 'cgal';
  files?: Record<string, string>;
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

self.onmessage = async (e: MessageEvent<CompileRequest>) => {
  const data = e.data;
  if (!data || data.type !== 'compile') return;

  const { id, code, format = 'stl', backend = 'manifold', files, libraries, mainPath } = data;
  const startTime = performance.now();

  let capturedStdout = '';
  let capturedStderr = '';

  try {
    await ensureInitialized();

    // Create a fresh lightweight Emscripten instance using the pre-compiled WASM module (~10ms)
    const instance = await factoryFn({
      noInitialRun: true,
      instantiateWasm: (imports: any, successCallback: (inst: any) => void) => {
        WebAssembly.instantiate(compiledModule!, imports)
          .then((inst) => successCallback(inst))
          .catch((err) => console.error('WASM instantiate error:', err));
        return {};
      },
      print: (text: string) => {
        capturedStdout += text + '\n';
      },
      printErr: (text: string) => {
        capturedStderr += text + '\n';
      }
    });

    const fs = instance.FS;

    // 1. Mount persistent / cached libraries
    if (libraries) {
      for (const [libPath, libContent] of Object.entries(libraries)) {
        // Mount in both /libraries/... and /... for universal include compatibility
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

    // 3. Write main input file
    const inPath = mainPath
      ? (mainPath.startsWith('/') ? mainPath : `/${mainPath}`)
      : `/input_${id}.scad`;
    const outPath = `/output_${id}.${format}`;
    safeWriteFile(fs, inPath, code);

    // 4. Call OpenSCAD CLI
    const args = [inPath, '-o', outPath];
    if (backend === 'manifold') {
      args.push('--backend=manifold');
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
