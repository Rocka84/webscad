import {
  DEFAULT_LOCALE,
  INTL_LOCALE_MAP,
  LOCALE_NATIVE_NAMES,
  LOCALE_SHORT_CODES,
  LOCALE_STORAGE_KEY,
  LocalePreference,
  SUPPORTED_LOCALES,
  SupportedLocale,
  detectBrowserLocale,
  isLocalePreference,
  isSupportedLocale,
  matchSupportedLocale,
  readLocalePreference,
  resolveLocale,
  writeLocalePreference
} from './locale';
import { en, type TranslationDictionary, type TranslationKey } from './locales/en';
import { de } from './locales/de';
import { fr } from './locales/fr';
import { es } from './locales/es';

export {
  DEFAULT_LOCALE,
  INTL_LOCALE_MAP,
  LOCALE_NATIVE_NAMES,
  LOCALE_SHORT_CODES,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  detectBrowserLocale,
  isLocalePreference,
  isSupportedLocale,
  matchSupportedLocale,
  readLocalePreference,
  resolveLocale,
  writeLocalePreference
};
export type { LocalePreference, SupportedLocale, TranslationDictionary, TranslationKey };

export const TRANSLATIONS: Record<SupportedLocale, TranslationDictionary> = {
  en,
  de,
  fr,
  es
};

export interface LocaleSnapshot {
  preference: LocalePreference;
  locale: SupportedLocale;
  browserLocale: SupportedLocale;
  intlLocale: string;
}

const listeners = new Set<() => void>();

let currentPreference: LocalePreference = readLocalePreference();
let currentBrowserLocale: SupportedLocale = detectBrowserLocale();
let currentLocale: SupportedLocale =
  currentPreference === 'auto' ? currentBrowserLocale : currentPreference;

let currentSnapshot: LocaleSnapshot = Object.freeze({
  preference: currentPreference,
  locale: currentLocale,
  browserLocale: currentBrowserLocale,
  intlLocale: INTL_LOCALE_MAP[currentLocale]
});

function syncDocumentLang(locale: SupportedLocale): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    if (document.documentElement.lang !== locale) {
      document.documentElement.lang = locale;
    }
  }
}

function updateSnapshotAndNotify(): void {
  const nextBrowserLocale = detectBrowserLocale();
  const nextLocale: SupportedLocale =
    currentPreference === 'auto' ? nextBrowserLocale : currentPreference;

  const changed =
    currentSnapshot.preference !== currentPreference ||
    currentSnapshot.locale !== nextLocale ||
    currentSnapshot.browserLocale !== nextBrowserLocale;

  currentBrowserLocale = nextBrowserLocale;
  currentLocale = nextLocale;
  syncDocumentLang(currentLocale);

  if (!changed) return;

  currentSnapshot = Object.freeze({
    preference: currentPreference,
    locale: currentLocale,
    browserLocale: currentBrowserLocale,
    intlLocale: INTL_LOCALE_MAP[currentLocale]
  });

  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore listener errors so remaining subscribers still update
    }
  });
}

// Initial sync of <html lang="...">
syncDocumentLang(currentLocale);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === null || e.key === LOCALE_STORAGE_KEY) {
      currentPreference = readLocalePreference();
      updateSnapshotAndNotify();
    }
  });

  window.addEventListener('languagechange', () => {
    updateSnapshotAndNotify();
  });
}

export function getLocalePreference(): LocalePreference {
  return currentPreference;
}

export function getCurrentLocale(): SupportedLocale {
  return currentLocale;
}

export function getBrowserDetectedLocale(): SupportedLocale {
  return currentBrowserLocale;
}

export function getIntlLocale(locale: SupportedLocale = currentLocale): string {
  return INTL_LOCALE_MAP[locale] || INTL_LOCALE_MAP[DEFAULT_LOCALE];
}

export function setLocalePreference(nextPref: LocalePreference): void {
  const normalized: LocalePreference = isLocalePreference(nextPref) ? nextPref : 'auto';
  currentPreference = normalized;
  writeLocalePreference(normalized);
  updateSnapshotAndNotify();
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLocaleSnapshot(): LocaleSnapshot {
  return currentSnapshot;
}

export function interpolate(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, token) =>
    Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : match
  );
}

export function t(
  key: TranslationKey,
  params?: Record<string, string | number>,
  locale: SupportedLocale = currentLocale
): string {
  const dict = TRANSLATIONS[locale] || TRANSLATIONS[DEFAULT_LOCALE];
  const raw = dict[key] ?? TRANSLATIONS[DEFAULT_LOCALE][key] ?? key;
  return interpolate(raw, params);
}

export function tPlural(
  count: number,
  oneKey: TranslationKey,
  otherKey: TranslationKey,
  params?: Record<string, string | number>,
  locale: SupportedLocale = currentLocale
): string {
  const key = count === 1 ? oneKey : otherKey;
  return t(key, { count, ...params }, locale);
}

export function formatRelativeTime(
  ts: number,
  locale: SupportedLocale = currentLocale
): string {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return t('time.justNow', undefined, locale);
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t('time.minutesAgo', { count: diffMin }, locale);
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return t('time.hoursAgo', { count: diffHours }, locale);
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return t('time.daysAgo', { count: diffDays }, locale);
  return new Date(ts).toLocaleDateString(getIntlLocale(locale));
}

export function formatDateShort(
  tsOrIso?: number | string,
  locale: SupportedLocale = currentLocale,
  includeYear = false
): string {
  if (tsOrIso === undefined || tsOrIso === null || tsOrIso === '') return '';
  const date = typeof tsOrIso === 'number' ? new Date(tsOrIso) : new Date(tsOrIso);
  if (Number.isNaN(date.getTime())) return '';
  const intl = getIntlLocale(locale);
  if (includeYear) {
    return date.toLocaleString(intl);
  }
  return date.toLocaleString(intl, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatTimeShort(
  ts: number,
  locale: SupportedLocale = currentLocale
): string {
  return new Date(ts).toLocaleTimeString(getIntlLocale(locale), {
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function getDefaultBlankScad(locale: SupportedLocale = currentLocale): string {
  const comment = t('common.defaultBlankScadComment', undefined, locale);
  return `${comment}\n$fn = 40;\n\ncube([20, 20, 20], center = true);\n`;
}
