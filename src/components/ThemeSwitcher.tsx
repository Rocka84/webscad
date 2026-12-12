import React from 'react';
import { Palette, Check } from 'lucide-react';
import { useI18n } from '../i18n/useI18n';
import { useTheme } from '../hooks/useTheme';
import { getThemeIconUrl } from '../services/theme';

interface ThemeSwitcherProps {
  className?: string;
  onSelect?: () => void;
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  className = '',
  onSelect
}) => {
  const { t } = useI18n();
  const { themeId, themes, setThemeId } = useTheme();

  return (
    <div className={className} role="group" aria-label={t('theme.ariaLabel')}>
      <div className="px-3 pt-0.5 pb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        <span className="flex items-center gap-1.5">
          <Palette className="w-3 h-3 text-amber-400 shrink-0" />
          <span>{t('theme.title')}</span>
        </span>
      </div>
      <div className="px-2 pb-1 space-y-1">
        {themes.map((item) => {
          const isSelected = themeId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setThemeId(item.id);
                onSelect?.();
              }}
              aria-pressed={isSelected}
              className={`w-full text-left px-2 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs transition-colors ${
                isSelected
                  ? 'bg-amber-500/15 text-amber-200 border border-amber-500/35'
                  : 'bg-slate-800/70 hover:bg-slate-800 text-slate-200 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <img
                  src={getThemeIconUrl(item)}
                  alt=""
                  draggable={false}
                  className="w-7 h-7 rounded-lg object-cover ring-1 ring-white/10 shrink-0"
                />
                <span className="font-semibold leading-tight truncate">{t(item.nameKey)}</span>
              </span>

              <span className="flex items-center gap-1.5 shrink-0">
                <span className="flex items-center gap-1">
                  <span
                    className="w-2.5 h-2.5 rounded-full ring-1 ring-white/20"
                    style={{ backgroundColor: item.accentSecondary }}
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-full ring-1 ring-white/20"
                    style={{ backgroundColor: item.accentPrimary }}
                  />
                </span>
                {isSelected && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
