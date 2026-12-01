// Pure parser for OpenSCAD Object File Format (.off) with per-face RGB/RGBA colors

export interface OffGeometryBucket {
  positions: Float32Array;
  colors: Float32Array;
}

export interface OffTransparentBucket extends OffGeometryBucket {
  opacity: number;
}

export interface ParsedOffMesh {
  opaque: OffGeometryBucket;
  transparentBuckets: OffTransparentBucket[];
  faceCount: number;
}

const DEFAULT_OPENSCAD_RGB: [number, number, number] = [249 / 255, 215 / 255, 44 / 255];

function srgbToLinear(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.04045 ? clamped / 12.92 : Math.pow((clamped + 0.055) / 1.055, 2.4);
}

function parseColorTokens(tokens: string[], startIdx: number): {
  r: number;
  g: number;
  b: number;
  a: number;
} {
  const remaining = tokens.length - startIdx;
  if (remaining < 3) {
    return {
      r: srgbToLinear(DEFAULT_OPENSCAD_RGB[0]),
      g: srgbToLinear(DEFAULT_OPENSCAD_RGB[1]),
      b: srgbToLinear(DEFAULT_OPENSCAD_RGB[2]),
      a: 1
    };
  }

  const rTok = tokens[startIdx];
  const gTok = tokens[startIdx + 1];
  const bTok = tokens[startIdx + 2];
  const aTok = remaining >= 4 ? tokens[startIdx + 3] : undefined;

  const rNum = Number(rTok);
  const gNum = Number(gTok);
  const bNum = Number(bTok);
  const aNum = aTok !== undefined ? Number(aTok) : NaN;

  const hasFloatNotation =
    rTok.includes('.') ||
    gTok.includes('.') ||
    bTok.includes('.') ||
    (aTok !== undefined && aTok.includes('.'));

  const isNormalizedFloat =
    hasFloatNotation &&
    rNum >= 0 &&
    rNum <= 1 &&
    gNum >= 0 &&
    gNum <= 1 &&
    bNum >= 0 &&
    bNum <= 1 &&
    (aTok === undefined || (aNum >= 0 && aNum <= 1));

  const scale = isNormalizedFloat ? 1 : 255;
  const r = Number.isFinite(rNum) ? srgbToLinear(rNum / scale) : srgbToLinear(DEFAULT_OPENSCAD_RGB[0]);
  const g = Number.isFinite(gNum) ? srgbToLinear(gNum / scale) : srgbToLinear(DEFAULT_OPENSCAD_RGB[1]);
  const b = Number.isFinite(bNum) ? srgbToLinear(bNum / scale) : srgbToLinear(DEFAULT_OPENSCAD_RGB[2]);
  const a =
    aTok !== undefined && Number.isFinite(aNum)
      ? Math.max(0, Math.min(1, aNum / scale))
      : 1;

  return { r, g, b, a };
}

function readNextDataLine(lines: string[], cursor: { idx: number }): string[] | null {
  while (cursor.idx < lines.length) {
    const raw = lines[cursor.idx++];
    const hashIdx = raw.indexOf('#');
    const stripped = (hashIdx >= 0 ? raw.slice(0, hashIdx) : raw).trim();
    if (!stripped) continue;
    return stripped.split(/\s+/);
  }
  return null;
}

/**
 * Parses ASCII OFF / COFF output from OpenSCAD into non-indexed opaque and alpha-bucketed
 * vertex-colored triangle buffers ready for Three.js BufferGeometry.
 */
export function parseOffMesh(offText: string): ParsedOffMesh {
  const lines = offText.split(/\r?\n/);
  const cursor = { idx: 0 };

  const headerTokens = readNextDataLine(lines, cursor);
  if (!headerTokens || headerTokens.length === 0) {
    return {
      opaque: { positions: new Float32Array(0), colors: new Float32Array(0) },
      transparentBuckets: [],
      faceCount: 0
    };
  }

  let countsTokens: string[] | null = null;
  if (/^[NC]?OFF$/i.test(headerTokens[0])) {
    if (headerTokens.length >= 3) {
      countsTokens = headerTokens.slice(1);
    } else {
      countsTokens = readNextDataLine(lines, cursor);
    }
  } else {
    // Tolerate OFF files starting directly with counts
    countsTokens = headerTokens;
  }

  if (!countsTokens || countsTokens.length < 2) {
    return {
      opaque: { positions: new Float32Array(0), colors: new Float32Array(0) },
      transparentBuckets: [],
      faceCount: 0
    };
  }

  const vertexCount = Math.max(0, Number.parseInt(countsTokens[0], 10) || 0);
  const expectedFaces = Math.max(0, Number.parseInt(countsTokens[1], 10) || 0);

  const vertices = new Float64Array(vertexCount * 3);
  for (let v = 0; v < vertexCount; v++) {
    const tokens = readNextDataLine(lines, cursor);
    if (!tokens || tokens.length < 3) break;
    vertices[v * 3] = Number(tokens[0]) || 0;
    vertices[v * 3 + 1] = Number(tokens[1]) || 0;
    vertices[v * 3 + 2] = Number(tokens[2]) || 0;
  }

  const opaquePos: number[] = [];
  const opaqueCol: number[] = [];
  const alphaBuckets = new Map<number, { pos: number[]; col: number[] }>();
  let parsedFaces = 0;

  while (parsedFaces < expectedFaces) {
    const tokens = readNextDataLine(lines, cursor);
    if (!tokens || tokens.length < 4) break;
    parsedFaces++;

    const polyVerts = Number.parseInt(tokens[0], 10);
    if (!Number.isFinite(polyVerts) || polyVerts < 3 || tokens.length < 1 + polyVerts) {
      continue;
    }

    const color = parseColorTokens(tokens, 1 + polyVerts);
    const isOpaque = color.a >= 0.98;
    let targetPos = opaquePos;
    let targetCol = opaqueCol;

    if (!isOpaque) {
      const opacity = Math.max(0.05, Math.round(color.a * 20) / 20);
      let bucket = alphaBuckets.get(opacity);
      if (!bucket) {
        bucket = { pos: [], col: [] };
        alphaBuckets.set(opacity, bucket);
      }
      targetPos = bucket.pos;
      targetCol = bucket.col;
    }

    const v0 = Number.parseInt(tokens[1], 10);
    if (v0 < 0 || v0 >= vertexCount) continue;
    const x0 = vertices[v0 * 3];
    const y0 = vertices[v0 * 3 + 1];
    const z0 = vertices[v0 * 3 + 2];

    for (let t = 1; t < polyVerts - 1; t++) {
      const v1 = Number.parseInt(tokens[1 + t], 10);
      const v2 = Number.parseInt(tokens[2 + t], 10);
      if (v1 < 0 || v1 >= vertexCount || v2 < 0 || v2 >= vertexCount) continue;

      targetPos.push(
        x0,
        y0,
        z0,
        vertices[v1 * 3],
        vertices[v1 * 3 + 1],
        vertices[v1 * 3 + 2],
        vertices[v2 * 3],
        vertices[v2 * 3 + 1],
        vertices[v2 * 3 + 2]
      );

      targetCol.push(
        color.r,
        color.g,
        color.b,
        color.r,
        color.g,
        color.b,
        color.r,
        color.g,
        color.b
      );
    }
  }

  const transparentBuckets: OffTransparentBucket[] = Array.from(alphaBuckets.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([opacity, bucket]) => ({
      opacity,
      positions: new Float32Array(bucket.pos),
      colors: new Float32Array(bucket.col)
    }));

  return {
    opaque: {
      positions: new Float32Array(opaquePos),
      colors: new Float32Array(opaqueCol)
    },
    transparentBuckets,
    faceCount: parsedFaces
  };
}
