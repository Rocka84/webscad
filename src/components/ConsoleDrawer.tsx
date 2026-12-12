import React from 'react';
import { X, Trash2, Info, AlertTriangle, AlertCircle, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n/useI18n';
import { isRemoteUrlLogLine } from '../i18n/workerTranslations';

interface ConsoleDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  stdout: string;
  stderr: string;
  onClear: () => void;
  durationMs?: number;
  hasRemoteUrls?: boolean;
  onReloadRemoteUrls?: () => void;
}

export const ConsoleDrawer: React.FC<ConsoleDrawerProps> = ({
  isOpen,
  onClose,
  stdout,
  stderr,
  onClear,
  durationMs,
  hasRemoteUrls = false,
  onReloadRemoteUrls
}) => {
  const { t } = useI18n();
  if (!isOpen) return null;

  // Split lines and categorize them
  const allLines = [...(stderr ? stderr.split('\n') : []), ...(stdout ? stdout.split('\n') : [])].filter(
    (l) => l.trim().length > 0
  );

  return (
    <div className="flex flex-col h-56 max-h-[40%] bg-slate-950 border-t border-slate-800 text-xs font-mono shrink-0 select-text">
      {/* Drawer Header */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-slate-900 border-b border-slate-800 select-none">
        <div className="flex items-center gap-2 text-slate-300 font-semibold">
          <Info className="w-3.5 h-3.5 text-amber-400" />
          <span>{t('console.title')}</span>
          {durationMs !== undefined && (
            <span className="text-[10px] text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20 font-bold">
              {durationMs}ms
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {hasRemoteUrls && onReloadRemoteUrls && (
            <button
              type="button"
              onClick={onReloadRemoteUrls}
              title={t('console.reloadRemoteTitle')}
              className="p-1 hover:bg-slate-800 text-cyan-400 hover:text-cyan-300 rounded"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onClear}
            title={t('console.clearTitle')}
            className="p-1 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            title={t('console.closeTitle')}
            className="p-1 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Categorized Log Lines */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {allLines.length === 0 ? (
          <div className="text-slate-500 italic py-2">{t('console.empty')}</div>
        ) : (
          allLines.map((line, idx) => {
            const trimmed = line.trim();

            // Real Error
            if (/^(ERROR|syntax error|parse error)/i.test(trimmed)) {
              return (
                <div key={idx} className="text-rose-400 bg-rose-500/10 px-2 py-1 rounded border border-rose-500/20 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
                  <span className="whitespace-pre-wrap">{line}</span>
                </div>
              );
            }

            // Real Warning
            if (/^WARNING:/i.test(trimmed)) {
              return (
                <div key={idx} className="text-amber-300 bg-amber-500/10 px-2 py-1 rounded border border-amber-500/20 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                  <span className="whitespace-pre-wrap">{line}</span>
                </div>
              );
            }

            // Success & Mesh Statistics
            if (
              trimmed.includes('Status:     NoError') ||
              trimmed.startsWith('Total rendering time:') ||
              trimmed.startsWith('Top level object is a 3D object') ||
              trimmed.startsWith('Vertices:') ||
              trimmed.startsWith('Facets:')
            ) {
              return (
                <div key={idx} className="text-emerald-400 font-semibold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>{line}</span>
                </div>
              );
            }

            // Cache statistics
            if (trimmed.includes('cache:') || trimmed.includes('cache size')) {
              return (
                <div key={idx} className="text-slate-400 text-[11px]">
                  {line}
                </div>
              );
            }

            // External URL fetch/cache info
            if (isRemoteUrlLogLine(trimmed)) {
              return (
                <div key={idx} className="text-cyan-300 text-[11px] flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
                  <span className="whitespace-pre-wrap break-all">{line}</span>
                </div>
              );
            }

            // Benign localization notice
            if (trimmed.includes('localization')) {
              return (
                <div key={idx} className="text-slate-500 text-[11px] italic">
                  {line}
                </div>
              );
            }

            // Normal info / echo
            return (
              <div key={idx} className="text-slate-300 whitespace-pre-wrap">
                {line}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
