import { useMemo, useSyncExternalStore } from 'react';
import {
  SUPPORTED_THEMES,
  ThemeDefinition,
  ThemeId,
  getThemeSnapshot,
  setThemeId,
  subscribeTheme
} from '../services/theme';

export interface ThemeHookValue {
  themeId: ThemeId;
  theme: ThemeDefinition;
  themes: readonly ThemeDefinition[];
  setThemeId: (themeId: ThemeId) => void;
}

export function useTheme(): ThemeHookValue {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getThemeSnapshot
  );

  return useMemo(
    () => ({
      themeId: theme.id,
      theme,
      themes: SUPPORTED_THEMES,
      setThemeId
    }),
    [theme]
  );
}
