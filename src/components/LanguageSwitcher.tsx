import React, { useEffect, useState } from 'react';
import { Globe, Check, ChevronDown } from 'lucide-react';
import {
  LOCALE_NATIVE_NAMES,
  LOCALE_SHORT_CODES,
  LocalePreference,
  SUPPORTED_LOCALES
} from '../i18n';
import { useI18n } from '../i18n/useI18n';

interface LanguageSwitcherProps {
  variant?: 'dropdown' | 'select' | 'inline';
  compact?: boolean;
  className?: string;
  onSelect?: () => void;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  variant = 'dropdown',
  compact = false,
  className = '',
  onSelect
}) => {
  const { locale, preference, browserLocale, setPreference, t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const autoLabel = t('language.auto', { name: LOCALE_NATIVE_NAMES[browserLocale] });

  if (variant === 'inline') {
    return (
      <div className={className}>
        <div className="px-3 pt-0.5 pb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span className="flex items-center gap-1.5">
            <Globe className="w-3 h-3 text-cyan-400 shrink-0" />
            <span>{t('language.title')}</span>
          </span>
          <span className="font-mono text-slate-500">{LOCALE_SHORT_CODES[locale]}</span>
        </div>
        <div className="px-2 pb-1 space-y-1">
          <button
            type="button"
            onClick={() => {
              setPreference('auto');
              onSelect?.();
            }}
            className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs transition-colors ${
              preference === 'auto'
                ? 'bg-cyan-500/15 text-cyan-300 font-semibold border border-cyan-500/35'
                : 'bg-slate-800/70 hover:bg-slate-800 text-slate-300 border border-transparent'
            }`}
          >
            <span className="truncate">{autoLabel}</span>
            {preference === 'auto' && <Check className="w-3 h-3 text-cyan-400 shrink-0" />}
          </button>
          <div className="grid grid-cols-2 gap-1">
            {SUPPORTED_LOCALES.map((loc) => {
              const isSelected = preference === loc;
              return (
                <button
                  key={loc}
                  type="button"
                  onClick={() => {
                    setPreference(loc);
                    onSelect?.();
                  }}
                  className={`text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-1 text-xs transition-colors ${
                    isSelected
                      ? 'bg-amber-500/15 text-amber-300 font-semibold border border-amber-500/35'
                      : 'bg-slate-800/70 hover:bg-slate-800 text-slate-200 border border-transparent'
                  }`}
                >
                  <span className="truncate">{LOCALE_NATIVE_NAMES[loc]}</span>
                  {isSelected && <Check className="w-3 h-3 text-amber-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'select') {
    return (
      <label
        title={t('language.title')}
        className={`relative inline-flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 border border-slate-700/60 text-slate-200 text-xs font-medium transition-colors ${className}`}
      >
        <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0 pointer-events-none" />
        <select
          aria-label={t('language.ariaLabel')}
          value={preference}
          onChange={(e) => setPreference(e.target.value as LocalePreference)}
          className="bg-transparent text-slate-200 text-xs font-medium pr-4 focus:outline-none cursor-pointer appearance-none"
        >
          <option value="auto" className="bg-slate-900 text-slate-100">
            {autoLabel}
          </option>
          {SUPPORTED_LOCALES.map((loc) => (
            <option key={loc} value={loc} className="bg-slate-900 text-slate-100">
              {LOCALE_NATIVE_NAMES[loc]}
            </option>
          ))}
        </select>
        <ChevronDown className="w-3 h-3 text-slate-400 pointer-events-none absolute right-2" />
      </label>
    );
  }

  return (
    <div className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        title={t('language.title')}
        aria-label={t('language.ariaLabel')}
        aria-expanded={isOpen}
        className={`${
          compact ? 'h-8 px-2 gap-1 rounded-lg' : 'h-9 px-2 sm:px-2.5 gap-1.5 rounded-xl'
        } bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/60 active:scale-95 transition-all flex items-center justify-center text-xs font-mono font-semibold shrink-0`}
      >
        <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <span>{LOCALE_SHORT_CODES[locale]}</span>
      </button>

      {isOpen && (
        <>
          <div onClick={() => setIsOpen(false)} className="fixed inset-0 z-40" />
          <div className="absolute right-0 mt-2 w-48 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1 z-50 text-xs">
            <button
              type="button"
              onClick={() => {
                setPreference('auto');
                setIsOpen(false);
              }}
              className={`w-full text-left px-3 py-2 hover:bg-slate-800 flex items-center justify-between gap-2 ${
                preference === 'auto' ? 'text-cyan-300 font-semibold' : 'text-slate-200'
              }`}
            >
              <span className="truncate">{autoLabel}</span>
              {preference === 'auto' && <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
            </button>
            <div className="h-[1px] bg-slate-800 my-1" />
            {SUPPORTED_LOCALES.map((loc) => {
              const isSelected = preference === loc;
              return (
                <button
                  key={loc}
                  type="button"
                  onClick={() => {
                    setPreference(loc);
                    setIsOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 hover:bg-slate-800 flex items-center justify-between gap-2 ${
                    isSelected ? 'text-amber-300 font-semibold' : 'text-slate-200'
                  }`}
                >
                  <span>{LOCALE_NATIVE_NAMES[loc]}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
