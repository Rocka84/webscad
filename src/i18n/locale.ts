export const SUPPORTED_LOCALES = ['en', 'de', 'fr', 'es'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export type LocalePreference = 'auto' | SupportedLocale;

export const DEFAULT_LOCALE: SupportedLocale = 'en';
export const LOCALE_STORAGE_KEY = 'webscad_language';

export const LOCALE_NATIVE_NAMES: Record<SupportedLocale, string> = {
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español'
};

export const LOCALE_SHORT_CODES: Record<SupportedLocale, string> = {
  en: 'EN',
  de: 'DE',
  fr: 'FR',
  es: 'ES'
};

export const INTL_LOCALE_MAP: Record<SupportedLocale, string> = {
  en: 'en-US',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES'
};

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function isLocalePreference(value: unknown): value is LocalePreference {
  return value === 'auto' || isSupportedLocale(value);
}

/**
 * Matches a BCP-47 language tag (e.g. "de-AT", "fr_CA", "es-419") against WebSCAD's supported locales.
 */
export function matchSupportedLocale(tag: string | null | undefined): SupportedLocale | null {
  if (!tag || typeof tag !== 'string') return null;
  const normalized = tag.trim().toLowerCase().replace(/_/g, '-');
  if (!normalized) return null;
  const primary = normalized.split('-')[0];
  return isSupportedLocale(primary) ? primary : null;
}

/**
 * Detects the best supported locale from browser language preferences, defaulting to `'en'`.
 */
export function detectBrowserLocale(
  languages?: readonly string[] | null,
  fallbackLanguage?: string | null
): SupportedLocale {
  const candidates: string[] = [];

  if (languages !== undefined && languages !== null) {
    for (const lang of languages) {
      if (typeof lang === 'string' && lang.trim()) candidates.push(lang);
    }
  } else if (typeof navigator !== 'undefined' && Array.isArray(navigator.languages)) {
    for (const lang of navigator.languages) {
      if (typeof lang === 'string' && lang.trim()) candidates.push(lang);
    }
  }

  const fb =
    fallbackLanguage !== undefined
      ? fallbackLanguage
      : typeof navigator !== 'undefined'
      ? navigator.language
      : null;
  if (typeof fb === 'string' && fb.trim()) {
    candidates.push(fb);
  }

  for (const candidate of candidates) {
    const matched = matchSupportedLocale(candidate);
    if (matched) return matched;
  }

  return DEFAULT_LOCALE;
}

export function readLocalePreference(storage?: Pick<Storage, 'getItem'> | null): LocalePreference {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
    if (!target) return 'auto';
    const raw = target.getItem(LOCALE_STORAGE_KEY);
    return isLocalePreference(raw) ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

export function writeLocalePreference(
  pref: LocalePreference,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null
): void {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
    if (!target) return;
    target.setItem(LOCALE_STORAGE_KEY, pref);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function resolveLocale(
  pref: LocalePreference,
  languages?: readonly string[] | null,
  fallbackLanguage?: string | null
): SupportedLocale {
  if (isSupportedLocale(pref)) return pref;
  return detectBrowserLocale(languages, fallbackLanguage);
}
