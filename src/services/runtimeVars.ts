export interface WebScadVersionInfo {
  raw: string;
  vector: [number, number, number];
  num: number;
}

/**
 * Parses a semantic version string (e.g. "1.0.0", "v2.14.5-beta.1", "3.4")
 * into OpenSCAD-compatible `[major, minor, patch]` vector and `major*10000 + minor*100 + patch` number.
 */
export function parseWebScadVersion(rawVersion?: string): WebScadVersionInfo {
  const trimmed = (rawVersion || '').trim().replace(/^v/i, '');
  const core = trimmed.split(/[-+]/)[0] || '';
  const parts = core.split('.');

  const parseSegment = (seg: string | undefined): number | null => {
    if (!seg || !/^\d+$/.test(seg)) return null;
    const val = Number.parseInt(seg, 10);
    return Number.isSafeInteger(val) && val >= 0 ? val : null;
  };

  const major = parseSegment(parts[0]);
  if (major === null) {
    return {
      raw: '1.0.0',
      vector: [1, 0, 0],
      num: 10000
    };
  }

  const minor = parseSegment(parts[1]) ?? 0;
  const patch = parseSegment(parts[2]) ?? 0;
  const vector: [number, number, number] = [major, minor, patch];
  const num = major * 10000 + minor * 100 + patch;

  return {
    raw: `${major}.${minor}.${patch}`,
    vector,
    num
  };
}

export const WEBSCAD_VERSION_INFO: WebScadVersionInfo = parseWebScadVersion(
  typeof __WEBSCAD_VERSION__ === 'string' && __WEBSCAD_VERSION__ ? __WEBSCAD_VERSION__ : '1.0.0'
);

/**
 * Normalizes an ephemeral Emscripten VFS `.scad` copy by stripping a leading UTF-8 BOM
 * and converting CRLF/CR line endings to LF. OpenSCAD WASM's comment parser (`-o .param`)
 * leaves trailing `\r` on `//` comments, which breaks Customizer dropdowns/sliders/steps,
 * and drops line-1 captions preceded by `\uFEFF`. Line counts remain identical.
 */
export function normalizeScadForVfs(code: string): string {
  const withoutBom = code.startsWith('\uFEFF') ? code.slice(1) : code;
  return withoutBom.replace(/\r\n?/g, '\n');
}

/**
 * Prepends runtime special variables (`$preview`, `$webscad`, `$webscad_version`,
 * `$webscad_version_num`, and optional `$t`) on line 1 of an ephemeral Emscripten VFS
 * copy without inserting a newline so line numbers and Customizer `-p/-P` presets remain exact.
 * OpenSCAD CLI's `-D` appends assignments at the end of the AST, after top-level variables evaluate.
 */
export function prependRuntimeSpecialVars(
  code: string,
  options: { preview: boolean; animationTime?: number; webscadVersion?: string }
): string {
  const ver = options.webscadVersion
    ? parseWebScadVersion(options.webscadVersion)
    : WEBSCAD_VERSION_INFO;

  const assignments: string[] = [
    `$preview = ${options.preview ? 'true' : 'false'};`,
    '$webscad = true;',
    `$webscad_version = [${ver.vector[0]}, ${ver.vector[1]}, ${ver.vector[2]}];`,
    `$webscad_version_num = ${ver.num};`
  ];

  if (typeof options.animationTime === 'number' && Number.isFinite(options.animationTime)) {
    const clamped = Math.max(0, Math.min(1, options.animationTime));
    const formatted = Number(clamped.toFixed(6));
    assignments.push(`$t = ${formatted};`);
  }

  const cleanCode = normalizeScadForVfs(code);
  return `${assignments.join(' ')} ${cleanCode}`;
}
