import React, { useState, useEffect } from 'react';
import { X, AlertTriangle, HardDrive, Cloud, Copy, Loader2 } from 'lucide-react';
import { ConflictResolution } from '../services/projectRepository';
import { formatDateShort } from '../i18n';
import { useI18n } from '../i18n/useI18n';

export interface SyncConflictDisplayItem {
  path: string;
  remoteModifiedTime?: string;
  remoteDeleted?: boolean;
  localDeleted?: boolean;
}

interface SyncConflictModalProps {
  isOpen: boolean;
  projectName: string;
  conflicts: SyncConflictDisplayItem[];
  remoteLabel?: string;
  remoteKind?: 'gdrive' | 'github';
  onClose: () => void;
  onResolve: (resolutions: Record<string, ConflictResolution>) => Promise<void>;
}

export const SyncConflictModal: React.FC<SyncConflictModalProps> = ({
  isOpen,
  projectName,
  conflicts,
  remoteLabel = 'Google Drive',
  remoteKind,
  onClose,
  onResolve
}) => {
  const { t, locale } = useI18n();
  const [choices, setChoices] = useState<Record<string, ConflictResolution>>({});
  const [isApplying, setIsApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const initial: Record<string, ConflictResolution> = {};
      for (const c of conflicts) {
        initial[c.path] = 'both';
      }
      setChoices(initial);
      setIsApplying(false);
      setErrorMsg(null);
    }
  }, [isOpen, conflicts]);

  if (!isOpen || conflicts.length === 0) return null;

  const isGitHubRemote = remoteKind ? remoteKind === 'github' : remoteLabel === 'GitHub';
  const shortRemote = isGitHubRemote ? t('common.github') : t('common.drive');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsApplying(true);
    setErrorMsg(null);
    try {
      await onResolve(choices);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t('conflict.failedFallback'));
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-full">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 text-red-300 font-semibold text-sm">
            <AlertTriangle className="w-4 h-4 text-red-400" />
            <span>{t('conflict.title', { name: projectName })}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isApplying}
            className="w-8 h-8 hover:bg-slate-800 text-slate-400 rounded-lg flex items-center justify-center disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          <p className="text-slate-300 leading-relaxed">
            {t('conflict.description', { remote: remoteLabel })}
          </p>

          <div className="space-y-2.5">
            {conflicts.map((conflict) => {
              const selected = choices[conflict.path] || 'both';
              return (
                <div
                  key={conflict.path}
                  className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-amber-300 truncate">
                      {conflict.path}
                    </span>
                    {conflict.remoteModifiedTime ? (
                      <span className="text-[10px] text-slate-500 font-mono shrink-0">
                        {shortRemote}: {formatDateShort(conflict.remoteModifiedTime, locale, true)}
                      </span>
                    ) : (conflict.remoteDeleted || conflict.localDeleted) ? (
                      <span className="text-[10px] text-red-300 font-mono shrink-0">
                        {conflict.remoteDeleted
                          ? t('conflict.remoteDeleted', { remote: shortRemote })
                          : t('conflict.localDeleted')}
                      </span>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setChoices((prev) => ({ ...prev, [conflict.path]: 'local' }))}
                      className={`h-9 px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                        selected === 'local'
                          ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-semibold'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <HardDrive className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {conflict.localDeleted ? t('conflict.deleteLocal') : t('conflict.keepLocal')}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setChoices((prev) => ({ ...prev, [conflict.path]: 'remote' }))}
                      className={`h-9 px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                        selected === 'remote'
                          ? 'bg-cyan-500/20 border-cyan-500 text-cyan-200 font-semibold'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {conflict.remoteDeleted
                          ? t('conflict.deleteRemote', { remote: shortRemote })
                          : t('conflict.loadRemote', { remote: shortRemote })}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setChoices((prev) => ({ ...prev, [conflict.path]: 'both' }))}
                      className={`h-9 px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                        selected === 'both'
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-200 font-semibold'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t('conflict.keepBoth')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isApplying}
              className="h-9 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
            >
              {t('common.later')}
            </button>
            <button
              type="submit"
              disabled={isApplying}
              className="h-9 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5"
            >
              {isApplying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{t('conflict.resolveButton')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
