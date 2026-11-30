import fs from 'fs';
import zlib from 'zlib';

function createPNG(width, height, drawFn) {
  const bytesPerPixel = 4;
  const rowSize = 1 + width * bytesPerPixel;
  const rawData = Buffer.alloc(rowSize * height);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowSize;
    rawData[rowOffset] = 0; // Filter type 0 (None)
    for (let x = 0; x < width; x++) {
      const pixelOffset = rowOffset + 1 + x * bytesPerPixel;
      const [r, g, b, a] = drawFn(x, y, width, height);
      rawData[pixelOffset] = r;
      rawData[pixelOffset + 1] = g;
      rawData[pixelOffset + 2] = b;
      rawData[pixelOffset + 3] = a;
    }
  }

  const deflated = zlib.deflateSync(rawData);

  function makeChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    const combined = Buffer.concat([typeBuf, data]);
    const crc = crc32(combined);
    crcBuf.writeUInt32BE(crc, 0);
    return Buffer.concat([len, combined, crcBuf]);
  }

  const crcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[n] = c >>> 0;
  }

  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', deflated),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

// Icon drawer: OpenSCAD style isometric 3D cube with gradient background
function drawIcon(x, y, w, h) {
  const nx = (x / w) * 2 - 1;
  const ny = (y / h) * 2 - 1;
  const dist = Math.sqrt(nx * nx + ny * ny);

  // Background rounded rect
  const cornerRadius = 0.28;
  const qx = Math.max(0, Math.abs(nx) - (1 - cornerRadius));
  const qy = Math.max(0, Math.abs(ny) - (1 - cornerRadius));
  const cornerDist = Math.sqrt(qx * qx + qy * qy);

  if (cornerDist > cornerRadius) {
    return [0, 0, 0, 0];
  }

  // Modern slate dark gradient
  let r = Math.round(15 + (1 - ny) * 15);
  let g = Math.round(23 + (1 - ny) * 20);
  let b = Math.round(42 + (1 - ny) * 35);

  // Isometric cube geometry
  // Top face, Left face, Right face
  const cx = 0;
  const cy = -0.05;
  const px = nx - cx;
  const py = ny - cy;
  const s = 0.55;

  // Isometric transform checks
  // Top face: diamond around top
  const topY = py - (-s * 0.5);
  if (Math.abs(px) / 0.6 + Math.abs(py + 0.15) / 0.35 <= 1 && py < -0.15 + 0.35 * (1 - Math.abs(px) / 0.6)) {
    // Yellowish OpenSCAD orange top
    return [245, 158, 11, 255]; // Amber 500
  }

  // Left face
  if (px >= -0.55 && px <= 0 && py >= -0.15 && py <= 0.45 && (py - px * 0.55) <= 0.75) {
    return [217, 119, 6, 255]; // Amber 600
  }

  // Right face
  if (px >= 0 && px <= 0.55 && py >= -0.15 && py <= 0.45 && (py + px * 0.55) <= 0.75) {
    return [180, 83, 9, 255]; // Amber 700
  }

  // Cyan accent dot/ring
  if (dist > 0.75 && dist < 0.82 && (nx > 0.4 || ny > 0.4)) {
    return [6, 182, 212, 255]; // Cyan 500
  }

  return [r, g, b, 255];
}

fs.writeFileSync('public/icon-192.png', createPNG(192, 192, drawIcon));
fs.writeFileSync('public/icon-512.png', createPNG(512, 512, drawIcon));
console.log('Icons generated successfully!');
