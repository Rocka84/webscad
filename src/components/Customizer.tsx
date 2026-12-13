import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Sliders,
  RefreshCw,
  Bookmark,
  Plus,
  Trash2,
  Save,
  Download,
  Upload,
  ChevronDown,
  ChevronRight,
  Check,
  Search,
  X,
  RotateCcw,
  Loader2,
  FileJson,
  ChevronsUpDown
} from 'lucide-react';
import { OpenScadParamSchema } from '../services/openscad';
import { useI18n } from '../i18n/useI18n';

export interface OpenScadPresetJson {
  fileFormatVersion: string;
  parameterSets: Record<string, Record<string, string>>;
}

interface CustomizerProps {
  paramDefs: OpenScadParamSchema[];
  isLoadingParams: boolean;
  isRendering?: boolean;
  isWasmReady?: boolean;
  projectName: string;
  companionJsonPath?: string;
  autoRender: boolean;
  onAutoRenderChange: (enabled: boolean) => void;
  hasUnrenderedChanges?: boolean;
  onRender: (overrideParamValues?: Record<string, string>) => void;
  onExportSTL?: () => void;
  parameterSets: Record<string, Record<string, string>>;
  onParameterSetsChange: (newSets: Record<string, Record<string, string>>) => void;
  activeProfile: string;
  onActiveProfileChange: (profileName: string) => void;
  activeParamValues: Record<string, string>;
  onActiveParamValuesChange: (values: Record<string, string>, trigger?: CustomizerChangeTrigger) => void;
  onDeferAutoRender?: () => void;
  isCustomizerMode?: boolean;
}

export const DESIGN_DEFAULTS_ID = '__design_defaults__';
const DEFAULT_GROUP_KEY = '__parameters__';

export type CustomizerChangeTrigger =
  | 'immediate'
  | 'control'
  | 'slider'
  | 'input'
  | 'hold'
  | 'none';

export const CUSTOMIZER_AUTO_RENDER_STORAGE_KEY = 'webscad_customizer_auto_render';

export const CUSTOMIZER_DEBOUNCE_MS: Record<
  Exclude<CustomizerChangeTrigger, 'none' | 'hold'>,
  number
> = {
  immediate: 0,
  control: 1200,
  slider: 1200,
  input: 1400
};

export const CUSTOMIZER_MAX_ADAPTIVE_DEBOUNCE_MS = 2000;

/**
 * Computes an input-type-aware debounce delay so fast multi-parameter edits can settle
 * before triggering a render, scaling smoothly up to 2000 ms for heavier models.
 */
export function computeCustomizerDebounceMs(
  trigger: Exclude<CustomizerChangeTrigger, 'none' | 'hold'>,
  lastRenderDurationMs?: number
): number {
  const base = CUSTOMIZER_DEBOUNCE_MS[trigger];
  if (base === 0) return 0;
  if (
    lastRenderDurationMs === undefined ||
    !Number.isFinite(lastRenderDurationMs) ||
    lastRenderDurationMs <= 0
  ) {
    return base;
  }
  const adaptive = Math.round(lastRenderDurationMs * 0.8);
  return Math.min(CUSTOMIZER_MAX_ADAPTIVE_DEBOUNCE_MS, Math.max(base, adaptive));
}

export function readCustomizerAutoRenderPreference(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
    if (!targetStorage) return true;
    const raw = targetStorage.getItem(CUSTOMIZER_AUTO_RENDER_STORAGE_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

/**
 * Formats an OpenSCAD variable identifier for Customizer display by replacing `_` with spaces
 * (matching OpenSCAD Desktop Customizer behavior) while keeping the raw identifier for presets.
 */
export function formatParamDisplayName(name: string): string {
  const formatted = name.replace(/_/g, ' ').trim();
  return formatted || name;
}

/**
 * Serializes a JS value into OpenSCAD parameterSet JSON string format
 */
export function serializeParamValue(param: OpenScadParamSchema, val: unknown): string {
  if (param.type === 'boolean') {
    return val ? 'true' : 'false';
  }
  if (param.type === 'number' && Array.isArray(val)) {
    return `[${val.join(', ')}]`;
  }
  if (param.type === 'string') {
    return String(val ?? '');
  }
  return String(val ?? 0);
}

/**
 * Computes the effective typed JS value for a parameter given active string overrides
 */
export function parseEffectiveValue(
  param: OpenScadParamSchema,
  activeParamValues: Record<string, string>
): number | string | boolean | number[] {
  if (!(param.name in activeParamValues)) {
    return param.initial;
  }

  const raw = String(activeParamValues[param.name]);

  if (param.type === 'boolean') {
    return raw.trim() === 'true';
  }

  if (param.type === 'number' && Array.isArray(param.initial)) {
    try {
      const parsed = JSON.parse(raw);
      if (
        Array.isArray(parsed) &&
        parsed.length === param.initial.length &&
        parsed.every((n) => typeof n === 'number' && Number.isFinite(n))
      ) {
        return parsed;
      }
    } catch {
      // Fallback to initial vector below
    }
    return param.initial;
  }

  if (param.type === 'number') {
    const n = Number(raw);
    return !Number.isNaN(n) && raw.trim() !== '' ? n : (param.initial as number);
  }

  // String parameter: OpenSCAD JSON stores strings unquoted; strip outer quotes defensively if present
  if (
    raw.length >= 2 &&
    raw.startsWith('"') &&
    raw.endsWith('"') &&
    !param.options?.some((o) => String(o.value) === raw)
  ) {
    return raw.slice(1, -1);
  }
  return raw;
}

/**
 * Builds a complete OpenSCAD parameterSet map, preserving any legacy keys in existingSet
 */
function buildFullProfileSnapshot(
  paramDefs: OpenScadParamSchema[],
  activeParamValues: Record<string, string>,
  existingSet?: Record<string, string>
): Record<string, string> {
  const snapshot: Record<string, string> = existingSet ? { ...existingSet } : {};
  for (const param of paramDefs) {
    if ((param.group || '').toLowerCase() === 'hidden') continue;
    const effective = parseEffectiveValue(param, activeParamValues);
    snapshot[param.name] = serializeParamValue(param, effective);
  }
  return snapshot;
}

export const Customizer: React.FC<CustomizerProps> = ({
  paramDefs,
  isLoadingParams,
  isRendering = false,
  isWasmReady = true,
  projectName,
  companionJsonPath,
  autoRender,
  onAutoRenderChange,
  hasUnrenderedChanges = false,
  onRender,
  onExportSTL,
  parameterSets,
  onParameterSetsChange,
  activeProfile,
  onActiveProfileChange,
  activeParamValues,
  onActiveParamValuesChange,
  onDeferAutoRender,
  isCustomizerMode = false
}) => {
  const { t, tPlural } = useI18n();
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [newProfileName, setNewProfileName] = useState('');
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const jsonInputRef = useRef<HTMLInputElement>(null);
  const activeSliderDragRef = useRef(false);
  const sliderChangedDuringDragRef = useRef(false);
  const latestSliderValuesRef = useRef<Record<string, string> | null>(null);
  const onActiveParamValuesChangeRef = useRef(onActiveParamValuesChange);
  onActiveParamValuesChangeRef.current = onActiveParamValuesChange;
  const onDeferAutoRenderRef = useRef(onDeferAutoRender);
  onDeferAutoRenderRef.current = onDeferAutoRender;

  const finishSliderDrag = useCallback(() => {
    if (!activeSliderDragRef.current) return;
    activeSliderDragRef.current = false;
    window.removeEventListener('pointerup', finishSliderDrag);
    window.removeEventListener('pointercancel', finishSliderDrag);
    if (sliderChangedDuringDragRef.current && latestSliderValuesRef.current) {
      const committed = latestSliderValuesRef.current;
      sliderChangedDuringDragRef.current = false;
      latestSliderValuesRef.current = null;
      onActiveParamValuesChangeRef.current(committed, 'slider');
    } else {
      sliderChangedDuringDragRef.current = false;
      latestSliderValuesRef.current = null;
    }
  }, []);

  const startSliderDrag = useCallback(() => {
    activeSliderDragRef.current = true;
    sliderChangedDuringDragRef.current = false;
    latestSliderValuesRef.current = null;
    onDeferAutoRenderRef.current?.();
    window.addEventListener('pointerup', finishSliderDrag, { once: true });
    window.addEventListener('pointercancel', finishSliderDrag, { once: true });
  }, [finishSliderDrag]);

  useEffect(() => {
    return () => {
      window.removeEventListener('pointerup', finishSliderDrag);
      window.removeEventListener('pointercancel', finishSliderDrag);
    };
  }, [finishSliderDrag]);

  // Filter out [Hidden] parameters defensively
  const visibleParams = useMemo(
    () => paramDefs.filter((p) => (p.group || '').toLowerCase() !== 'hidden'),
    [paramDefs]
  );

  // Ordered unique groups
  const groups = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const p of visibleParams) {
      const g = p.group || DEFAULT_GROUP_KEY;
      if (!seen.has(g)) {
        seen.add(g);
        list.push(g);
      }
    }
    return list;
  }, [visibleParams]);

  // Reset collapsed groups whenever parameter schema changes for a file
  useEffect(() => {
    setSearchQuery('');
    if (groups.length > 4) {
      const initialCollapsed: Record<string, boolean> = {};
      groups.forEach((g, idx) => {
        if (idx > 0) initialCollapsed[g] = true;
      });
      setCollapsedGroups(initialCollapsed);
    } else {
      setCollapsedGroups({});
    }
  }, [paramDefs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Filtered & grouped parameters
  const filteredGroupedParams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const grouped: Record<string, OpenScadParamSchema[]> = {};
    for (const p of visibleParams) {
      const g = p.group || DEFAULT_GROUP_KEY;
      const groupDisplay = g === DEFAULT_GROUP_KEY ? t('customizer.defaultGroup') : g;
      const displayName = formatParamDisplayName(p.name);
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !displayName.toLowerCase().includes(q) &&
        !(p.caption || '').toLowerCase().includes(q) &&
        !g.toLowerCase().includes(q) &&
        !groupDisplay.toLowerCase().includes(q)
      ) {
        continue;
      }
      if (!grouped[g]) grouped[g] = [];
      grouped[g].push(p);
    }
    return grouped;
  }, [visibleParams, searchQuery, t]);

  // Determine whether current activeParamValues differs from the selected profile
  const isProfileModified = useMemo(() => {
    if (activeProfile === DESIGN_DEFAULTS_ID) return false;
    const savedSet = parameterSets[activeProfile];
    if (!savedSet) return false;
    for (const p of visibleParams) {
      const curStr = serializeParamValue(p, parseEffectiveValue(p, activeParamValues));
      const savedHasKey = p.name in savedSet;
      if (savedHasKey) {
        const savedStr = serializeParamValue(p, parseEffectiveValue(p, savedSet));
        if (curStr !== savedStr) return true;
      } else if (p.name in activeParamValues) {
        const defaultStr = serializeParamValue(p, p.initial);
        if (curStr !== defaultStr) return true;
      }
    }
    return false;
  }, [activeProfile, parameterSets, visibleParams, activeParamValues]);

  // Handle single param edit from UI (non-destructive: never edits .scad source!)
  const handleParamChange = (
    param: OpenScadParamSchema,
    newVal: number | string | boolean | number[],
    trigger: CustomizerChangeTrigger = 'input'
  ) => {
    const serialized = serializeParamValue(param, newVal);
    const nextValues = {
      ...activeParamValues,
      [param.name]: serialized
    };
    onActiveParamValuesChange(nextValues, trigger);
  };

  // Reset single param back to Design Default
  const handleResetParam = (param: OpenScadParamSchema) => {
    const nextValues = { ...activeParamValues };
    if (activeProfile === DESIGN_DEFAULTS_ID) {
      delete nextValues[param.name];
    } else {
      nextValues[param.name] = serializeParamValue(param, param.initial);
    }
    onActiveParamValuesChange(nextValues, 'control');
  };

  // Switch Profile
  const handleSelectProfile = (profileName: string) => {
    onActiveProfileChange(profileName);

    if (profileName === DESIGN_DEFAULTS_ID) {
      onActiveParamValuesChange({}, 'immediate');
    } else if (parameterSets[profileName]) {
      onActiveParamValuesChange({ ...parameterSets[profileName] }, 'immediate');
    }
  };

  // Save current values into active profile
  const handleSaveProfile = () => {
    if (activeProfile === DESIGN_DEFAULTS_ID) {
      setIsCreatingProfile(true);
      return;
    }

    const updated = {
      ...parameterSets,
      [activeProfile]: buildFullProfileSnapshot(
        visibleParams,
        activeParamValues,
        parameterSets[activeProfile]
      )
    };
    onParameterSetsChange(updated);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1500);
  };

  // Create new profile
  const handleCreateProfile = () => {
    const name = newProfileName.trim();
    if (!name) return;

    const snapshot = buildFullProfileSnapshot(visibleParams, activeParamValues);
    const updated = {
      ...parameterSets,
      [name]: snapshot
    };
    onParameterSetsChange(updated);
    onActiveProfileChange(name);
    onActiveParamValuesChange(snapshot, 'none');
    setNewProfileName('');
    setIsCreatingProfile(false);
  };

  // Delete profile
  const handleDeleteProfile = () => {
    if (activeProfile === DESIGN_DEFAULTS_ID) return;
    if (confirm(t('customizer.deleteProfileConfirm', { name: activeProfile }))) {
      const next = { ...parameterSets };
      delete next[activeProfile];
      onParameterSetsChange(next);
      handleSelectProfile(DESIGN_DEFAULTS_ID);
    }
  };

  // Export JSON (OpenSCAD compatible)
  const handleExportJson = () => {
    const exportData: OpenScadPresetJson = {
      fileFormatVersion: '1',
      parameterSets: { ...parameterSets }
    };

    const jsonStr = JSON.stringify(exportData, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Import JSON
  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = (event.target?.result as string) || '';
        const parsed = JSON.parse(text.replace(/^\uFEFF/, '')) as OpenScadPresetJson;
        if (parsed && typeof parsed.parameterSets === 'object') {
          const merged = { ...parameterSets, ...parsed.parameterSets };
          onParameterSetsChange(merged);
          const firstKey = Object.keys(parsed.parameterSets)[0];
          if (firstKey) {
            onActiveProfileChange(firstKey);
            onActiveParamValuesChange({ ...merged[firstKey] }, 'immediate');
          }
        } else {
          alert(t('customizer.invalidJsonError'));
        }
      } catch (err: any) {
        alert(t('customizer.jsonReadError', { error: err.message }));
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const toggleGroup = (g: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [g]: !prev[g] }));
  };

  const allCollapsed = groups.length > 0 && groups.every((g) => Boolean(collapsedGroups[g]));
  const toggleAllGroups = () => {
    if (allCollapsed) {
      setCollapsedGroups({});
    } else {
      const next: Record<string, boolean> = {};
      groups.forEach((g) => {
        next[g] = true;
      });
      setCollapsedGroups(next);
    }
  };

  const profileKeys = Object.keys(parameterSets);
  const modifiedCount = useMemo(() => {
    let count = 0;
    for (const p of visibleParams) {
      if (p.name in activeParamValues) {
        const cur = serializeParamValue(p, parseEffectiveValue(p, activeParamValues));
        const def = serializeParamValue(p, p.initial);
        if (cur !== def) count++;
      }
    }
    return count;
  }, [visibleParams, activeParamValues]);

  return (
    <div className="flex flex-col h-full bg-slate-900 overflow-y-auto p-3 sm:p-4 gap-3">
      {/* Hidden file input for importing JSON presets */}
      {!isCustomizerMode && (
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json"
          onChange={handleImportJson}
          className="hidden"
        />
      )}

      {/* Customizer Header */}
      <div className="flex flex-wrap items-center justify-between pb-2.5 border-b border-slate-800 shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sliders className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-amber-400 font-semibold text-sm truncate">{t('customizer.title')}</span>
          {visibleParams.length > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/70 shrink-0">
              {visibleParams.length}
            </span>
          )}
          {modifiedCount > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0">
              {t('customizer.modifiedCount', { count: modifiedCount })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          {isCustomizerMode && modifiedCount > 0 && (
            <button
              type="button"
              onClick={() => handleSelectProfile(DESIGN_DEFAULTS_ID)}
              title={t('customizer.resetAllTitle')}
              className="px-2.5 py-1.5 text-xs rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-slate-100 border border-slate-700/70 flex items-center gap-1.5 active:scale-95 transition-all font-medium shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('customizer.resetAll')}</span>
            </button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={autoRender}
            onClick={() => onAutoRenderChange(!autoRender)}
            title={
              autoRender
                ? t('customizer.autoRenderOnTitle')
                : t('customizer.autoRenderOffTitle')
            }
            className={`px-2.5 py-1.5 text-xs rounded-xl flex items-center gap-1.5 active:scale-95 transition-all font-medium shrink-0 border ${
              autoRender
                ? 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border-cyan-500/40'
                : 'bg-slate-800/90 hover:bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-6 h-3.5 rounded-full p-0.5 transition-colors flex items-center ${
                autoRender ? 'bg-cyan-400 justify-end' : 'bg-slate-600 justify-start'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-slate-950 shadow-sm block" />
            </span>
            <span>{t('customizer.autoRender')}</span>
          </button>
          {onExportSTL && (
            <button
              type="button"
              onClick={() => {
                onExportSTL();
              }}
              disabled={isRendering || !isWasmReady}
              title={t('customizer.exportStlTitle')}
              className={`px-2.5 py-1.5 text-xs rounded-xl flex items-center gap-1.5 active:scale-95 transition-all font-bold shrink-0 ${
                isRendering || !isWasmReady
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-md shadow-emerald-500/20'
              }`}
            >
              {isRendering ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{t('customizer.stl')}</span>
            </button>
          )}
          <button
            type="button"
            disabled={!isWasmReady}
            onClick={() => {
              onRender(activeParamValues);
            }}
            className={`relative px-3 py-1.5 text-xs rounded-xl flex items-center gap-1.5 active:scale-95 transition-all font-semibold shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
              !autoRender && hasUnrenderedChanges
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20'
                : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40'
            }`}
          >
            {autoRender && hasUnrenderedChanges && !isRendering && (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse shrink-0"
              />
            )}
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRendering || isLoadingParams ? 'animate-spin' : ''}`}
            />
            <span>{t('customizer.reRender')}</span>
          </button>
        </div>
      </div>

      {/* Profile / Preset Toolbar (OpenSCAD Compatible) */}
      {(!isCustomizerMode || profileKeys.length > 0) && (
        <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-2xl flex flex-col gap-2.5 shadow-sm shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-slate-300 font-medium text-xs min-w-0">
              <Bookmark className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{t('customizer.profiles')}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400">
                {profileKeys.length}
              </span>
              {!isCustomizerMode && companionJsonPath && (
                <span
                  title={t('customizer.loadedFromTitle', { path: companionJsonPath })}
                  className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-300 border border-purple-500/20 truncate max-w-[190px]"
                >
                  <FileJson className="w-3 h-3 shrink-0" />
                  <span className="truncate">{companionJsonPath}</span>
                </span>
              )}
            </div>

            {!isCustomizerMode && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => jsonInputRef.current?.click()}
                  title={t('customizer.importJsonTitle')}
                  className="p-1.5 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg transition-colors text-[11px] flex items-center gap-1"
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={handleExportJson}
                  title={t('customizer.exportJsonTitle')}
                  className="p-1.5 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg transition-colors text-[11px] flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Profile Selector & Actions */}
          <div className="flex items-center gap-1.5">
            <select
              value={activeProfile}
              onChange={(e) => handleSelectProfile(e.target.value)}
              className="flex-1 min-w-0 bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-xl px-2.5 py-2 focus:outline-none focus:border-amber-500 font-medium truncate"
            >
              <option value={DESIGN_DEFAULTS_ID}>{t('customizer.designDefaults')}</option>
              {profileKeys.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            {/* New Profile Button */}
            {!isCustomizerMode && (
              <button
                onClick={() => setIsCreatingProfile(true)}
                title={t('customizer.newProfileTitle')}
                className="p-2 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-xl active:scale-95 transition-transform shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}

            {/* Save Profile Button */}
            {!isCustomizerMode && activeProfile !== DESIGN_DEFAULTS_ID && (
              <button
                onClick={handleSaveProfile}
                title={t('customizer.saveProfileTitle')}
                className={`rounded-xl transition-all active:scale-95 shrink-0 flex items-center gap-1 ${
                  justSaved
                    ? 'px-2.5 py-2 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-semibold'
                    : isProfileModified
                    ? 'px-2.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-sm shadow-amber-500/20'
                    : 'p-2 bg-slate-800 hover:bg-slate-700 text-slate-300'
                }`}
              >
                {justSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('common.saved')}</span>
                  </>
                ) : isProfileModified ? (
                  <>
                    <Save className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('common.save')}</span>
                  </>
                ) : (
                  <Save className="w-4 h-4" />
                )}
              </button>
            )}

            {/* Delete Profile Button */}
            {!isCustomizerMode && activeProfile !== DESIGN_DEFAULTS_ID && (
              <button
                onClick={handleDeleteProfile}
                title={t('customizer.deleteProfileTitle')}
                className="p-2 bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 rounded-xl active:scale-95 transition-transform shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Create Profile Inline Input */}
          {!isCustomizerMode && isCreatingProfile && (
            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/80">
              <input
                type="text"
                placeholder={t('customizer.newProfilePlaceholder')}
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateProfile()}
                autoFocus
                className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-slate-200 text-xs focus:outline-none focus:border-amber-500"
              />
              <button
                onClick={handleCreateProfile}
                disabled={!newProfileName.trim()}
                className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 text-slate-950 font-bold rounded-xl text-xs transition-colors shrink-0"
              >
                {t('common.save')}
              </button>
              <button
                onClick={() => {
                  setIsCreatingProfile(false);
                  setNewProfileName('');
                }}
                className="px-2 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-xl text-xs shrink-0"
              >
                {t('common.cancel')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Parameter Search & Expand/Collapse Bar */}
      {visibleParams.length > 8 && (
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder={t('customizer.searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-950/80 text-xs text-slate-100 pl-8 pr-7 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-amber-500"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {groups.length > 1 && (
            <button
              type="button"
              onClick={toggleAllGroups}
              title={allCollapsed ? t('customizer.expandAllTitle') : t('customizer.collapseAllTitle')}
              className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs flex items-center gap-1 shrink-0 transition-colors"
            >
              <ChevronsUpDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {allCollapsed ? t('customizer.expandAll') : t('customizer.collapseAll')}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Parameter List */}
      {isLoadingParams && visibleParams.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-xs flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
          <span>{t('customizer.loadingParams')}</span>
        </div>
      ) : visibleParams.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-xs flex flex-col items-center gap-3">
          <Sliders className="w-8 h-8 text-slate-600" />
          <p>{t('customizer.noParamsTitle')}</p>
          {isCustomizerMode ? (
            <p className="max-w-xs text-slate-500">{t('customizer.noParamsCustomizerMode')}</p>
          ) : (
            <p className="max-w-xs text-slate-500">
              {t('customizer.noParamsHintBefore')}{' '}
              <code className="text-amber-400">length = 40; // [10:100]</code>{' '}
              {t('customizer.noParamsHintOr')}{' '}
              <code className="text-amber-400">part = "box"; // [box, lid]</code>
              {t('customizer.noParamsHintAfter')}
            </p>
          )}
        </div>
      ) : Object.keys(filteredGroupedParams).length === 0 ? (
        <div className="text-center py-10 text-slate-500 text-xs flex flex-col items-center gap-2">
          <Search className="w-6 h-6 opacity-40" />
          <span>{t('customizer.noSearchMatches', { query: searchQuery })}</span>
        </div>
      ) : (
        <div className="flex flex-col gap-3 pb-4">
          {Object.entries(filteredGroupedParams).map(([groupName, groupParamList]) => {
            // Auto-expand when actively searching
            const isCollapsed = searchQuery.trim() ? false : Boolean(collapsedGroups[groupName]);
            const displayGroupName =
              groupName === DEFAULT_GROUP_KEY ? t('customizer.defaultGroup') : groupName;

            return (
              <div
                key={groupName}
                className="bg-slate-950/50 rounded-2xl border border-slate-800 overflow-hidden"
              >
                {/* Group Title (collapsible) */}
                <button
                  type="button"
                  onClick={() => toggleGroup(groupName)}
                  className="w-full px-3.5 py-2.5 bg-slate-900/80 border-b border-slate-800 flex items-center justify-between text-left hover:bg-slate-800/50 transition-colors"
                >
                  <span className="font-semibold text-xs text-slate-300 font-mono tracking-wide truncate pr-2">
                    {displayGroupName}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] text-slate-500 font-mono">
                      {tPlural(
                        groupParamList.length,
                        'customizer.paramCountOne',
                        'customizer.paramCountOther',
                        { count: groupParamList.length }
                      )}
                    </span>
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                    )}
                  </div>
                </button>

                {/* Group Content */}
                {!isCollapsed && (
                  <div className="p-2.5 sm:p-3 flex flex-col gap-2.5">
                    {groupParamList.map((param) => {
                      const effectiveVal = parseEffectiveValue(param, activeParamValues);
                      const serializedCurrent = serializeParamValue(param, effectiveVal);
                      const serializedDefault = serializeParamValue(param, param.initial);
                      const isModified =
                        param.name in activeParamValues && serializedCurrent !== serializedDefault;

                      const hasOptions = Boolean(param.options && param.options.length > 0);
                      const isVector =
                        param.type === 'number' &&
                        Array.isArray(param.initial) &&
                        param.initial.every((x) => typeof x === 'number');
                      const isRangeSlider =
                        !hasOptions &&
                        !isVector &&
                        param.type === 'number' &&
                        param.min !== undefined &&
                        param.max !== undefined;

                      return (
                        <div
                          key={param.name}
                          className={`bg-slate-900/70 p-3 rounded-xl border flex flex-col gap-2 ${
                            isModified ? 'border-cyan-500/40' : 'border-slate-800/80'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  title={param.name}
                                  className="text-xs font-medium text-slate-200 break-words"
                                >
                                  {formatParamDisplayName(param.name)}
                                </span>
                                {isModified && (
                                  <button
                                    type="button"
                                    onClick={() => handleResetParam(param)}
                                    title={t('customizer.resetParamTitle', { value: serializedDefault })}
                                    className="p-0.5 text-cyan-400 hover:text-amber-300 rounded transition-colors"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                              {param.caption && (
                                <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                                  {param.caption}
                                </p>
                              )}
                            </div>
                            <span className="font-mono text-[11px] text-amber-400 font-bold shrink-0 max-w-[45%] truncate">
                              {serializedCurrent}
                            </span>
                          </div>

                          {/* 1. Dropdown Options (string or numeric options) */}
                          {hasOptions && (
                            <select
                              value={String(effectiveVal)}
                              onPointerDown={() => onDeferAutoRenderRef.current?.()}
                              onFocus={() => onDeferAutoRenderRef.current?.()}
                              onChange={(e) => {
                                const valStr = e.target.value;
                                if (param.type === 'number') {
                                  const num = Number(valStr);
                                  handleParamChange(
                                    param,
                                    Number.isNaN(num) ? valStr : num,
                                    'control'
                                  );
                                } else {
                                  handleParamChange(param, valStr, 'control');
                                }
                              }}
                              className="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:border-amber-500 font-mono"
                            >
                              {!param.options!.some(
                                (o) => String(o.value) === String(effectiveVal)
                              ) && (
                                <option value={String(effectiveVal)}>{String(effectiveVal)}</option>
                              )}
                              {param.options!.map((opt) => (
                                <option key={`${opt.name}_${opt.value}`} value={String(opt.value)}>
                                  {opt.name}
                                </option>
                              ))}
                            </select>
                          )}

                          {/* 2. Boolean Checkbox */}
                          {!hasOptions && param.type === 'boolean' && (
                            <label
                              onPointerDown={() => onDeferAutoRenderRef.current?.()}
                              className="flex items-center gap-2.5 cursor-pointer py-0.5"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(effectiveVal)}
                                onPointerDown={() => onDeferAutoRenderRef.current?.()}
                                onFocus={() => onDeferAutoRenderRef.current?.()}
                                onChange={(e) =>
                                  handleParamChange(param, e.target.checked, 'control')
                                }
                                className="w-4 h-4 accent-amber-500 rounded bg-slate-800 border-slate-700"
                              />
                              <span className="text-xs text-slate-400">
                                {effectiveVal ? t('customizer.boolEnabled') : t('customizer.boolDisabled')}
                              </span>
                            </label>
                          )}

                          {/* 3. Numeric Vector [x, y, ...] */}
                          {!hasOptions && isVector && Array.isArray(effectiveVal) && (
                            <div
                              className={`grid gap-2 ${
                                effectiveVal.length === 2
                                  ? 'grid-cols-2'
                                  : effectiveVal.length === 3
                                  ? 'grid-cols-3'
                                  : 'grid-cols-2 sm:grid-cols-4'
                              }`}
                            >
                              {effectiveVal.map((itemVal, idx) => (
                                <div key={idx} className="flex flex-col gap-0.5">
                                  <span className="text-[10px] font-mono text-slate-500">
                                    [{idx}]
                                  </span>
                                  <input
                                    type="number"
                                    value={itemVal}
                                    min={param.min}
                                    max={param.max}
                                    step={param.step ?? 'any'}
                                    onPointerDown={() => onDeferAutoRenderRef.current?.()}
                                    onFocus={() => onDeferAutoRenderRef.current?.()}
                                    onChange={(e) => {
                                      const parsed = parseFloat(e.target.value);
                                      if (!Number.isNaN(parsed)) {
                                        const nextVec = [...effectiveVal];
                                        nextVec[idx] = parsed;
                                        handleParamChange(param, nextVec, 'input');
                                      } else {
                                        onDeferAutoRenderRef.current?.();
                                      }
                                    }}
                                    className="w-full bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg px-2 py-1.5 focus:outline-none focus:border-amber-500 font-mono"
                                  />
                                </div>
                              ))}
                            </div>
                          )}

                          {/* 4. Range Slider + Numeric Box */}
                          {isRangeSlider && (
                            <div className="flex items-center gap-2.5">
                              <input
                                type="range"
                                min={param.min}
                                max={param.max}
                                step={param.step ?? 1}
                                value={Number(effectiveVal)}
                                onPointerDown={startSliderDrag}
                                onFocus={() => onDeferAutoRenderRef.current?.()}
                                onPointerUp={finishSliderDrag}
                                onPointerCancel={finishSliderDrag}
                                onChange={(e) => {
                                  const parsed = parseFloat(e.target.value);
                                  if (!Number.isNaN(parsed)) {
                                    if (activeSliderDragRef.current) {
                                      const serialized = serializeParamValue(param, parsed);
                                      const nextValues = {
                                        ...activeParamValues,
                                        [param.name]: serialized
                                      };
                                      sliderChangedDuringDragRef.current = true;
                                      latestSliderValuesRef.current = nextValues;
                                      onActiveParamValuesChange(nextValues, 'hold');
                                    } else {
                                      handleParamChange(param, parsed, 'slider');
                                    }
                                  }
                                }}
                                className="flex-1 accent-amber-500 h-2 bg-slate-700 rounded-lg cursor-pointer"
                              />
                              <input
                                type="number"
                                min={param.min}
                                max={param.max}
                                step={param.step ?? 'any'}
                                value={Number(effectiveVal)}
                                onPointerDown={() => onDeferAutoRenderRef.current?.()}
                                onFocus={() => onDeferAutoRenderRef.current?.()}
                                onChange={(e) => {
                                  const parsed = parseFloat(e.target.value);
                                  if (!Number.isNaN(parsed)) {
                                    handleParamChange(param, parsed, 'input');
                                  } else {
                                    onDeferAutoRenderRef.current?.();
                                  }
                                }}
                                className="w-20 bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg px-2 py-1 focus:outline-none focus:border-amber-500 font-mono shrink-0"
                              />
                            </div>
                          )}

                          {/* 5. Plain Scalar Number */}
                          {!hasOptions && !isVector && !isRangeSlider && param.type === 'number' && (
                            <input
                              type="number"
                              min={param.min}
                              max={param.max}
                              step={param.step ?? 'any'}
                              value={Number(effectiveVal)}
                              onPointerDown={() => onDeferAutoRenderRef.current?.()}
                              onFocus={() => onDeferAutoRenderRef.current?.()}
                              onChange={(e) => {
                                const parsed = parseFloat(e.target.value);
                                if (!Number.isNaN(parsed)) {
                                  handleParamChange(param, parsed, 'input');
                                } else {
                                  onDeferAutoRenderRef.current?.();
                                }
                              }}
                              className="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:border-amber-500 font-mono"
                            />
                          )}

                          {/* 6. Freeform Text String */}
                          {!hasOptions && param.type === 'string' && (
                            <input
                              type="text"
                              maxLength={param.maxLength}
                              value={String(effectiveVal)}
                              onPointerDown={() => onDeferAutoRenderRef.current?.()}
                              onFocus={() => onDeferAutoRenderRef.current?.()}
                              onChange={(e) => handleParamChange(param, e.target.value, 'input')}
                              className="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:border-amber-500 font-mono"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
