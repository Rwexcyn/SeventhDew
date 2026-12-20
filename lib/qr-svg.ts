/**
 * Minimal, zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1–6).
 * Enough for LAN pairing URLs up to 106 UTF-8 bytes, e.g. http://192.168.1.5:3050/present/abcd1234?t=...
 */

type QrVersionSpec = {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number[];
  alignment: number[];
};

// Level M (approx. 15% recovery) specs from ISO/IEC 18004 Table 9.
const VERSION_SPECS: QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: [16], alignment: [] },
  { version: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: [28], alignment: [6, 18] },
  { version: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: [44], alignment: [6, 22] },
  { version: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: [32, 32], alignment: [6, 26] },
  { version: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: [43, 43], alignment: [6, 30] },
  { version: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: [27, 27, 27, 27], alignment: [6, 34] },
];

// GF(256) with primitive polynomial 0x11d (285).
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(data.length + ecCount);
  rem.set(data, 0);
  for (let i = 0; i < data.length; i += 1) {
    const factor = rem[i];
    if (factor === 0) continue;
    for (let j = 1; j < gen.length; j += 1) {
      rem[i + j] ^= gfMul(gen[j], factor);
    }
  }
  return rem.slice(data.length);
}

function pickSpec(byteLength: number): QrVersionSpec {
  // Byte mode overhead: 4-bit mode + 8-bit length = 12 bits + 4-bit terminator -> ceil((12+8*n)/8) = n+2
  const needed = byteLength + 2;
  const spec = VERSION_SPECS.find((item) => needed <= item.dataCodewords);
  if (!spec) {
    throw new Error(`QR URL too long (${byteLength} bytes, max 106 bytes)`);
  }
  return spec;
}

function encodeCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  // Mode 0100 (Byte), 8-bit count (valid for Versions 1–9).
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const byte of bytes) pushBits(byte, 8);
  const maxBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  pushBits(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    data.push(b);
  }
  let padToggle = true;
  while (data.length < spec.dataCodewords) {
    data.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }

  // Split into RS blocks and interleave data + EC codewords.
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const blockLen of spec.blocks) {
    const block = Uint8Array.from(data.slice(offset, offset + blockLen));
    offset += blockLen;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
  }

  const out: number[] = [];
  const maxDataLen = Math.max(...spec.blocks);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) if (i < block.length) out.push(block[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const block of ecBlocks) out.push(block[i]);
  }
  return Uint8Array.from(out);
}

// 15-bit format info for ECC level M (00) + mask (0..7), BCH-encoded & XOR'd with 0x5412.
function computeFormatBits(mask: number): number {
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function buildBaseMatrix(spec: QrVersionSpec) {
  const n = spec.size;
  const modules: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const reserved: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setModule = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r][c] = dark;
    reserved[r][c] = true;
  };

  const placeFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inBox && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setModule(r, c, dark);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  // Timing patterns.
  for (let i = 8; i < n - 8; i += 1) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  // Alignment patterns (skip corners overlapping finder patterns).
  for (const ar of spec.alignment) {
    for (const ac of spec.alignment) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === n - 7) || (ar === n - 7 && ac === 6)) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setModule(ar + dr, ac + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format information strips.
  for (let i = 0; i < 9; i += 1) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][n - 1 - i] = true;
    reserved[n - 1 - i][8] = true;
  }

  // Fixed dark module.
  setModule(n - 8, 8, true);

  return { modules, reserved };
}

function applyMaskPredicate(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function writeFormatInfo(modules: boolean[][], mask: number) {
  const n = modules.length;
  const bits = computeFormatBits(mask);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;

  // Top-left around finder pattern.
  for (let i = 0; i <= 5; i += 1) modules[8][i] = bit(14 - i);
  modules[8][7] = bit(8);
  modules[8][8] = bit(7);
  modules[7][8] = bit(6);
  for (let i = 0; i <= 5; i += 1) modules[5 - i][8] = bit(5 - i);

  // Bottom-left & top-right mirrors.
  for (let i = 0; i < 7; i += 1) modules[n - 1 - i][8] = bit(14 - i);
  for (let i = 0; i < 8; i += 1) modules[8][n - 8 + i] = bit(7 - i);
}

function placeData(modules: boolean[][], reserved: boolean[][], codewords: Uint8Array, mask: number) {
  const n = modules.length;
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  let up = true;

  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1; // Skip vertical timing column.
    for (let step = 0; step < n; step += 1) {
      const r = up ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = col - dc;
        if (reserved[r][c]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          dark = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex += 1;
        }
        if (applyMaskPredicate(mask, r, c)) dark = !dark;
        modules[r][c] = dark;
      }
    }
    up = !up;
  }
}

function penaltyScore(modules: boolean[][]): number {
  const n = modules.length;
  let penalty = 0;
  // Rule 1: runs of 5+ same-color modules in rows & cols.
  for (let r = 0; r < n; r += 1) {
    let run = 1;
    for (let c = 1; c < n; c += 1) {
      if (modules[r][c] === modules[r][c - 1]) run += 1;
      else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }
  for (let c = 0; c < n; c += 1) {
    let run = 1;
    for (let r = 1; r < n; r += 1) {
      if (modules[r][c] === modules[r - 1][c]) run += 1;
      else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }
  // Rule 2: 2x2 solid blocks.
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) penalty += 3;
    }
  }
  // Rule 4: balance of dark modules.
  let darkCount = 0;
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (modules[r][c]) darkCount += 1;
  const pct = (darkCount * 100) / (n * n);
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return penalty;
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = pickSpec(bytes.length);
  const codewords = encodeCodewords(bytes, spec);
  const { modules: base, reserved } = buildBaseMatrix(spec);

  let bestMatrix: boolean[][] | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = base.map((row) => row.slice());
    placeData(candidate, reserved, codewords, mask);
    writeFormatInfo(candidate, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMatrix = candidate;
    }
  }
  return bestMatrix!;
}

export function renderQrSvg(text: string, size = 200): string {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const quiet = 3;
  const viewSize = n + quiet * 2;
  let paths = "";
  for (let r = 0; r < n; r += 1) {
    let c = 0;
    while (c < n) {
      if (!matrix[r][c]) {
        c += 1;
        continue;
      }
      let end = c + 1;
      while (end < n && matrix[r][end]) end += 1;
      paths += `M${c + quiet},${r + quiet}h${end - c}v1h-${end - c}z`;
      c = end;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="iPad 扫码连接二维码"><rect width="${viewSize}" height="${viewSize}" fill="#ffffff"/><path d="${paths}" fill="#142334"/></svg>`;
}
