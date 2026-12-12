import { useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  TranslationKey,
  getLocaleSnapshot,
  setLocalePreference,
  subscribeLocale,
  t as translate,
  tPlural as translatePlural
} from './index';
import type { LocalePreference, SupportedLocale } from './locale';

export interface I18nHookValue {
  locale: SupportedLocale;
  preference: LocalePreference;
  browserLocale: SupportedLocale;
  intlLocale: string;
  setPreference: (pref: LocalePreference) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  tPlural: (
    count: number,
    oneKey: TranslationKey,
    otherKey: TranslationKey,
    params?: Record<string, string | number>
  ) => string;
}

export function useI18n(): I18nHookValue {
  const snapshot = useSyncExternalStore(
    subscribeLocale,
    getLocaleSnapshot,
    getLocaleSnapshot
  );

  const tBound = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(key, params, snapshot.locale),
    [snapshot.locale]
  );

  const tPluralBound = useCallback(
    (
      count: number,
      oneKey: TranslationKey,
      otherKey: TranslationKey,
      params?: Record<string, string | number>
    ) => translatePlural(count, oneKey, otherKey, params, snapshot.locale),
    [snapshot.locale]
  );

  return useMemo(
    () => ({
      locale: snapshot.locale,
      preference: snapshot.preference,
      browserLocale: snapshot.browserLocale,
      intlLocale: snapshot.intlLocale,
      setPreference: setLocalePreference,
      t: tBound,
      tPlural: tPluralBound
    }),
    [snapshot.locale, snapshot.preference, snapshot.browserLocale, snapshot.intlLocale, tBound, tPluralBound]
  );
}
