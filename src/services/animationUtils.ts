import { stripCommentsAndStrings } from './openscadCompletions';

export type AnimationLoopMode = 'loop' | 'ping-pong' | 'once';

export interface CachedAnimationFrame {
  stepIndex: number;
  t: number;
  offText: string | null;
  stlBuffer: ArrayBuffer | null;
  highlightStl: ArrayBuffer | null;
  backgroundStl: ArrayBuffer | null;
  durationMs: number;
  byteSize: number;
}

const ANIMATION_TIME_VAR_REGEX = /(?:^|[^\w$])\$t(?![\w$])/;

/**
 * Clamps playback speed to an integer frame rate in [1, 60] FPS.
 */
export function clampFps(value: number): number {
  if (!Number.isFinite(value)) return 12;
  return Math.max(1, Math.min(60, Math.round(value)));
}

/**
 * Clamps animation step count to an integer in [2, 360].
 */
export function clampSteps(value: number): number {
  if (!Number.isFinite(value)) return 36;
  return Math.max(2, Math.min(360, Math.round(value)));
}

/**
 * Clamps OpenSCAD `$t` into [0, 1] rounded to 6 decimal places.
 */
export function clampT(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(0, Math.min(1, value));
  return Math.round(clamped * 1_000_000) / 1_000_000;
}

/**
 * Maps a discrete step index to OpenSCAD `$t` (0..1) according to the active loop mode.
 */
export function stepToAnimationTime(
  stepIndex: number,
  steps: number,
  loopMode: AnimationLoopMode
): number {
  const safeSteps = clampSteps(steps);
  const idx = Math.max(0, Math.min(safeSteps - 1, Math.round(stepIndex)));
  if (loopMode === 'loop') {
    return clampT(idx / safeSteps);
  }
  return clampT(idx / (safeSteps - 1));
}

/**
 * Finds the nearest discrete step index for a given `$t` value.
 */
export function animationTimeToNearestStep(
  t: number,
  steps: number,
  loopMode: AnimationLoopMode
): number {
  const safeSteps = clampSteps(steps);
  const safeT = clampT(t);
  const rawIndex =
    loopMode === 'loop' ? Math.round(safeT * safeSteps) : Math.round(safeT * (safeSteps - 1));
  return Math.max(0, Math.min(safeSteps - 1, rawIndex));
}

/**
 * Advances to the next animation step and direction for `'loop'`, `'ping-pong'`, or `'once'`.
 */
export function nextAnimationStep(
  currentStep: number,
  steps: number,
  direction: 1 | -1,
  loopMode: AnimationLoopMode
): { step: number; direction: 1 | -1; reachedEnd: boolean } {
  const safeSteps = clampSteps(steps);
  const idx = Math.max(0, Math.min(safeSteps - 1, Math.round(currentStep)));

  if (loopMode === 'loop') {
    return {
      step: (idx + 1) % safeSteps,
      direction: 1,
      reachedEnd: false
    };
  }

  if (loopMode === 'once') {
    if (idx >= safeSteps - 1) {
      return {
        step: safeSteps - 1,
        direction: 1,
        reachedEnd: true
      };
    }
    return {
      step: idx + 1,
      direction: 1,
      reachedEnd: false
    };
  }

  // 'ping-pong': bounce at boundaries without repeating end frames
  if (direction === 1) {
    if (idx >= safeSteps - 1) {
      return {
        step: Math.max(0, safeSteps - 2),
        direction: -1,
        reachedEnd: false
      };
    }
    return {
      step: idx + 1,
      direction: 1,
      reachedEnd: false
    };
  }

  if (idx <= 0) {
    return {
      step: Math.min(safeSteps - 1, 1),
      direction: 1,
      reachedEnd: false
    };
  }
  return {
    step: idx - 1,
    direction: -1,
    reachedEnd: false
  };
}

/**
 * Detects whether OpenSCAD source code references the special `$t` animation variable outside comments and strings.
 */
export function detectAnimationUsage(code: string): boolean {
  if (!code || !code.includes('$t')) return false;
  const masked = stripCommentsAndStrings(code);
  return ANIMATION_TIME_VAR_REGEX.test(masked);
}

function fnv1aUpdateString(hash: number, str: string): number {
  let h = hash >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function fnv1aUpdateBytes(hash: number, bytes: Uint8Array): number {
  let h = hash >>> 0;
  const step = bytes.length > 4096 ? Math.ceil(bytes.length / 2048) : 1;
  for (let i = 0; i < bytes.length; i += step) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return fnv1aUpdateString(h, `|len=${bytes.length}`);
}

/**
 * Computes a deterministic cache key for animation frames based on code, files, libraries, presets, and step geometry.
 */
export function computeAnimationCacheKey(params: {
  code: string;
  activeFilePath: string;
  files: Record<string, string | Uint8Array>;
  libraries: Record<string, string>;
  fonts?: Record<string, Uint8Array>;
  parameterValues: Record<string, string>;
  steps: number;
  loopMode: AnimationLoopMode;
}): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;

  const feed = (s: string) => {
    h1 = fnv1aUpdateString(h1, s);
    h2 = fnv1aUpdateString(h2, `${s.length}:${s}`);
  };

  feed(params.activeFilePath);
  feed(String(clampSteps(params.steps)));
  feed(params.loopMode);
  feed(params.code);

  const paramKeys = Object.keys(params.parameterValues).sort();
  for (const k of paramKeys) {
    feed(`p:${k}=${params.parameterValues[k]}`);
  }

  const fileKeys = Object.keys(params.files).sort();
  for (const k of fileKeys) {
    if (k === params.activeFilePath) continue;
    const val = params.files[k];
    feed(`f:${k}`);
    if (typeof val === 'string') {
      feed(val);
    } else if (val instanceof Uint8Array) {
      h1 = fnv1aUpdateBytes(h1, val);
      h2 = fnv1aUpdateBytes(h2, val);
    }
  }

  const libKeys = Object.keys(params.libraries).sort();
  for (const k of libKeys) {
    feed(`l:${k}:${params.libraries[k].length}:${params.libraries[k].slice(0, 64)}`);
  }

  if (params.fonts) {
    const fontKeys = Object.keys(params.fonts).sort();
    for (const k of fontKeys) {
      feed(`font:${k}`);
      const fontBytes = params.fonts[k];
      if (fontBytes instanceof Uint8Array) {
        h1 = fnv1aUpdateBytes(h1, fontBytes);
        h2 = fnv1aUpdateBytes(h2, fontBytes);
      }
    }
  }

  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * Estimates memory footprint in bytes of a cached animation frame.
 */
export function estimateFrameByteSize(frame: Omit<CachedAnimationFrame, 'byteSize'>): number {
  return (
    (frame.offText ? frame.offText.length * 2 : 0) +
    (frame.stlBuffer ? frame.stlBuffer.byteLength : 0) +
    (frame.highlightStl ? frame.highlightStl.byteLength : 0) +
    (frame.backgroundStl ? frame.backgroundStl.byteLength : 0)
  );
}

/**
 * Formats `$t` with 3 fixed decimal places (e.g. `"0.250"`).
 */
export function formatAnimationTime(t: number): string {
  return clampT(t).toFixed(3);
}
