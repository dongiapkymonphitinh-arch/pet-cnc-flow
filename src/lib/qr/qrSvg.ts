/**
 * Pure-TypeScript ISO/IEC 18004 QR Code Generator (Byte Mode, ECC-L, Version 1–6)
 * 0% phụ thuộc ngoài — tạo mã QR chuẩn quét ngay bằng camera iPhone/Android kể cả khi offline.
 */

const VERSION_CAPACITY_L = [0, 17, 32, 53, 78, 106, 134];
const VERSION_TOTAL_CW = [0, 26, 44, 70, 100, 134, 172];
const VERSION_ECC_CW = [0, 7, 10, 15, 20, 26, 36]; // 1 block for v1..v5, 2 blocks for v6 (18*2)
const VERSION_ALIGN: number[][] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
];

// GF(256) arithmetic (poly 0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly: Uint8Array = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function encodeDataCodewords(bytes: Uint8Array, version: number): Uint8Array {
  const totalDataCw = VERSION_TOTAL_CW[version] - VERSION_ECC_CW[version];
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Mode indicator: Byte = 0100
  pushBits(0b0100, 4);
  // Character count (8 bits for versions 1..9)
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }
  // Terminator up to 4 zero bits
  const maxBits = totalDataCw * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(totalDataCw);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    out[idx++] = b;
  }

  let padToggle = 0;
  while (idx < totalDataCw) {
    out[idx++] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }
  return out;
}

function buildFinalCodewords(dataCw: Uint8Array, version: number): Uint8Array {
  if (version < 6) {
    const ec = rsRemainder(dataCw, VERSION_ECC_CW[version]);
    const out = new Uint8Array(dataCw.length + ec.length);
    out.set(dataCw, 0);
    out.set(ec, dataCw.length);
    return out;
  }
  // Version 6-L has 2 blocks of 68 data + 18 EC each
  const b1 = dataCw.slice(0, 68);
  const b2 = dataCw.slice(68, 136);
  const e1 = rsRemainder(b1, 18);
  const e2 = rsRemainder(b2, 18);
  const out = new Uint8Array(172);
  let p = 0;
  for (let i = 0; i < 68; i++) {
    out[p++] = b1[i];
    out[p++] = b2[i];
  }
  for (let i = 0; i < 18; i++) {
    out[p++] = e1[i];
    out[p++] = e2[i];
  }
  return out;
}

function computeFormatBits(mask: number): number {
  // ECC-L = 01
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

export function generateQrMatrix(text: string): boolean[][] {
  const utf8 = new TextEncoder().encode(text.slice(0, 128));
  let version = 1;
  while (version < 6 && utf8.length > VERSION_CAPACITY_L[version]) {
    version++;
  }
  const clipped = utf8.slice(0, VERSION_CAPACITY_L[version]);
  const size = 17 + version * 4;

  const dataCw = encodeDataCodewords(clipped, version);
  const codewords = buildFinalCodewords(dataCw, version);

  const modules: boolean[][] = Array.from({ length: size }, () =>
    Array(size).fill(false)
  );
  const isFunc: boolean[][] = Array.from({ length: size }, () =>
    Array(size).fill(false)
  );

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = dark;
    isFunc[r][c] = true;
  };

  // Finder patterns + separators
  const drawFinder = (tr: number, tc: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = tr + dr;
        const c = tc + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment pattern (v2..v6)
  const align = VERSION_ALIGN[version];
  if (align.length === 2) {
    const ar = align[1];
    const ac = align[1];
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFunc(ar + dr, ac + dc, dist !== 1);
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Dark module & reserve format areas
  setFunc(size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }

  // Place data bits (zigzag right-to-left) with Mask 0 ((r + c) % 2 === 0)
  const mask = 0;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vert : vert;
        if (!isFunc[row][col]) {
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
          }
          if ((row + col) % 2 === 0) dark = !dark;
          modules[row][col] = dark;
        }
      }
    }
  }

  // Write format bits
  const fmt = computeFormatBits(mask);
  for (let i = 0; i <= 5; i++) modules[8][i] = ((fmt >>> i) & 1) === 1;
  modules[8][7] = ((fmt >>> 6) & 1) === 1;
  modules[8][8] = ((fmt >>> 7) & 1) === 1;
  modules[7][8] = ((fmt >>> 8) & 1) === 1;
  for (let i = 9; i < 15; i++) modules[14 - i][8] = ((fmt >>> i) & 1) === 1;
  for (let i = 0; i < 8; i++) modules[size - 1 - i][8] = ((fmt >>> i) & 1) === 1;
  for (let i = 8; i < 15; i++) modules[8][size - 15 + i] = ((fmt >>> i) & 1) === 1;

  return modules;
}
