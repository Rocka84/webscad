import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { openscadService } from '../services/openscad';
import { ProjectFileContent } from '../services/projectUtils';
import { downloadBlob } from '../services/projectExport';
import { Viewport3DHandle } from '../components/Viewport3D';
import { t as translate } from '../i18n';
import {
  AnimationLoopMode,
  CachedAnimationFrame,
  animationTimeToNearestStep,
  clampFps,
  clampSteps,
  clampT,
  computeAnimationCacheKey,
  estimateFrameByteSize,
  nextAnimationStep,
  stepToAnimationTime
} from '../services/animationUtils';

const MAX_CACHE_BYTES = 48 * 1024 * 1024;
const FPS_STORAGE_KEY = 'webscad_anim_fps';
const STEPS_STORAGE_KEY = 'webscad_anim_steps';
const LOOP_MODE_STORAGE_KEY = 'webscad_anim_loop_mode';

function readStoredNumber(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

function readStoredLoopMode(): AnimationLoopMode {
  try {
    const raw = localStorage.getItem(LOOP_MODE_STORAGE_KEY);
    if (raw === 'loop' || raw === 'ping-pong' || raw === 'once') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'loop';
}

function waitAnimationFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    let remaining = count;
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) {
        resolve();
      } else {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  });
}

export interface UseAnimationPlayerOptions {
  code: string;
  activeFilePath: string;
  projectFiles: Record<string, ProjectFileContent>;
  installedLibraries: Record<string, string>;
  installedFonts?: Record<string, Uint8Array>;
  activeParamValues: Record<string, string>;
  isWasmReady: boolean;
  viewportRef: React.RefObject<Viewport3DHandle | null>;
  onApplyFrame: (frame: CachedAnimationFrame, stdout: string, stderr: string) => void;
  onError: (errMsg: string, stderr: string, stdout: string) => void;
  onToast: (msg: string) => void;
  activeFileBaseName: string;
}

export function useAnimationPlayer(options: UseAnimationPlayerOptions) {
  const {
    code,
    activeFilePath,
    projectFiles,
    installedLibraries,
    installedFonts,
    activeParamValues,
    isWasmReady,
    viewportRef,
    onApplyFrame,
    onError,
    onToast,
    activeFileBaseName
  } = options;

  const [isOpen, setIsOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFrameRendering, setIsFrameRendering] = useState(false);
  const [fps, setFpsState] = useState<number>(() => clampFps(readStoredNumber(FPS_STORAGE_KEY, 12)));
  const [steps, setStepsState] = useState<number>(() =>
    clampSteps(readStoredNumber(STEPS_STORAGE_KEY, 36))
  );
  const [loopMode, setLoopModeState] = useState<AnimationLoopMode>(() => readStoredLoopMode());
  const [currentStep, setCurrentStep] = useState(0);
  const [currentT, setCurrentT] = useState(0);
  const [cachedStepsCount, setCachedStepsCount] = useState(0);
  const [exportProgress, setExportProgress] = useState<{ current: number; total: number } | null>(
    null
  );

  const cacheKey = useMemo(
    () =>
      computeAnimationCacheKey({
        code,
        activeFilePath,
        files: projectFiles,
        libraries: installedLibraries,
        fonts: installedFonts,
        parameterValues: activeParamValues,
        steps,
        loopMode
      }),
    [
      code,
      activeFilePath,
      projectFiles,
      installedLibraries,
      installedFonts,
      activeParamValues,
      steps,
      loopMode
    ]
  );

  // Refs for fresh access inside async playback/export loops
  const codeRef = useRef(code);
  codeRef.current = code;
  const activeFilePathRef = useRef(activeFilePath);
  activeFilePathRef.current = activeFilePath;
  const projectFilesRef = useRef(projectFiles);
  projectFilesRef.current = projectFiles;
  const installedLibrariesRef = useRef(installedLibraries);
  installedLibrariesRef.current = installedLibraries;
  const activeParamValuesRef = useRef(activeParamValues);
  activeParamValuesRef.current = activeParamValues;
  const activeFileBaseNameRef = useRef(activeFileBaseName);
  activeFileBaseNameRef.current = activeFileBaseName;

  const onApplyFrameRef = useRef(onApplyFrame);
  onApplyFrameRef.current = onApplyFrame;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const fpsRef = useRef(fps);
  fpsRef.current = fps;
  const stepsRef = useRef(steps);
  stepsRef.current = steps;
  const loopModeRef = useRef(loopMode);
  loopModeRef.current = loopMode;
  const currentStepRef = useRef(currentStep);
  currentStepRef.current = currentStep;
  const currentTRef = useRef(currentT);
  currentTRef.current = currentT;
  const cacheKeyRef = useRef(cacheKey);
  cacheKeyRef.current = cacheKey;

  const directionRef = useRef<1 | -1>(1);
  const cacheRef = useRef<Map<number, CachedAnimationFrame>>(new Map());
  const totalBytesRef = useRef(0);
  const playbackSessionRef = useRef(0);
  const scrubTimerRef = useRef<number | null>(null);
  const sleepTimerRef = useRef<{ id: number; resolve: () => void } | null>(null);
  const exportCancelledRef = useRef(false);
  const unmountedRef = useRef(false);

  const clearScrubTimer = useCallback(() => {
    if (scrubTimerRef.current !== null) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
  }, []);

  const clearSleepTimer = useCallback(() => {
    if (sleepTimerRef.current !== null) {
      window.clearTimeout(sleepTimerRef.current.id);
      const res = sleepTimerRef.current.resolve;
      sleepTimerRef.current = null;
      res();
    }
  }, []);

  const sleepCancellable = useCallback((ms: number): Promise<void> => {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const id = window.setTimeout(() => {
        sleepTimerRef.current = null;
        resolve();
      }, ms);
      sleepTimerRef.current = { id, resolve };
    });
  }, []);

  // Persist user animation settings
  useEffect(() => {
    try {
      localStorage.setItem(FPS_STORAGE_KEY, String(fps));
      localStorage.setItem(STEPS_STORAGE_KEY, String(steps));
      localStorage.setItem(LOOP_MODE_STORAGE_KEY, loopMode);
    } catch {
      // Ignore storage errors
    }
  }, [fps, steps, loopMode]);

  // Clear frame cache and halt playback whenever source, presets, or step configuration change
  useEffect(() => {
    playbackSessionRef.current += 1;
    clearScrubTimer();
    clearSleepTimer();
    setIsPlaying(false);
    setIsFrameRendering(false);

    cacheRef.current.clear();
    totalBytesRef.current = 0;
    setCachedStepsCount(0);
    directionRef.current = 1;

    setCurrentStep((prev) => {
      const clampedStep = Math.max(0, Math.min(steps - 1, prev));
      currentStepRef.current = clampedStep;
      const nextT = stepToAnimationTime(clampedStep, steps, loopMode);
      currentTRef.current = nextT;
      setCurrentT(nextT);
      return clampedStep;
    });
  }, [cacheKey, steps, loopMode, clearScrubTimer, clearSleepTimer]);

  // Cleanup on unmount
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      playbackSessionRef.current += 1;
      exportCancelledRef.current = true;
      clearScrubTimer();
      clearSleepTimer();
    };
  }, [clearScrubTimer, clearSleepTimer]);

  const storeCachedFrame = useCallback((frame: CachedAnimationFrame) => {
    const cache = cacheRef.current;
    const existing = cache.get(frame.stepIndex);
    if (existing) {
      totalBytesRef.current = Math.max(0, totalBytesRef.current - existing.byteSize);
      cache.delete(frame.stepIndex);
    }

    if (frame.byteSize > MAX_CACHE_BYTES) {
      setCachedStepsCount(cache.size);
      return;
    }

    while (totalBytesRef.current + frame.byteSize > MAX_CACHE_BYTES && cache.size > 0) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = cache.get(oldestKey);
      if (oldest) {
        totalBytesRef.current = Math.max(0, totalBytesRef.current - oldest.byteSize);
      }
      cache.delete(oldestKey);
    }

    cache.set(frame.stepIndex, frame);
    totalBytesRef.current += frame.byteSize;
    setCachedStepsCount(cache.size);
  }, []);

  const getCachedFrame = useCallback((stepIndex: number): CachedAnimationFrame | undefined => {
    const cache = cacheRef.current;
    const hit = cache.get(stepIndex);
    if (!hit) return undefined;
    // Refresh LRU order
    cache.delete(stepIndex);
    cache.set(stepIndex, hit);
    return hit;
  }, []);

  const compileFrameAt = useCallback(
    async (
      t: number,
      stepIndexForCache: number | null
    ): Promise<{ frame: CachedAnimationFrame; stdout: string; stderr: string }> => {
      const filesMap = projectFilesRef.current;
      const libsMap = installedLibrariesRef.current;
      const paramsMap = activeParamValuesRef.current;
      const mainPath = activeFilePathRef.current;

      const result = await openscadService.compile(
        codeRef.current,
        'stl',
        'manifold',
        Object.keys(filesMap).length > 0 ? filesMap : undefined,
        Object.keys(libsMap).length > 0 ? libsMap : undefined,
        mainPath || undefined,
        Object.keys(paramsMap).length > 0 ? paramsMap : undefined,
        'preview',
        t
      );

      const baseFrame = {
        stepIndex: stepIndexForCache ?? -1,
        t,
        offText: result.offText,
        stlBuffer: result.stlBuffer,
        highlightStl: result.highlightStl,
        backgroundStl: result.backgroundStl,
        durationMs: result.durationMs
      };
      const frame: CachedAnimationFrame = {
        ...baseFrame,
        byteSize: estimateFrameByteSize(baseFrame)
      };

      return { frame, stdout: result.stdout, stderr: result.stderr };
    },
    []
  );

  const pause = useCallback(() => {
    playbackSessionRef.current += 1;
    clearScrubTimer();
    clearSleepTimer();
    setIsPlaying(false);
    setIsFrameRendering(false);
  }, [clearScrubTimer, clearSleepTimer]);

  const renderSingleFrame = useCallback(
    async (tVal: number, stepIndexForCache: number | null) => {
      const sessionId = ++playbackSessionRef.current;
      clearScrubTimer();
      clearSleepTimer();

      if (stepIndexForCache !== null) {
        const cached = getCachedFrame(stepIndexForCache);
        if (cached) {
          onApplyFrameRef.current(cached, '', '');
          return;
        }
      }

      const activeKey = cacheKeyRef.current;
      setIsFrameRendering(true);
      try {
        const { frame, stdout, stderr } = await compileFrameAt(tVal, stepIndexForCache);
        if (
          unmountedRef.current ||
          playbackSessionRef.current !== sessionId ||
          cacheKeyRef.current !== activeKey
        ) {
          return;
        }
        if (stepIndexForCache !== null) {
          storeCachedFrame(frame);
        }
        onApplyFrameRef.current(frame, stdout, stderr);
      } catch (err: unknown) {
        if (
          unmountedRef.current ||
          playbackSessionRef.current !== sessionId ||
          cacheKeyRef.current !== activeKey
        ) {
          return;
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        const errStderr =
          err && typeof err === 'object' && 'stderr' in err && typeof err.stderr === 'string'
            ? err.stderr
            : '';
        const errStdout =
          err && typeof err === 'object' && 'stdout' in err && typeof err.stdout === 'string'
            ? err.stdout
            : '';
        onErrorRef.current(errMsg, errStderr, errStdout);
      } finally {
        if (!unmountedRef.current && playbackSessionRef.current === sessionId) {
          setIsFrameRendering(false);
        }
      }
    },
    [clearScrubTimer, clearSleepTimer, getCachedFrame, compileFrameAt, storeCachedFrame]
  );

  const play = useCallback(() => {
    if (!isWasmReady || exportProgress !== null) return;
    clearScrubTimer();
    clearSleepTimer();

    const sessionId = ++playbackSessionRef.current;
    let step = currentStepRef.current;
    const activeSteps = stepsRef.current;
    const activeMode = loopModeRef.current;

    // If restarting from the very end in 'once' mode, rewind to frame 0 cleanly
    if (activeMode === 'once' && step >= activeSteps - 1) {
      step = 0;
      directionRef.current = 1;
      const t0 = stepToAnimationTime(0, activeSteps, activeMode);
      currentStepRef.current = 0;
      currentTRef.current = t0;
      setCurrentStep(0);
      setCurrentT(t0);
    }

    setIsPlaying(true);

    const runLoop = async () => {
      while (!unmountedRef.current && playbackSessionRef.current === sessionId) {
        const activeKey = cacheKeyRef.current;
        const totalSteps = stepsRef.current;
        const mode = loopModeRef.current;
        const t = stepToAnimationTime(step, totalSteps, mode);

        currentStepRef.current = step;
        currentTRef.current = t;
        setCurrentStep(step);
        setCurrentT(t);

        const frameStart = performance.now();
        const cached = getCachedFrame(step);

        if (cached) {
          onApplyFrameRef.current(cached, '', '');
        } else {
          setIsFrameRendering(true);
          try {
            const { frame, stdout, stderr } = await compileFrameAt(t, step);
            if (
              unmountedRef.current ||
              playbackSessionRef.current !== sessionId ||
              cacheKeyRef.current !== activeKey
            ) {
              return;
            }
            storeCachedFrame(frame);
            onApplyFrameRef.current(frame, stdout, stderr);
          } catch (err: unknown) {
            if (unmountedRef.current || playbackSessionRef.current !== sessionId) {
              return;
            }
            playbackSessionRef.current += 1;
            setIsPlaying(false);
            setIsFrameRendering(false);
            const errMsg = err instanceof Error ? err.message : String(err);
            const errStderr =
              err && typeof err === 'object' && 'stderr' in err && typeof err.stderr === 'string'
                ? err.stderr
                : '';
            const errStdout =
              err && typeof err === 'object' && 'stdout' in err && typeof err.stdout === 'string'
                ? err.stdout
                : '';
            onErrorRef.current(errMsg, errStderr, errStdout);
            return;
          } finally {
            if (!unmountedRef.current && playbackSessionRef.current === sessionId) {
              setIsFrameRendering(false);
            }
          }
        }

        const next = nextAnimationStep(step, totalSteps, directionRef.current, mode);
        directionRef.current = next.direction;

        if (next.reachedEnd) {
          playbackSessionRef.current += 1;
          setIsPlaying(false);
          return;
        }

        const targetMs = 1000 / Math.max(1, fpsRef.current);
        const elapsed = performance.now() - frameStart;
        const waitMs = Math.max(0, targetMs - elapsed);
        if (waitMs > 0) {
          await sleepCancellable(waitMs);
          if (unmountedRef.current || playbackSessionRef.current !== sessionId) {
            return;
          }
        }

        step = next.step;
      }
    };

    runLoop();
  }, [
    isWasmReady,
    exportProgress,
    clearScrubTimer,
    clearSleepTimer,
    getCachedFrame,
    compileFrameAt,
    storeCachedFrame,
    sleepCancellable
  ]);

  const togglePlay = useCallback(() => {
    if (isPlaying) pause();
    else play();
  }, [isPlaying, pause, play]);

  const scrubToStep = useCallback(
    (stepIndex: number) => {
      pause();
      const totalSteps = stepsRef.current;
      const mode = loopModeRef.current;
      const clampedStep = Math.max(0, Math.min(totalSteps - 1, Math.round(stepIndex)));
      const t = stepToAnimationTime(clampedStep, totalSteps, mode);

      currentStepRef.current = clampedStep;
      currentTRef.current = t;
      setCurrentStep(clampedStep);
      setCurrentT(t);

      if (!isWasmReady || exportProgress !== null) return;

      const cached = getCachedFrame(clampedStep);
      if (cached) {
        onApplyFrameRef.current(cached, '', '');
        return;
      }

      scrubTimerRef.current = window.setTimeout(() => {
        scrubTimerRef.current = null;
        renderSingleFrame(t, clampedStep);
      }, 60);
    },
    [pause, isWasmReady, exportProgress, getCachedFrame, renderSingleFrame]
  );

  const stepBy = useCallback(
    (delta: -1 | 1) => {
      pause();
      const totalSteps = stepsRef.current;
      const mode = loopModeRef.current;
      const prev = currentStepRef.current;
      const nextStep =
        mode === 'loop'
          ? (((prev + delta) % totalSteps) + totalSteps) % totalSteps
          : Math.max(0, Math.min(totalSteps - 1, prev + delta));
      const t = stepToAnimationTime(nextStep, totalSteps, mode);

      currentStepRef.current = nextStep;
      currentTRef.current = t;
      setCurrentStep(nextStep);
      setCurrentT(t);

      if (!isWasmReady || exportProgress !== null) return;
      renderSingleFrame(t, nextStep);
    },
    [pause, isWasmReady, exportProgress, renderSingleFrame]
  );

  const resetToStart = useCallback(() => {
    pause();
    directionRef.current = 1;
    const t = stepToAnimationTime(0, stepsRef.current, loopModeRef.current);
    currentStepRef.current = 0;
    currentTRef.current = t;
    setCurrentStep(0);
    setCurrentT(t);

    if (!isWasmReady || exportProgress !== null) return;
    renderSingleFrame(t, 0);
  }, [pause, isWasmReady, exportProgress, renderSingleFrame]);

  const setCustomT = useCallback(
    (rawT: number) => {
      pause();
      const t = clampT(rawT);
      const totalSteps = stepsRef.current;
      const mode = loopModeRef.current;
      const nearestStep = animationTimeToNearestStep(t, totalSteps, mode);
      const stepT = stepToAnimationTime(nearestStep, totalSteps, mode);
      const cacheTarget = Math.abs(t - stepT) < 1e-6 ? nearestStep : null;

      currentStepRef.current = nearestStep;
      currentTRef.current = t;
      setCurrentStep(nearestStep);
      setCurrentT(t);

      if (!isWasmReady || exportProgress !== null) return;
      renderSingleFrame(t, cacheTarget);
    },
    [pause, isWasmReady, exportProgress, renderSingleFrame]
  );

  const setFps = useCallback((nextFps: number) => {
    setFpsState(clampFps(nextFps));
  }, []);

  const setSteps = useCallback((nextSteps: number) => {
    setStepsState(clampSteps(nextSteps));
  }, []);

  const setLoopMode = useCallback((nextMode: AnimationLoopMode) => {
    setLoopModeState(nextMode);
  }, []);

  const cycleLoopMode = useCallback(() => {
    setLoopModeState((prev) =>
      prev === 'loop' ? 'ping-pong' : prev === 'ping-pong' ? 'once' : 'loop'
    );
  }, []);

  const cancelExport = useCallback(() => {
    exportCancelledRef.current = true;
    setExportProgress(null);
  }, []);

  const exportPngSequence = useCallback(async () => {
    if (!isWasmReady || exportProgress !== null) return;
    pause();

    const totalSteps = stepsRef.current;
    const mode = loopModeRef.current;
    const activeKey = cacheKeyRef.current;

    exportCancelledRef.current = false;
    setExportProgress({ current: 0, total: totalSteps });
    setIsFrameRendering(true);

    try {
      const zip = new JSZip();

      for (let i = 0; i < totalSteps; i++) {
        if (exportCancelledRef.current || unmountedRef.current || cacheKeyRef.current !== activeKey) {
          return;
        }

        const t = stepToAnimationTime(i, totalSteps, mode);
        currentStepRef.current = i;
        currentTRef.current = t;
        setCurrentStep(i);
        setCurrentT(t);

        let frame = getCachedFrame(i);
        if (!frame) {
          const compiled = await compileFrameAt(t, i);
          if (
            exportCancelledRef.current ||
            unmountedRef.current ||
            cacheKeyRef.current !== activeKey
          ) {
            return;
          }
          frame = compiled.frame;
          storeCachedFrame(frame);
          onApplyFrameRef.current(frame, compiled.stdout, compiled.stderr);
        } else {
          onApplyFrameRef.current(frame, '', '');
        }

        await waitAnimationFrames(2);
        if (exportCancelledRef.current || unmountedRef.current) return;

        const pngBlob = await viewportRef.current?.capturePngBlob();
        if (!pngBlob) {
          throw new Error(translate('animation.captureError'));
        }

        const fileName = `frame_${String(i).padStart(4, '0')}.png`;
        zip.file(fileName, pngBlob);
        setExportProgress({ current: i + 1, total: totalSteps });
      }

      if (exportCancelledRef.current || unmountedRef.current) return;
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, `${activeFileBaseNameRef.current}_animation_${totalSteps}f.zip`);
      onToastRef.current(translate('animation.exportToast', { totalSteps }));
    } catch (err: unknown) {
      if (!exportCancelledRef.current) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const errStderr =
          err && typeof err === 'object' && 'stderr' in err && typeof err.stderr === 'string'
            ? err.stderr
            : '';
        const errStdout =
          err && typeof err === 'object' && 'stdout' in err && typeof err.stdout === 'string'
            ? err.stdout
            : '';
        onErrorRef.current(errMsg, errStderr, errStdout);
      }
    } finally {
      if (!unmountedRef.current) {
        setExportProgress(null);
        setIsFrameRendering(false);
      }
    }
  }, [isWasmReady, exportProgress, pause, getCachedFrame, compileFrameAt, storeCachedFrame, viewportRef]);

  const openAnimation = useCallback(() => {
    setIsOpen(true);
  }, []);

  /**
   * Closes the animation bar and returns whether `$t` was non-zero so the caller can re-render without `-D $t`.
   */
  const closeAnimation = useCallback((): boolean => {
    const hadNonZeroTime = currentTRef.current !== 0;
    pause();
    cancelExport();
    setIsOpen(false);
    directionRef.current = 1;
    currentStepRef.current = 0;
    currentTRef.current = 0;
    setCurrentStep(0);
    setCurrentT(0);
    return hadNonZeroTime;
  }, [pause, cancelExport]);

  return {
    isOpen,
    isPlaying,
    isFrameRendering,
    fps,
    steps,
    loopMode,
    currentStep,
    currentT,
    cachedStepsCount,
    exportProgress,
    setFps,
    setSteps,
    setLoopMode,
    cycleLoopMode,
    play,
    pause,
    togglePlay,
    scrubToStep,
    stepBy,
    resetToStart,
    setCustomT,
    exportPngSequence,
    cancelExport,
    openAnimation,
    closeAnimation
  };
}
