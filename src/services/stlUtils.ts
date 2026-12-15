const ASCII_STL_HEADER = 'OpenSCAD Model\n';
const NUM_PATTERN = '([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?)';
const ASCII_FACET_REGEX = new RegExp(
  `\\bfacet\\s+normal\\s+${NUM_PATTERN}\\s+${NUM_PATTERN}\\s+${NUM_PATTERN}` +
    `\\s+outer\\s+loop` +
    `\\s+vertex\\s+${NUM_PATTERN}\\s+${NUM_PATTERN}\\s+${NUM_PATTERN}` +
    `\\s+vertex\\s+${NUM_PATTERN}\\s+${NUM_PATTERN}\\s+${NUM_PATTERN}` +
    `\\s+vertex\\s+${NUM_PATTERN}\\s+${NUM_PATTERN}\\s+${NUM_PATTERN}`,
  'gi'
);
const EMPTY_OR_ASCII_STL_REGEX = /^\s*solid\b[\s\S]*\bendsolid\b/i;

function copyBytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Checks whether `bytes` matches the Binary STL byte layout (`84 + triCount * 50`),
 * guarding against tiny padded ASCII STLs that happen to land on a matching byte length.
 */
export function isBinaryStl(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 84) return false;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triCount = dv.getUint32(80, true);
  if (84 + triCount * 50 !== bytes.byteLength) return false;

  if (bytes.byteLength <= 256) {
    const head = new TextDecoder().decode(bytes);
    if (EMPTY_OR_ASCII_STL_REGEX.test(head)) {
      return false;
    }
  }
  return true;
}

/**
 * Ensures an OpenSCAD STL byte buffer is encoded as compact little-endian Binary STL
 * (`84 + triCount * 50` bytes), converting ASCII STL when needed and returning a fresh,
 * transferable `ArrayBuffer` detached from Emscripten's WASM heap.
 */
export function ensureBinaryStl(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteLength === 0) {
    return new ArrayBuffer(0);
  }
  if (isBinaryStl(bytes)) {
    return copyBytesToArrayBuffer(bytes);
  }

  const text = new TextDecoder().decode(bytes);
  let cap = Math.max(1024, Math.ceil(bytes.byteLength / 260));
  let floats = new Float32Array(cap * 12);
  let count = 0;

  ASCII_FACET_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ASCII_FACET_REGEX.exec(text)) !== null) {
    if (count >= cap) {
      cap *= 2;
      const grown = new Float32Array(cap * 12);
      grown.set(floats);
      floats = grown;
    }
    const base = count * 12;
    for (let k = 0; k < 12; k++) {
      const val = Number(match[k + 1]);
      floats[base + k] = Number.isFinite(val) ? val : 0;
    }
    count++;
  }

  if (count === 0 && !EMPTY_OR_ASCII_STL_REGEX.test(text)) {
    return copyBytesToArrayBuffer(bytes);
  }

  const buffer = new ArrayBuffer(84 + count * 50);
  const headerView = new Uint8Array(buffer);
  for (let i = 0; i < ASCII_STL_HEADER.length; i++) {
    headerView[i] = ASCII_STL_HEADER.charCodeAt(i);
  }

  const dataView = new DataView(buffer);
  dataView.setUint32(80, count, true);

  let offset = 84;
  for (let i = 0; i < count; i++) {
    const base = i * 12;
    for (let k = 0; k < 12; k++) {
      const val = floats[base + k];
      dataView.setFloat32(offset, Number.isFinite(val) ? val : 0, true);
      offset += 4;
    }
    offset += 2;
  }

  return buffer;
}
