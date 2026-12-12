import React from 'react';
import { ChevronDown, ChevronRight, ChevronUp, Replace, X } from 'lucide-react';
import { SearchMatchStats, SearchOptionsState } from '../services/editorSearchUtils';
import { useI18n } from '../i18n/useI18n';
import type { TranslationKey } from '../i18n';

interface EditorSearchBarProps {
  isOpen: boolean;
  showReplace: boolean;
  options: SearchOptionsState;
  stats: SearchMatchStats;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  replaceInputRef: React.RefObject<HTMLInputElement | null>;
  onOptionsChange: (next: SearchOptionsState) => void;
  onToggleReplace: () => void;
  onFindNext: () => void;
  onFindPrev: () => void;
  onReplaceNext: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

function formatStatsBadge(
  searchText: string,
  stats: SearchMatchStats,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
  tPlural: (
    count: number,
    oneKey: TranslationKey,
    otherKey: TranslationKey,
    params?: Record<string, string | number>
  ) => string
): string | null {
  if (!searchText) return null;
  if (!stats.valid) return t('search.invalidRegex');
  const totalLabel = stats.capped ? '999+' : String(stats.total);
  if (stats.total === 0) return t('search.noMatches');
  if (stats.currentIndex > 0) return `${stats.currentIndex} / ${totalLabel}`;
  if (stats.capped) return t('search.matchOther', { total: totalLabel });
  return tPlural(stats.total, 'search.matchOne', 'search.matchOther', { total: totalLabel });
}

export const EditorSearchBar: React.FC<EditorSearchBarProps> = ({
  isOpen,
  showReplace,
  options,
  stats,
  searchInputRef,
  replaceInputRef,
  onOptionsChange,
  onToggleReplace,
  onFindNext,
  onFindPrev,
  onReplaceNext,
  onReplaceAll,
  onClose
}) => {
  const { t, tPlural } = useI18n();
  if (!isOpen) return null;

  const badgeText = formatStatsBadge(options.search, stats, t, tPlural);
  const canNavigate = stats.valid && stats.total > 0;
  const canReplace = stats.valid && stats.total > 0;

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'F3' || (mod && e.key.toLowerCase() === 'g')) {
      e.preventDefault();
      if (e.shiftKey) onFindPrev();
      else onFindNext();
      return;
    }
    if (mod && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }
    if (mod && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      if (!showReplace) onToggleReplace();
      requestAnimationFrame(() => {
        replaceInputRef.current?.focus();
        replaceInputRef.current?.select();
      });
    }
  };

  const toggleFlag = (key: 'caseSensitive' | 'wholeWord' | 'regexp') => {
    onOptionsChange({ ...options, [key]: !options[key] });
  };

  return (
    <div
      role="search"
      aria-label={t('search.ariaLabel')}
      onKeyDown={handleContainerKeyDown}
      className="bg-slate-900 border-b border-slate-800 px-2 py-1.5 space-y-1.5 shrink-0 select-none text-xs"
    >
      {/* Row 1: Search */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-1">
        <button
          type="button"
          onClick={onToggleReplace}
          aria-expanded={showReplace}
          title={t('search.toggleReplaceTitle')}
          className="w-7 h-8 rounded-lg bg-slate-800/70 hover:bg-slate-800 text-slate-300 flex items-center justify-center shrink-0 transition-colors"
        >
          {showReplace ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>

        <div className="flex-1 min-w-[140px] flex items-center gap-1 bg-slate-950 border border-slate-700 focus-within:border-amber-400 rounded-lg px-2 h-8">
          <input
            ref={searchInputRef}
            type="text"
            value={options.search}
            onChange={(e) => onOptionsChange({ ...options, search: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) onFindPrev();
                else onFindNext();
              }
            }}
            placeholder={t('search.searchPlaceholder')}
            aria-label={t('search.searchAria')}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="flex-1 min-w-0 bg-transparent text-slate-100 placeholder-slate-500 font-mono text-xs focus:outline-none select-text"
          />

          {badgeText && (
            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                !stats.valid
                  ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                  : stats.total === 0
                  ? 'bg-slate-800 text-slate-400'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              }`}
            >
              {badgeText}
            </span>
          )}
        </div>

        {/* Option toggles */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-pressed={options.caseSensitive}
            onClick={() => toggleFlag('caseSensitive')}
            title={t('search.caseSensitiveTitle')}
            className={`h-8 px-2 rounded-lg font-mono text-[11px] font-semibold border transition-colors ${
              options.caseSensitive
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 border-slate-700/70'
            }`}
          >
            Aa
          </button>
          <button
            type="button"
            aria-pressed={options.wholeWord}
            onClick={() => toggleFlag('wholeWord')}
            title={t('search.wholeWordTitle')}
            className={`h-8 px-2 rounded-lg font-mono text-[11px] font-semibold border transition-colors ${
              options.wholeWord
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 border-slate-700/70'
            }`}
          >
            ab
          </button>
          <button
            type="button"
            aria-pressed={options.regexp}
            onClick={() => toggleFlag('regexp')}
            title={t('search.regexTitle')}
            className={`h-8 px-2 rounded-lg font-mono text-[11px] font-semibold border transition-colors ${
              options.regexp
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 border-slate-700/70'
            }`}
          >
            .*
          </button>

          <button
            type="button"
            onClick={onFindPrev}
            disabled={!canNavigate}
            title={t('search.prevMatchTitle')}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onFindNext}
            disabled={!canNavigate}
            title={t('search.nextMatchTitle')}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title={t('search.closeTitle')}
            className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Row 2: Replace */}
      {showReplace && (
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1">
          <div className="w-7 h-8 hidden sm:flex items-center justify-center text-slate-500 shrink-0">
            <Replace className="w-3.5 h-3.5" />
          </div>

          <input
            ref={replaceInputRef}
            type="text"
            value={options.replace}
            onChange={(e) => onOptionsChange({ ...options, replace: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.ctrlKey || e.metaKey) onReplaceAll();
                else onReplaceNext();
              }
            }}
            placeholder={t('search.replacePlaceholder')}
            aria-label={t('search.replaceAria')}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="flex-1 min-w-[140px] h-8 bg-slate-950 border border-slate-700 focus:border-cyan-400 rounded-lg px-2 text-slate-100 placeholder-slate-500 font-mono text-xs focus:outline-none select-text"
          />

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onReplaceNext}
              disabled={!canReplace}
              title={t('search.replaceNextTitle')}
              className="h-8 px-2.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {t('search.replaceButton')}
            </button>
            <button
              type="button"
              onClick={onReplaceAll}
              disabled={!canReplace}
              title={t('search.replaceAllTitle')}
              className="h-8 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {t('search.replaceAllButton')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
