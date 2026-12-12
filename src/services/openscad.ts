// Service managing OpenSCAD WASM Worker interactions
import type { RemoteUrlSummary } from './remoteUrlResolver';
import { SupportedLocale, getCurrentLocale, subscribeLocale } from '../i18n';
export type { RemoteUrlSummary };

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

export interface CompileResult {
  format: 'stl' | '3mf';
  mode: RenderMode;
  buffer: ArrayBuffer;
  offText: string | null;
  stlBuffer: ArrayBuffer | null;
  highlightStl: ArrayBuffer | null;
  backgroundStl: ArrayBuffer | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  remoteUrls?: RemoteUrlSummary[];
}

export interface ExtractParamsResult {
  parameters: OpenScadParamSchema[];
  stderr: string;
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
  private pendingParamRequests = new Map<
    string,
    {
      resolve: (val: ExtractParamsResult) => void;
      reject: (err: Error) => void;
    }
  >();
  private readyListeners = new Set<ReadyListener>();
  private userFonts: Record<string, Uint8Array> = {};

  constructor() {
    this.initWorker();
    subscribeLocale(() => {
      this.setLocale(getCurrentLocale());
    });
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
              mode: data.mode || 'render',
              buffer: data.buffer,
              offText: data.offText ?? null,
              stlBuffer: data.stlBuffer ?? null,
              highlightStl: data.highlightStl ?? null,
              backgroundStl: data.backgroundStl ?? null,
              stdout: data.stdout,
              stderr: data.stderr,
              durationMs: data.durationMs,
              remoteUrls: data.remoteUrls
            });
          }
          return;
        }

        if (data.type === 'params-success') {
          const req = this.pendingParamRequests.get(data.id);
          if (req) {
            this.pendingParamRequests.delete(data.id);
            req.resolve({
              parameters: data.parameters || [],
              stderr: data.stderr || ''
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
            return;
          }

          const paramReq = this.pendingParamRequests.get(data.id);
          if (paramReq) {
            this.pendingParamRequests.delete(data.id);
            const err = new Error(data.error);
            (err as any).stdout = data.stdout;
            (err as any).stderr = data.stderr;
            paramReq.reject(err);
          }
          return;
        }
      };

      this.worker.onerror = (err) => {
        console.error('Worker error:', err);
      };

      this.worker.postMessage({ type: 'set-locale', locale: getCurrentLocale() });

      if (Object.keys(this.userFonts).length > 0) {
        this.worker.postMessage({ type: 'set-fonts', fonts: this.userFonts });
      }
    } catch (e) {
      console.error('Failed to create OpenSCAD worker:', e);
    }
  }

  public setLocale(locale: SupportedLocale): void {
    if (!this.worker) {
      this.initWorker();
      return;
    }
    this.worker.postMessage({ type: 'set-locale', locale });
  }

  public setFonts(fonts: Record<string, Uint8Array>): void {
    this.userFonts = fonts;
    if (!this.worker) {
      this.initWorker();
      return;
    }
    this.worker.postMessage({ type: 'set-fonts', fonts });
  }

  public clearRemoteUrlCache(): void {
    this.worker?.postMessage({ type: 'clear-url-cache' });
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
    files?: Record<string, string | Uint8Array>,
    libraries?: Record<string, string>,
    mainPath?: string,
    parameterValues?: Record<string, string>,
    mode: RenderMode = 'render',
    animationTime?: number,
    fonts?: Record<string, Uint8Array>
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
        mode,
        files,
        libraries,
        fonts,
        mainPath,
        parameterValues,
        animationTime
      });
    });
  }

  public async extractParamsWithLog(
    code: string,
    files?: Record<string, string | Uint8Array>,
    libraries?: Record<string, string>,
    mainPath?: string,
    fonts?: Record<string, Uint8Array>
  ): Promise<ExtractParamsResult> {
    if (!this.worker) {
      this.initWorker();
    }

    const id = 'p_' + Math.random().toString(36).substring(2, 10);

    return new Promise<ExtractParamsResult>((resolve, reject) => {
      this.pendingParamRequests.set(id, { resolve, reject });

      this.worker?.postMessage({
        type: 'extract-params',
        id,
        code,
        files,
        libraries,
        fonts,
        mainPath
      });
    });
  }

  public async extractParams(
    code: string,
    files?: Record<string, string | Uint8Array>,
    libraries?: Record<string, string>,
    mainPath?: string
  ): Promise<OpenScadParamSchema[]> {
    const res = await this.extractParamsWithLog(code, files, libraries, mainPath);
    return res.parameters;
  }
}

export const openscadService = new OpenSCADService();
