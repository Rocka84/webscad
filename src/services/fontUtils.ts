export const FONT_EXTENSIONS_REGEX = /\.(ttf|otf|ttc)$/i;
export const FONT_FILE_ACCEPT = '.ttf,.otf,.ttc,font/ttf,font/otf,font/collection';

export const BUILTIN_FONT_FILES = [
  'LiberationSans-Regular.ttf',
  'LiberationSans-Bold.ttf',
  'LiberationSans-Italic.ttf',
  'LiberationSans-BoldItalic.ttf'
] as const;

export const BUILTIN_FONT_FAMILIES = [
  {
    family: 'Liberation Sans',
    styles: ['Regular', 'Bold', 'Italic', 'Bold Italic']
  }
] as const;

export interface ParsedFontFace {
  family: string;
  style: string;
  altFamily?: string;
  fullName?: string;
}

export interface ParsedFontMetadata {
  family: string;
  style: string;
  altFamily?: string;
  faces: ParsedFontFace[];
  isValidFont: boolean;
}

const SFNT_TTF = 0x00010000;
const SFNT_OTTO = 0x4f54544f; // 'OTTO'
const SFNT_TRUE = 0x74727565; // 'true'
const TTC_MAGIC = 0x74746366; // 'ttcf'
const TABLE_NAME_TAG = 0x6e616d65; // 'name'
const MAX_TTC_FACES = 64;

/**
 * Checks whether a relative path or filename points to a supported font file (.ttf, .otf, .ttc).
 */
export function isFontFile(relPath: string): boolean {
  return FONT_EXTENSIONS_REGEX.test((relPath || '').trim());
}

/**
 * Normalizes a font path for VFS mounting and IndexedDB keys without directory traversal.
 */
export function sanitizeFontPath(rawPath: string): string {
  const parts = (rawPath || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
  return parts.join('/');
}

/**
 * Formats an OpenSCAD `font = "..."` parameter string for a family and optional style.
 */
export function formatOpenScadFontSpec(family: string, style?: string): string {
  const cleanFamily = family.trim();
  const cleanStyle = (style || '').trim();
  if (!cleanStyle || /^regular$/i.test(cleanStyle)) {
    return cleanFamily;
  }
  return `${cleanFamily}:style=${cleanStyle}`;
}

function fallbackFamilyFromFileName(fileName?: string, unknownFontLabel = 'Unknown Font'): string {
  const base = (fileName || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    ?.replace(/\.(ttf|otf|ttc)$/i, '')
    .trim();
  return base || unknownFontLabel;
}

function isSupportedSfntTag(sfntVersion: number): boolean {
  return sfntVersion === SFNT_TTF || sfntVersion === SFNT_OTTO || sfntVersion === SFNT_TRUE;
}

function decodeUtf16Be(view: DataView, offset: number, byteLength: number): string {
  if (offset < 0 || byteLength < 2 || offset + byteLength > view.byteLength) return '';
  const unitCount = Math.floor(byteLength / 2);
  let out = '';
  for (let i = 0; i < unitCount; i++) {
    const code = view.getUint16(offset + i * 2, false);
    if (code !== 0) out += String.fromCharCode(code);
  }
  return out.replace(/\0/g, '').trim();
}

function decodeSingleByte(view: DataView, offset: number, byteLength: number): string {
  if (offset < 0 || byteLength <= 0 || offset + byteLength > view.byteLength) return '';
  let out = '';
  for (let i = 0; i < byteLength; i++) {
    const byte = view.getUint8(offset + i);
    if (byte !== 0) out += String.fromCharCode(byte);
  }
  return out.replace(/\0/g, '').trim();
}

function scoreNameRecord(platformId: number, encodingId: number, languageId: number): number {
  if (platformId === 3 && languageId === 0x0409) return 100;
  if (platformId === 3 && (languageId & 0xff) === 0x09) return 90;
  if (platformId === 0) return 80;
  if (platformId === 1 && encodingId === 0 && languageId === 0) return 70;
  if (platformId === 3) return 60;
  if (platformId === 1 && encodingId === 0) return 50;
  return 0;
}

function parseSfntFace(
  view: DataView,
  sfntOffset: number,
  fallbackFamily: string
): { face: ParsedFontFace | null; validHeader: boolean } {
  if (sfntOffset < 0 || sfntOffset + 12 > view.byteLength) {
    return { face: null, validHeader: false };
  }

  const sfntVersion = view.getUint32(sfntOffset, false);
  if (!isSupportedSfntTag(sfntVersion)) {
    return { face: null, validHeader: false };
  }

  const numTables = view.getUint16(sfntOffset + 4, false);
  const tableDirStart = sfntOffset + 12;
  if (numTables === 0 || tableDirStart + numTables * 16 > view.byteLength) {
    return { face: null, validHeader: true };
  }

  let nameTableOffset = 0;
  let nameTableLength = 0;
  for (let i = 0; i < numTables; i++) {
    const recOffset = tableDirStart + i * 16;
    const tag = view.getUint32(recOffset, false);
    if (tag === TABLE_NAME_TAG) {
      nameTableOffset = view.getUint32(recOffset + 8, false);
      nameTableLength = view.getUint32(recOffset + 12, false);
      break;
    }
  }

  if (
    nameTableOffset <= 0 ||
    nameTableLength < 6 ||
    nameTableOffset + 6 > view.byteLength
  ) {
    return {
      face: { family: fallbackFamily, style: 'Regular' },
      validHeader: true
    };
  }

  const tableEnd = Math.min(view.byteLength, nameTableOffset + nameTableLength);
  const count = view.getUint16(nameTableOffset + 2, false);
  const stringStorageRel = view.getUint16(nameTableOffset + 4, false);
  const stringStorageStart = nameTableOffset + stringStorageRel;
  const recordsStart = nameTableOffset + 6;

  if (stringStorageStart > tableEnd) {
    return {
      face: { family: fallbackFamily, style: 'Regular' },
      validHeader: true
    };
  }

  const bestByNameId = new Map<number, { score: number; value: string }>();
  const targetNameIds = new Set([1, 2, 4, 16, 17]);

  for (let i = 0; i < count; i++) {
    const recOffset = recordsStart + i * 12;
    if (recOffset + 12 > tableEnd) break;

    const platformId = view.getUint16(recOffset, false);
    const encodingId = view.getUint16(recOffset + 2, false);
    const languageId = view.getUint16(recOffset + 4, false);
    const nameId = view.getUint16(recOffset + 6, false);
    if (!targetNameIds.has(nameId)) continue;

    const strLen = view.getUint16(recOffset + 8, false);
    const strOffset = view.getUint16(recOffset + 10, false);
    const absStrStart = stringStorageStart + strOffset;
    if (strLen === 0 || absStrStart + strLen > tableEnd) continue;

    const score = scoreNameRecord(platformId, encodingId, languageId);
    if (score <= 0) continue;

    const decoded =
      platformId === 3 || platformId === 0
        ? decodeUtf16Be(view, absStrStart, strLen)
        : decodeSingleByte(view, absStrStart, strLen);

    if (!decoded) continue;

    const prev = bestByNameId.get(nameId);
    if (!prev || score > prev.score) {
      bestByNameId.set(nameId, { score, value: decoded });
    }
  }

  const name1 = bestByNameId.get(1)?.value;
  const name2 = bestByNameId.get(2)?.value;
  const name4 = bestByNameId.get(4)?.value;
  const name16 = bestByNameId.get(16)?.value;
  const name17 = bestByNameId.get(17)?.value;

  const family = name16 || name1 || fallbackFamily;
  const style = (name16 ? name17 : undefined) || name2 || name17 || 'Regular';
  const altFamily =
    name16 && name1 && name16.toLowerCase() !== name1.toLowerCase() ? name1 : undefined;

  return {
    face: {
      family,
      style,
      ...(altFamily ? { altFamily } : {}),
      ...(name4 ? { fullName: name4 } : {})
    },
    validHeader: true
  };
}

/**
 * Parses OpenType/TrueType/TTC `name` tables to extract family & style names used by OpenSCAD.
 */
export function parseFontMetadata(
  bytes: Uint8Array,
  fileName?: string,
  unknownFontLabel = 'Unknown Font'
): ParsedFontMetadata {
  const fallbackFamily = fallbackFamilyFromFileName(fileName, unknownFontLabel);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) {
    return {
      family: fallbackFamily,
      style: 'Regular',
      faces: [],
      isValidFont: false
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, false);

  const faces: ParsedFontFace[] = [];
  const seenFaces = new Set<string>();
  let isValidFont = false;

  const pushUniqueFace = (face: ParsedFontFace | null) => {
    if (!face) return;
    const key = `${face.family.toLowerCase()}::${face.style.toLowerCase()}`;
    if (!seenFaces.has(key)) {
      seenFaces.add(key);
      faces.push(face);
    }
  };

  if (magic === TTC_MAGIC) {
    if (view.byteLength >= 12) {
      const rawCount = view.getUint32(8, false);
      const faceCount = Math.min(rawCount, MAX_TTC_FACES);
      if (rawCount > 0 && 12 + faceCount * 4 <= view.byteLength) {
        for (let i = 0; i < faceCount; i++) {
          const sfntOffset = view.getUint32(12 + i * 4, false);
          const parsed = parseSfntFace(view, sfntOffset, fallbackFamily);
          if (parsed.validHeader) {
            isValidFont = true;
            pushUniqueFace(parsed.face);
          }
        }
      }
    }
  } else if (isSupportedSfntTag(magic)) {
    const parsed = parseSfntFace(view, 0, fallbackFamily);
    isValidFont = parsed.validHeader;
    pushUniqueFace(parsed.face);
  }

  if (!isValidFont) {
    return {
      family: fallbackFamily,
      style: 'Regular',
      faces: [],
      isValidFont: false
    };
  }

  const primary = faces[0] || { family: fallbackFamily, style: 'Regular' };
  return {
    family: primary.family,
    style: primary.style,
    ...(primary.altFamily ? { altFamily: primary.altFamily } : {}),
    faces: faces.length > 0 ? faces : [primary],
    isValidFont: true
  };
}
