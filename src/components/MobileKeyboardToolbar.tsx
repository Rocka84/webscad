import React from 'react';
import { Undo, Redo, ArrowRight, Sparkles, Search } from 'lucide-react';
import { useI18n } from '../i18n/useI18n';

interface MobileKeyboardToolbarProps {
  onInsert: (snippet: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onTab: () => void;
  onTriggerAutocomplete?: () => void;
  onOpenSearch?: () => void;
}

export const MobileKeyboardToolbar: React.FC<MobileKeyboardToolbarProps> = ({
  onInsert,
  onUndo,
  onRedo,
  onTab,
  onTriggerAutocomplete,
  onOpenSearch
}) => {
  const { t } = useI18n();
  const quickKeys = [
    { label: '{ }', insert: '{\n  \n}' },
    { label: '( )', insert: '()' },
    { label: '[ ]', insert: '[]' },
    { label: ';', insert: ';' },
    { label: '=', insert: ' = ' },
    { label: '"', insert: '""' },
    { label: ',', insert: ', ' },
    { label: '$fn', insert: '$fn = 50;' },
    { label: 'translate', insert: 'translate([0, 0, 0]) ' },
    { label: 'rotate', insert: 'rotate([0, 0, 0]) ' },
    { label: 'cube', insert: 'cube([10, 10, 10], center = true);' },
    { label: 'cylinder', insert: 'cylinder(h = 20, r = 10, center = true);' },
    { label: 'sphere', insert: 'sphere(r = 10);' },
    { label: 'diff', insert: 'difference() {\n  \n}' },
    { label: 'union', insert: 'union() {\n  \n}' },
    { label: 'module', insert: 'module my_shape() {\n  \n}' }
  ];

  return (
    <div className="flex items-center gap-1.5 px-2 py-1.5 bg-slate-900 border-t border-slate-800 overflow-x-auto no-scrollbar shadow-inner select-none shrink-0">
      {/* Undo / Redo */}
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          onUndo();
        }}
        className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-xs flex items-center justify-center shrink-0 active:bg-slate-600"
      >
        <Undo className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          onRedo();
        }}
        className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-xs flex items-center justify-center shrink-0 active:bg-slate-600"
      >
        <Redo className="w-3.5 h-3.5" />
      </button>

      {/* Tab / Indent */}
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          onTab();
        }}
        className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-mono text-xs flex items-center gap-1 shrink-0 active:bg-slate-600"
      >
        <ArrowRight className="w-3 h-3" />
        <span>{t('keyboard.tab')}</span>
      </button>

      {/* Autocomplete trigger */}
      {onTriggerAutocomplete && (
        <button
          type="button"
          title={t('keyboard.autocompleteTitle')}
          onPointerDown={(e) => {
            e.preventDefault();
            onTriggerAutocomplete();
          }}
          className="px-2.5 py-1 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 rounded text-xs flex items-center gap-1 shrink-0 active:bg-cyan-500/30"
        >
          <Sparkles className="w-3 h-3" />
          <span>{t('keyboard.autocomplete')}</span>
        </button>
      )}

      {/* Search & Replace trigger */}
      {onOpenSearch && (
        <button
          type="button"
          title={t('keyboard.searchTitle')}
          onClick={onOpenSearch}
          className="px-2.5 py-1 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 rounded text-xs flex items-center gap-1 shrink-0 active:bg-amber-500/30"
        >
          <Search className="w-3 h-3" />
          <span>{t('keyboard.search')}</span>
        </button>
      )}

      <div className="w-[1px] h-4 bg-slate-700 mx-1 shrink-0" />

      {/* Quick insertion chips */}
      {quickKeys.map((item, idx) => (
        <button
          key={idx}
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            onInsert(item.insert);
          }}
          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-amber-300 font-mono text-xs rounded border border-slate-700/60 shrink-0 active:bg-amber-500/20 active:border-amber-500/50"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
};
