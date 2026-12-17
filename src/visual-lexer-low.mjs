// SPDX-License-Identifier: MIT
import {extractVisualLexemes8Wasm} from './visual-lexer-core.mjs';
import {VISUAL_LEXER_SEED} from './visual-lexer-seed.mjs';
import {DC_GROUP_DIM} from './frame.mjs';
import {onCallEnd, onTransientDrop} from './call-scope.mjs';
import {wasmBytes} from './wasm-text.mjs';

const cl = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v) | 0;

function div9(u) {
  const q = Math.imul(u | 0, 7282) >> 16;
  return (q - (Math.imul(q, 9) > (u | 0) ? 1 : 0)) | 0;
}

export function udiv(a, b) {
  let q = 0, r = a | 0;
  const d0 = b | 0;
  for (let s = (Math.clz32(d0) - 1) | 0; s >= 0; s = (s - 1) | 0) {
    const d = d0 << s;
    if (r >= d) { r = (r - d) | 0; q |= 1 << s; }
  }
  return q | 0;
}

let parsedSeed = null;
let callMemo = /* @__PURE__ */ new WeakMap();
const dropLowSeed = () => { parsedSeed = null; callMemo = new WeakMap(); };
onCallEnd(dropLowSeed, dropLowSeed);
onTransientDrop(dropLowSeed);

function parseMlp(pkt, off) {
  const d = pkt[off + 2] | 0, n1 = pkt[off + 3] | 0, no = pkt[off + 5] | 0;
  const s1 = pkt[off + 6] | 0, s2 = pkt[off + 7] | 0;
  const w1 = (off + 8) | 0, wo = (w1 + Math.imul(n1, d)) | 0;
  const b1 = (off + ((8 + Math.imul(n1, d) + Math.imul(no, n1) + 1) & ~1)) | 0;
  const bo = (b1 + (n1 << 1)) | 0;
  return {d, n1, no, s1, s2, w1, wo, b1, bo};
}

function getLowSeed() {
  if (parsedSeed) return parsedSeed;
  const pkt = wasmBytes(VISUAL_LEXER_SEED);
  const dv = new DataView(pkt.buffer, pkt.byteOffset, pkt.byteLength);
  const wv = new Int8Array(pkt.buffer, pkt.byteOffset, pkt.byteLength);
  const C = pkt[3] | 0;
  return (parsedSeed = {
    C, dv, wv,
    mG: parseMlp(pkt, dv.getUint32(4, true) | 0),
    m64: parseMlp(pkt, dv.getUint32(8, true) | 0),
    m32: parseMlp(pkt, dv.getUint32(12, true) | 0),
    m16: parseMlp(pkt, dv.getUint32(16, true) | 0),
    hBuf: new Int32Array(32),
    inpBuf: new Int32Array(32),
    outBuf: new Int32Array(16),
    tile8: new Int32Array(64 * 16),
    lv16: new Int32Array(16 * 16),
    lv32: new Int32Array(4 * 16),
    lv64: new Int32Array(16),
    c64: new Int32Array(16),
    c32: new Int32Array(64),
    vSum: new Int32Array(8),
    quad: null,
  });
}

function runMlp(s, m, inp, inpOff, out) {
  const {dv, wv, hBuf} = s;
  const h1 = 1 << (m.s1 - 1), h2 = 1 << (m.s2 - 1);
  for (let i = 0; i < m.n1; i = (i + 1) | 0) {
    let a = ((dv.getInt16((m.b1 + (i << 1)) | 0, true) << 6) + h1) | 0;
    const r = (m.w1 + Math.imul(i, m.d)) | 0;
    for (let j = 0; j < m.d; j = (j + 1) | 0) a = (a + Math.imul(wv[(r + j) | 0], inp[(inpOff + j) | 0])) | 0;
    const v = a >> m.s1;
    hBuf[i] = v < 0 ? 0 : v > 1024 ? 1024 : v;
  }
  for (let i = 0; i < m.no; i = (i + 1) | 0) {
    let a = ((dv.getInt16((m.bo + (i << 1)) | 0, true) << 6) + h2) | 0;
    const r = (m.wo + Math.imul(i, m.n1)) | 0;
    for (let j = 0; j < m.n1; j = (j + 1) | 0) a = (a + Math.imul(wv[(r + j) | 0], hBuf[j])) | 0;
    out[i] = a >> m.s2;
  }
}

function poolInto(child, cw, parent, vSum) {
  const pw = cw >> 1;
  for (let py = 0; py < pw; py = (py + 1) | 0) {
    for (let px = 0; px < pw; px = (px + 1) | 0) {
      let yMin = 8192, yMax = 0, aMin = 8192, aMax = 0, maxRng = 0, s9 = 2, s11 = 2;
      vSum.fill(2);
      for (let dy = 0; dy < 2; dy = (dy + 1) | 0) {
        for (let dx = 0; dx < 2; dx = (dx + 1) | 0) {
          const co = (((py << 1) + dy) * cw + ((px << 1) + dx)) << 4;
          const yv = child[co] | 0;
          if (yv < yMin) yMin = yv;
          if (yv > yMax) yMax = yv;
          for (let k = 0; k < 8; k = (k + 1) | 0) vSum[k] = (vSum[k] + child[(co + 1 + k) | 0]) | 0;
          s9 = (s9 + child[(co + 9) | 0]) | 0;
          if (child[(co + 10) | 0] > maxRng) maxRng = child[(co + 10) | 0] | 0;
          s11 = (s11 + child[(co + 11) | 0]) | 0;
          const actSum = (child[(co + 1) | 0] + child[(co + 2) | 0]) | 0;
          const act = actSum > 8192 ? 8192 : actSum;
          if (act < aMin) aMin = act;
          if (act > aMax) aMax = act;
        }
      }
      const po = (py * pw + px) << 4;
      const ySpan = (yMax - yMin) | 0;
      parent[po] = ySpan > 8192 ? 8192 : ySpan;
      for (let k = 0; k < 8; k = (k + 1) | 0) parent[(po + 1 + k) | 0] = vSum[k] >> 2;
      parent[(po + 9) | 0] = s9 >> 2;
      parent[(po + 10) | 0] = maxRng;
      parent[(po + 11) | 0] = s11 >> 2;
      const aSpan = (aMax - aMin) | 0;
      parent[(po + 12) | 0] = aSpan > 8192 ? 8192 : aSpan;
    }
  }
  const pMax = (pw - 1) | 0;
  for (let py = 0; py < pw; py = (py + 1) | 0) {
    for (let px = 0; px < pw; px = (px + 1) | 0) {
      let sumAct = 0, aMin = 8192, maxRng = 0;
      for (let dy = -1; dy <= 1; dy = (dy + 1) | 0) {
        const cy = cl((py + dy) | 0, 0, pMax);
        for (let dx = -1; dx <= 1; dx = (dx + 1) | 0) {
          const cx = cl((px + dx) | 0, 0, pMax);
          const co = (cy * pw + cx) << 4;
          const actSum = (parent[(co + 1) | 0] + parent[(co + 2) | 0]) | 0;
          const a = actSum > 8192 ? 8192 : actSum;
          sumAct = (sumAct + a) | 0;
          if (a < aMin) aMin = a;
          if (parent[(co + 10) | 0] > maxRng) maxRng = parent[(co + 10) | 0] | 0;
        }
      }
      const po = (py * pw + px) << 4;
      parent[(po + 13) | 0] = aMin;
      parent[(po + 14) | 0] = maxRng;
      parent[(po + 15) | 0] = div9((sumAct + 4) | 0);
    }
  }
}

function evalTileMergedCells(s) {
  const {C, m64, m32, m16, tile8, lv16, lv32, lv64, c64, c32, inpBuf, outBuf, vSum} = s;
  poolInto(tile8, 8, lv16, vSum);
  poolInto(lv16, 4, lv32, vSum);
  poolInto(lv32, 2, lv64, vSum);
  runMlp(s, m64, lv64, 0, outBuf);
  for (let k = 0; k < C; k = (k + 1) | 0) c64[k] = cl(outBuf[k], 0, 1024);
  const split64 = outBuf[C] | 0;
  if (outBuf[(C + 1) | 0] > split64 || outBuf[(C + 2) | 0] > split64 || outBuf[(C + 3) | 0] > split64) return 64;
  let merged = 0;
  for (let i32 = 0; i32 < 4; i32 = (i32 + 1) | 0) {
    const o32 = i32 << 4;
    for (let k = 0; k < 16; k = (k + 1) | 0) inpBuf[k] = lv32[(o32 + k) | 0];
    for (let k = 0; k < C; k = (k + 1) | 0) inpBuf[(16 + k) | 0] = c64[k];
    runMlp(s, m32, inpBuf, 0, outBuf);
    const cOff = Math.imul(i32, C);
    for (let k = 0; k < C; k = (k + 1) | 0) c32[(cOff + k) | 0] = cl(outBuf[k], 0, 1024);
    const split32 = outBuf[C] | 0;
    if (outBuf[(C + 1) | 0] > split32 || outBuf[(C + 2) | 0] > split32 || outBuf[(C + 3) | 0] > split32) {
      merged = (merged + 16) | 0;
    } else {
      const y32 = i32 >> 1, x32 = i32 & 1;
      for (let dy = 0; dy < 2; dy = (dy + 1) | 0) {
        for (let dx = 0; dx < 2; dx = (dx + 1) | 0) {
          const i16 = (((y32 << 1) + dy) << 2) + ((x32 << 1) + dx);
          const o16 = i16 << 4;
          for (let k = 0; k < 16; k = (k + 1) | 0) inpBuf[k] = lv16[(o16 + k) | 0];
          for (let k = 0; k < C; k = (k + 1) | 0) inpBuf[(16 + k) | 0] = c32[(cOff + k) | 0];
          runMlp(s, m16, inpBuf, 0, outBuf);
          const split16 = outBuf[C] | 0;
          let mBest = outBuf[(C + 1) | 0] | 0;
          for (let t = 2; t < (m16.no - C); t = (t + 1) | 0) {
            const v = outBuf[(C + t) | 0] | 0;
            if (v > mBest) mBest = v;
          }
          if (mBest > split16) merged = (merged + 4) | 0;
        }
      }
    }
  }
  return merged | 0;
}

function fillTileAug8(feat, bw, bx0, by0, tile8, gSum, counts) {
  for (let ly = 0; ly < 8; ly = (ly + 1) | 0) {
    for (let lx = 0; lx < 8; lx = (lx + 1) | 0) {
      const idx = Math.imul((by0 + ly) | 0, bw) + bx0 + lx;
      const sOff = Math.imul(idx, 12), dOff = ((ly << 3) + lx) << 4;
      for (let k = 0; k < 12; k = (k + 1) | 0) tile8[(dOff + k) | 0] = feat[(sOff + k) | 0];
      let sumAct = 0, minAct = 8192, maxRng = 0;
      for (let dy = -1; dy <= 1; dy = (dy + 1) | 0) {
        const ny = (by0 + cl((ly + dy) | 0, 0, 7)) | 0;
        for (let dx = -1; dx <= 1; dx = (dx + 1) | 0) {
          const nx = (bx0 + cl((lx + dx) | 0, 0, 7)) | 0;
          const no = Math.imul((Math.imul(ny, bw) + nx) | 0, 12);
          const aSum = (feat[(no + 1) | 0] + feat[(no + 2) | 0]) | 0;
          const a = aSum > 8192 ? 8192 : aSum;
          const r = feat[(no + 10) | 0] | 0;
          sumAct = (sumAct + a) | 0;
          if (a < minAct) minAct = a;
          if (r > maxRng) maxRng = r;
        }
      }
      tile8[(dOff + 12) | 0] = div9((sumAct + 4) | 0);
      tile8[(dOff + 13) | 0] = minAct;
      tile8[(dOff + 14) | 0] = maxRng;
      tile8[(dOff + 15) | 0] = cl((maxRng - minAct) | 0, 0, 8192);
      if (gSum) {
        for (let k = 0; k <= 10; k = (k + 1) | 0) gSum[k] = (gSum[k] + tile8[(dOff + k) | 0]) | 0;
        const e = (tile8[(dOff + 1) | 0] + tile8[(dOff + 2) | 0]) | 0;
        if (e < 180 && tile8[(dOff + 4) | 0] < 160) counts[0] = (counts[0] + 1) | 0;
        if (e < 600 && tile8[(dOff + 3) | 0] > 3200 && tile8[(dOff + 4) | 0] < 300) counts[1] = (counts[1] + 1) | 0;
        if (e > 900 && tile8[(dOff + 5) | 0] > 1800) counts[2] = (counts[2] + 1) | 0;
      }
    }
  }
}

export function evalLowVisualLexer(rgba, width, height, qInt = 7500) {
  const w0 = width | 0, h0 = height | 0, qi = qInt | 0;
  if (rgba && typeof rgba === 'object') {
    const hit = callMemo.get(rgba);
    if (hit && hit.width === w0 && hit.height === h0 && hit.qInt === qi) return hit.value;
  }
  const s = getLowSeed();
  const {mG, inpBuf, outBuf, tile8} = s;
  const gSum = new Int32Array(11), counts = new Int32Array(3);
  let n8 = 0, mergedCells = 0;

  if (w0 < 64 || h0 < 64) {
    const bw = (w0 + 7) >> 3, bh = (h0 + 7) >> 3;
    n8 = Math.imul(bw, bh);
    const feat = extractVisualLexemes8Wasm(rgba, w0, h0, bw, bh, qi);
    for (let y = 0; y < bh; y = (y + 1) | 0) {
      for (let x = 0; x < bw; x = (x + 1) | 0) {
        const sOff = Math.imul((Math.imul(y, bw) + x) | 0, 12);
        for (let k = 0; k <= 10; k = (k + 1) | 0) gSum[k] = (gSum[k] + feat[(sOff + k) | 0]) | 0;
        const e = (feat[(sOff + 1) | 0] + feat[(sOff + 2) | 0]) | 0;
        if (e < 180 && feat[(sOff + 4) | 0] < 160) counts[0] = (counts[0] + 1) | 0;
        if (e < 600 && feat[(sOff + 3) | 0] > 3200 && feat[(sOff + 4) | 0] < 300) counts[1] = (counts[1] + 1) | 0;
        if (e > 900 && feat[(sOff + 5) | 0] > 1800) counts[2] = (counts[2] + 1) | 0;
      }
    }
    mergedCells = n8 >> 1;
  } else {
    const maxCols = w0 >= 1536 ? 8 : 4, maxRows = h0 >= 1536 ? 6 : 4;
    const cols = (w0 >> 6) < maxCols ? (w0 >> 6) : maxCols;
    const rows = (h0 >> 6) < maxRows ? (h0 >> 6) : maxRows;
    const mw = cols << 6, mh = rows << 6;
    const mos = new Uint8Array((mw * mh) << 2);
    for (let ty = 0; ty < rows; ty = (ty + 1) | 0) {
      const sy0 = rows > 1 ? udiv(Math.imul(ty, (h0 - 64) | 0), (rows - 1) | 0) & ~7 : 0;
      for (let tx = 0; tx < cols; tx = (tx + 1) | 0) {
        const sx0 = cols > 1 ? udiv(Math.imul(tx, (w0 - 64) | 0), (cols - 1) | 0) & ~7 : 0;
        for (let dy = 0; dy < 64; dy = (dy + 1) | 0) {
          const srcOff = (Math.imul((sy0 + dy) | 0, w0) + sx0) << 2;
          const dstOff = (Math.imul(((ty << 6) + dy) | 0, mw) + (tx << 6)) << 2;
          mos.set(rgba.subarray(srcOff, (srcOff + 256) | 0), dstOff);
        }
      }
    }
    const bw = cols << 3, bh = rows << 3;
    n8 = Math.imul(bw, bh);
    const feat = extractVisualLexemes8Wasm(mos, mw, mh, bw, bh, qi);
    for (let ty = 0; ty < rows; ty = (ty + 1) | 0) {
      for (let tx = 0; tx < cols; tx = (tx + 1) | 0) {
        fillTileAug8(feat, bw, tx << 3, ty << 3, tile8, gSum, counts);
        mergedCells = (mergedCells + evalTileMergedCells(s)) | 0;
      }
    }
  }

  for (let k = 0; k <= 10; k = (k + 1) | 0) inpBuf[k] = udiv(gSum[k], n8);
  const meanAct = (inpBuf[1] + inpBuf[2]) | 0;
  const meanRng = inpBuf[10] | 0;
  inpBuf[11] = udiv(counts[0] << 13, n8);
  inpBuf[12] = udiv(counts[1] << 13, n8);
  inpBuf[13] = udiv(counts[2] << 13, n8);
  inpBuf[14] = qi;
  inpBuf[15] = 0;
  runMlp(s, mG, inpBuf, 0, outBuf);

  const g0 = cl(outBuf[0], -2560, 2048);
  const gSlope = cl(outBuf[1], -64, 154);
  const e0 = outBuf[2] | 0, e1 = outBuf[3] | 0, e2 = outBuf[4] | 0;
  const cfl = cl(outBuf[5], -64, 64);
  const skyS = udiv(counts[0] << 10, n8);
  const rampS = udiv(counts[1] << 10, n8);
  const texS = udiv(counts[2] << 10, n8);
  const mrgS = udiv(mergedCells << 10, n8);

  const regime = mrgS < 450 && skyS < 64 && meanRng < 1000 ? 1
    : mrgS < 360 ? 2
    : (mrgS >= 640 || skyS >= 160) ? 3 : 0;
  const skyFlag = skyS >= 160 || mrgS >= 800 ? 8 : 0;
  const flatFlag = texS < 64 && skyS >= 512 ? 16 : 0;
  const code = ((2 + regime) | skyFlag | flatFlag) | 0;

  const value = {code, regime, g0, gSlope, e0, e1, e2, cfl, skyS, rampS, texS, mrgS, meanAct, meanRng};
  if (rgba && typeof rgba === 'object') callMemo.set(rgba, {width: w0, height: h0, qInt: qi, value});
  return value;
}

export function chooseLowLfGroup(rgba, width, height, qInt = 7500) {
  const w0 = width | 0, h0 = height | 0, qi = qInt | 0;
  const across = udiv((w0 + DC_GROUP_DIM - 1) | 0, DC_GROUP_DIM);
  const down = udiv((h0 + DC_GROUP_DIM - 1) | 0, DC_GROUP_DIM);
  const totalGroups = Math.imul(across, down);
  const wholeGroup = Math.imul(DC_GROUP_DIM, DC_GROUP_DIM);
  const areaBlocks = Math.imul(w0 >> 4, h0 >> 4);
  const wholeBlocks = (DC_GROUP_DIM >> 4) * (DC_GROUP_DIM >> 4);
  const native = areaBlocks > wholeBlocks || (areaBlocks === wholeBlocks && (w0 > DC_GROUP_DIM || h0 > DC_GROUP_DIM));
  const limit = native ? 2097152 : wholeGroup;
  const extraBlocks = areaBlocks >= 42968 ? Math.imul(areaBlocks, 3) >> 3 : 0;
  const s = getLowSeed();
  const {tile8} = s;
  let group = -1, best = 0, read = 0, extra = -1, extraBest = 0, extraRead = 0, quad = null;
  let gy = 0, gx = 0;
  for (let g = 0; g < totalGroups && (read < 8 || (extraBlocks > 0 && extraRead < 4)); g = (g + 1) | 0) {
    const x = Math.imul(gx, DC_GROUP_DIM), y = Math.imul(gy, DC_GROUP_DIM);
    gx = (gx + 1) | 0;
    if (gx === across) { gx = 0; gy = (gy + 1) | 0; }
    const gw = (w0 - x) < DC_GROUP_DIM ? (w0 - x) | 0 : DC_GROUP_DIM;
    const gh = (h0 - y) < DC_GROUP_DIM ? (h0 - y) | 0 : DC_GROUP_DIM;
    const area = Math.imul(gw, gh);
    const larger = area > limit;
    if (area < 262144 || (larger ? ((gw >> 4) * (gh >> 4) > extraBlocks || extraRead >= 4) : read >= 8)) continue;
    quad ||= (s.quad ||= new Uint8Array(128 * 128 * 4));
    if (larger) extraRead = (extraRead + 1) | 0;
    else read = (read + 1) | 0;
    for (let wy = 0; wy < 2; wy = (wy + 1) | 0) {
      const fy = wy === 0 ? 1 : 3;
      const sy = (y + (Math.imul((gw >= 64 ? gh - 64 : 0) | 0, fy) >> 2)) | 0;
      for (let wx = 0; wx < 2; wx = (wx + 1) | 0) {
        const fx = wx === 0 ? 1 : 3;
        const sx = (x + (Math.imul((gw - 64) | 0, fx) >> 2)) | 0;
        for (let row = 0; row < 64; row = (row + 1) | 0) {
          const srcOff = (Math.imul((sy + row) | 0, w0) + sx) << 2;
          const dstOff = (Math.imul(((wy << 6) + row) | 0, 128) + (wx << 6)) << 2;
          quad.set(rgba.subarray(srcOff, (srcOff + 256) | 0), dstOff);
        }
      }
    }
    const feat = extractVisualLexemes8Wasm(quad, 128, 128, 16, 16, qi);
    let confident = 0;
    for (let wy = 0; wy < 2; wy = (wy + 1) | 0) {
      for (let wx = 0; wx < 2; wx = (wx + 1) | 0) {
        fillTileAug8(feat, 16, wx << 3, wy << 3, tile8, null, null);
        const m = evalTileMergedCells(s);
        if (m >= 16) confident = (confident + m) | 0;
      }
    }
    const score = Math.imul(area >> 8, (6144 - confident) | 0);
    if (larger) {
      if (score > extraBest) { extraBest = score; extra = g; }
    } else if (score > best) { best = score; group = g; }
  }
  if (extra < 0) return group;
  return group < 0 ? extra : [group, extra];
}
