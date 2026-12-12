import type { TranslationKey } from '../i18n';

export const THEME_STORAGE_KEY = 'webscad_theme';

export type ThemeId = 'amber-cyan' | 'cobalt-lime' | 'cyan-titanium';

export const DEFAULT_THEME_ID: ThemeId = 'amber-cyan';

export interface ThemeViewportPalette {
  sceneBg: number;
  gridCenter: number;
  gridLines: number;
  stlDefault: number;
  stlMetalness: number;
  stlRoughness: number;
  edgesColor: number;
}

export interface ThemeDefinition {
  id: ThemeId;
  nameKey: TranslationKey;
  themeColor: string;
  previewBg: string;
  accentPrimary: string;
  accentSecondary: string;
  iconPath: string;
  viewport: ThemeViewportPalette;
}

export const SUPPORTED_THEMES: readonly ThemeDefinition[] = [
  {
    id: 'amber-cyan',
    nameKey: 'theme.amberCyan.name',
    themeColor: '#0f172a',
    previewBg: '#0f172a',
    accentPrimary: '#f59e0b',
    accentSecondary: '#22d3ee',
    iconPath: 'icons/webscad-amber-cyan.png',
    viewport: {
      sceneBg: 0x0b0f19,
      gridCenter: 0xf59e0b,
      gridLines: 0x1e293b,
      stlDefault: 0xf59e0b,
      stlMetalness: 0.15,
      stlRoughness: 0.35,
      edgesColor: 0xb45309
    }
  },
  {
    id: 'cobalt-lime',
    nameKey: 'theme.cobaltLime.name',
    themeColor: '#0b1222',
    previewBg: '#0b1120',
    accentPrimary: '#84cc16',
    accentSecondary: '#38bdf8',
    iconPath: 'icons/webscad-cobalt-lime.png',
    viewport: {
      sceneBg: 0x080d18,
      gridCenter: 0x84cc16,
      gridLines: 0x1b2840,
      stlDefault: 0x84cc16,
      stlMetalness: 0.15,
      stlRoughness: 0.35,
      edgesColor: 0x4d7c0f
    }
  },
  {
    id: 'cyan-titanium',
    nameKey: 'theme.cyanTitanium.name',
    themeColor: '#0d121c',
    previewBg: '#0b1120',
    accentPrimary: '#cbd5e1',
    accentSecondary: '#22d3ee',
    iconPath: 'icons/webscad-cyan-titanium.png',
    viewport: {
      sceneBg: 0x080c14,
      gridCenter: 0x22d3ee,
      gridLines: 0x1e293b,
      stlDefault: 0xcbd5e1,
      stlMetalness: 0.25,
      stlRoughness: 0.32,
      edgesColor: 0x38bdf8
    }
  }
];

export function isThemeId(value: unknown): value is ThemeId {
  return value === 'amber-cyan' || value === 'cobalt-lime' || value === 'cyan-titanium';
}

export function getThemeById(id: ThemeId): ThemeDefinition {
  return SUPPORTED_THEMES.find((theme) => theme.id === id) ?? SUPPORTED_THEMES[0];
}

export function getThemeIconUrl(theme: ThemeDefinition): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedIcon = theme.iconPath.replace(/^\/+/, '');
  return `${normalizedBase}${normalizedIcon}`;
}

function readStoredThemeId(): ThemeId {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_THEME_ID;
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeId(raw) ? raw : DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

function writeStoredThemeId(themeId: ThemeId): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(THEME_STORAGE_KEY, themeId);
  } catch {
    // Ignore storage quota or private-browsing failures
  }
}

export function applyThemeToDocument(theme: ThemeDefinition): void {
  if (typeof document === 'undefined') return;

  if (document.documentElement) {
    document.documentElement.dataset.theme = theme.id;
  }

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeMeta && themeMeta.content !== theme.themeColor) {
    themeMeta.content = theme.themeColor;
  }

  const iconUrl = getThemeIconUrl(theme);
  const favicon =
    document.getElementById('app-favicon') ??
    document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (favicon instanceof HTMLLinkElement && favicon.getAttribute('href') !== iconUrl) {
    favicon.setAttribute('href', iconUrl);
  }

  const touchIcon =
    document.getElementById('app-apple-touch-icon') ??
    document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (touchIcon instanceof HTMLLinkElement && touchIcon.getAttribute('href') !== iconUrl) {
    touchIcon.setAttribute('href', iconUrl);
  }
}

const listeners = new Set<() => void>();

let currentThemeId: ThemeId = readStoredThemeId();
let currentSnapshot: ThemeDefinition = getThemeById(currentThemeId);

function updateSnapshotAndNotify(nextId: ThemeId): void {
  const nextTheme = getThemeById(nextId);
  applyThemeToDocument(nextTheme);
  if (currentThemeId === nextTheme.id && currentSnapshot === nextTheme) return;

  currentThemeId = nextTheme.id;
  currentSnapshot = nextTheme;
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore listener errors so remaining subscribers still update
    }
  });
}

// Apply stored theme immediately on module load
applyThemeToDocument(currentSnapshot);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === null || e.key === THEME_STORAGE_KEY) {
      updateSnapshotAndNotify(readStoredThemeId());
    }
  });
}

export function getThemeSnapshot(): ThemeDefinition {
  return currentSnapshot;
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setThemeId(themeId: ThemeId): void {
  const resolved = isThemeId(themeId) ? themeId : DEFAULT_THEME_ID;
  writeStoredThemeId(resolved);
  updateSnapshotAndNotify(resolved);
}
