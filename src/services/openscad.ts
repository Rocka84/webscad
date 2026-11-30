// Service managing OpenSCAD WASM Worker interactions

export interface CompileResult {
  format: 'stl' | '3mf';
  buffer: ArrayBuffer;
  stdout: string;
  stderr: string;
  durationMs: number;
}

type ReadyListener = (ready: boolean) => void;

class OpenSCADService {
  private worker: Worker | null = null;
  private isReady = false;
  private pendingRequests = new Map<
    string,
    {
      resolve: (val: CompileResult) => void;
      reject: (err: Error) => void;
    }
  >();
  private readyListeners = new Set<ReadyListener>();

  constructor() {
    this.initWorker();
  }

  private initWorker() {
    try {
      this.worker = new Worker(
        new URL('../workers/openscad.worker.ts', import.meta.url),
        { type: 'module' }
      );

      this.worker.onmessage = (e: MessageEvent) => {
        const data = e.data;
        if (!data) return;

        if (data.type === 'ready') {
          this.isReady = true;
          this.readyListeners.forEach((fn) => fn(true));
          return;
        }

        if (data.type === 'success') {
          const req = this.pendingRequests.get(data.id);
          if (req) {
            this.pendingRequests.delete(data.id);
            req.resolve({
              format: data.format,
              buffer: data.buffer,
              stdout: data.stdout,
              stderr: data.stderr,
              durationMs: data.durationMs
            });
          }
          return;
        }

        if (data.type === 'error') {
          const req = this.pendingRequests.get(data.id);
          if (req) {
            this.pendingRequests.delete(data.id);
            const err = new Error(data.error);
            (err as any).stdout = data.stdout;
            (err as any).stderr = data.stderr;
            req.reject(err);
          }
          return;
        }
      };

      this.worker.onerror = (err) => {
        console.error('Worker error:', err);
      };
    } catch (e) {
      console.error('Failed to create OpenSCAD worker:', e);
    }
  }

  public onReady(fn: ReadyListener): () => void {
    if (this.isReady) fn(true);
    this.readyListeners.add(fn);
    return () => this.readyListeners.delete(fn);
  }

  public get ready(): boolean {
    return this.isReady;
  }

  public async compile(
    code: string,
    format: 'stl' | '3mf' = 'stl',
    backend: 'manifold' | 'cgal' = 'manifold',
    files?: Record<string, string>,
    libraries?: Record<string, string>,
    mainPath?: string
  ): Promise<CompileResult> {
    if (!this.worker) {
      this.initWorker();
    }

    const id = Math.random().toString(36).substring(2, 10);

    return new Promise<CompileResult>((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject });

      this.worker?.postMessage({
        type: 'compile',
        id,
        code,
        format,
        backend,
        files,
        libraries,
        mainPath
      });
    });
  }
}

export const openscadService = new OpenSCADService();
