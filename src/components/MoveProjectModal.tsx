import React, { useState, useEffect } from 'react';
import {
  X,
  HardDrive,
  Cloud,
  ArrowRight,
  AlertTriangle,
  Loader2,
  Settings,
  ArrowLeftRight
} from 'lucide-react';
import { GitHubIcon } from './GitHubIcon';
import { ProjectStorageType } from '../services/libraryStorage';
import { MoveProgress, ProjectListItem } from '../services/projectRepository';
import { DriveAuthState, GoogleDriveConfig } from '../services/googleDrive';
import type { TranslationKey } from '../i18n';
import { useI18n } from '../i18n/useI18n';

interface MoveProjectModalProps {
  isOpen: boolean;
  project: ProjectListItem | null;
  initialTarget?: 'browser' | 'gdrive';
  driveConfig: GoogleDriveConfig;
  driveAuth: DriveAuthState;
  onClose: () => void;
  onOpenDriveSettings: () => void;
  onConfirmMove: (
    project: ProjectListItem,
    targetStorage: ProjectStorageType,
    options: { keepCopy: boolean; targetName: string; onProgress: (p: MoveProgress) => void }
  ) => Promise<void>;
}

function getStageLabel(
  progress: MoveProgress,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
): string {
  switch (progress.stage) {
    case 'preparing':
      return t('move.stagePreparing');
    case 'pulling':
      return progress.currentFile
        ? t('move.stagePullingFile', {
            file: progress.currentFile,
            done: progress.done,
            total: progress.total
          })
        : t('move.stagePulling', { done: progress.done, total: progress.total });
    case 'uploading':
      return progress.currentFile
        ? t('move.stageUploadingFile', {
            file: progress.currentFile,
            done: progress.done,
            total: progress.total
          })
        : t('move.stageUploading', { done: progress.done, total: progress.total });
    case 'verifying':
      return t('move.stageVerifying');
    case 'cleaning':
      return t('move.stageCleaning');
    case 'done':
      return t('move.stageDone');
  }
}

export const MoveProjectModal: React.FC<MoveProjectModalProps> = ({
  isOpen,
  project,
  initialTarget,
  driveConfig,
  driveAuth,
  onClose,
  onOpenDriveSettings,
  onConfirmMove
}) => {
  const { t } = useI18n();
  const [targetName, setTargetName] = useState('');
  const [targetChoice, setTargetChoice] = useState<'browser' | 'gdrive'>('browser');
  const [keepCopy, setKeepCopy] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  const [progress, setProgress] = useState<MoveProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && project) {
      setTargetName(project.name);
      setTargetChoice(initialTarget || (project.storageType === 'browser' ? 'gdrive' : 'browser'));
      setKeepCopy(false);
      setIsMoving(false);
      setProgress(null);
      setErrorMsg(null);
    }
  }, [isOpen, project, initialTarget]);

  if (!isOpen || !project) return null;

  const sourceStorage = project.storageType;
  const targetStorage: ProjectStorageType =
    sourceStorage === 'github'
      ? targetChoice
      : sourceStorage === 'browser'
      ? 'gdrive'
      : 'browser';
  const driveReady = driveAuth.isSignedIn && Boolean(driveConfig.rootFolderId);

  const needsDriveAuth =
    targetStorage === 'gdrive'
      ? !driveReady
      : sourceStorage === 'gdrive' && !keepCopy && !driveAuth.isSignedIn;

  const percent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : progress?.stage === 'done'
      ? 100
      : 10;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isMoving || needsDriveAuth) return;

    setErrorMsg(null);
    setIsMoving(true);
    setProgress({ stage: 'preparing', done: 0, total: 1 });

    try {
      await onConfirmMove(project, targetStorage, {
        keepCopy,
        targetName: targetName.trim() || project.name,
        onProgress: (p) => setProgress(p)
      });
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t('move.errorFallback'));
    } finally {
      setIsMoving(false);
    }
  };

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-full">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm">
            <ArrowLeftRight className="w-4 h-4 text-cyan-400" />
            <span>{t('move.title')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isMoving}
            className="w-8 h-8 hover:bg-slate-800 text-slate-400 rounded-lg flex items-center justify-center disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4 overflow-y-auto">
          {/* Source -> Target Diagram */}
          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  sourceStorage === 'gdrive'
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : sourceStorage === 'github'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {sourceStorage === 'gdrive' ? (
                  <Cloud className="w-4 h-4" />
                ) : sourceStorage === 'github' ? (
                  <GitHubIcon className="w-4 h-4" />
                ) : (
                  <HardDrive className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500 uppercase font-mono">{t('move.from')}</div>
                <div className="text-xs font-semibold text-slate-200 truncate">
                  {sourceStorage === 'gdrive'
                    ? t('common.googleDrive')
                    : sourceStorage === 'github'
                    ? t('move.githubLocal')
                    : t('common.browser')}
                </div>
              </div>
            </div>

            <ArrowRight className="w-5 h-5 text-slate-500 shrink-0" />

            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  targetStorage === 'gdrive'
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {targetStorage === 'gdrive' ? (
                  <Cloud className="w-4 h-4" />
                ) : (
                  <HardDrive className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500 uppercase font-mono">{t('move.to')}</div>
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {targetStorage === 'gdrive' ? t('common.googleDrive') : t('common.browser')}
                </div>
              </div>
            </div>
          </div>

          {sourceStorage === 'github' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isMoving}
                onClick={() => setTargetChoice('browser')}
                className={`h-9 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 ${
                  targetChoice === 'browser'
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>{t('common.browserStorage')}</span>
              </button>
              <button
                type="button"
                disabled={isMoving}
                onClick={() => setTargetChoice('gdrive')}
                className={`h-9 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 ${
                  targetChoice === 'gdrive'
                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>{t('common.googleDrive')}</span>
              </button>
            </div>
          )}

          {targetStorage === 'gdrive' && driveConfig.rootFolderName && (
            <div className="text-[11px] text-slate-400">
              {t('move.targetFolderDrive')}{' '}
              <span className="text-cyan-300 font-mono">
                /{driveConfig.rootFolderName}/{targetName || project.name}
              </span>
            </div>
          )}

          {/* Target Project Name */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              {t('move.targetNameLabel')}
            </label>
            <input
              type="text"
              value={targetName}
              disabled={isMoving}
              onChange={(e) => setTargetName(e.target.value)}
              className="w-full h-10 bg-slate-950 border border-slate-700 focus:border-cyan-400 rounded-xl px-3 text-xs text-slate-100 focus:outline-none disabled:opacity-60"
            />
          </div>

          {/* Keep Copy Toggle */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-800/40 border border-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={keepCopy}
              disabled={isMoving}
              onChange={(e) => setKeepCopy(e.target.checked)}
              className="mt-0.5 rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-0"
            />
            <div className="text-xs">
              <div className="font-medium text-slate-200">
                {t('move.keepCopyLabel')}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {keepCopy
                  ? t('move.keepCopyDescKeep')
                  : sourceStorage === 'gdrive'
                  ? t('move.keepCopyDescFromDrive')
                  : sourceStorage === 'github'
                  ? t('move.keepCopyDescFromGitHub')
                  : t('move.keepCopyDescToDrive')}
              </div>
            </div>
          </label>

          {/* Drive Warning if Not Ready */}
          {needsDriveAuth && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs text-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {targetStorage === 'gdrive'
                    ? !driveAuth.isSignedIn
                      ? t('move.warnSignIn')
                      : t('move.warnSelectRoot')
                    : t('move.warnNeedAuthFromDrive')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDriveSettings();
                }}
                className="h-8 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1.5"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{t('move.openDriveSettings')}</span>
              </button>
            </div>
          )}

          {/* Progress Bar */}
          {isMoving && progress && (
            <div className="p-3 rounded-xl bg-slate-950 border border-cyan-500/30 space-y-2">
              <div className="flex items-center justify-between text-xs text-cyan-200">
                <span className="truncate pr-2">{getStageLabel(progress, t)}</span>
                <span className="font-mono shrink-0">{percent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all duration-200"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          )}

          {/* Error Box */}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isMoving}
              className="h-10 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium disabled:opacity-40"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={isMoving || needsDriveAuth}
              className="h-10 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isMoving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {isMoving
                  ? t('move.moving')
                  : keepCopy
                  ? t('move.submitCopy')
                  : t('move.submitMove')}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
