import type { SupportedLocale } from '../locale';
import type { BuiltinDocsMap } from './types';
import { BUILTIN_DOCS_EN, type BuiltinSymbolKey } from './en';
import { BUILTIN_DOCS_DE } from './de';
import { BUILTIN_DOCS_FR } from './fr';
import { BUILTIN_DOCS_ES } from './es';

export type { BuiltinDocEntry, BuiltinDocsMap } from './types';
export type { BuiltinSymbolKey } from './en';

export const BUILTIN_DOCS_BY_LOCALE: Record<SupportedLocale, BuiltinDocsMap<BuiltinSymbolKey>> = {
  en: BUILTIN_DOCS_EN,
  de: BUILTIN_DOCS_DE,
  fr: BUILTIN_DOCS_FR,
  es: BUILTIN_DOCS_ES
};
