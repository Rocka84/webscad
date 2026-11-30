import React from 'react';
import { Sliders, RefreshCw } from 'lucide-react';

export interface ParamDefinition {
  name: string;
  value: number | string | boolean;
  type: 'slider' | 'number' | 'boolean' | 'select' | 'text';
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  rawLine: string;
}

interface CustomizerProps {
  code: string;
  onCodeChange: (newCode: string) => void;
  onRender: () => void;
}

export function parseCustomizerParams(code: string): ParamDefinition[] {
  const params: ParamDefinition[] = [];
  const lines = code.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || !trimmed.includes('=')) continue;

    // Match patterns like: name = value; // [min:max:step] or // [option1, option2]
    const match = trimmed.match(/^([a-zA-Z0-9_$]+)\s*=\s*([^;]+);(?:\s*\/\/\s*(\[.*\]))?/);
    if (!match) continue;

    const [, name, rawVal, commentHint] = match;
    const cleanVal = rawVal.trim();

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
          rawLine: line
        });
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
          rawLine: line
        });
        continue;
      }
    }

    // Boolean
    if (cleanVal === 'true' || cleanVal === 'false') {
      params.push({
        name,
        value: cleanVal === 'true',
        type: 'boolean',
        rawLine: line
      });
      continue;
    }

    // Plain Number
    const parsedNum = Number(cleanVal);
    if (!isNaN(parsedNum)) {
      params.push({
        name,
        value: parsedNum,
        type: 'number',
        rawLine: line
      });
      continue;
    }
  }

  return params;
}

export const Customizer: React.FC<CustomizerProps> = ({ code, onCodeChange, onRender }) => {
  const params = parseCustomizerParams(code);

  const handleUpdate = (param: ParamDefinition, newVal: number | string | boolean) => {
    const formattedVal =
      typeof newVal === 'string' && param.type !== 'number' && param.type !== 'slider'
        ? `"${newVal}"`
        : String(newVal);

    // Replace the variable assignment line
    const regex = new RegExp(`^(\\s*${param.name}\\s*=\\s*)[^;]+(;.*)$`, 'm');
    const newCode = code.replace(regex, `$1${formattedVal}$2`);
    onCodeChange(newCode);
  };

  return (
    <div className="flex flex-col h-full bg-slate-900 overflow-y-auto p-4 gap-4">
      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
        <div className="flex items-center gap-2 text-amber-400 font-semibold text-sm">
          <Sliders className="w-4 h-4" />
          <span>Parametrischer Customizer</span>
        </div>
        <button
          onClick={onRender}
          className="px-3 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-xs rounded-lg border border-amber-500/40 flex items-center gap-1.5 active:scale-95 transition-transform"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Neu Rendern</span>
        </button>
      </div>

      {params.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-xs flex flex-col items-center gap-3">
          <Sliders className="w-8 h-8 text-slate-600" />
          <p>Keine anpassbaren Parameter gefunden.</p>
          <p className="max-w-xs text-slate-500">
            Füge Kommentare wie <code className="text-amber-400">length = 40; // [10:100]</code> zu deinem Code hinzu, um Schieberegler zu aktivieren.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {params.map((param) => (
            <div key={param.name} className="bg-slate-950/60 p-3.5 rounded-xl border border-slate-800 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-medium text-slate-300">{param.name}</span>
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
                <label className="flex items-center gap-2 cursor-pointer mt-1">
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
};
