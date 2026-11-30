import React, { useState, useEffect, useRef } from 'react';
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
  Check
} from 'lucide-react';

export interface ParamDefinition {
  name: string;
  value: number | string | boolean;
  type: 'slider' | 'number' | 'boolean' | 'select' | 'text';
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  group?: string;
  rawLine: string;
}

export interface OpenScadPresetJson {
  fileFormatVersion: string;
  parameterSets: Record<string, Record<string, string>>;
}

interface CustomizerProps {
  code: string;
  projectName: string;
  onCodeChange: (newCode: string) => void;
  onRender: () => void;
  parameterSets: Record<string, Record<string, string>>;
  onParameterSetsChange: (newSets: Record<string, Record<string, string>>) => void;
  activeProfile: string;
  onActiveProfileChange: (profileName: string) => void;
}

export const DESIGN_DEFAULTS_ID = '__design_defaults__';

/**
 * Parses OpenSCAD code for customizer variables, comments, and /* [Group] * / headers.
 * Respects /* [Hidden] * / to hide internal variables.
 */
export function parseCustomizerParams(code: string): {
  params: ParamDefinition[];
  groups: string[];
  initialDefaults: Record<string, string>;
} {
  const params: ParamDefinition[] = [];
  const groupsSet = new Set<string>();
  const initialDefaults: Record<string, string> = {};

  const lines = code.split('\n');
  let currentGroup = 'Allgemein';
  let isHiddenGroup = false;

  for (const line of lines) {
    const trimmed = line.trim();

    // Check for OpenSCAD Customizer group headers: /* [Group Name] */ or [Group Name]
    const groupMatch = trimmed.match(/^\/\*\s*\[([^\]]+)\]\s*\*\/$/i) || trimmed.match(/^\[([^\]]+)\]$/);
    if (groupMatch) {
      const gName = groupMatch[1].trim();
      if (gName.toLowerCase() === 'hidden') {
        isHiddenGroup = true;
      } else {
        isHiddenGroup = false;
        currentGroup = gName;
        groupsSet.add(gName);
      }
      continue;
    }

    if (isHiddenGroup) continue;
    if (trimmed.startsWith('//') || !trimmed.includes('=')) continue;

    // Match patterns like: name = value; // [min:max:step] or // [option1, option2]
    const match = trimmed.match(/^([a-zA-Z0-9_$]+)\s*=\s*([^;]+);(?:\s*\/\/\s*(\[.*\]))?/);
    if (!match) continue;

    const [, name, rawVal, commentHint] = match;
    const cleanVal = rawVal.trim();

    // Save initial raw value for Design Defaults
    initialDefaults[name] = cleanVal.replace(/^["']|["']$/g, '');

    if (commentHint) {
      const hintContent = commentHint.slice(1, -1).trim();

      // Range hint: [min:max] or [min:step:max]
      if (hintContent.includes(':')) {
        const parts = hintContent.split(':').map((s) => parseFloat(s.trim()));
        let min = 0;
        let step = 1;
        let max = 100;

        if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
          min = parts[0];
          max = parts[1];
          step = (max - min) / 100;
        } else if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
          min = parts[0];
          step = parts[1];
          max = parts[2];
        }

        const numVal = parseFloat(cleanVal) || min;
        params.push({
          name,
          value: numVal,
          type: 'slider',
          min,
          max,
          step,
          group: currentGroup,
          rawLine: line
        });
        groupsSet.add(currentGroup);
        continue;
      }

      // Choice hint: [a, b, c]
      if (hintContent.includes(',')) {
        const options = hintContent.split(',').map((s) => s.trim().replace(/^["']|["']$/g, ''));
        params.push({
          name,
          value: cleanVal.replace(/^["']|["']$/g, ''),
          type: 'select',
          options,
          group: currentGroup,
          rawLine: line
        });
        groupsSet.add(currentGroup);
        continue;
      }
    }

    // Boolean
    if (cleanVal === 'true' || cleanVal === 'false') {
      params.push({
        name,
        value: cleanVal === 'true',
        type: 'boolean',
        group: currentGroup,
        rawLine: line
      });
      groupsSet.add(currentGroup);
      continue;
    }

    // Plain Number
    const parsedNum = Number(cleanVal);
    if (!isNaN(parsedNum)) {
      params.push({
        name,
        value: parsedNum,
        type: 'number',
        group: currentGroup,
        rawLine: line
      });
      groupsSet.add(currentGroup);
      continue;
    }
  }

  return {
    params,
    groups: Array.from(groupsSet),
    initialDefaults
  };
}

/**
 * Applies a dictionary of parameter values to SCAD source code
 */
export function applyParametersToCode(code: string, values: Record<string, string | number | boolean>): string {
  let updatedCode = code;
  for (const [name, rawVal] of Object.entries(values)) {
    const valStr = String(rawVal).trim();
    // Format appropriately: booleans and numbers raw, strings with quotes
    const formatted =
      valStr === 'true' ||
      valStr === 'false' ||
      (!isNaN(Number(valStr)) && !valStr.startsWith('0x') && valStr !== '') ||
      valStr.startsWith('[') ||
      valStr.startsWith('"')
        ? valStr
        : `"${valStr}"`;

    const regex = new RegExp(`^(\\s*${name}\\s*=\\s*)[^;]+(;.*)$`, 'm');
    updatedCode = updatedCode.replace(regex, `$1${formatted}$2`);
  }
  return updatedCode;
}

export const Customizer: React.FC<CustomizerProps> = ({
  code,
  projectName,
  onCodeChange,
  onRender,
  parameterSets,
  onParameterSetsChange,
  activeProfile,
  onActiveProfileChange
}) => {
  const { params, groups, initialDefaults } = parseCustomizerParams(code);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [newProfileName, setNewProfileName] = useState('');
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const jsonInputRef = useRef<HTMLInputElement>(null);

  // Group params
  const groupedParams: Record<string, ParamDefinition[]> = {};
  for (const p of params) {
    const g = p.group || 'Allgemein';
    if (!groupedParams[g]) groupedParams[g] = [];
    groupedParams[g].push(p);
  }

  // Handle single param update from UI
  const handleUpdate = (param: ParamDefinition, newVal: number | string | boolean) => {
    const formattedVal =
      typeof newVal === 'string' && param.type !== 'number' && param.type !== 'slider'
        ? `"${newVal}"`
        : String(newVal);

    const regex = new RegExp(`^(\\s*${param.name}\\s*=\\s*)[^;]+(;.*)$`, 'm');
    const newCode = code.replace(regex, `$1${formattedVal}$2`);
    onCodeChange(newCode);

    // If currently on a custom profile, update preset values in parameterSets as well
    if (activeProfile !== DESIGN_DEFAULTS_ID && parameterSets[activeProfile]) {
      const updatedSets = {
        ...parameterSets,
        [activeProfile]: {
          ...parameterSets[activeProfile],
          [param.name]: String(newVal)
        }
      };
      onParameterSetsChange(updatedSets);
    }
  };

  // Switch Profile
  const handleSelectProfile = (profileName: string) => {
    onActiveProfileChange(profileName);

    if (profileName === DESIGN_DEFAULTS_ID) {
      // Revert to original design defaults
      const updatedCode = applyParametersToCode(code, initialDefaults);
      onCodeChange(updatedCode);
    } else if (parameterSets[profileName]) {
      // Apply preset values
      const updatedCode = applyParametersToCode(code, parameterSets[profileName]);
      onCodeChange(updatedCode);
    }
  };

  // Save current values to active profile
  const handleSaveProfile = () => {
    if (activeProfile === DESIGN_DEFAULTS_ID) {
      setIsCreatingProfile(true);
      return;
    }

    const currentValues: Record<string, string> = {};
    for (const p of params) {
      currentValues[p.name] = String(p.value);
    }

    const updated = {
      ...parameterSets,
      [activeProfile]: currentValues
    };
    onParameterSetsChange(updated);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1500);
  };

  // Create new profile
  const handleCreateProfile = () => {
    const name = newProfileName.trim();
    if (!name) return;

    const currentValues: Record<string, string> = {};
    for (const p of params) {
      currentValues[p.name] = String(p.value);
    }

    const updated = {
      ...parameterSets,
      [name]: currentValues
    };
    onParameterSetsChange(updated);
    onActiveProfileChange(name);
    setNewProfileName('');
    setIsCreatingProfile(false);
  };

  // Delete profile
  const handleDeleteProfile = () => {
    if (activeProfile === DESIGN_DEFAULTS_ID) return;
    if (confirm(`Profil "${activeProfile}" wirklich löschen?`)) {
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

    // If current values exist and not in sets, optionally save active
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
        const text = event.target?.result as string;
        const parsed = JSON.parse(text) as OpenScadPresetJson;
        if (parsed && typeof parsed.parameterSets === 'object') {
          const merged = { ...parameterSets, ...parsed.parameterSets };
          onParameterSetsChange(merged);
          const firstKey = Object.keys(parsed.parameterSets)[0];
          if (firstKey) {
            handleSelectProfile(firstKey);
          }
        } else {
          alert('Ungültiges OpenSCAD Customizer JSON Format.');
        }
      } catch (err: any) {
        alert('Fehler beim Lesen der JSON-Datei: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const toggleGroup = (g: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [g]: !prev[g] }));
  };

  const profileKeys = Object.keys(parameterSets);

  return (
    <div className="flex flex-col h-full bg-slate-900 overflow-y-auto p-4 gap-4">
      {/* Hidden file input for importing JSON presets */}
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json"
        onChange={handleImportJson}
        className="hidden"
      />

      {/* Customizer Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2 text-amber-400 font-semibold text-sm">
          <Sliders className="w-4 h-4" />
          <span>Parametrischer Customizer</span>
        </div>
        <button
          onClick={onRender}
          className="px-3 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-xs rounded-lg border border-amber-500/40 flex items-center gap-1.5 active:scale-95 transition-transform font-medium"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Neu Rendern</span>
        </button>
      </div>

      {/* Profile / Preset Toolbar (OpenSCAD Compatible) */}
      <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-2xl flex flex-col gap-2.5 shadow-sm shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-slate-300 font-medium text-xs">
            <Bookmark className="w-3.5 h-3.5 text-amber-400" />
            <span>Profile (Presets)</span>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => jsonInputRef.current?.click()}
              title="JSON-Profile importieren"
              className="p-1 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded transition-colors text-[11px] flex items-center gap-1"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleExportJson}
              title="Profile als JSON exportieren (OpenSCAD kompatibel)"
              className="p-1 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded transition-colors text-[11px] flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Profile Selector & Actions */}
        <div className="flex items-center gap-1.5">
          <select
            value={activeProfile}
            onChange={(e) => handleSelectProfile(e.target.value)}
            className="flex-1 bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-xl px-2.5 py-1.5 focus:outline-none focus:border-amber-500 font-medium truncate"
          >
            <option value={DESIGN_DEFAULTS_ID}>Design Defaults</option>
            {profileKeys.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          {/* New Profile Button */}
          <button
            onClick={() => setIsCreatingProfile(true)}
            title="Neues Profil erstellen"
            className="p-2 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-xl active:scale-95 transition-transform"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          {/* Save Profile Button */}
          {activeProfile !== DESIGN_DEFAULTS_ID && (
            <button
              onClick={handleSaveProfile}
              title="Aktuelle Werte im Profil speichern"
              className={`p-2 rounded-xl transition-all active:scale-95 ${
                justSaved
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
              }`}
            >
              {justSaved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            </button>
          )}

          {/* Delete Profile Button */}
          {activeProfile !== DESIGN_DEFAULTS_ID && (
            <button
              onClick={handleDeleteProfile}
              title="Profil löschen"
              className="p-2 bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 rounded-xl active:scale-95 transition-transform"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Create Profile Inline Input */}
        {isCreatingProfile && (
          <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/80">
            <input
              type="text"
              placeholder="Profilname (z. B. Groß, Klein, V2)..."
              value={newProfileName}
              onChange={(e) => setNewProfileName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateProfile()}
              autoFocus
              className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1 text-slate-200 text-xs focus:outline-none focus:border-amber-500"
            />
            <button
              onClick={handleCreateProfile}
              disabled={!newProfileName.trim()}
              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 text-slate-950 font-bold rounded-xl text-xs transition-colors"
            >
              Speichern
            </button>
            <button
              onClick={() => {
                setIsCreatingProfile(false);
                setNewProfileName('');
              }}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-xl text-xs"
            >
              Abbrechen
            </button>
          </div>
        )}
      </div>

      {/* Parameter List */}
      {params.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-xs flex flex-col items-center gap-3">
          <Sliders className="w-8 h-8 text-slate-600" />
          <p>Keine anpassbaren Parameter gefunden.</p>
          <p className="max-w-xs text-slate-500">
            Füge Variablen wie <code className="text-amber-400">length = 40; // [10:100]</code> oder{' '}
            <code className="text-amber-400">part = "box"; // [box, lid]</code> hinzu.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {Object.entries(groupedParams).map(([groupName, groupParamList]) => {
            const isCollapsed = Boolean(collapsedGroups[groupName]);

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
                  <span className="font-semibold text-xs text-slate-300 font-mono tracking-wide">
                    {groupName}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-slate-500 font-mono">
                      {groupParamList.length} Parameter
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
                  <div className="p-3 flex flex-col gap-3">
                    {groupParamList.map((param) => (
                      <div
                        key={param.name}
                        className="bg-slate-900/60 p-3 rounded-xl border border-slate-800/80 flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-medium text-slate-300">
                            {param.name}
                          </span>
                          <span className="font-mono text-xs text-amber-400 font-bold">
                            {String(param.value)}
                          </span>
                        </div>

                        {param.type === 'slider' && (
                          <div className="flex items-center gap-3">
                            <input
                              type="range"
                              min={param.min}
                              max={param.max}
                              step={param.step || 1}
                              value={Number(param.value)}
                              onChange={(e) => handleUpdate(param, parseFloat(e.target.value))}
                              className="flex-1 accent-amber-500 h-2 bg-slate-700 rounded-lg cursor-pointer"
                            />
                          </div>
                        )}

                        {param.type === 'boolean' && (
                          <label className="flex items-center gap-2 cursor-pointer mt-0.5">
                            <input
                              type="checkbox"
                              checked={Boolean(param.value)}
                              onChange={(e) => handleUpdate(param, e.target.checked)}
                              className="w-4 h-4 accent-amber-500 rounded bg-slate-800 border-slate-700"
                            />
                            <span className="text-xs text-slate-400">Aktivieren / Deaktivieren</span>
                          </label>
                        )}

                        {param.type === 'select' && (
                          <select
                            value={String(param.value)}
                            onChange={(e) => handleUpdate(param, e.target.value)}
                            className="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-amber-500 font-mono"
                          >
                            {param.options?.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        )}

                        {param.type === 'number' && (
                          <input
                            type="number"
                            value={Number(param.value)}
                            onChange={(e) => handleUpdate(param, parseFloat(e.target.value))}
                            className="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-amber-500 font-mono"
                          />
                        )}
                      </div>
                    ))}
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
