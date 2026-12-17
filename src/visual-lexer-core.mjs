// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';
import {ensureKernels} from './kernels.mjs';
import {kernelInstance, kernelModule, arenaHolder, takeArena, growArena, shrinkSharedKernels, ARENA_FLOOR, arenaTop} from './kernel-runtime.mjs';
import {TRANSFORMS} from './vardct-bases.mjs';

const cl = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v) | 0;

export const OPSIN_LUT = /* @__PURE__ */ (() => {
  const lut = new Int32Array(256);
  for (let i = 0, m = 0; i < 256; i++) {
    while (511 * (2 * m + 1) ** 3 <= 2 ** 33 * (2 * i + 1)) m++;
    lut[i] = m;
  }
  return lut;
})();

function parseVisualLexerPacket(pkt) {
  if (!(pkt instanceof Uint8Array) || pkt.byteLength < 32 || pkt[0] !== 0 || pkt[1] !== 0x56 ||
      (pkt[2] !== 1 && pkt[2] !== 2) || pkt[2] === 2 && pkt.byteLength < 40)
    throw fault('JXL_INTERNAL', 'visual-lexer:packet');
  const version = pkt[2], shift = (typeof __RAPIER_JXL_VERSION__ === 'undefined' && version === 2) ? 8 : 0, dv = new DataView(pkt.buffer, pkt.byteOffset, pkt.byteLength);
  return {
    version, C: pkt[3], offG: dv.getUint32(4, true),
    ...(shift && {off256: dv.getUint32(8, true), off128: dv.getUint32(12, true)}),
    off64: dv.getUint32(8 + shift, true), off32: dv.getUint32(12 + shift, true),
    off16: dv.getUint32(16 + shift, true), off8: dv.getUint32(20 + shift, true),
    readLine: dv.getUint16(24 + shift, true), minEdge: shift ? dv.getUint16(34, true) : 0,
  };
}

export const visualLexerPacketShape = typeof __RAPIER_JXL_VERSION__ !== 'undefined'
  ? parseVisualLexerPacket
  : function visualLexerPacketShape(pkt) {
      const parsed = parseVisualLexerPacket(pkt);
      const {version, C} = parsed, v2 = version === 2;
      const bad = what => { throw fault('JXL_INTERNAL', 'visual-lexer:shape:' + what); };
      if (C < 1 || C > (v2 ? 96 : 112)) bad('C');
      for (let i = v2 ? 36 : 26; i < (v2 ? 40 : 32); i++) if (pkt[i] !== 0) bad('reserved');
      const {subpackets} = verifyVisualLexerFanIn(pkt);
      const want = {
        offG: [v2 ? 20 : 16, [v2 ? 6 + C : 6]], off64: [v2 ? 16 + C : 16, [v2 ? C : C + 4]],
        off32: [16 + C, [C + 4]], off16: [16 + C, v2 ? [C + 8] : [C + 4, C + 8]], off8: [16 + C, [v2 ? 2 : 8]],
        off256: [16 + C, [C]], off128: [16 + C, [C]],
      };
      for (const [name, {d, n1, n2, no, s1, s2, s1b}] of Object.entries(subpackets)) {
        const [inputs, outputs] = want[name];
        if (d !== inputs || !outputs.includes(no) || n1 < 1 || (s1b && !n2) || s1 < 1 || s1 > 30 || s2 < 1 || s2 > 30) bad(name);
      }
      return {...parsed, subpackets};
    };

function verifyVisualLexerFanIn(pkt) {
  const parsed = parseVisualLexerPacket(pkt);
  const wv = new Int8Array(pkt.buffer, pkt.byteOffset, pkt.byteLength);
  const dv = new DataView(pkt.buffer, pkt.byteOffset, pkt.byteLength);
  const INT32_MAX = 2147483647;
  let worstBound = 0;
  const subpackets = {};
  const entries = Object.entries(parsed).filter(([name]) => name.startsWith('off'));
  const minOff = parsed.version === 1 ? 32 : 40;
  for (const [name, off] of entries) {
    if ((off & 1) || off < minOff || off + 8 > pkt.byteLength) throw fault('JXL_INTERNAL', 'visual-lexer:subpacket:' + name);
    if (pkt[off] > 30 || pkt[off + 1] !== 0x4d) throw fault('JXL_INTERNAL', 'visual-lexer:subpacket:' + name);
    const d = pkt[off + 2], n1 = pkt[off + 3], n2 = pkt[off + 4], no = pkt[off + 5], s1 = pkt[off + 6], s2 = pkt[off + 7], s1b = pkt[off] || s1;
    const w1 = off + 8, w2 = w1 + n1 * d, lastH = n2 > 0 ? n2 : n1, wo = w2 + n2 * n1;
    const b1 = off + ((8 + n1 * d + n2 * n1 + no * lastH + 1) & ~1), b2 = b1 + n1 * 2, bo = b2 + n2 * 2;
    if (bo + no * 2 > pkt.byteLength) throw fault('JXL_INTERNAL', 'visual-lexer:subpacket:' + name);
    let subWorst = 0;
    const checkRows = (wOff, bOff, rows, cols, xMax, sh) => {
      const half = 1 << (sh - 1);
      for (let i = 0; i < rows; i++) {
        let rowAbs = Math.abs(dv.getInt16(bOff + i * 2, true) << 6) + half;
        for (let j = 0; j < cols; j++) {
          const w = wv[wOff + i * cols + j];
          if (w === -128) throw fault('JXL_INTERNAL', 'visual-lexer:weight-128:' + name);
          rowAbs += Math.abs(w) * xMax;
        }
        if (rowAbs >= INT32_MAX) throw fault('JXL_INTERNAL', 'visual-lexer:overflow:' + name);
        if (rowAbs > subWorst) subWorst = rowAbs;
        if (rowAbs > worstBound) worstBound = rowAbs;
      }
    };
    checkRows(w1, b1, n1, d, 8192, s1);
    if (n2 > 0) checkRows(w2, b2, n2, n1, 1024, s1b);
    checkRows(wo, bo, no, lastH, 1024, s2);
    subpackets[name] = {d, n1, n2, no, s1, s2, s1b: pkt[off], maxAccumulatorBound: subWorst};
  }
  return {verified: true, maxAccumulatorBound: worstBound, headroomRatio: Number((INT32_MAX / Math.max(1, worstBound)).toFixed(2)), subpackets};
}

let vlHolder = null, vlLutBuf = null, vlLutPtr = -1;
function takeVlArena() {
  vlHolder ||= arenaHolder(() => { vlLutBuf = null; vlLutPtr = -1; });
  takeArena(vlHolder);
}
function ensureOpsinLut(memory, lutPtr) {
  if (vlLutBuf !== memory.buffer || vlLutPtr !== lutPtr) {
    new Int32Array(memory.buffer, lutPtr, 256).set(OPSIN_LUT);
    vlLutBuf = memory.buffer;
    vlLutPtr = lutPtr;
  }
}

function vlScratchBytes(n8, n16, n32, n64, C, bw, bh, v2) {
  const extra = v2 ? (Math.ceil(bw / 16) * Math.ceil(bh / 16) + Math.ceil(bw / 32) * Math.ceil(bh / 32)) * (16 + C) + C : 0;
  return (
    (n8 + n16 + n32 + n64) * 16 +
    (n64 + n32 + n16) * (C + 1) +
    n8 * 2 + (16 + C) * 2 + 1024 + extra
  ) * 4 + 16384;
}

const vlLexemeScratch = bw => 60 * (((bw << 3) + 9) & ~7) + 16;

function fillLexemesBanded(memory, exports, rgba, width, height, bw, bh, qIntentInt, destI32Off, workBase) {
  const lutPtr = workBase, rgbaPtr = lutPtr + 1024;
  const maxStripBh = 34, maxRgbaBytes = width * maxStripBh * 8 * 4, maxOutLen = bw * maxStripBh * 12;
  const outPtr = (rgbaPtr + maxRgbaBytes + 15) & ~15;
  const tilePtr = (outPtr + maxOutLen * 4 + 15) & ~15;
  ensureOpsinLut(memory, lutPtr);
  const memI32 = new Int32Array(memory.buffer);
  for (let by0 = 0; by0 < bh; by0 += 32) {
    const by1 = Math.min(bh, by0 + 32), cBy0 = Math.max(0, by0 - 1), cBy1 = Math.min(bh, by1 + 1);
    const subY0 = cBy0 * 8, subH = cBy1 === bh ? height - subY0 : (cBy1 - cBy0) * 8, subBh = cBy1 - cBy0;
    const stripBytes = width * subH * 4, byteOff = subY0 * width * 4;
    new Uint8Array(memory.buffer, rgbaPtr, stripBytes).set(rgba.subarray(byteOff, byteOff + stripBytes));
    exports.vlLexemes8(rgbaPtr, lutPtr, width | 0, subH | 0, bw | 0, subBh | 0, qIntentInt | 0, outPtr, tilePtr);
    const keep0 = (by0 - cBy0) * bw * 12, keepLen = (by1 - by0) * bw * 12;
    memI32.copyWithin(destI32Off + by0 * bw * 12, (outPtr >> 2) + keep0, (outPtr >> 2) + keep0 + keepLen);
  }
}

export function extractVisualLexemes8Wasm(rgba, width, height, bw, bh, qIntentInt) {
  ensureKernels();
  const {memory, exports} = kernelInstance();
  takeVlArena();
  const n8 = bw * bh, outLen = n8 * 12, lutPtr = arenaTop() > ARENA_FLOOR ? (arenaTop() + 15) & ~15 : 65536, rgbaPtr = lutPtr + 1024;
  if (n8 > 16384 && bh > 32) {
    const maxStripBh = 34, maxRgbaBytes = width * maxStripBh * 8 * 4, maxOutLen = bw * maxStripBh * 12;
    const outPtr = (rgbaPtr + maxRgbaBytes + 15) & ~15;
    const tilePtr = (outPtr + maxOutLen * 4 + 15) & ~15;
    const end = tilePtr + vlLexemeScratch(bw);
    if (memory.buffer.byteLength < end) growArena(end);
    ensureOpsinLut(memory, lutPtr);
    const out = new Int32Array(outLen);
    for (let by0 = 0; by0 < bh; by0 += 32) {
      const by1 = Math.min(bh, by0 + 32), cBy0 = Math.max(0, by0 - 1), cBy1 = Math.min(bh, by1 + 1);
      const subY0 = cBy0 * 8, subH = cBy1 === bh ? height - subY0 : (cBy1 - cBy0) * 8, subBh = cBy1 - cBy0;
      const stripBytes = width * subH * 4, byteOff = subY0 * width * 4;
      new Uint8Array(memory.buffer, rgbaPtr, stripBytes).set(rgba.subarray(byteOff, byteOff + stripBytes));
      exports.vlLexemes8(rgbaPtr, lutPtr, width | 0, subH | 0, bw | 0, subBh | 0, qIntentInt | 0, outPtr, tilePtr);
      const keep0 = (by0 - cBy0) * bw * 12, keepLen = (by1 - by0) * bw * 12;
      out.set(new Int32Array(memory.buffer, outPtr + keep0 * 4, keepLen), by0 * bw * 12);
    }
    return out;
  }
  const rgbaBytes = width * height * 4;
  const outPtr = (rgbaPtr + rgbaBytes + 15) & ~15;
  const tilePtr = (outPtr + outLen * 4 + 15) & ~15;
  const end = tilePtr + vlLexemeScratch(bw);
  if (memory.buffer.byteLength < end) growArena(end);
  ensureOpsinLut(memory, lutPtr);
  const src = rgba.byteLength === rgbaBytes ? rgba : rgba.subarray(0, rgbaBytes);
  new Uint8Array(memory.buffer, rgbaPtr, src.byteLength).set(src);
  exports.vlLexemes8(rgbaPtr, lutPtr, width | 0, height | 0, bw | 0, bh | 0, qIntentInt | 0, outPtr, tilePtr);
  return new Int32Array(memory.buffer).slice(outPtr >> 2, (outPtr >> 2) + outLen);
}

function detachWasmViews(val, wasmBuf, seen = new Set()) {
  if (!val || typeof val !== 'object') return val;
  if (ArrayBuffer.isView(val)) return val.buffer === wasmBuf ? val.slice() : val;
  if (seen.has(val)) return val;
  seen.add(val);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) val[i] = detachWasmViews(val[i], wasmBuf, seen);
    return val;
  }
  for (const k of Object.keys(val)) val[k] = detachWasmViews(val[k], wasmBuf, seen);
  return val;
}

export function withVisualLexerRgbaWasm(pkt, rgba, width, height, qIntent, wide, fn) {
  if (!(pkt instanceof Uint8Array) || pkt.byteLength < 32 || pkt[1] !== 0x56)
    throw fault('JXL_INTERNAL', 'visual-lexer:packet');
  ensureKernels();
  const bw = Math.ceil(width / 8), bh = Math.ceil(height / 8), C = pkt[3], n8 = bw * bh, outLen = 6 + n8 * 6;
  const pw16 = (bw + 1) >> 1, ph16 = (bh + 1) >> 1, n16 = pw16 * ph16;
  const pw32 = (pw16 + 1) >> 1, ph32 = (ph16 + 1) >> 1, n32 = pw32 * ph32;
  const pw64 = (pw32 + 1) >> 1, ph64 = (ph32 + 1) >> 1, n64 = pw64 * ph64;
  const at = arenaTop() > ARENA_FLOOR ? (arenaTop() + 15) & ~15 : 65536, featBytes = n8 * 12 * 4;
  const featPtr = (at + pkt.byteLength + 15) & ~15;
  const outPtr = (featPtr + featBytes + 15) & ~15;
  const scratchPtr = (outPtr + outLen * 4 + 15) & ~15;
  const lexNeed = vlScratchBytes(n8, n16, n32, n64, C, bw, bh, typeof __RAPIER_JXL_VERSION__ === 'undefined' && pkt[2] === 2);

  if (n8 <= 16384) {
    const rgbaBytes = width * height * 4;
    const lutPtr = scratchPtr, rgbaPtr = lutPtr + 1024, tilePtr = (rgbaPtr + rgbaBytes + 15) & ~15;
    const end = Math.max(tilePtr + vlLexemeScratch(bw), scratchPtr + lexNeed);
    const {memory, exports} = kernelInstance();
    takeVlArena();
    if (memory.buffer.byteLength < end) growArena(end);
    ensureOpsinLut(memory, lutPtr);
    const src = rgba.byteLength === rgbaBytes ? rgba : rgba.subarray(0, rgbaBytes);
    new Uint8Array(memory.buffer, rgbaPtr, src.byteLength).set(src);
    exports.vlLexemes8(rgbaPtr, lutPtr, width | 0, height | 0, bw | 0, bh | 0, qIntent | 0, featPtr, tilePtr);
    vlLutBuf = null; vlLutPtr = -1;
    new Uint8Array(memory.buffer).set(pkt, at);
    if (!exports.visualLex(at, featPtr, bw | 0, bh | 0, qIntent | 0, wide ? 1 : 0, outPtr, scratchPtr))
      throw fault('JXL_INTERNAL', 'visual-lexer:exec');
    return detachWasmViews(fn(new Int32Array(memory.buffer, outPtr, outLen)), memory.buffer);
  }

  const stripNeed = 1024 + width * 34 * 8 * 4 + bw * 34 * 12 * 4 + vlLexemeScratch(bw) + 64;
  const end = scratchPtr + Math.max(stripNeed, lexNeed);
  let {memory, exports} = kernelInstance();
  takeVlArena();
  try {
    if (memory.buffer.byteLength < end) growArena(end);
  } catch (cause) {
    memory = exports = null;
    shrinkSharedKernels();
    throw Object.assign(fault('JXL_MEMORY', 'visual-lexer:arena'), {cause});
  }
  try {
    fillLexemesBanded(memory, exports, rgba, width, height, bw, bh, qIntent, featPtr >> 2, scratchPtr);
    vlLutBuf = null; vlLutPtr = -1;
    new Uint8Array(memory.buffer).set(pkt, at);
    if (!exports.visualLex(at, featPtr, bw | 0, bh | 0, qIntent | 0, wide ? 1 : 0, outPtr, scratchPtr))
      throw fault('JXL_INTERNAL', 'visual-lexer:exec');
    return detachWasmViews(fn(new Int32Array(memory.buffer, outPtr, outLen)), memory.buffer);
  } finally {
    memory = exports = null;
    shrinkSharedKernels();
  }
}

export function evalVisualLexerWasm(pkt, feat8, bw, bh, qIntent, wide) {
  if (!(pkt instanceof Uint8Array) || pkt.byteLength < 32 || pkt[1] !== 0x56)
    throw fault('JXL_INTERNAL', 'visual-lexer:packet');
  ensureKernels();
  const C = pkt[3], n8 = bw * bh, outLen = 6 + n8 * 6;
  const pw16 = (bw + 1) >> 1, ph16 = (bh + 1) >> 1, n16 = pw16 * ph16;
  const pw32 = (pw16 + 1) >> 1, ph32 = (ph16 + 1) >> 1, n32 = pw32 * ph32;
  const pw64 = (pw32 + 1) >> 1, ph64 = (ph32 + 1) >> 1, n64 = pw64 * ph64;
  const at = n8 > 16384 ? 65536 : arenaTop() > ARENA_FLOOR ? (arenaTop() + 15) & ~15 : 65536;
  const featPtr = (at + pkt.byteLength + 15) & ~15;
  const outPtr = (featPtr + feat8.byteLength + 15) & ~15;
  const scratchPtr = (outPtr + outLen * 4 + 15) & ~15;
  const end = scratchPtr + vlScratchBytes(n8, n16, n32, n64, C, bw, bh, typeof __RAPIER_JXL_VERSION__ === 'undefined' && pkt[2] === 2);
  let memory, exports;
  if (n8 > 16384) {
    const pages = Math.ceil(end / 65536);
    try {
      memory = new WebAssembly.Memory({initial: pages, maximum: pages});
      exports = new WebAssembly.Instance(kernelModule(), {env: {memory}}).exports;
    } catch (cause) {
      throw Object.assign(fault('JXL_MEMORY', 'visual-lexer:arena'), {cause});
    }
  } else {
    ({memory, exports} = kernelInstance());
    takeVlArena();
    if (memory.buffer.byteLength < end) growArena(end);
    vlLutBuf = null; vlLutPtr = -1;
  }
  new Uint8Array(memory.buffer).set(pkt, at);
  const i32 = new Int32Array(memory.buffer);
  i32.set(feat8, featPtr >> 2);
  if (!exports.visualLex(at, featPtr, bw | 0, bh | 0, qIntent | 0, wide ? 1 : 0, outPtr, scratchPtr))
    throw fault('JXL_INTERNAL', 'visual-lexer:exec');
  return i32.slice(outPtr >> 2, (outPtr >> 2) + outLen);
}

export function evalVisualLexerFromRgbaWasm(pkt, rgba, width, height, qIntent, wide) {
  return withVisualLexerRgbaWasm(pkt, rgba, width, height, qIntent, wide, out => out.slice());
}

function anchorCoderQuality(readingIntent, wide = false) {
  const r = Math.max(0.1, Math.min(0.995, readingIntent ?? 0.85));
  let q;
  if (r <= 0.75) q = 58.0 * (r / 0.75);
  else if (r <= 0.85) q = 58.0 + (r - 0.75) * 145.0;
  else if (r <= 0.92) q = 72.5 + (r - 0.85) * 185.0;
  else q = 85.45 + (r - 0.92) * 175.0;
  if (wide && r <= 0.90) q += 1.2;
  return Math.max(8, Math.min(98.5, q));
}

export function pruneRareTransforms(layout) {
  if (!layout || !layout.length) return layout;
  const counts = new Map();
  for (const b of layout) {
    const f = TRANSFORMS[b.id]?.table;
    if (f) counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  const drop = new Set();
  for (const [f, c] of counts) if (c > 0 && c < 8) drop.add(f);
  if (!drop.size) return layout;
  const out = [];
  for (const b of layout) {
    const tr = TRANSFORMS[b.id];
    if (!tr || !drop.has(tr.table)) { out.push(b); continue; }
    const tw = Math.max(1, tr.width >> 3), th = Math.max(1, tr.height >> 3);
    for (let dy = 0; dy < th; dy++) for (let dx = 0; dx < tw; dx++) out.push({id: 0, bx: b.bx + dx, by: b.by + dy});
  }
  return out.sort((a, b) => (a.by - b.by) || (a.bx - b.bx));
}

const AQ_LEVELS_11 = [0.60, 0.75, 0.85, 0.95, 1.00, 1.05, 1.15, 1.30, 1.50, 1.75, 2.00];
const DZ_SCALES_5 = [0.72, 0.82, 1.00, 1.22, 1.44];
let POW2_256 = null;
function pow2Table() {
  if (POW2_256) return POW2_256;
  const t = new Float64Array(256);
  t[0] = 1;
  for (let k = 1, m = 2 ** 52; k < 256; k++) {
    const p = 1n << BigInt(53 * 256 + k);
    m = Math.round(m * 1.0027112750502025);
    while ((2n * BigInt(m) + 1n) ** 256n < p) m++;
    while ((2n * BigInt(m) - 1n) ** 256n > p) m--;
    t[k] = m / 2 ** 52;
  }
  return (POW2_256 = t);
}
const WHOLE_POW2 = [0.25, 0.5, 1, 2];
const pow2of256 = (t, e) => t[e & 255] * WHOLE_POW2[(e >> 8) + 2];

const MERGE_MARGIN = -119, GUARD_MARGIN = -100;
let gridScratch = null;
const tableCounts = new Int32Array(32);

function decodeLayoutRowMajor(rawOut, bw, bh, n8) {
  if (!n8) return [];
  const grid = n8 <= 65536
    ? (gridScratch && gridScratch.length >= n8 ? gridScratch : (gridScratch = new Int16Array(Math.max(n8, 4096))))
    : new Int16Array(n8);
  for (let i = 0; i < n8; i++) grid[i] = rawOut[6 + i * 6];
  tableCounts.fill(0);
  let maxTable = 0;
  for (let by = 0, rowOff = 0; by < bh; by++, rowOff += bw) {
    for (let bx = 0; bx < bw; bx++) {
      const i = rowOff + bx, tid = grid[i];
      if (tid <= 0) continue;
      const t = TRANSFORMS[tid], tw = Math.max(1, t.width >> 3), th = Math.max(1, t.height >> 3);
      if (tw * th > 1) {
        let calm = true;
        for (let dy = 0; dy < th && calm; dy++) {
          const y = by + dy;
          if (y >= bh) break;
          for (let dx = 0; dx < tw; dx++) {
            const x = bx + dx;
            if (x < bw && (rawOut[6 + (y * bw + x) * 6 + 5] | 0) < GUARD_MARGIN) { calm = false; break; }
          }
        }
        if (!calm) {
          for (let dy = 0; dy < th && by + dy < bh; dy++) {
            const r = (by + dy) * bw + bx;
            for (let dx = 0; dx < tw && bx + dx < bw; dx++) grid[r + dx] = 0;
          }
          continue;
        }
      }
      const f = t?.table | 0;
      if (f > 0) {
        tableCounts[f]++;
        if (f > maxTable) maxTable = f;
      }
    }
  }
  let hasDrop = false;
  for (let f = 1; f <= maxTable; f++) {
    if (tableCounts[f] > 0 && tableCounts[f] < 8) { hasDrop = true; break; }
  }
  if (hasDrop) {
    for (let by = 0, rowOff = 0; by < bh; by++, rowOff += bw) {
      for (let bx = 0; bx < bw; bx++) {
        const i = rowOff + bx, tid = grid[i];
        if (tid <= 0) continue;
        const tr = TRANSFORMS[tid], f = tr?.table | 0;
        if (f > 0 && tableCounts[f] > 0 && tableCounts[f] < 8) {
          const tw = Math.max(1, tr.width >> 3), th = Math.max(1, tr.height >> 3);
          for (let dy = 0; dy < th && by + dy < bh; dy++) {
            const r = (by + dy) * bw + bx;
            for (let dx = 0; dx < tw && bx + dx < bw; dx++) grid[r + dx] = 0;
          }
        }
      }
    }
  }
  const layout = [];
  for (let by = 0, rowOff = 0; by < bh; by++, rowOff += bw) {
    for (let bx = 0; bx < bw; bx++) {
      const tid = grid[rowOff + bx];
      if (tid >= 0) layout.push({id: tid, bx, by});
    }
  }
  return layout;
}

export function readVisualLexerVote(rawOut, n8, decoupledDeltaQ = false) {
  let hiMarginCells = 0;
  for (let i = 0; i < n8; i++) if ((rawOut[6 + i * 6 + 5] | 0) >= MERGE_MARGIN) hiMarginCells++;
  const g0 = rawOut[0] | 0, hiMarginShare = hiMarginCells / Math.max(1, n8);
  const pays = (decoupledDeltaQ || g0 >= -8) && hiMarginShare >= 0.2435;
  return {hiMarginCells, pays};
}

function readVisualLexerConfidence(rawOut, n8, decoupledDeltaQ = false) {
  const denom = Math.max(1, n8), vote = readVisualLexerVote(rawOut, n8, decoupledDeltaQ);
  let marginSum = 0, flatSum = 0;
  for (let i = 0; i < n8; i++) {
    const off = 6 + i * 6;
    marginSum += rawOut[off + 5] | 0;
    flatSum += rawOut[off + 4] | 0;
  }
  return {
    g0: rawOut[0] | 0,
    cells: n8,
    hiMarginCells: vote.hiMarginCells,
    hiMarginShare: vote.hiMarginCells / denom,
    meanMargin: marginSum / denom,
    meanFlatness: flatSum / denom,
    pays: vote.pays,
  };
}

export function decodeVisualLexerRecipe(rawOut, width, height, readingIntent, wide, fallbackQuality, fineQuant = false) {
  const bw = Math.ceil(width / 8), bh = Math.ceil(height / 8), n8 = bw * bh;
  const anchorQ = anchorCoderQuality(readingIntent ?? (fallbackQuality / 100), wide);
  const deltaQ = rawOut[0] / 128;
  const quality = Math.max(8, Math.min(98.8, Math.round((anchorQ + deltaQ) * 100) / 100));
  const slope = Math.max(0.30, Math.min(1.90, Math.round((0.75 + rawOut[1] / 128) * 1000) / 1000));
  const e0 = rawOut[2], e1 = rawOut[3], e2 = rawOut[4];
  const epfScale = e0 > e1 && e0 >= e2 && e0 > 8 ? 0.74 : e2 > e1 && e2 > e0 && e2 > 8 ? 1.24 : 1.0;

  const f0 = n8 > 0 ? rawOut[7] : 0;
  let uniformField = true, allUnitDz = true, nonDefaultSharp = 0;

  for (let i = 0; i < n8; i++) {
    const off = 6 + i * 6;
    if (rawOut[off + 1] !== f0) uniformField = false;
    if (Math.abs(rawOut[off + 2]) >= 23) allUnitDz = false;
    if (cl(rawOut[off + 3], 0, 7) !== 7) nonDefaultSharp++;
  }

  const layout = decodeLayoutRowMajor(rawOut, bw, bh, n8);
  let sharpness = null;
  if (nonDefaultSharp >= 6 && quality <= 90) {
    sharpness = new Int16Array(n8);
    for (let i = 0; i < n8; i++) sharpness[i] = cl(rawOut[6 + i * 6 + 3], 0, 7);
  }

  let outField = null, outDz = null;
  const isFine = typeof __RAPIER_JXL_VERSION__ === 'undefined' && fineQuant;
  const needField = !uniformField;
  const needDz = !allUnitDz || (!uniformField && isFine);
  if (needField || needDz) {
    const fieldLog = needField ? new Int32Array(n8) : null;
    const dzRaw = needDz ? new Float64Array(n8) : null;
    let logSum = 0;
    for (let i = 0; i < n8; i++) {
      const off = 6 + i * 6;
      if (needField) {
        const fl = cl(rawOut[off + 1], -190, 256);
        fieldLog[i] = fl;
        logSum += fl;
      }
      if (needDz) dzRaw[i] = Math.max(0.72, Math.min(1.44, 1.0 + rawOut[off + 2] / 256));
    }
    const meanLog = needField ? Math.round(logSum / Math.max(1, n8)) : 0;
    const p2 = needField ? pow2Table() : null;
    const fieldScale = needField ? new Float64Array(n8).fill(1.0) : null;
    const dzMap = needDz ? new Float64Array(n8).fill(1.0) : null;
    let nonUnitField = 0, nonUnitDz = 0;
    for (const b of layout) {
      const t = TRANSFORMS[b.id], tw = Math.max(1, t.width >> 3), th = Math.max(1, t.height >> 3);
      let fAcc = 0, dzAcc = 0, cnt = 0;
      for (let dy = 0; dy < th && b.by + dy < bh; dy++) {
        for (let dx = 0; dx < tw && b.bx + dx < bw; dx++) {
          const c = (b.by + dy) * bw + b.bx + dx;
          if (needField) fAcc += pow2of256(p2, fieldLog[c] - meanLog);
          if (needDz) dzAcc += dzRaw[c];
          cnt++;
        }
      }
      if (needField) {
        const fMean = fAcc / Math.max(1, cnt);
        let fSnap = 1.0;
        if (isFine) {
          fSnap = Math.max(0.60, Math.min(2.00, Math.round(fMean * 50) / 50));
          if (Math.abs(fSnap - 1.0) < 0.03) fSnap = 1.0;
        } else {
          let bestF = Infinity;
          for (const lv of AQ_LEVELS_11) { const d = Math.abs(fMean - lv); if (d < bestF) { bestF = d; fSnap = lv; } }
        }
        if (fSnap !== 1.0) {
          nonUnitField += cnt;
          for (let dy = 0; dy < th && b.by + dy < bh; dy++) {
            for (let dx = 0; dx < tw && b.bx + dx < bw; dx++) fieldScale[(b.by + dy) * bw + b.bx + dx] = fSnap;
          }
        }
      }
      if (needDz) {
        const dzMean = dzAcc / Math.max(1, cnt);
        let dzSnap = 1.0;
        if (isFine) {
          dzSnap = Math.max(0.72, Math.min(1.44, Math.round(dzMean * 50) / 50));
          if (Math.abs(dzSnap - 1.0) < 0.03) dzSnap = 1.0;
        } else {
          let bestD = Infinity;
          for (const lv of DZ_SCALES_5) { const d = Math.abs(dzMean - lv); if (d < bestD) { bestD = d; dzSnap = lv; } }
        }
        if (dzSnap !== 1.0) {
          nonUnitDz += cnt;
          for (let dy = 0; dy < th && b.by + dy < bh; dy++) {
            for (let dx = 0; dx < tw && b.bx + dx < bw; dx++) dzMap[(b.by + dy) * bw + b.bx + dx] = dzSnap;
          }
        }
      }
    }
    if (needField && nonUnitField >= 4) outField = fieldScale;
    if (needDz && nonUnitDz >= 2) outDz = dzMap;
  }

  return {quality, slope, epfScale, layout, fieldScale: outField, deadzoneMap: outDz, sharpness};
}

const HINT_CALM = 32, HINT_SMALL = 64, HINT_NO16 = 128, COVERED_TID = 31;

function buildBlockHintsAndMask(featI32, featOff, rawOut, width, height, layout) {
  const bw = Math.ceil(width / 8), bh = Math.ceil(height / 8), n8 = bw * bh;
  const hints = new Uint8Array(n8).fill(COVERED_TID);
  for (const b of layout) {
    const t = TRANSFORMS[b.id], tw = Math.max(1, t.width >> 3), th = Math.max(1, t.height >> 3);
    for (let dy = 0; dy < th && b.by + dy < bh; dy++) {
      for (let dx = 0; dx < tw && b.bx + dx < bw; dx++) {
        hints[(b.by + dy) * bw + b.bx + dx] = COVERED_TID;
      }
    }
    if (b.bx < bw && b.by < bh) hints[b.by * bw + b.bx] = b.id & 31;
  }
  const maskHf = new Float64Array(n8);
  let gradSum = 0, lapSum = 0, yrSum = 0;
  for (let i = 0; i < n8; i++) {
    const f = featOff + i * 12;
    const ugx = featI32[f + 1] | 0, ugy = featI32[f + 2] | 0, grad = ugx + ugy;
    const lap = featI32[f + 4] | 0, chGrad = featI32[f + 9] | 0, yRange = featI32[f + 10] | 0;
    const margin = rawOut[6 + i * 6 + 5] | 0;
    gradSum += grad;
    lapSum += lap;
    yrSum += yRange;
    const eInt = (grad * 2 + lap + chGrad * 2) | 0;
    const satInt = ((eInt << 11) / (4096 + (eInt >> 1))) | 0;
    maskHf[i] = satInt / 512;
    if (yRange >= 1750 || lap >= 2200 || margin <= -87 || (rawOut[6 + i * 6] === 3 || rawOut[6 + i * 6] === 12 || rawOut[6 + i * 6] === 13)) {
      hints[i] |= HINT_SMALL;
    }
  }
  let calmCells = 0;
  for (let cy = 0; cy < bh; cy += 4) {
    for (let cx = 0; cx < bw; cx += 4) {
      const i32 = cy * bw + cx;
      if (cx + 4 <= bw && cy + 4 <= bh && (hints[i32] & 31) === 5) {
        let ok32 = true;
        for (let dy = 0; dy < 4 && ok32; dy++) {
          for (let dx = 0; dx < 4; dx++) {
            const idx = (cy + dy) * bw + cx + dx, f = featOff + idx * 12;
            if ((featI32[f + 10] | 0) >= 420 || ((featI32[f + 1] | 0) + (featI32[f + 2] | 0)) >= 760 || (rawOut[6 + idx * 6 + 5] | 0) < -45) {
              ok32 = false; break;
            }
          }
        }
        if (ok32) { hints[i32] |= HINT_CALM; calmCells += 16; continue; }
      }
      for (let qy = 0; qy < 4; qy += 2) {
        for (let qx = 0; qx < 4; qx += 2) {
          const bx = cx + qx, by = cy + qy;
          if (bx >= bw || by >= bh) continue;
          const iq = by * bw + bx, tid = hints[iq] & 31;
          if (bx + 2 <= bw && by + 2 <= bh && tid === 4) {
            let ok16 = true;
            for (let dy = 0; dy < 2 && ok16; dy++) {
              for (let dx = 0; dx < 2; dx++) {
                const idx = (by + dy) * bw + bx + dx, f = featOff + idx * 12;
                if ((featI32[f + 10] | 0) >= 360 || ((featI32[f + 1] | 0) + (featI32[f + 2] | 0)) >= 680 || (rawOut[6 + idx * 6 + 5] | 0) < -42) {
                  ok16 = false; break;
                }
              }
            }
            if (ok16) { hints[iq] |= HINT_CALM; calmCells += 4; continue; }
          }
          let allDct8 = true, calm8 = true, mergePossible = true;
          for (let dy = 0; dy < 2 && by + dy < bh; dy++) {
            for (let dx = 0; dx < 2 && bx + dx < bw; dx++) {
              const idx = (by + dy) * bw + bx + dx, f = featOff + idx * 12;
              const yr = featI32[f + 10] | 0, gr = (featI32[f + 1] | 0) + (featI32[f + 2] | 0);
              if ((hints[idx] & 31) !== 0) allDct8 = false;
              if ((hints[idx] & HINT_SMALL) !== 0 || yr >= 1650 || (featI32[f + 6] | 0) >= 950) calm8 = false;
              if (yr >= 580 || gr >= 1150) mergePossible = false;
            }
          }
          if (mergePossible) calm8 = false;
          if (bx + 2 <= bw && by + 2 <= bh && (tid === 6 || tid === 7)) {
            const p2 = tid === 6 ? by * bw + bx + 1 : (by + 1) * bw + bx;
            if ((hints[p2] & 31) === tid) {
              let okDir = true;
              for (let dy = 0; dy < 2 && okDir; dy++) {
                for (let dx = 0; dx < 2; dx++) {
                  const idx = (by + dy) * bw + bx + dx, f = featOff + idx * 12;
                  if ((featI32[f + 10] | 0) >= 920 || ((featI32[f + 1] | 0) + (featI32[f + 2] | 0)) >= 1500 || (rawOut[6 + idx * 6 + 5] | 0) < -81) {
                    okDir = false; break;
                  }
                }
              }
              if (okDir) { hints[iq] |= HINT_CALM; calmCells += 4; continue; }
            }
          }
          if (allDct8 && calm8) {
            hints[iq] |= HINT_CALM;
            calmCells += Math.min(2, bw - bx) * Math.min(2, bh - by);
          } else if (allDct8) {
            let maxYr = 0, maxSp = 0;
            for (let dy = 0; dy < 2 && by + dy < bh; dy++) {
              for (let dx = 0; dx < 2 && bx + dx < bw; dx++) {
                const f = featOff + ((by + dy) * bw + bx + dx) * 12;
                if ((featI32[f + 10] | 0) > maxYr) maxYr = featI32[f + 10] | 0;
                if ((featI32[f + 6] | 0) > maxSp) maxSp = featI32[f + 6] | 0;
              }
            }
            if (maxYr >= 1850 && maxSp >= 1050) hints[iq] |= HINT_NO16;
          }
        }
      }
    }
  }
  const denom = Math.max(1, n8);
  const meanGrad = (gradSum / denom) | 0, meanLap = (lapSum / denom) | 0, meanYr = (yrSum / denom) | 0;
  let nonUnitDz = 0;
  for (let i = 0; i < n8; i++) if (Math.abs(rawOut[6 + i * 6 + 2] | 0) >= 23) nonUnitDz++;

  const lexerDzCells = new Float64Array(n8).fill(1.0);
  const hiGrad = Math.max(850, ((meanGrad * 106) / 100) | 0), hiYr = Math.max(460, ((meanYr * 108) / 100) | 0);
  const loGrad = ((meanGrad * 88) / 100) | 0, loYr = ((meanYr * 82) / 100) | 0;
  for (let i = 0; i < n8; i++) {
    const f = featOff + i * 12;
    const grad = (featI32[f + 1] | 0) + (featI32[f + 2] | 0), ramp = featI32[f + 3] | 0, yr = featI32[f + 10] | 0;
    if ((grad >= hiGrad && yr >= hiYr) || (ramp >= 2300 && grad >= loGrad && yr >= 320)) lexerDzCells[i] = 1.26;
    else if (grad <= loGrad && yr <= loYr && yr >= 90 && ramp < 2100) lexerDzCells[i] = 0.80;
  }

  return {
    hints,
    maskHf,
    lexerDzCells,
    meanGrad,
    meanLap,
    meanYr,
    calmSharePermille: ((calmCells * 1000) / denom) | 0,
    nonUnitDz,
  };
}

export function shapeGuideWasm(pkt, rgba, width, height, readingIntent, fallbackQuality) {
  const bw = Math.ceil(width / 8), bh = Math.ceil(height / 8), n8 = bw * bh;
  const qInt = Math.max(0, Math.min(8192, Math.round((readingIntent ?? (fallbackQuality / 100)) * 8192))) | 0;
  const isV2 = typeof __RAPIER_JXL_VERSION__ === 'undefined' && pkt[2] === 2;
  const feat = extractVisualLexemes8Wasm(rgba, width, height, bw, bh, qInt);
  const raw = evalVisualLexerWasm(pkt, feat, bw, bh, qInt, 0);
  const recipe = decodeVisualLexerRecipe(raw, width, height, readingIntent, false, fallbackQuality, typeof __RAPIER_JXL_VERSION__ === 'undefined' && (isV2 || pkt[3] > 32));
  const dct8 = new Uint8Array(n8), hints = new Uint8Array(n8), maskHf = new Float64Array(n8);
  for (const b of recipe.layout) if (b.id === 0 && b.bx < bw && b.by < bh) dct8[b.by * bw + b.bx] = 1;
  for (let i = 0; i < n8; i++) {
    const f = i * 12, lap = feat[f + 4] | 0, e = (((feat[f + 1] | 0) + (feat[f + 2] | 0)) * 2 + lap + (feat[f + 9] | 0) * 2) | 0, c = raw[6 + i * 6] | 0;
    maskHf[i] = (((e << 11) / (4096 + (e >> 1))) | 0) / 512;
    if ((feat[f + 10] | 0) >= 1750 || lap >= 2200 || (raw[6 + i * 6 + 5] | 0) <= -87 || c === 3 || c === 12 || c === 13) hints[i] = 64;
  }
  for (let by = 0; by < bh; by += 2) for (let bx = 0; bx < bw; bx += 2) {
    let all = true, yr = 0, sp = 0;
    for (let dy = 0; dy < 2 && by + dy < bh; dy++) for (let dx = 0; dx < 2 && bx + dx < bw; dx++) {
      const i = (by + dy) * bw + bx + dx;
      all &&= dct8[i] === 1;
      yr = Math.max(yr, feat[i * 12 + 10] | 0); sp = Math.max(sp, feat[i * 12 + 6] | 0);
    }
    if (all && yr >= 1850 && sp >= 1050) hints[by * bw + bx] |= 128;
  }
  return {recipe, pays: readVisualLexerVote(raw, n8, isV2).pays, hints, maskHf};
}

export function evalVisualLexerGuideWasm(pkt, rgba, width, height, readingIntent, wide, fallbackQuality, memo = null) {
  if (!(pkt instanceof Uint8Array) || pkt.byteLength < 32 || pkt[1] !== 0x56)
    throw fault('JXL_INTERNAL', 'visual-lexer:packet');
  ensureKernels();
  const qInt = Math.max(0, Math.min(8192, Math.round((readingIntent ?? (fallbackQuality / 100)) * 8192))) | 0;
  const bw = Math.ceil(width / 8), bh = Math.ceil(height / 8), C = pkt[3], n8 = bw * bh, outLen = 6 + n8 * 6;
  const isV2 = typeof __RAPIER_JXL_VERSION__ === 'undefined' && pkt[2] === 2;
  const fineQuant = typeof __RAPIER_JXL_VERSION__ === 'undefined' && (isV2 || C > 32);

  const decodeFrom = (featI32, featOff, rawOut) => {
    const vote = readVisualLexerVote(rawOut, n8, isV2);
    const recipe = decodeVisualLexerRecipe(rawOut, width, height, readingIntent, wide, fallbackQuality, fineQuant);
    const built = buildBlockHintsAndMask(featI32, featOff, rawOut, width, height, recipe.layout);
    return {
      g0: rawOut[0] | 0,
      g1: rawOut[1] | 0,
      pays: vote.pays,
      hiMarginCells: vote.hiMarginCells,
      recipe,
      ...built,
    };
  };

  if (n8 <= 16384 || bh <= 32) {
    let feat8;
    if (memo && memo.rgba === rgba && memo.width === width && memo.height === height && memo.feat) {
      feat8 = memo.feat;
      for (let at = 11; at < feat8.length; at += 12) feat8[at] = qInt;
    } else {
      feat8 = extractVisualLexemes8Wasm(rgba, width, height, bw, bh, qInt);
      if (memo) Object.assign(memo, {rgba, width, height, feat: feat8});
    }
    const rawOut = evalVisualLexerWasm(pkt, feat8, bw, bh, qInt, wide ? 1 : 0);
    return decodeFrom(feat8, 0, rawOut);
  }

  const pw16 = (bw + 1) >> 1, ph16 = (bh + 1) >> 1, n16 = pw16 * ph16;
  const pw32 = (pw16 + 1) >> 1, ph32 = (ph16 + 1) >> 1, n32 = pw32 * ph32;
  const pw64 = (pw32 + 1) >> 1, ph64 = (ph32 + 1) >> 1, n64 = pw64 * ph64;
  const at = arenaTop() > ARENA_FLOOR ? (arenaTop() + 15) & ~15 : 65536, featBytes = n8 * 12 * 4;
  const featPtr = (at + pkt.byteLength + 15) & ~15;
  const outPtr = (featPtr + featBytes + 15) & ~15;
  const scratchPtr = (outPtr + outLen * 4 + 15) & ~15;
  const stripNeed = 1024 + width * 34 * 8 * 4 + bw * 34 * 12 * 4 + vlLexemeScratch(bw) + 64;
  const lexNeed = vlScratchBytes(n8, n16, n32, n64, C, bw, bh, isV2);
  const end = scratchPtr + Math.max(stripNeed, lexNeed);
  let {memory, exports} = kernelInstance();
  takeVlArena();
  try {
    if (memory.buffer.byteLength < end) growArena(end);
  } catch (cause) {
    memory = exports = null;
    shrinkSharedKernels();
    throw Object.assign(fault('JXL_MEMORY', 'visual-lexer:arena'), {cause});
  }
  try {
    fillLexemesBanded(memory, exports, rgba, width, height, bw, bh, qInt, featPtr >> 2, scratchPtr);
    vlLutBuf = null; vlLutPtr = -1;
    new Uint8Array(memory.buffer).set(pkt, at);
    if (!exports.visualLex(at, featPtr, bw | 0, bh | 0, qInt | 0, wide ? 1 : 0, outPtr, scratchPtr))
      throw fault('JXL_INTERNAL', 'visual-lexer:exec');
    const rawCopy = new Int32Array(memory.buffer, outPtr, outLen).slice();
    return detachWasmViews(decodeFrom(new Int32Array(memory.buffer), featPtr >> 2, rawCopy), memory.buffer);
  } finally {
    memory = exports = null;
    shrinkSharedKernels();
  }
}

export function decodeVisualLexerPlan(rawOut, width, height, readingIntent, wide, fallbackQuality, fineQuant = false, decoupledDeltaQ = false) {
  const plan = decodeVisualLexerRecipe(rawOut, width, height, readingIntent, wide, fallbackQuality, fineQuant);
  const n8 = Math.ceil(width / 8) * Math.ceil(height / 8), flatness = new Int32Array(n8);
  for (let i = 0; i < n8; i++) flatness[i] = rawOut[6 + i * 6 + 4];
  const effIntent = readingIntent ?? (fallbackQuality / 100);
  return {
    quality: plan.quality,
    slope: plan.slope,
    epfScale: plan.epfScale,
    cflScale: Math.abs(rawOut[5]) >= 6 ? Math.max(0.75, Math.min(1.25, Math.round((1.0 + rawOut[5] / 256) * 100) / 100)) : 1.0,
    layout: plan.layout,
    fieldScale: plan.fieldScale,
    deadzoneMap: plan.deadzoneMap,
    sharpness: plan.sharpness,
    compactDct8: effIntent <= 0.90 || fallbackQuality <= 88,
    tableBands: 6,
    dct8Bands: 8,
    gentleChromaDz: effIntent > 0.84 || fallbackQuality > 85,
    flatness,
    confidence: readVisualLexerConfidence(rawOut, n8, decoupledDeltaQ),
  };
}
