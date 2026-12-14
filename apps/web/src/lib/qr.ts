// Pure TypeScript ISO/IEC 18004 QR Code encoder (Error Correction Level L, Versions 1..10, Byte mode).
// Generates genuinely scannable QR code matrices rendered as pure SVG with zero external APIs.

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: Array<{ count: number; dataCodewords: number }>;
  alignment: number[];
}

const VERSION_SPECS: QrVersionSpec[] = [
  {
    version: 1,
    size: 21,
    dataCodewords: 19,
    ecPerBlock: 7,
    blocks: [{ count: 1, dataCodewords: 19 }],
    alignment: [],
  },
  {
    version: 2,
    size: 25,
    dataCodewords: 34,
    ecPerBlock: 10,
    blocks: [{ count: 1, dataCodewords: 34 }],
    alignment: [6, 18],
  },
  {
    version: 3,
    size: 29,
    dataCodewords: 55,
    ecPerBlock: 15,
    blocks: [{ count: 1, dataCodewords: 55 }],
    alignment: [6, 22],
  },
  {
    version: 4,
    size: 33,
    dataCodewords: 80,
    ecPerBlock: 20,
    blocks: [{ count: 1, dataCodewords: 80 }],
    alignment: [6, 26],
  },
  {
    version: 5,
    size: 37,
    dataCodewords: 108,
    ecPerBlock: 26,
    blocks: [{ count: 1, dataCodewords: 108 }],
    alignment: [6, 30],
  },
  {
    version: 6,
    size: 41,
    dataCodewords: 136,
    ecPerBlock: 18,
    blocks: [{ count: 2, dataCodewords: 68 }],
    alignment: [6, 34],
  },
  {
    version: 7,
    size: 45,
    dataCodewords: 156,
    ecPerBlock: 20,
    blocks: [{ count: 2, dataCodewords: 78 }],
    alignment: [6, 22, 38],
  },
  {
    version: 8,
    size: 49,
    dataCodewords: 194,
    ecPerBlock: 24,
    blocks: [{ count: 2, dataCodewords: 97 }],
    alignment: [6, 24, 42],
  },
  {
    version: 9,
    size: 53,
    dataCodewords: 232,
    ecPerBlock: 30,
    blocks: [{ count: 2, dataCodewords: 116 }],
    alignment: [6, 26, 46],
  },
  {
    version: 10,
    size: 57,
    dataCodewords: 274,
    ecPerBlock: 18,
    blocks: [
      { count: 2, dataCodewords: 68 },
      { count: 2, dataCodewords: 69 },
    ],
    alignment: [6, 28, 50],
  },
];

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) {
    return 0;
  }
  const logA = GF_LOG[a] ?? 0;
  const logB = GF_LOG[b] ?? 0;
  return GF_EXP[logA + logB] ?? 0;
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const factor = GF_EXP[i] ?? 1;
    for (let j = 0; j < poly.length; j += 1) {
      const coeff = poly[j] ?? 0;
      next[j] = (next[j] ?? 0) ^ coeff;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(coeff, factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecLength: number): number[] {
  const gen = rsGeneratorPoly(ecLength);
  const res = new Array<number>(ecLength).fill(0);
  for (const byte of data) {
    const factor = byte ^ (res[0] ?? 0);
    res.shift();
    res.push(0);
    if (factor !== 0) {
      for (let i = 0; i < ecLength; i += 1) {
        res[i] = (res[i] ?? 0) ^ gfMul(gen[i + 1] ?? 0, factor);
      }
    }
  }
  return res;
}

function pickVersion(byteLength: number): QrVersionSpec {
  for (const spec of VERSION_SPECS) {
    const countBits = spec.version <= 9 ? 8 : 16;
    const capacity = Math.floor((spec.dataCodewords * 8 - 4 - countBits) / 8);
    if (byteLength <= capacity) {
      return spec;
    }
  }
  return VERSION_SPECS[VERSION_SPECS.length - 1]!;
}

function encodeCodewords(bytes: Uint8Array, spec: QrVersionSpec): number[] {
  const countBits = spec.version <= 9 ? 8 : 16;
  const maxBytes = Math.floor((spec.dataCodewords * 8 - 4 - countBits) / 8);
  const clipped = bytes.slice(0, maxBytes);

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  // Mode indicator: 0100 (Byte mode)
  pushBits(0b0100, 4);
  pushBits(clipped.length, countBits);
  for (const b of clipped) {
    pushBits(b, 8);
  }

  const totalDataBits = spec.dataCodewords * 8;
  const terminatorLen = Math.min(4, totalDataBits - bits.length);
  pushBits(0, terminatorLen);

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) {
      byte = (byte << 1) | (bits[i + j] ?? 0);
    }
    dataCodewords.push(byte);
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < spec.dataCodewords) {
    dataCodewords.push(padBytes[padIdx % 2] ?? 0xec);
    padIdx += 1;
  }

  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (const group of spec.blocks) {
    for (let c = 0; c < group.count; c += 1) {
      const slice = dataCodewords.slice(offset, offset + group.dataCodewords);
      offset += group.dataCodewords;
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
    }
  }

  const interleaved: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        interleaved.push(block[i] ?? 0);
      }
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const block of ecBlocks) {
      if (i < block.length) {
        interleaved.push(block[i] ?? 0);
      }
    }
  }

  return interleaved;
}

function computeFormatBits(mask: number): number {
  // Error correction level L = 01
  const data = (0b01 << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function setModule(
  modules: boolean[][],
  isFunction: boolean[][],
  row: number,
  col: number,
  dark: boolean,
): void {
  const mRow = modules[row];
  const fRow = isFunction[row];
  if (mRow && fRow && col >= 0 && col < mRow.length) {
    mRow[col] = dark;
    fRow[col] = true;
  }
}

function drawFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  top: number,
  left: number,
  size: number,
): void {
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) {
        continue;
      }
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setModule(modules, isFunction, r, c, inOuter && (onBorder || inCenter));
    }
  }
}

function drawAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
): void {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setModule(modules, isFunction, centerRow + dr, centerCol + dc, dist !== 1);
    }
  }
}

function drawFormatInfo(
  modules: boolean[][],
  isFunction: boolean[][],
  size: number,
  mask: number,
): void {
  const bits = computeFormatBits(mask);
  for (let i = 0; i <= 5; i += 1) {
    setModule(modules, isFunction, 8, i, ((bits >> (14 - i)) & 1) === 1);
  }
  setModule(modules, isFunction, 8, 7, ((bits >> 8) & 1) === 1);
  setModule(modules, isFunction, 8, 8, ((bits >> 7) & 1) === 1);
  setModule(modules, isFunction, 7, 8, ((bits >> 6) & 1) === 1);
  for (let i = 9; i < 15; i += 1) {
    setModule(modules, isFunction, 14 - i, 8, ((bits >> (14 - i)) & 1) === 1);
  }

  for (let i = 0; i < 8; i += 1) {
    setModule(modules, isFunction, 8, size - 1 - i, ((bits >> i) & 1) === 1);
  }
  for (let i = 8; i < 15; i += 1) {
    setModule(modules, isFunction, size - 15 + i, 8, ((bits >> i) & 1) === 1);
  }
  setModule(modules, isFunction, size - 8, 8, true);
}

function drawVersionInfo(
  modules: boolean[][],
  isFunction: boolean[][],
  size: number,
  version: number,
): void {
  if (version < 7) {
    return;
  }
  const bits = computeVersionBits(version);
  for (let i = 0; i < 18; i += 1) {
    const bit = ((bits >> i) & 1) === 1;
    const a = Math.floor(i / 3);
    const b = size - 11 + (i % 3);
    setModule(modules, isFunction, a, b, bit);
    setModule(modules, isFunction, b, a, bit);
  }
}

export function generateQrMatrix(value: string): boolean[][] {
  const bytes = new TextEncoder().encode(value || ' ');
  const spec = pickVersion(bytes.length);
  const size = spec.size;

  const modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunction = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  // Finder patterns
  drawFinderPattern(modules, isFunction, 0, 0, size);
  drawFinderPattern(modules, isFunction, 0, size - 7, size);
  drawFinderPattern(modules, isFunction, size - 7, 0, size);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    setModule(modules, isFunction, 6, i, dark);
    setModule(modules, isFunction, i, 6, dark);
  }

  // Alignment patterns
  const centers = spec.alignment;
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0);
      if (isCorner) {
        continue;
      }
      const r = centers[i];
      const c = centers[j];
      if (r !== undefined && c !== undefined) {
        drawAlignmentPattern(modules, isFunction, r, c);
      }
    }
  }

  // Reserve format & version info areas (using mask 0: (r + c) % 2 === 0)
  const mask = 0;
  drawFormatInfo(modules, isFunction, size, mask);
  drawVersionInfo(modules, isFunction, size, spec.version);

  // Place data bits in zig-zag order
  const codewords = encodeCodewords(bytes, spec);
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) {
      rightCol = 5;
    }
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset += 1) {
        const col = rightCol - offset;
        const funcRow = isFunction[row];
        const modRow = modules[row];
        if (!funcRow || !modRow || funcRow[col]) {
          continue;
        }
        let dark = false;
        if (bitIndex < totalBits) {
          const byte = codewords[bitIndex >> 3] ?? 0;
          dark = ((byte >> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex += 1;
        }
        // Apply mask 0: (row + col) % 2 === 0
        if ((row + col) % 2 === 0) {
          dark = !dark;
        }
        modRow[col] = dark;
      }
    }
    upward = !upward;
  }

  return modules;
}
