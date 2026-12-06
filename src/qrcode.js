// Pure zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, ECC level M, Versions 1-10)
// emitting a compact vector SVG for offline hospital-PC -> iPad/iPhone PathExam deep-link handoff.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j += 1) rem[j] = rem[j + 1];
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j += 1) rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

// ISO/IEC 18004 Table 9 — ECC Level M (format indicator 0b00), Versions 1..10.
// Each entry: { version, ecPerBlock, blocks: [[count, dataCodewords], ...], align: [...] }
const VERSIONS_M = [
  { version: 1, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
  { version: 2, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
  { version: 3, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
  { version: 4, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
  { version: 5, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
  { version: 6, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] },
  { version: 7, ecPerBlock: 18, blocks: [[4, 31]], align: [6, 22, 38] },
  { version: 8, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { version: 9, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { version: 10, ecPerBlock: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] }
];

function totalDataCodewords(spec) {
  return spec.blocks.reduce((sum, [cnt, dc]) => sum + cnt * dc, 0);
}

function selectVersion(byteLen) {
  for (const spec of VERSIONS_M) {
    const countBits = spec.version <= 9 ? 8 : 16;
    const capBits = totalDataCodewords(spec) * 8;
    if (4 + countBits + byteLen * 8 <= capBits) return spec;
  }
  throw new Error(`QR payload too long (${byteLen} bytes; max 213 bytes)`);
}

function encodeDataCodewords(bytes, spec) {
  const totalDc = totalDataCodewords(spec);
  const capBits = totalDc * 8;
  const bits = [];
  const pushBits = (val, n) => {
    for (let i = n - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  // Mode 0100 = Byte mode
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  // Terminator up to 4 zero bits
  const term = Math.min(4, capBits - bits.length);
  for (let i = 0; i < term; i += 1) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);
  const out = new Uint8Array(totalDc);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i += 1) {
    let v = 0;
    for (let b = 0; b < 8; b += 1) v = (v << 1) | bits[i * 8 + b];
    out[i] = v;
  }
  // Alternate 0xEC, 0x11 pad bytes
  const pads = [0xec, 0x11];
  for (let i = byteCount, p = 0; i < totalDc; i += 1, p ^= 1) out[i] = pads[p];
  return out;
}

function interleaveBlocks(dataCodewords, spec) {
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, dc] of spec.blocks) {
    for (let i = 0; i < count; i += 1) {
      const slice = dataCodewords.subarray(offset, offset + dc);
      offset += dc;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
    }
  }
  const maxDc = Math.max(...dataBlocks.map((b) => b.length));
  const out = [];
  for (let i = 0; i < maxDc; i += 1) {
    for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const ec of ecBlocks) out.push(ec[i]);
  }
  return Uint8Array.from(out);
}

function formatBits(mask) {
  // ECC Level M indicator = 00
  const data = (0b00 << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function buildBaseGrid(spec) {
  const size = 17 + spec.version * 4;
  // grid: 0 = light, 1 = dark; isFunc: 1 = reserved function module
  const grid = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    grid[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6
          || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFunc(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  const centers = spec.align;
  for (const r of centers) {
    for (const c of centers) {
      if (isFunc[r][c]) continue; // Skip finder overlaps
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }

  // Reserve format info areas + mandatory dark module
  for (let i = 0; i <= 8; i += 1) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i += 1) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Version info blocks (versions >= 7)
  if (spec.version >= 7) {
    const vb = versionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const dark = Boolean((vb >>> i) & 1);
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  return { size, grid, isFunc };
}

function writeFormatInfo(grid, size, mask) {
  const bits = formatBits(mask);
  const bit = (i) => (bits >>> i) & 1;
  // Top-left around finder
  for (let i = 0; i <= 5; i += 1) grid[8][i] = bit(14 - i);
  grid[8][7] = bit(8);
  grid[8][8] = bit(7);
  grid[7][8] = bit(6);
  for (let i = 0; i <= 5; i += 1) grid[5 - i][8] = bit(5 - i);
  // Bottom-left and top-right
  for (let i = 0; i <= 6; i += 1) grid[size - 1 - i][8] = bit(14 - i);
  for (let i = 0; i <= 7; i += 1) grid[8][size - 8 + i] = bit(7 - i);
}

function placeData(grid, isFunc, size, codewords) {
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // Skip vertical timing column
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        let dark = 0;
        if (bitIdx < totalBits) {
          dark = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        grid[r][c] = dark;
      }
    }
    upward = !upward;
  }
}

const MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
];

function applyMask(baseGrid, isFunc, size, mask) {
  const fn = MASK_FNS[mask];
  const out = baseGrid.map((row) => new Uint8Array(row));
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isFunc[r][c] && fn(r, c)) out[r][c] ^= 1;
    }
  }
  writeFormatInfo(out, size, mask);
  return out;
}

function penaltyScore(grid, size) {
  let score = 0;
  // Rule 1: adjacent runs >= 5
  for (let r = 0; r < size; r += 1) {
    let runH = 1;
    let runV = 1;
    for (let c = 1; c < size; c += 1) {
      if (grid[r][c] === grid[r][c - 1]) {
        runH += 1;
        if (runH === 5) score += 3;
        else if (runH > 5) score += 1;
      } else runH = 1;
      if (grid[c][r] === grid[c - 1][r]) {
        runV += 1;
        if (runV === 5) score += 3;
        else if (runV > 5) score += 1;
      } else runV = 1;
    }
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3;
    }
  }
  // Rule 3: finder-like 1:1:3:1:1 patterns
  const matchPat = (arr, i) => (
    (arr[i] === 1 && arr[i + 1] === 0 && arr[i + 2] === 1 && arr[i + 3] === 1 && arr[i + 4] === 1
      && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 0 && arr[i + 8] === 0 && arr[i + 9] === 0 && arr[i + 10] === 0)
    || (arr[i] === 0 && arr[i + 1] === 0 && arr[i + 2] === 0 && arr[i + 3] === 0 && arr[i + 4] === 1
      && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 1 && arr[i + 8] === 1 && arr[i + 9] === 0 && arr[i + 10] === 1)
  );
  const colBuf = new Uint8Array(size);
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) colBuf[c] = grid[c][r];
    for (let i = 0; i <= size - 11; i += 1) {
      if (matchPat(grid[r], i)) score += 40;
      if (matchPat(colBuf, i)) score += 40;
    }
  }
  // Rule 4: dark ratio balance
  let dark = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) if (grid[r][c]) dark += 1;
  }
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

/**
 * Encode a UTF-8 string into an ISO/IEC 18004 QR Code matrix (ECC Level M, Versions 1..10).
 * Returns `{ version, size, mask, modules }` where `modules[r][c]` is 1 (dark) or 0 (light).
 */
export function encodeQr(text) {
  const bytes = new TextEncoder().encode(String(text ?? ''));
  const spec = selectVersion(bytes.length);
  const dataCodewords = encodeDataCodewords(bytes, spec);
  const interleaved = interleaveBlocks(dataCodewords, spec);
  const { size, grid, isFunc } = buildBaseGrid(spec);
  placeData(grid, isFunc, size, interleaved);

  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = applyMask(grid, isFunc, size, mask);
    const sc = penaltyScore(candidate, size);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestModules = candidate;
    }
  }
  return { version: spec.version, size, mask: bestMask, modules: bestModules };
}

/**
 * Render an ISO/IEC 18004 QR Code as a crisp, self-contained offline SVG string.
 */
export function qrSvg(text, { margin = 4, pixelSize = 200, fg = '#111827', bg = '#ffffff', label = 'QR code' } = {}) {
  const qr = encodeQr(text);
  const dim = qr.size + margin * 2;
  const parts = [];
  for (let r = 0; r < qr.size; r += 1) {
    let c = 0;
    while (c < qr.size) {
      if (qr.modules[r][c]) {
        const start = c;
        while (c < qr.size && qr.modules[r][c]) c += 1;
        parts.push(`M${start + margin},${r + margin}h${c - start}v1h-${c - start}z`);
      } else {
        c += 1;
      }
    }
  }
  const safeLabel = String(label).replace(/[&<>"']/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${pixelSize}" height="${pixelSize}" role="img" aria-label="${safeLabel}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="${bg}"/><path fill="${fg}" d="${parts.join('')}"/></svg>`;
}
