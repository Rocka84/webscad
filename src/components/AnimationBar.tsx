import React, { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  ChevronLeft,
  ChevronRight,
  Repeat,
  ArrowLeftRight,
  ArrowRightToLine,
  ImageDown,
  Loader2,
  X
} from 'lucide-react';
import { AnimationLoopMode, formatAnimationTime } from '../services/animationUtils';
import { useI18n } from '../i18n/useI18n';
import type { TranslationKey } from '../i18n';

interface AnimationBarProps {
  isPlaying: boolean;
  isFrameRendering: boolean;
  isWasmReady: boolean;
  hasAnimationHint: boolean;
  fps: number;
  steps: number;
  loopMode: AnimationLoopMode;
  currentStep: number;
  currentT: number;
  cachedStepsCount: number;
  exportProgress: { current: number; total: number } | null;
  onTogglePlay: () => void;
  onReset: () => void;
  onStepBy: (delta: -1 | 1) => void;
  onScrubToStep: (step: number) => void;
  onChangeT: (t: number) => void;
  onChangeFps: (fps: number) => void;
  onChangeSteps: (steps: number) => void;
  onCycleLoopMode: () => void;
  onExportPngSequence: () => void;
  onCancelExport: () => void;
  onClose: () => void;
}

const LOOP_MODE_META: Record<
  AnimationLoopMode,
  {
    labelKey: TranslationKey;
    titleKey: TranslationKey;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  loop: {
    labelKey: 'animation.loopLabel',
    titleKey: 'animation.loopTitle',
    icon: Repeat
  },
  'ping-pong': {
    labelKey: 'animation.pingPongLabel',
    titleKey: 'animation.pingPongTitle',
    icon: ArrowLeftRight
  },
  once: {
    labelKey: 'animation.onceLabel',
    titleKey: 'animation.onceTitle',
    icon: ArrowRightToLine
  }
};

export const AnimationBar: React.FC<AnimationBarProps> = ({
  isPlaying,
  isFrameRendering,
  isWasmReady,
  hasAnimationHint,
  fps,
  steps,
  loopMode,
  currentStep,
  currentT,
  cachedStepsCount,
  exportProgress,
  onTogglePlay,
  onReset,
  onStepBy,
  onScrubToStep,
  onChangeT,
  onChangeFps,
  onChangeSteps,
  onCycleLoopMode,
  onExportPngSequence,
  onCancelExport,
  onClose
}) => {
  const { t } = useI18n();
  const [tDraft, setTDraft] = useState(() => formatAnimationTime(currentT));
  const [isTEditing, setIsTEditing] = useState(false);
  const [fpsDraft, setFpsDraft] = useState(() => String(fps));
  const [isFpsEditing, setIsFpsEditing] = useState(false);
  const [stepsDraft, setStepsDraft] = useState(() => String(steps));
  const [isStepsEditing, setIsStepsEditing] = useState(false);

  useEffect(() => {
    if (!isTEditing) setTDraft(formatAnimationTime(currentT));
  }, [currentT, isTEditing]);

  useEffect(() => {
    if (!isFpsEditing) setFpsDraft(String(fps));
  }, [fps, isFpsEditing]);

  useEffect(() => {
    if (!isStepsEditing) setStepsDraft(String(steps));
  }, [steps, isStepsEditing]);

  const isExporting = exportProgress !== null;
  const controlsDisabled = !isWasmReady || isExporting;
  const loopMeta = LOOP_MODE_META[loopMode];
  const LoopIcon = loopMeta.icon;
  const progressPct = steps > 1 ? Math.round((currentStep / (steps - 1)) * 100) : 0;

  const commitT = () => {
    setIsTEditing(false);
    const parsed = Number(tDraft.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      onChangeT(parsed);
    } else {
      setTDraft(formatAnimationTime(currentT));
    }
  };

  const commitFps = () => {
    setIsFpsEditing(false);
    const parsed = Number(fpsDraft);
    if (Number.isFinite(parsed)) {
      onChangeFps(parsed);
    } else {
      setFpsDraft(String(fps));
    }
  };

  const commitSteps = () => {
    setIsStepsEditing(false);
    const parsed = Number(stepsDraft);
    if (Number.isFinite(parsed)) {
      onChangeSteps(parsed);
    } else {
      setStepsDraft(String(steps));
    }
  };

  return (
    <section
      aria-label={t('animation.ariaLabel')}
      className="bg-slate-900/95 border-t border-slate-800 px-2.5 sm:px-3 py-2 shrink-0 select-none text-xs space-y-1.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* Transport Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={controlsDisabled}
            title={isPlaying ? t('animation.pauseTitle') : t('animation.playTitle')}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-all active:scale-95 ${
              controlsDisabled
                ? 'bg-slate-800/60 border-slate-800 text-slate-500 cursor-not-allowed'
                : isPlaying
                ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold shadow-sm shadow-amber-500/25'
                : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
          </button>

          <button
            type="button"
            onClick={onReset}
            disabled={controlsDisabled}
            title={t('animation.resetTitle')}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/60 flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onStepBy(-1)}
            disabled={controlsDisabled}
            title={t('animation.prevStepTitle')}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/60 flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onStepBy(1)}
            disabled={controlsDisabled}
            title={t('animation.nextStepTitle')}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/60 flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onCycleLoopMode}
            disabled={isExporting}
            title={t(loopMeta.titleKey)}
            className="h-8 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/60 flex items-center gap-1 transition-colors disabled:opacity-40"
          >
            <LoopIcon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="hidden md:inline text-[11px]">{t(loopMeta.labelKey)}</span>
          </button>
        </div>

        {/* Timeline Slider + $t Readout */}
        <div className="flex-1 min-w-[160px] flex items-center gap-2">
          <div className="flex-1 min-w-[80px] flex items-center gap-2">
            <input
              type="range"
              aria-label={t('animation.timelineAria')}
              min={0}
              max={Math.max(1, steps - 1)}
              step={1}
              value={Math.min(currentStep, Math.max(1, steps - 1))}
              disabled={controlsDisabled}
              onChange={(e) => onScrubToStep(Number(e.target.value))}
              style={{
                background: `linear-gradient(to right, rgba(245, 158, 11, 0.75) ${progressPct}%, rgba(30, 41, 59, 0.95) ${progressPct}%)`
              }}
              className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-amber-400 disabled:opacity-40"
            />
          </div>

          <label className="flex items-center gap-1 bg-slate-950 border border-slate-700/80 focus-within:border-amber-400 rounded-lg px-1.5 h-8 shrink-0">
            <span className="font-mono text-[11px] text-amber-400">$t</span>
            <input
              type="number"
              aria-label={t('animation.valueAria')}
              min={0}
              max={1}
              step={0.01}
              disabled={controlsDisabled}
              value={tDraft}
              onFocus={() => setIsTEditing(true)}
              onChange={(e) => setTDraft(e.target.value)}
              onBlur={commitT}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setIsTEditing(false);
                  setTDraft(formatAnimationTime(currentT));
                  e.currentTarget.blur();
                }
              }}
              className="w-12 bg-transparent font-mono text-[11px] text-slate-100 text-right focus:outline-none select-text"
            />
          </label>

          <span className="hidden sm:inline font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
            {currentStep + 1}/{steps}
          </span>
        </div>

        {/* OpenSCAD FPS, Steps, Cache Status, PNG ZIP Export & Close */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          <label
            title={t('animation.fpsTitle')}
            className="flex items-center gap-1 bg-slate-950 border border-slate-800 focus-within:border-amber-400 rounded-lg px-1.5 h-8"
          >
            <span className="text-[10px] font-mono text-slate-400">FPS</span>
            <input
              type="number"
              aria-label="FPS"
              min={1}
              max={60}
              disabled={isExporting}
              value={fpsDraft}
              onFocus={() => setIsFpsEditing(true)}
              onChange={(e) => setFpsDraft(e.target.value)}
              onBlur={commitFps}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              className="w-10 bg-transparent font-mono text-[11px] text-slate-100 text-right focus:outline-none select-text"
            />
          </label>

          <label
            title={t('animation.stepsTitle')}
            className="flex items-center gap-1 bg-slate-950 border border-slate-800 focus-within:border-amber-400 rounded-lg px-1.5 h-8"
          >
            <span className="text-[10px] font-mono text-slate-400">{t('animation.stepsLabel')}</span>
            <input
              type="number"
              aria-label={t('animation.stepsAria')}
              min={2}
              max={360}
              disabled={isExporting}
              value={stepsDraft}
              onFocus={() => setIsStepsEditing(true)}
              onChange={(e) => setStepsDraft(e.target.value)}
              onBlur={commitSteps}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              className="w-11 bg-transparent font-mono text-[11px] text-slate-100 text-right focus:outline-none select-text"
            />
          </label>

          {/* Subtle Cache / Render Indicator */}
          <span
            title={t('animation.cacheTitle')}
            className="hidden lg:inline-flex items-center gap-1 h-8 px-2 rounded-lg bg-slate-950/80 border border-slate-800 font-mono text-[10px] text-slate-400 tabular-nums"
          >
            {isFrameRendering ? (
              <Loader2 className="w-3 h-3 text-amber-400 animate-spin" />
            ) : (
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  cachedStepsCount >= steps ? 'bg-emerald-400' : 'bg-cyan-400/80'
                }`}
              />
            )}
            <span>
              {cachedStepsCount}/{steps}
            </span>
          </span>

          {/* PNG Sequence Export */}
          {isExporting ? (
            <button
              type="button"
              onClick={onCancelExport}
              title={t('animation.cancelExportTitle')}
              className="h-8 px-2.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-200 font-mono text-[11px] flex items-center gap-1.5 transition-colors"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>
                {exportProgress.current}/{exportProgress.total}
              </span>
              <X className="w-3 h-3 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onExportPngSequence}
              disabled={!isWasmReady}
              title={t('animation.exportTitle')}
              className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/70 text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ImageDown className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="hidden sm:inline text-[11px]">{t('animation.exportButton')}</span>
            </button>
          )}

          {/* Close Bar */}
          <button
            type="button"
            onClick={onClose}
            title={t('animation.closeTitle')}
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Subtle hint when active script does not reference $t yet */}
      {!hasAnimationHint && (
        <div className="text-[11px] text-slate-400 font-mono px-0.5 truncate">
          {t('animation.hintPrefix')} <span className="text-amber-300">$t</span>{' '}
          {t('animation.hintMiddle')}{' '}
          <span className="text-slate-300">rotate([0, 0, $t * 360])</span>
        </div>
      )}
    </section>
  );
};
