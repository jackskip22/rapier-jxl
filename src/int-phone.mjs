// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';
import {maskChromaThresholds} from './photo-mask-chroma.mjs';
import {chromaParity} from './photo-v6-settings.mjs';
import {TRANSFORMS, naturalOrder, lowFrequencies, scaledDCTBases} from './vardct-strategies.mjs';
import {IS_CONE, isTables} from './int-spec.mjs';
import {inRange, rSplit, mul64, add64, mulSS64, shr64u, isqrt} from './int-ops.mjs';
import {OPSIN} from './color-transform.mjs';
import {exactLog2, exactExp2} from './unified-meter.mjs';
import {s2CellSums} from './s2-cells.mjs';
import {strategyImage, strategyTables, edgeBlocksOn} from './varblock-core.mjs';
import {half, activeEpf} from './reconstruct-dct8.mjs';
import {varDCTLayout} from './vardct-header.mjs';
import {blockQuantField, mergedQuantField, isPooledQuantField, compatibleQuantFieldMerge, compatiblePooledMerge} from './quant-field-block.mjs';

export const phoneGpuOn = () => !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
  !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) &&
  !(typeof __RAPIER_JXL_SAMPLE__ !== 'undefined' && __RAPIER_JXL_SAMPLE__ === true) &&
  !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_PHONE_GPU === false);

export const IP_LIMITS = /* @__PURE__ */ Object.freeze({
  maxInvocations: 256,
  maxWorkgroupBytes: 16384,
  maxStorageBuffers: 8,
  maxBufferBytes: 134217728,
  bandCapBytes: 67108864,
  haloPx: 64,
});

export const IP_SHAPE_IDS = /* @__PURE__ */ Object.freeze([0, 4, 5, 6, 7, 10, 11]);
export const IP_SMALL_IDS = /* @__PURE__ */ Object.freeze([3, 12, 13, 2, 1]);
const LOG2 = {4: 2, 8: 3, 16: 4, 32: 5};
const REVERT_LIMITS = [[14, 6], [15, 6], [3, 4], [5, 8], [6, 8], [4, 8], [2, 4], [7, 6], [1, 6]];

export function ipRoundDivSigned(numBig, denBig) {
  if (denBig <= 0n) throw fault('JXL_INTERNAL', 'int-phone:den');
  const twice = 2n * numBig + denBig;
  const twoDen = 2n * denBig;
  return twice >= 0n ? Number(twice / twoDen) : Number(-((-twice + twoDen - 1n) / twoDen));
}

export const IP_ROW_BYTES = 13, IP_REACH = 32;

export function ipBandPlan(width, height, capBytes = IP_LIMITS.bandCapBytes) {
  const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8);
  const W = stride * 8, H = rows * 8;
  const effCap = Math.max(262144, Math.min(capBytes, IP_LIMITS.bandCapBytes));
  const halo = IP_LIMITS.haloPx;
  const maxTotalRows = Math.floor(effCap / Math.max(32, W * IP_ROW_BYTES));
  const rawCore = Math.min(1024, Math.max(64, Math.floor(Math.max(64, maxTotalRows - 2 * halo - 2 * IP_REACH) / 64) * 64));
  const bands = [];
  for (let y0 = 0; y0 < H; y0 += rawCore) {
    const y1 = Math.min(H, y0 + rawCore);
    const wy0 = Math.max(0, y0 - halo), wy1 = Math.min(H, y1 + halo);
    bands.push({
      y0, y1, wy0, wy1,
      by0: y0 >> 3, by1: y1 >> 3,
      wby0: wy0 >> 3, wby1: wy1 >> 3,
      W, ipBandH: wy1 - wy0,
    });
  }
  return {width, height, stride, rows, W, H, ipCapBytes: effCap, ipCoreRows: rawCore, bands};
}

export function ipGpuBindings(plan) {
  const {width, stride, rows, W, bands} = plan;
  let largest = stride * rows * 12;
  for (const b of bands) {
    const core = b.y1 - b.y0, win = b.wy1 - b.wy0;
    largest = Math.max(largest, W * win * 4, (core >> 3) * stride * 768, Math.ceil((core + IP_REACH) * W * 12.25),
      Math.ceil((win + 2 * IP_REACH) * W * 12.25), width * win * 4);
  }
  return largest;
}

const exactCbrt = x => { if (x === 0) return 0; const y = exactExp2(exactLog2(x) / 3); return y - (y * y * y - x) / (3 * y * y); };
const exactPow = (x, p) => x === 0 ? 0 : exactExp2(p * exactLog2(x));
const IP_BIAS = 0.0037930732552754493, IP_ROOT_BIAS = exactCbrt(IP_BIAS), IP_Q20 = 1 << 20;
export const IP_BIAS_Q22 = Math.round(IP_BIAS * 4194304);
export const IP_BLACK_Q22 = Math.round(IP_ROOT_BIAS * 4194304);
const basis15Cache = new Map();
export function ipBasis15(n) {
  let b = basis15Cache.get(n);
  if (!b) basis15Cache.set(n, b = Int32Array.from(scaledDCTBases(n).basis, v => Math.round(v * n * 32768)));
  return b;
}
export function ipGabWeightsQ20([w1, w2] = [0.115169525, 0.061248592]) {
  const norm = 1 / (1 + 4 * w1 + 4 * w2), a = Math.round(w1 * norm * 1048576), b = Math.round(w2 * norm * 1048576);
  return [1048576 - 4 * a - 4 * b, a, b];
}

let cachedFwdTables = null;
export function ipForwardTables() {
  if (cachedFwdTables) return cachedFwdTables;
  const lo = Int32Array.from({length: 1 << 16}, (_, v) => Math.round((exactCbrt(v / IP_Q20 + IP_BIAS) - IP_ROOT_BIAS) * IP_Q20));
  const hi = Int32Array.from({length: (IP_Q20 >> 4) + 3}, (_, i) => Math.round((exactCbrt((i * 16) / IP_Q20 + IP_BIAS) - IP_ROOT_BIAS) * IP_Q20));
  const oLo = 9 * 256, oHi = oLo + lo.length, oB8 = oHi + hi.length, oB16 = oB8 + 64, oB32 = oB16 + 256;
  const table = new Int32Array(oB32 + 1024);
  table.set(IS_CONE, 0);
  table.set(lo, oLo);
  table.set(hi, oHi);
  table.set(ipBasis15(8), oB8);
  table.set(ipBasis15(16), oB16);
  table.set(ipBasis15(32), oB32);
  const [gabC, gabA, gabB] = ipGabWeightsQ20();
  return cachedFwdTables = {table, oLo, oHi, oB8, oB16, oB32, gabC, gabA, gabB};
}

export function ipXybBand(rgba, width, height, W, wy0, wy1) {
  const {table, oLo, oHi} = ipForwardTables();
  const bandH = wy1 - wy0, n = W * bandH;
  const pX = new Int32Array(n), pY = new Int32Array(n), pB = new Int32Array(n);
  const cbrt = v => {
    if (v < 65536) return table[oLo + v];
    const idx = v >> 4, base = table[oHi + idx];
    return base + (((table[oHi + idx + 1] - base) * (v & 15) + 8) >> 4);
  };
  for (let i = 0; i < n; i++) {
    const x = Math.min(i % W, width - 1), y = Math.min(wy0 + ((i / W) | 0), height - 1);
    const at = (y * width + x) * 4;
    const r = rgba[at], g = rgba[at + 1], b = rgba[at + 2];
    const l = cbrt(table[r] + table[256 + g] + table[512 + b]);
    const m = cbrt(table[768 + r] + table[1024 + g] + table[1280 + b]);
    const s = cbrt(table[1536 + r] + table[1792 + g] + table[2048 + b]);
    const Y = (255 * (l + m) + 256) >> 9;
    pX[i] = (255 * (l - m) + 64) >> 7;
    pY[i] = Y;
    pB[i] = ((255 * s + 128) >> 8) - Y;
  }
  return [pX, pY, pB];
}

export function ipGaborishStep(orig, src, dst, W, bandH, boostQ16 = 65536, weights = null) {
  const def = ipForwardTables();
  const c = weights ? weights[0] : def.gabC, a = weights ? weights[1] : def.gabA, b = weights ? weights[2] : def.gabB;
  for (let y = 0; y < bandH; y++) {
    const u = (y > 0 ? y - 1 : 0) * W, m = y * W, d = (y + 1 < bandH ? y + 1 : bandH - 1) * W;
    for (let x = 0; x < W; x++) {
      const l = x > 0 ? x - 1 : 0, r = x + 1 < W ? x + 1 : W - 1;
      const vM = src[m + x], vU = src[u + x], vD = src[d + x], vL = src[m + l], vR = src[m + r];
      const vUL = src[u + l], vUR = src[u + r], vDL = src[d + l], vDR = src[d + r];
      const H = c * (vM >> 11) + a * ((vU >> 11) + (vD >> 11) + (vL >> 11) + (vR >> 11)) +
        b * ((vUL >> 11) + (vUR >> 11) + (vDL >> 11) + (vDR >> 11));
      const L = c * (vM & 2047) + a * ((vU & 2047) + (vD & 2047) + (vL & 2047) + (vR & 2047)) +
        b * ((vUL & 2047) + (vUR & 2047) + (vDL & 2047) + (vDR & 2047));
      const blur = rSplit(H, L, 11, 20), base = orig[m + x], step = vM + base - blur;
      if (boostQ16 === 65536) dst[m + x] = step;
      else {
        const diff = step - base;
        dst[m + x] = base + rSplit(Math.imul(diff >> 10, boostQ16), Math.imul(diff & 1023, boostQ16), 10, 16);
      }
    }
  }
}

export function ipGabConfig(gaborish, c = 0) {
  if (gaborish === false || gaborish?.iterations === 0) return {iters: 0, boostQ16: 65536, weights: [1048576, 0, 0]};
  const iters = gaborish?.iterations === 2 ? 2 : 4;
  const boostQ16 = Math.round((gaborish?.boost ?? 1) * 65536);
  const pair = Array.isArray(gaborish?.weights?.[c]) ? gaborish.weights[c] : undefined;
  const weights = ipGabWeightsQ20(pair);
  return {iters, boostQ16, weights};
}

export function ipGaborishBand(plane, W, bandH, gaborish = null, c = 0) {
  const {iters, boostQ16, weights} = ipGabConfig(gaborish, c);
  if (!iters) return plane;
  const orig = Int32Array.from(plane), a = new Int32Array(plane.length);
  ipGaborishStep(orig, orig, a, W, bandH, boostQ16, weights);
  if (iters === 2) {
    ipGaborishStep(orig, a, plane, W, bandH, 65536, weights);
    return plane;
  }
  const b = new Int32Array(plane.length);
  ipGaborishStep(orig, a, b, W, bandH, 65536, weights);
  ipGaborishStep(orig, b, a, W, bandH, 65536, weights);
  ipGaborishStep(orig, a, plane, W, bandH, 65536, weights);
  return plane;
}

export function ipDctBlock(plane, W, px0, py0, w, h, out = new Int32Array(w * h), qShift = 0) {
  const bw = ipBasis15(w), bh = ipBasis15(h), kw = 15 + LOG2[w] - qShift, kh = 15 + LOG2[h];
  const tmp = new Int32Array(w * h), tall = h >= w;
  for (let y = 0; y < h; y++) {
    const row = (py0 + y) * W + px0;
    for (let u = 0; u < w; u++) {
      let H = 0, L = 0;
      for (let x = 0; x < w; x++) {
        const v = plane[row + x], b = bw[u * w + x];
        H += (v >> 11) * b; L += (v & 2047) * b;
      }
      tmp[y * w + u] = rSplit(H, L, 11, kw);
    }
  }
  for (let u = 0; u < w; u++) {
    for (let v = 0; v < h; v++) {
      let H = 0, L = 0;
      for (let y = 0; y < h; y++) {
        const val = tmp[y * w + u], b = bh[v * h + y];
        H += (val >> 11) * b; L += (val & 2047) * b;
      }
      out[tall ? u * h + v : v * w + u] = rSplit(H, L, 11, kh);
    }
  }
  return out;
}

const SMALL_PIECE = new Int32Array(32), SMALL_DCT2 = new Int32Array(64);
export function ipTransformBlock(plane, W, px0, py0, id, w, h, out = new Int32Array(w * h), qShift = 0) {
  if (id === 1) {
    for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
      const ctr = plane[(py0 + by * 4 + 1) * W + px0 + bx * 4 + 1] << qShift;
      let sum = 0;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const v = plane[(py0 + by * 4 + y) * W + px0 + bx * 4 + x] << qShift;
        sum += v;
        if (x !== 1 || y !== 1) out[(by + y * 2) * 8 + bx + x * 2] = v - ctr;
      }
      out[(by + 2) * 8 + bx + 2] = out[by * 8 + bx];
      out[by * 8 + bx] = (sum + 8) >> 4;
    }
    const a = out[0], b = out[1], c = out[8], d = out[9];
    out[0] = (a + b + c + d + 2) >> 2; out[1] = (a + b - c - d + 2) >> 2; out[8] = (a - b + c - d + 2) >> 2; out[9] = (a - b - c + d + 2) >> 2;
    return out;
  }
  if (id === 2) {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[y * 8 + x] = plane[(py0 + y) * W + px0 + x] << qShift;
    for (let size = 8; size >= 2; size >>= 1) {
      const half = size >> 1;
      for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
        const a = out[y * 16 + x * 2], b = out[y * 16 + x * 2 + 1], c = out[y * 16 + x * 2 + 8], d = out[y * 16 + x * 2 + 9];
        SMALL_DCT2[y * 8 + x] = (a + b + c + d + 2) >> 2;
        SMALL_DCT2[y * 8 + x + half] = (a + b - c - d + 2) >> 2;
        SMALL_DCT2[(y + half) * 8 + x] = (a - b + c - d + 2) >> 2;
        SMALL_DCT2[(y + half) * 8 + x + half] = (a - b - c + d + 2) >> 2;
      }
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out[y * 8 + x] = SMALL_DCT2[y * 8 + x];
    }
    return out;
  }
  if (id === 3) {
    for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
      const piece = ipDctBlock(plane, W, px0 + bx * 4, py0 + by * 4, 4, 4, SMALL_PIECE, qShift);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) out[(by + y * 2) * 8 + bx + x * 2] = piece[y * 4 + x];
    }
    const a = out[0], b = out[1], c = out[8], d = out[9];
    out[0] = (a + b + c + d + 2) >> 2; out[1] = (a + b - c - d + 2) >> 2; out[8] = (a - b + c - d + 2) >> 2; out[9] = (a - b - c + d + 2) >> 2;
    return out;
  }
  if (id === 12 || id === 13) {
    for (let half = 0; half < 2; half++) {
      const piece = ipDctBlock(plane, W, px0 + (id === 13 ? half * 4 : 0), py0 + (id === 12 ? half * 4 : 0), id === 12 ? 8 : 4, id === 12 ? 4 : 8, SMALL_PIECE, qShift);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) out[(half + y * 2) * 8 + x] = piece[y * 8 + x];
    }
    const a = out[0], b = out[8];
    out[0] = (a + b + 1) >> 1; out[8] = (a - b + 1) >> 1;
    return out;
  }
  return ipDctBlock(plane, W, px0, py0, w, h, out, qShift);
}

const isSoft = e => { const den = 256 + ((328 * e + 128) >> 8); return ((e * 4096 + (den >> 1)) / den) | 0; };

export function ipMaskDct8Band(planes, W, wy0, stride, by0, by1, hfOut, dct8Out) {
  const [X, Y, B] = planes, bandBlocks = (by1 - by0) * stride;
  const dct = dct8Out ?? new Int32Array(bandBlocks * 192);
  for (let by = by0; by < by1; by++) {
    const py0 = by * 8 - wy0;
    for (let bx = 0; bx < stride; bx++) {
      const px0 = bx * 8, blk = (by - by0) * stride + bx;
      let s = 0;
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 7; x++) {
          const i = (py0 + y) * W + px0 + x;
          const dy1 = (Y[i + 1] - Y[i] + 128) >> 8;
          const dy2 = (Y[i + W] - Y[i] + 128) >> 8;
          const dd = (Y[i + W + 1] + Y[i] - Y[i + 1] - Y[i + W] + 128) >> 8;
          const dx = (X[i + 1] - X[i] + 512) >> 10;
          const db = (B[i + 1] - B[i] + 128) >> 8;
          const eY = isqrt((dy1 * dy1 + dy2 * dy2 + ((dd * dd + 1) >> 1)) >>> 0);
          const eC = isqrt((4 * dx * dx + ((db * db + 2) >> 2)) >>> 0);
          s += isSoft(eY) * 256 + isSoft(eC) * 90;
        }
      }
      hfOut[by * stride + bx] = ((s + 6272) / 12544) >>> 0;
      const o = blk * 192;
      ipDctBlock(X, W, px0, py0, 8, 8, dct.subarray(o, o + 64), -4);
      ipDctBlock(Y, W, px0, py0, 8, 8, dct.subarray(o + 64, o + 128), -2);
      ipDctBlock(B, W, px0, py0, 8, 8, dct.subarray(o + 128, o + 192), -2);
    }
  }
  return dct;
}

export function ipCflBand(dct8Band, stride, rows, by0, by1, cflScaleQ10, cflX, cflB) {
  const tilesX = Math.ceil(stride / 8), ty0 = by0 >> 3, ty1 = Math.ceil(by1 / 8);
  for (let ty = ty0; ty < ty1; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      let xy = [0, 0], yy = [0, 0], by = [0, 0];
      for (let lj = 0; lj < 8; lj++) {
        const bj = ty * 8 + lj;
        if (bj >= rows || bj >= by1) continue;
        for (let li = 0; li < 8; li++) {
          const bi = tx * 8 + li;
          if (bi >= stride) continue;
          const base = ((bj - by0) * stride + bi) * 192;
          for (let k = 1; k < 64; k++) {
            const sx = (dct8Band[base + k] + 2) >> 2;
            const sy = (dct8Band[base + 64 + k] + 2) >> 2;
            const sb = (dct8Band[base + 128 + k] + 2) >> 2;
            xy = add64(xy, mulSS64(sx, sy));
            yy = add64(yy, mulSS64(sy, sy));
            by = add64(by, mulSS64(sb, sy));
          }
        }
      }
      const yyBig = (BigInt(yy[1] >>> 0) << 32n) | BigInt(yy[0] >>> 0);
      const xyBig = BigInt.asIntN(64, (BigInt(xy[1] >>> 0) << 32n) | BigInt(xy[0] >>> 0));
      const byBig = BigInt.asIntN(64, (BigInt(by[1] >>> 0) << 32n) | BigInt(by[0] >>> 0));
      const denBase = yyBig + 1024n, scale84 = BigInt(cflScaleQ10) * 84n;
      const cflDiv = raw => {
        const neg = raw < 0n;
        let d = denBase, m = neg ? -raw : raw;
        while ((d | m) >= 4398046511104n) { d >>= 4n; m >>= 4n; }
        if (d === 0n) d = 1n;
        const val = ipRoundDivSigned((neg ? -m : m) * scale84, d * 1024n);
        return Math.max(-128, Math.min(127, val));
      };
      const tIdx = ty * tilesX + tx;
      cflX[tIdx] = cflDiv(xyBig);
      cflB[tIdx] = cflDiv(byBig);
    }
  }
}

export function ipMaskWeightsRaw(hf, stride, rows) {
  const n = stride * rows, w = new Uint32Array(n);
  let sum = [0, 0];
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < stride; bx++) {
      let m0 = 0x7fffffff, m1 = 0x7fffffff, m2 = 0x7fffffff;
      for (let dy = -1; dy <= 1; dy++) {
        const ry = Math.max(0, Math.min(rows - 1, by + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const rx = Math.max(0, Math.min(stride - 1, bx + dx));
          const v = hf[ry * stride + rx];
          if (v < m0) { m2 = m1; m1 = m0; m0 = v; }
          else if (v < m1) { m2 = m1; m1 = v; }
          else if (v < m2) m2 = v;
        }
      }
      const er = (115 * m0 + 77 * m1 + 64 * m2 + 128) >>> 8;
      const wi = (256 + (((393216 + ((er + 1024) >>> 1)) / (er + 1024)) >>> 0)) >>> 0;
      w[by * stride + bx] = wi;
      sum = add64(sum, [wi, 0]);
    }
  }
  return {w, sum};
}

export function ipMaskWeightsNorm(w, sumPair, n) {
  const sumBig = (BigInt(sumPair[1] >>> 0) << 32n) | BigInt(sumPair[0] >>> 0);
  const norm = Number((BigInt(n) * (1n << 25n) + sumBig) / (2n * sumBig)) >>> 0;
  const mw = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    const prod = mul64(w[i], norm);
    mw[i] = shr64u(add64(prod, [32768, 0]), 16)[0];
  }
  return mw;
}

export function ipMaskWeights(hf, stride, rows) {
  const {w, sum} = ipMaskWeightsRaw(hf, stride, rows);
  return ipMaskWeightsNorm(w, sum, stride * rows);
}

export function ipSearchTables(input, opts = {}) {
  const {rate = [4, 3, 2, 0.6], detailWeight = 1.25} = opts;
  const base = isTables(input, opts);
  const dw1 = new Map(), dw0 = new Map(), dwShift = new Map();
  const u32 = (v, what) => inRange(v, 0, 2 ** 32 - 1, what);
  for (const [id, t] of input.transforms) {
    const wf = [0, 1, 2].map(c => Float64Array.from(t.steps[c], (step, k) => input.norm[c] * (step / 2048) ** 2 * 4096 * (t.pixel ? t.pixel[k] : 1)));
    let maxW = 0;
    const wMul = Math.max(1, detailWeight);
    for (let c = 0; c < 3; c++) for (let k = 0; k < wf[c].length; k++) { const v = wf[c][k] * wMul; if (v > maxW) maxW = v; }
    let shift = 12;
    while (shift > 0 && maxW * (1 << shift) > 1048576) shift--;
    const scale = 1 << shift;
    dw1.set(id, wf.map(a => Uint32Array.from(a, v => u32(Math.round(v * scale), 'dw1'))));
    dw0.set(id, wf.map(a => Uint32Array.from(a, v => u32(Math.round(v * detailWeight * scale), 'dw0'))));
    dwShift.set(id, shift);
  }
  const rawDead = Array.from(input.dead ?? [0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  if ((opts.gentleChromaDz === 2 || opts.gentleChromaDz === 3) && chromaParity()) {
    rawDead[1] *= 1.06;
    if (opts.gentleChromaDz === 2) rawDead[5] *= 1.22;
  }
  const deadQ16 = Uint32Array.from(rawDead, v => inRange(Math.round(v * 65536), 0, 262143, 'deadQ16'));
  const maxBit = Math.max(0, rate[0]) + Math.max(0, rate[1]) + Math.max(0, rate[2]) * 16 + Math.max(0, rate[3]);
  const rateShift = maxBit * 3072 * 4096 <= 0x7fffffff ? 12 : 8;
  const rScale = 1 << rateShift, rc3 = Math.round(rScale * rate[3]);
  const rc3Area = opts.zeroRate ? Int32Array.from({length: 17}, (_, a) => opts.zeroRate[a] !== undefined ? Math.round(rScale * opts.zeroRate[a]) : rc3) : null;
  if (rateShift === 8) return {...base, deadQ16, dw1, dw0, dwShift, rc3Area, rateShift};
  const rateQ12 = Uint32Array.from({length: 4096}, (_, q) => q ? Math.round(4096 * (rate[1] + rate[2] * exactLog2(q))) : 0);
  return {
    ...base, deadQ16, dw1, dw0, dwShift,
    rate: rateQ12, rc0: Math.round(4096 * rate[0]), rc2: Math.round(4096 * rate[2]), rc3, rc3Area,
    rateShift,
  };
}

const rateOf = (T, q) => {
  if (q < 4096) return T.rate[q];
  const s = 20 - Math.clz32(q);
  return (T.rate[q >>> s] + T.rc2 * s) >>> 0;
};

let _lvV = 0, _lvQ = 0;
function evalLevel(mag, recip, dead16, F, qShift = 0) {
  const m = mag >>> 0, r = recip >>> 0;
  const al = m & 0xffff, ah = m >>> 16, bl = r & 0xffff, bh = r >>> 16;
  const ll = al * bl, lh = al * bh, hl = ah * bl, hh = ah * bh;
  const mid = (lh + hl) >>> 0, c1 = mid < lh ? 1 : 0;
  const lo0 = (ll + ((mid & 0xffff) * 65536)) >>> 0, c2 = lo0 < ll ? 1 : 0;
  const hi0 = (hh + (mid >>> 16) + c1 * 65536 + c2) >>> 0;
  const sh = 20 + qShift, rHalf = 1 << (sh - 1);
  const loR = (lo0 + rHalf) >>> 0, hiR = (hi0 + (loR < lo0 ? 1 : 0)) >>> 0;
  let v16 = hiR >= rHalf ? 2147483647 : (((loR >>> sh) | (hiR << (32 - sh))) >>> 0);
  if (F !== 64) {
    const f = F >>> 0, fal = v16 & 0xffff, fah = v16 >>> 16, fbl = f & 0xffff, fbh = f >>> 16;
    const fll = fal * fbl, flh = fal * fbh, fhl = fah * fbl, fhh = fah * fbh;
    const fmid = (flh + fhl) >>> 0, fc1 = fmid < flh ? 1 : 0;
    const flo0 = (fll + ((fmid & 0xffff) * 65536)) >>> 0, fc2 = flo0 < fll ? 1 : 0;
    const fhi0 = (fhh + (fmid >>> 16) + fc1 * 65536 + fc2) >>> 0;
    const floR = (flo0 + 32) >>> 0, fhiR = (fhi0 + (floR < flo0 ? 1 : 0)) >>> 0;
    const sv0 = ((floR >>> 6) | (fhiR << 26)) >>> 0, sv1 = fhiR >>> 6;
    v16 = sv1 > 0 || sv0 > 2147483647 ? 2147483647 : sv0;
  } else if (v16 > 2147483647) v16 = 2147483647;
  _lvV = (v16 + 32) >>> 6;
  _lvQ = v16 < (dead16 >>> 0) ? 0 : ((v16 + 32767 + ((v16 >>> 16) & 1)) >>> 16);
}
function dcDivRound(mag, div) {
  const u = mag >>> 0, d = div >>> 0;
  const q = (u / d) >>> 0, rem2 = ((u % d) << 1) >>> 0;
  return (q + (rem2 > d || (rem2 === d && (q & 1) !== 0) ? 1 : 0)) | 0;
}

export function ipPriceShapeBand(planes, W, wy0, stride, rows, id, T, input, cflX, cflB, cflWidth, quantFields, by0, by1, outWords) {
  const t = input.transforms.get(id), {w, h, bw, bh, order, high} = t, size = w * h, area = bw * bh, rc3 = T.rc3Area ? T.rc3Area[area] : T.rc3;
  const recipT = T.recip.get(id), dw1T = T.dw1.get(id), dw0T = T.dw0.get(id);
  const originsX = Math.ceil(stride / bw), oy0 = Math.floor(by0 / bh), oy1 = Math.floor((by1 + bh - 1) / bh);
  const trY = new Int32Array(size), trC = new Int32Array(size);
  for (let oy = oy0; oy < oy1; oy++) {
    const by = oy * bh;
    if (by < by0 || by >= by1) continue;
    for (let ox = 0; ox < originsX; ox++) {
      const bx = ox * bw, outAt = (oy * originsX + ox) * 3;
      if (bx + bw > stride || by + bh > rows) {
        outWords[outAt] = 0; outWords[outAt + 1] = 0; outWords[outAt + 2] = 0xffffffff;
        continue;
      }
      const ti = (by >> 3) * cflWidth + (bx >> 3), fx = cflX[ti], fb = cflB[ti];
      let F = 64;
      if (quantFields) {
        F = 0;
        for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) F = Math.max(F, quantFields[(by + dy) * stride + bx + dx]);
      }
      ipTransformBlock(planes[1], W, bx * 8, by * 8 - wy0, id, w, h, trY, 1);
      let dSumLo = 0, dSumHi = 0, R8 = 0;
      for (const c of [1, 0, 2]) {
        const plane = c === 1 ? trY : ipTransformBlock(planes[c], W, bx * 8, by * 8 - wy0, id, w, h, trC, c === 0 ? 0 : 1);
        const recip = recipT[c], dw1 = dw1T[c], dw0 = dw0T[c], fc = c === 0 ? fx * 2 : c === 2 ? fb : 0, qs = c === 0 ? 4 : 3;
        let dChLo = 0, dChHi = 0, r = 0, nz = 0, maxLast = 0;
        for (let k = area; k < size; k++) {
          const pos = order[k], num = 84 * plane[pos] - fc * trY[pos];
          evalLevel(Math.abs(num), recip[pos], T.deadQ16[c * 2 + high[pos]], F, qs);
          const v = _lvV, q = _lvQ;
          const recon = q === 0 ? 0 : q === 1 ? T.one[c] : q < 4096 ? T.recon[q] : q * 1024;
          const e = v - recon, e2 = Math.imul(e, e) >>> 0, dw = (q ? dw1[pos] : dw0[pos]) >>> 0;
          const al = e2 & 0xffff, ah = e2 >>> 16, bl = dw & 0xffff, bh = dw >>> 16;
          const ll = al * bl, lh = al * bh, hl = ah * bl, hh = ah * bh;
          const mid = (lh + hl) >>> 0, c1 = mid < lh ? 1 : 0;
          const pLo = (ll + ((mid & 0xffff) * 65536)) >>> 0, c2 = pLo < ll ? 1 : 0;
          const pHi = (hh + (mid >>> 16) + c1 * 65536 + c2) >>> 0;
          const nLo = (dChLo + pLo) >>> 0;
          dChHi = (dChHi + pHi + (nLo < dChLo ? 1 : 0)) >>> 0;
          dChLo = nLo;
          if (q) { r = (r + rateOf(T, q)) >>> 0; nz++; if (k + 1 > maxLast) maxLast = k + 1; }
        }
        const zeros = nz > 0 ? maxLast - area - nz : 0;
        const sLo = (dSumLo + dChLo) >>> 0;
        dSumHi = (dSumHi + dChHi + (sLo < dSumLo ? 1 : 0)) >>> 0;
        dSumLo = sLo;
        R8 = (R8 + T.rc0 + r + rc3 * zeros) >>> 0;
      }
      outWords[outAt] = dSumLo;
      outWords[outAt + 1] = dSumHi;
      outWords[outAt + 2] = R8;
    }
  }
  return outWords;
}

export function ipChooseLayout(shapeWords, mw, T, input, stride, rows, ids = IP_SHAPE_IDS, pruneRare = true, pruneSmall = false, quantFields = null, pool = false, edgeMask = null, edgeDct = false, pooledMerge = false, calm32 = 0) {
  const mergeCompat = pooledMerge ? compatiblePooledMerge : compatibleQuantFieldMerge;
  const allowed = new Set([0, ...ids]);
  const small = IP_SMALL_IDS.filter(id => allowed.has(id) && shapeWords.has(id));
  const edgeBlocks = small.length > 0 && allowed.has(4) && edgeBlocksOn();
  const rShift = T.rateShift ?? 8, rDiv = 1 << rShift, rHalf = rDiv >> 1, smallMinR = 20 << rShift;
  const edgeSmMin = 40 << rShift, edgeCmMax = 48 << rShift, edgeDiffMin = 64 << rShift;
  const straddles = (a, b) => {
    let maxSm = -1, minCm = Infinity;
    for (let k = 0; k < 2; k++) {
      const l = k ? b : a;
      if (!l) break;
      for (let i = 0; i < l.length; i++) {
        const blk = l[i];
        if (blk.id === 1 || blk.id === 2 || blk.id === 3 || blk.id === 12 || blk.id === 13) { if (blk.R8 > maxSm) maxSm = blk.R8; }
        else if (blk.id === 4) { if (blk.R8 < minCm) minCm = blk.R8; }
      }
    }
    return maxSm >= edgeSmMin && minCm <= edgeCmMax && 2 * maxSm >= minCm + edgeDiffMin;
  };
  const best8 = (x, y) => {
    const edgeVal = edgeDct && !!edgeMask ? edgeMask[y * stride + x] : 0;
    if (edgeDct === 2 ? edgeVal === 2 : edgeVal !== 0) {
      let bestE = null;
      for (const id of edgeDct === 2 ? [2] : edgeDct === 3 ? [12, 13, 2] : [12, 13]) if (allowed.has(id) && shapeWords.has(id)) {
        const c = costOf(id, x, y);
        if (c && (!bestE || c.J < bestE.J)) bestE = c;
      }
      if (bestE) return bestE;
    }
    let best = costOf(0, x, y);
    if (!best || !small.length || pruneSmall && !(best.R8 >= smallMinR && best.J >= 655360)) return best;
    for (const id of small) {
      if (edgeDct && (edgeDct === 2 ? id === 2 : edgeDct === 3 ? (id === 12 || id === 13 || id === 2) : (id === 12 || id === 13))) continue;
      const c = costOf(id, x, y);
      if (c && c.J < best.J) best = c;
    }
    return best;
  };
  const costOf = (id, bx, by) => {
    const t = input.transforms.get(id), {w, h, bw, bh} = t;
    if (bx + bw > stride || by + bh > rows) return null;
    if (quantFields && pool && (bw > 1 || bh > 1) && !mergeCompat(quantFields, stride, bx, by, bw, bh)) return null;
    if (edgeMask && (bw > 1 || bh > 1)) {
      for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++)
        if (edgeMask[(by + dy) * stride + bx + dx]) return null;
    }
    const originsX = Math.ceil(stride / bw), words = shapeWords.get(id);
    const at = ((by / bh) * originsX + (bx / bw)) * 3;
    const R8 = words[at + 2];
    if (R8 === 0xffffffff) return null;
    const dSum = (BigInt(words[at + 1] >>> 0) << 32n) | BigInt(words[at] >>> 0);
    const area = bw * bh;
    let bmwNum, bmwDen;
    if (area === 1) { bmwNum = BigInt(mw[by * stride + bx]); bmwDen = 1n; }
    else {
      let s = 0, m = 0;
      for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) { const v = mw[(by + dy) * stride + bx + dx]; s += v; if (v > m) m = v; }
      bmwNum = BigInt(7 * s + 3 * area * m); bmwDen = BigInt(10 * area);
    }
    const F = quantFields ? blockQuantField(quantFields, stride, bx, by, bw, bh, pool) : 64;
    const dwShift = T.dwShift?.get(id) ?? 0;
    let D;
    if (F === 64) {
      const num = dSum * BigInt(w * h) * bmwNum, den = bmwDen << BigInt(24 + dwShift);
      D = Number((2n * num + den) / (2n * den));
    } else {
      const num = dSum * BigInt(w * h) * bmwNum * 16n, den = (BigInt(F) * BigInt(F) * bmwDen) << BigInt(16 + dwShift);
      D = Number((2n * num + den) / (2n * den));
    }
    return {id, bx, by, bw, bh, area: bw * bh, R8, J: D + Math.floor((R8 * T.lambdaQ16 + rHalf) / rDiv)};
  };
  const rToQ12 = 1 << (12 - rShift);
  const subInhom = list => {
    let minR = Infinity, maxR = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const r = (list[i].R8 * rToQ12) / list[i].area;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
    }
    const over = maxR - 2 * minR - 32768;
    return over > 0 ? Math.floor((over * T.inhomQ16 + 2048) / 4096) : 0;
  };
  const sumJ = list => { let s = 0; for (let i = 0; i < list.length; i++) s += list[i].J; return s; };
  const best16 = (bx, by) => {
    const base8 = [];
    for (let i = 0; i < 4; i++) {
      const x = bx + (i & 1), y = by + (i >> 1);
      if (x < stride && y < rows) base8.push(best8(x, y));
    }
    let best = base8, bestCost = sumJ(base8);
    const tryList = (cand, pen, fb) => {
      if (!cand || cand.some(x => !x)) return;
      const j = sumJ(cand) + pen;
      if (j < bestCost) {
        if (cand.length === 1 && !cand[0].fallback) cand[0].fallback = fb;
        bestCost = j; best = cand;
      }
    };
    if (allowed.has(4) && bx + 2 <= stride && by + 2 <= rows) tryList([costOf(4, bx, by)], subInhom(base8), base8);
    if (allowed.has(6) && bx + 2 <= stride && by + 2 <= rows && base8.length === 4) {
      const pL = [base8[0], base8[2]], pR = [base8[1], base8[3]];
      const jL = sumJ(pL), jR = sumJ(pR), penL = subInhom(pL), penR = subInhom(pR);
      const cL = costOf(6, bx, by), cR = costOf(6, bx + 1, by);
      const wL = cL && cL.J + penL < jL, wR = cR && cR.J + penR < jR;
      if (wL) cL.fallback = pL;
      if (wR) cR.fallback = pR;
      if (wL || wR) tryList([...(wL ? [cL] : pL), ...(wR ? [cR] : pR)], (wL ? penL : 0) + (wR ? penR : 0), base8);
    }
    if (allowed.has(7) && bx + 2 <= stride && by + 2 <= rows && base8.length === 4) {
      const pT = [base8[0], base8[1]], pB = [base8[2], base8[3]];
      const jT = sumJ(pT), jB = sumJ(pB), penT = subInhom(pT), penB = subInhom(pB);
      const cT = costOf(7, bx, by), cB = costOf(7, bx, by + 1);
      const wT = cT && cT.J + penT < jT, wB = cB && cB.J + penB < jB;
      if (wT) cT.fallback = pT;
      if (wB) cB.fallback = pB;
      if (wT || wB) tryList([...(wT ? [cT] : pT), ...(wB ? [cB] : pB)], (wT ? penT : 0) + (wB ? penB : 0), base8);
    }
    return {list: best, J: bestCost};
  };
  const chosen = [];
  for (let cy = 0; cy < rows; cy += 4) {
    for (let cx = 0; cx < stride; cx += 4) {
      const quads = [];
      for (const [dx, dy] of [[0, 0], [2, 0], [0, 2], [2, 2]]) {
        if (cx + dx < stride && cy + dy < rows) quads.push(best16(cx + dx, cy + dy));
      }
      let list = quads.flatMap(q => q.list), curJ = quads.reduce((s, q) => s + q.J, 0);
      const baseList = list;
      const try32 = cand => {
        if (!cand || cand.some(x => !x)) return;
        const j = sumJ(cand);
        if (j < curJ) {
          if (cand.length === 1 && !cand[0].fallback) cand[0].fallback = baseList;
          curJ = j; list = cand;
        }
      };
      let okCalm32 = true;
      if (calm32) {
        const strict = calm32 === 1, limR8 = 112 << rShift;
        if (baseList.length > (strict ? 10 : 12)) okCalm32 = false;
        else {
          let smallN = 0, maxR = 0, minR = Infinity;
          for (let i = 0; i < baseList.length; i++) {
            const b = baseList[i], id = b.id;
            if ((id === 1 || id === 2 || id === 3 || id === 12 || id === 13) && ++smallN > (strict ? 0 : 1)) { okCalm32 = false; break; }
            const r = b.R8 / b.area;
            if (r > maxR) maxR = r;
            if (r < minR) minR = r;
          }
          if (okCalm32) okCalm32 = strict ? maxR <= limR8 : minR <= limR8;
          if (okCalm32 && strict && cx + 4 <= stride && cy + 4 <= rows) {
            let minW = Infinity, maxW = 0;
            for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
              const w = mw[(cy + dy) * stride + cx + dx];
              if (w < minW) minW = w;
              if (w > maxW) maxW = w;
            }
            if (minW * 25 < maxW * 18) okCalm32 = false;
          }
        }
      }
      if (okCalm32) {
        if (allowed.has(5) && cx + 4 <= stride && cy + 4 <= rows && (!edgeBlocks || !straddles(baseList))) try32([costOf(5, cx, cy)]);
        if (allowed.has(10) && cx + 4 <= stride && cy + 4 <= rows && (!edgeBlocks || quads.length < 4 || (!straddles(quads[0].list, quads[2].list) && !straddles(quads[1].list, quads[3].list)))) try32([costOf(10, cx, cy), costOf(10, cx + 2, cy)]);
        if (allowed.has(11) && cx + 4 <= stride && cy + 4 <= rows && (!edgeBlocks || quads.length < 4 || (!straddles(quads[0].list, quads[1].list) && !straddles(quads[2].list, quads[3].list)))) try32([costOf(11, cx, cy), costOf(11, cx, cy + 2)]);
      }
      for (let i = 0; i < list.length; i++) chosen.push(list[i]);
    }
  }
  for (const [family, minCount] of (pruneRare ? REVERT_LIMITS : [[5, 8], [4, 8], [6, 8]])) {
    let count = 0;
    for (let i = 0; i < chosen.length; i++) if (TRANSFORMS[chosen[i].id].table === family) count++;
    if (count > 0 && count < minCount) {
      for (let i = chosen.length - 1; i >= 0; i--) {
        const b = chosen[i];
        if (TRANSFORMS[b.id].table !== family) continue;
        if (b.fallback) chosen.splice(i, 1, ...b.fallback);
        else {
          const sub = [];
          for (let dy = 0; dy < b.bh; dy++) for (let dx = 0; dx < b.bw; dx++) sub.push({id: 0, bx: b.bx + dx, by: b.by + dy});
          chosen.splice(i, 1, ...sub);
        }
      }
    }
  }
  return chosen.map(({id, bx, by}) => ({id, bx, by}));
}

export function ipBlockFields(quantFields, stride, blocks, pool) {
  const out = Int32Array.from(quantFields);
  for (const {bx, by, bw, bh} of blocks) {
    const q = blockQuantField(quantFields, stride, bx, by, bw, bh, pool);
    for (let y = 0; y < bh; y++) out.fill(q, (by + y) * stride + bx, (by + y) * stride + bx + bw);
  }
  return out;
}
export function ipTileFields(quantFields, stride, rows, bw, bh, pool) {
  const out = Int32Array.from(quantFields);
  for (let by = 0; by + bh <= rows; by += bh) for (let bx = 0; bx + bw <= stride; bx += bw) {
    const q = blockQuantField(quantFields, stride, bx, by, bw, bh, pool);
    for (let y = 0; y < bh; y++) out.fill(q, (by + y) * stride + bx, (by + y) * stride + bx + bw);
  }
  return out;
}

export function ipBlockDeadZonesQ16(layout, stride, baseDead, deadzoneMap, gentleChromaDz, decoupled = false) {
  const out = new Uint32Array(layout.length * 6);
  const d = baseDead ?? [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  const pair = new Float64Array(2);
  for (let i = 0; i < layout.length; i++) {
    const {bx, by} = layout[i], z = deadzoneMap ? deadzoneMap[by * stride + bx] : 1;
    for (let c = 0; c < 3; c++) {
      const hiMul = gentleChromaDz === 2 ? (c === 2 ? 1.22 : c === 0 ? 1.06 : 1) : gentleChromaDz === 3 ? (c === 0 ? 1.06 : 1) : 1;
      let lo = d[c * 2], hi = d[c * 2 + 1] * hiMul;
      if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && decoupled) {
        maskChromaThresholds(d, c, z, pair); lo = pair[0]; hi = pair[1];
      } else if (z !== 1) {
        if (gentleChromaDz) { lo *= z; hi *= z; }
        else if (z > 1) {
          const zc = c === 1 ? z : 1 + 1.18 * (z - 1);
          lo *= 1 + 0.90 * (zc - 1); hi *= 1 + 1.10 * (zc - 1);
        } else {
          const zc = c === 1 ? z : 1 + 0.55 * (z - 1);
          lo *= zc; hi *= 1 + 0.90 * (zc - 1);
        }
      }
      out[i * 6 + c * 2] = Math.max(0, Math.min(262143, Math.round(lo * 65536)));
      out[i * 6 + c * 2 + 1] = Math.max(0, Math.min(262143, Math.round(hi * 65536)));
    }
  }
  return out;
}

export function ipLevelsBand(planes, W, wy0, stride, bandBlocks, T, input, dcDivs, cflX, cflB, cflWidth, quantFields, deadQ16, levelsOut, dcOut, ratesOut) {
  const trY = new Int32Array(1024), trC = new Int32Array(1024);
  for (let i = 0; i < bandBlocks.length; i++) {
    const {idx, id, bx, by, lOff, dOff} = bandBlocks[i];
    const t = input.transforms.get(id), {w, h, bw, bh, order, high} = t, size = w * h, area = bw * bh, lg = Math.max(bw, bh), rc3 = T.rc3Area ? T.rc3Area[area] : T.rc3;
    const recipT = T.recip.get(id), lowM = T.lowM.get(id);
    const ti = (by >> 3) * cflWidth + (bx >> 3), fx = cflX[ti], fb = cflB[ti];
    let F = 64;
    if (quantFields) {
      F = 0;
      for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) F = Math.max(F, quantFields[(by + dy) * stride + bx + dx]);
    }
    ipTransformBlock(planes[1], W, bx * 8, by * 8 - wy0, id, w, h, trY, 1);
    let R8 = 0;
    for (const c of [1, 0, 2]) {
      const plane = c === 1 ? trY : ipTransformBlock(planes[c], W, bx * 8, by * 8 - wy0, id, w, h, trC, c === 0 ? 0 : 1);
      const recip = recipT[c], fc = c === 0 ? fx * 2 : c === 2 ? fb : 0, qs = c === 0 ? 4 : 3, lBase = lOff + c * size, dBase = dOff + c * area;
      for (let m = 0; m < area; m++) {
        let lowVal = 0;
        if (area === 1) lowVal = plane[0];
        else {
          let H = 0, L = 0;
          for (let j = 0; j < area; j++) {
            const mj = lowM[m * area + j], co = plane[Math.floor(j / lg) * (lg * 8) + (j % lg)];
            H += mj * (co >> 11); L += mj * (co & 2047);
          }
          lowVal = rSplit(H, L, 11, 14);
        }
        const qDc = dcDivRound(Math.abs(lowVal), dcDivs[c]);
        dcOut[dBase + m] = lowVal < 0 ? -qDc : qDc;
      }
      let r = 0, nz = 0, maxLast = 0;
      for (let k = 0; k < area; k++) levelsOut[lBase + order[k]] = 0;
      for (let k = area; k < size; k++) {
        const pos = order[k], num = 84 * plane[pos] - fc * trY[pos];
        const dead = deadQ16[idx * 6 + c * 2 + high[pos]];
        evalLevel(Math.abs(num), recip[pos], dead, F, qs);
        const q = _lvQ;
        const sq = num < 0 ? -Math.min(q, 32768) : Math.min(q, 32767);
        levelsOut[lBase + pos] = sq;
        if (q) { r = (r + rateOf(T, q)) >>> 0; nz++; if (k + 1 > maxLast) maxLast = k + 1; }
      }
      const zeros = nz > 0 ? maxLast - area - nz : 0;
      R8 = (R8 + T.rc0 + r + rc3 * zeros) >>> 0;
    }
    ratesOut[idx] = R8;
  }
}

let cachedReconTables = null;
export function ipReconTables() {
  if (cachedReconTables) return cachedReconTables;
  const M = OPSIN;
  const det = M[0] * (M[4] * M[8] - M[5] * M[7]) - M[1] * (M[3] * M[8] - M[5] * M[6]) + M[2] * (M[3] * M[7] - M[4] * M[6]);
  const inv = [
    (M[4] * M[8] - M[5] * M[7]) / det, (M[2] * M[7] - M[1] * M[8]) / det, (M[1] * M[5] - M[2] * M[4]) / det,
    (M[5] * M[6] - M[3] * M[8]) / det, (M[0] * M[8] - M[2] * M[6]) / det, (M[2] * M[3] - M[0] * M[5]) / det,
    (M[3] * M[7] - M[4] * M[6]) / det, (M[1] * M[6] - M[0] * M[7]) / det, (M[0] * M[4] - M[1] * M[3]) / det,
  ].map(v => Math.round(v * 32768));
  const oInv = 0, oMid = 9;
  const table = new Int32Array(oMid + 256);
  table.set(inv, oInv);
  for (let i = 0; i < 255; i++) { const g = (i + 0.5) / 255; table[oMid + i] = Math.ceil((g <= 0.04045 ? g / 12.92 : exactPow((g + 0.055) / 1.055, 2.4)) * 1048576); }
  table[oMid + 255] = 0x7fffffff;
  const [fwC, fwA, fwB] = ipGabWeightsQ20();
  return cachedReconTables = {table, oInv, oMid, fwC, fwA, fwB, biasQ22: IP_BIAS_Q22, blackQ22: IP_BLACK_Q22};
}

const llfTables = new Map();
export function ipLlfFromDc(bw, bh) {
  const key = bw * 64 + bh;
  let G = llfTables.get(key);
  if (G) return G;
  const area = bw * bh, long = Math.max(bw, bh), A = [], B = [];
  for (let i = 0; i < area; i++) { A.push(new Float64Array(area)); B.push(Float64Array.from({length: area}, (_, j) => +(i === j))); }
  for (let j = 0; j < area; j++) {
    const e = new Float64Array(area * 64);
    e[Math.floor(j / long) * long * 8 + j % long] = 1;
    const dc = lowFrequencies(e, bw, bh);
    for (let i = 0; i < area; i++) A[i][j] = dc[i];
  }
  for (let c = 0; c < area; c++) {
    let p = c;
    for (let r = c + 1; r < area; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    const d = A[c][c];
    for (let j = 0; j < area; j++) { A[c][j] /= d; B[c][j] /= d; }
    for (let r = 0; r < area; r++) {
      if (r === c) continue;
      const k = A[r][c];
      for (let j = 0; j < area; j++) { A[r][j] -= k * A[c][j]; B[r][j] -= k * B[c][j]; }
    }
  }
  G = new Int32Array(area * area);
  for (let j = 0; j < area; j++) for (let i = 0; i < area; i++) G[j * area + i] = Math.round(B[j][i] * 16384);
  llfTables.set(key, G);
  return G;
}

export const IP_ONE_Q10 = Object.freeze([968, 952, 973]);

export function ipIdctBlock(coef, w, h, out = new Int32Array(w * h), qShift = 0) {
  const bw = ipBasis15(w), bh = ipBasis15(h), tall = h >= w;
  const tmp = new Int32Array(w * h), nz = new Int32Array(h);
  for (let u = 0; u < w; u++) {
    let n = 0;
    for (let v = 0; v < h; v++) if (coef[tall ? u * h + v : v * w + u] !== 0) nz[n++] = v;
    for (let y = 0; y < h; y++) {
      let H = 0, L = 0;
      for (let j = 0; j < n; j++) {
        const v = nz[j], c = coef[tall ? u * h + v : v * w + u], b = bh[v * h + y];
        H += (c >> 11) * b; L += (c & 2047) * b;
      }
      tmp[y * w + u] = rSplit(H, L, 11, 15);
    }
  }
  const outShift = 15 + qShift;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let H = 0, L = 0;
      for (let u = 0; u < w; u++) {
        const val = tmp[y * w + u], b = bw[u * w + x];
        H += (val >> 11) * b; L += (val & 2047) * b;
      }
      out[y * w + x] = rSplit(H, L, 11, outShift);
    }
  }
  return out;
}

const SMALL_WORK = new Int32Array(64), SMALL_PART = new Int32Array(32), SMALL_OUT = new Int32Array(32);
export function ipInverseSmall(coef, id, out, qShift = 0) {
  const work = SMALL_WORK;
  work.set(coef.subarray(0, 64));
  if (id === 1 || id === 2 || id === 3) {
    const a = coef[0], b = coef[1], c = coef[8], d = coef[9];
    work[0] = a + b + c + d; work[1] = a + b - c - d; work[8] = a - b + c - d; work[9] = a - b - c + d;
    if (id === 2) {
      for (const size of [4, 8]) {
        const half = size >> 1;
        for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
          const wa = work[y * 8 + x], wb = work[y * 8 + x + half], wc = work[(y + half) * 8 + x], wd = work[(y + half) * 8 + x + half];
          const p = y * 2 * size + x * 2;
          SMALL_DCT2[p] = wa + wb + wc + wd; SMALL_DCT2[p + 1] = wa + wb - wc - wd;
          SMALL_DCT2[p + size] = wa - wb + wc - wd; SMALL_DCT2[p + size + 1] = wa - wb - wc + wd;
        }
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) work[y * 8 + x] = SMALL_DCT2[y * size + x];
      }
      const sh = qShift, half = sh ? (1 << (sh - 1)) : 0;
      for (let i = 0; i < 64; i++) out[i] = sh ? ((work[i] + half) >> sh) : work[i];
      return out;
    }
    if (id === 1) {
      const sh = qShift, half = sh ? (1 << (sh - 1)) : 0;
      for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
        for (let k = 0; k < 16; k++) SMALL_PART[k] = work[(by + (k >> 2) * 2) * 8 + bx + (k & 3) * 2];
        let residual = 0;
        for (let k = 1; k < 16; k++) residual += SMALL_PART[k];
        const ctr = SMALL_PART[0] - ((residual + 8) >> 4);
        SMALL_PART[0] = SMALL_PART[5]; SMALL_PART[5] = 0;
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
          const v = SMALL_PART[y * 4 + x] + ctr;
          out[(by * 4 + y) * 8 + bx * 4 + x] = sh ? ((v + half) >> sh) : v;
        }
      }
      return out;
    }
    for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
      for (let k = 0; k < 16; k++) SMALL_PART[k] = work[(by + (k >> 2) * 2) * 8 + bx + (k & 3) * 2];
      const px = ipIdctBlock(SMALL_PART.subarray(0, 16), 4, 4, SMALL_OUT, qShift);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) out[(by * 4 + y) * 8 + bx * 4 + x] = px[y * 4 + x];
    }
    return out;
  }
  work[0] = coef[0] + coef[8]; work[8] = coef[0] - coef[8];
  const w = id === 12 ? 8 : 4, h = id === 12 ? 4 : 8;
  for (let half = 0; half < 2; half++) {
    for (let k = 0; k < 32; k++) SMALL_PART[k] = work[((k >> 3) * 2 + half) * 8 + (k & 7)];
    const px = ipIdctBlock(SMALL_PART, w, h, SMALL_OUT, qShift), x0 = id === 13 ? half * 4 : 0, y0 = id === 12 ? half * 4 : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[(y0 + y) * 8 + x0 + x] = px[y * w + x];
  }
  return out;
}

function ipDeqCorrection(st, a) {
  const u = st >>> 0, low = ((u & 65535) * 9503) >>> 0;
  const high = (((u >>> 16) * 9503) + (low >>> 16)) >>> 0, n = a >>> 0;
  const carry = ((n & 1) !== 0 && (low & 65535) >= 32768) ? 1 : 0;
  return (((high + (n >>> 1) + carry) >>> 0) / n) | 0;
}

export function ipRebuildSteps(image, meta) {
  const {components: comps} = image;
  const {dcScale, quantScale: QS, field} = varDCTLayout(image);
  const denom = half(field / (8 * 255 * QS));
  const rawById = new Map();
  let maxRaw = 0, maxRawX = 0;
  if (image._ipPacked) {
    for (const [id, t] of image._ipPacked.input.transforms) {
      rawById.set(id, t.steps);
      for (let c = 0; c < 3; c++) for (let k = 0; k < t.steps[c].length; k++) {
        const v = t.steps[c][k];
        if (v > maxRaw) maxRaw = v;
        if (c === 0 && v > maxRawX) maxRawX = v;
      }
    }
  } else {
    const idsSet = new Set([0, ...meta.map(m => m.id)]), ownTables = image.strategyData?.tables, fallback = ownTables ? null : strategyTables(image, idsSet, {});
    for (const id of idsSet) {
      const tblIdx = TRANSFORMS[id].table;
      const tbl = ownTables?.[tblIdx] ?? fallback?.get(tblIdx) ?? strategyTables(image, new Set([id]), {}).get(tblIdx);
      const planes = tbl.planes;
      rawById.set(id, planes);
      for (let c = 0; c < 3; c++) for (let k = 0; k < planes[c].length; k++) {
        const v = planes[c][k];
        if (v > maxRaw) maxRaw = v;
        if (c === 0 && v > maxRawX) maxRawX = v;
      }
    }
  }
  const stepShift = maxRaw <= 524288 ? 3 : 0;
  const dcFloat = [0, 1, 2].map(c => {
    const lfDequant = half(comps[c].quant[0] / dcScale[c] / (255 * 8 * QS) * 128);
    return Math.fround(lfDequant * 512 / 65536) * dcScale[c];
  });
  let maxAbsDc = 1;
  const dcArr = image._ipPacked?.dcOut;
  if (dcArr) {
    for (let i = 0; i < dcArr.length; i++) { const a = Math.abs(dcArr[i]); if (a > maxAbsDc) maxAbsDc = a; }
  } else if (image.strategyData?.blocks) {
    for (const b of image.strategyData.blocks) for (let c = 0; c < 3; c++) for (let k = 0; k < b.dc[c].length; k++) {
      const a = Math.abs(b.dc[c][k]); if (a > maxAbsDc) maxAbsDc = a;
    }
  } else {
    maxAbsDc = 4096;
  }
  const maxDcF = Math.max(dcFloat[0], dcFloat[1], dcFloat[2]);
  let dcShift = 0;
  for (const sh of [12, 10, 6]) {
    const maxS = Math.round(maxDcF * 255 * (1024 << sh));
    if (maxS <= 0x7fffffff && maxAbsDc * maxS <= 0x3fffffff) { dcShift = sh; break; }
  }
  const stepShiftX = (stepShift === 3 && dcShift >= 6 && maxRawX <= 131072) ? 5 : stepShift;
  const stepById = new Map();
  for (const [id, planes] of rawById) {
    stepById.set(id, [0, 1, 2].map(c => {
      const sh = c === 0 ? stepShiftX : stepShift;
      const rawScale = id === 0 && !image.strategyData?.tables?.[0]?.parameters
        ? (denom * 255 * (1024 << sh) / field) : ((1 << sh) / 2);
      return Int32Array.from(planes[c], s => Math.max(1, Math.round(s * rawScale)));
    }));
  }
  const dcStep = Int32Array.from(dcFloat, step => Math.max(1, Math.round(step * 255 * (1024 << dcShift))));
  return {stepById, dcStep, stepShift, dcShift, stepShiftX};
}

export function ipDeqIdctBand(bandBlocks, levels, dc, stepQ10ById, dcStepQ10, cflX, cflB, cflWidth, quantFields, stride, W, ry0, ry1, stepShift = 0, dcShift = 0, stepShiftX = stepShift) {
  const rH = ry1 - ry0, n = W * rH;
  const pX = new Int32Array(n), pY = new Int32Array(n), pB = new Int32Array(n);
  const coY = new Int32Array(1024), coC = new Int32Array(1024), sp = new Int32Array(1024);
  const keepQ13 = stepShift === 3 && dcShift >= 6;
  const keepQ14X = keepQ13 && stepShiftX === 5;
  const acOutShift = keepQ13 ? 0 : stepShift;
  const sHalf = acOutShift > 0 ? 1 << (acOutShift - 1) : 0, sMul = 64 >> acOutShift;
  const dcOutShift = keepQ13 ? (dcShift - 3) : dcShift;
  const llfPreShift = dcShift >= 3 ? (dcShift - 3) : 0;
  const llfShift = keepQ13 ? 14 : (dcShift >= 3 ? 17 : 14);
  const iq = keepQ13 ? 1 : 0;
  for (let i = 0; i < bandBlocks.length; i++) {
    const {id, bx, by, w, h, bw, bh, lOff, dOff} = bandBlocks[i];
    const size = w * h, area = bw * bh, lg = Math.max(bw, bh), sm = Math.min(bw, bh), lStr = lg * 8;
    const steps = stepQ10ById.get(id);
    const ti = (by >> 3) * cflWidth + (bx >> 3), fx = cflX[ti], fb = cflB[ti];
    let F = 64;
    if (quantFields) {
      F = 0;
      for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) F = Math.max(F, quantFields[(by + dy) * stride + bx + dx]);
    }
    for (const c of [1, 0, 2]) {
      const isX14 = c === 0 && keepQ14X;
      const dstCo = c === 1 ? coY : coC, st = steps[c];
      for (let k = 0; k < size; k++) {
        const q = levels[lOff + c * size + k];
        let val = 0;
        if (q !== 0) {
          const a = Math.abs(q);
          const uDeq = a === 1 ? (((st[k] >>> 0) * IP_ONE_Q10[c] + 512) >>> 10) : ((Math.imul(a, st[k]) >>> 0) - (ipDeqCorrection(st[k], a) >>> 0)) >>> 0;
          let scaled;
          if (F === 64) {
            scaled = (acOutShift > 0 ? ((uDeq + sHalf) >>> acOutShift) : uDeq) | 0;
          } else {
            const uF = F >>> 0;
            scaled = (Math.imul((uDeq / uF) >>> 0, sMul) + ((((uDeq % uF) * sMul + (uF >>> 1)) / uF) >>> 0)) | 0;
          }
          val = q < 0 ? -scaled : scaled;
        }
        if (c !== 1 && !(((k / lStr) | 0) < sm && (k % lStr) < lg)) {
          const prod = Math.imul(c === 0 ? (isX14 ? fx * 4 : fx) : fb, coY[k]);
          val += ((prod + (prod >= 0 ? 42 : -42)) / 84) | 0;
        }
        dstCo[k] = val;
      }
      const dOutSh = isX14 ? (dcShift - 5) : dcOutShift;
      const dHalf = dOutSh > 0 ? 1 << (dOutSh - 1) : 0;
      const lPreSh = isX14 ? (dcShift - 5) : llfPreShift;
      const lPreHalf = lPreSh > 0 ? 1 << (lPreSh - 1) : 0;
      if (area === 1) {
        const raw = Math.imul(dc[dOff + c], dcStepQ10[c]);
        dstCo[0] = dOutSh > 0 ? ((raw + dHalf) >> dOutSh) : raw;
      } else {
        const G = ipLlfFromDc(bw, bh);
        for (let j = 0; j < area; j++) {
          let H = 0, L = 0;
          for (let m = 0; m < area; m++) {
            const raw = Math.imul(dc[dOff + c * area + m], dcStepQ10[c]);
            const dv = lPreSh > 0 ? ((raw + lPreHalf) >> lPreSh) : raw, g = G[j * area + m];
            H += g * (dv >> 11); L += g * (dv & 2047);
          }
          dstCo[Math.floor(j / lg) * (lg * 8) + (j % lg)] = rSplit(H, L, 11, llfShift);
        }
      }
      if (id === 1 || id === 2 || id === 3 || id === 12 || id === 13) ipInverseSmall(dstCo, id, sp, iq);
      else ipIdctBlock(dstCo, w, h, sp, iq);
      const outP = c === 0 ? pX : c === 1 ? pY : pB;
      for (let y = 0; y < h; y++) {
        const gy = by * 8 + y;
        if (gy < ry0 || gy >= ry1) continue;
        const rowOff = (gy - ry0) * W + bx * 8;
        for (let x = 0; x < w; x++) outP[rowOff + x] = sp[y * w + x];
      }
    }
  }
  return [pX, pY, pB];
}

export function ipGabFwdBand(src, W, rH, weights = null) {
  const def = ipReconTables();
  const c = weights ? weights[0] : def.fwC, a = weights ? weights[1] : def.fwA, b = weights ? weights[2] : def.fwB;
  const dst = new Int32Array(W * rH);
  for (let y = 0; y < rH; y++) {
    const u = (y > 0 ? y - 1 : 0) * W, m = y * W, d = (y + 1 < rH ? y + 1 : rH - 1) * W;
    for (let x = 0; x < W; x++) {
      const l = x > 0 ? x - 1 : 0, r = x + 1 < W ? x + 1 : W - 1;
      const vM = src[m + x], vU = src[u + x], vD = src[d + x], vL = src[m + l], vR = src[m + r];
      const vUL = src[u + l], vUR = src[u + r], vDL = src[d + l], vDR = src[d + r];
      const H = c * (vM >> 11) + a * ((vU >> 11) + (vD >> 11) + (vL >> 11) + (vR >> 11)) +
        b * ((vUL >> 11) + (vUR >> 11) + (vDL >> 11) + (vDR >> 11));
      const L = c * (vM & 2047) + a * ((vU & 2047) + (vD & 2047) + (vL & 2047) + (vR & 2047)) +
        b * ((vUL & 2047) + (vUR & 2047) + (vDL & 2047) + (vDR & 2047));
      dst[m + x] = rSplit(H, L, 11, 20);
    }
  }
  return dst;
}

export function ipEpfCells(image, meta, stride, rows, q12 = false) {
  const epf = activeEpf(image);
  if (!epf) return null;
  const qm = half(epf), QS = image.quantScale || 1, qf = image.quantFields, sharp = image.sharpness, border = half(2 / 3);
  let field = image.quantFieldBase || 1, shift = 1;
  while (field / (8 * 255 * QS) < 1 / 16384) { field *= 2; shift *= 2; }
  const pooled = qf ? mergedQuantField(null, image) : false, cells = new Int32Array(2 * stride * rows);
  const scaleDen = q12 ? 2088960 : 522240;
  const put = (cell, mul) => {
    const sigma = Math.fround(qm / mul * (sharp ? sharp[cell] : 7) / 7);
    if (!(sigma >= 0.3)) return;
    const k = 2 ** 31 * 1.9330952441687866 / (scaleDen * sigma);
    cells[2 * cell] = Math.round(k); cells[2 * cell + 1] = Math.round(k * border);
  };
  if (!qf) for (let i = 0; i < stride * rows; i++) put(i, field);
  else for (const b of meta) {
    const mul = blockQuantField(qf, stride, b.bx, b.by, b.bw, b.bh, pooled) * shift;
    for (let y = 0; y < b.bh; y++) for (let x = 0; x < b.bw; x++) put((b.by + y) * stride + b.bx + x, mul);
  }
  return cells;
}

export function ipEpfSrgbBand(planes, W, rH, ry0, y0, y1, width, height, epfCells, stride, outRgbaU32, yOff = 0, q12 = false, q14X = false) {
  const {table, oInv, oMid, biasQ22, blackQ22} = ipReconTables();
  const [X, Y, B] = planes;
  const rowsOut = Math.min(height, y1) - y0;
  if (rowsOut <= 0) return outRgbaU32;
  let hS = null, vS = null;
  const HW = W + 4, wX = q14X ? 20 : 80;
  if (epfCells) {
    const lo = Math.max(-2, y0 - ry0 - 3), hi = Math.min(rH + 1, Math.min(height, y1) - ry0 + 2);
    hS = new Int32Array(HW * (rH + 4)); vS = new Int32Array(HW * (rH + 4));
    for (let ly = lo; ly <= hi; ly++) {
      const r0 = Math.max(0, Math.min(rH - 1, ly)) * W, r1 = Math.max(0, Math.min(rH - 1, ly + 1)) * W;
      for (let xx = -2; xx <= W + 1; xx++) {
        const a = r0 + Math.max(0, Math.min(W - 1, xx)), b = r0 + Math.max(0, Math.min(W - 1, xx + 1)), d = r1 + Math.max(0, Math.min(W - 1, xx));
        const ba = (B[a] + Y[a]) | 0, bb = (B[b] + Y[b]) | 0, bd = (B[d] + Y[d]) | 0;
        const at = (ly + 2) * HW + xx + 2;
        hS[at] = wX * Math.abs(X[a] - X[b]) + 10 * Math.abs(Y[a] - Y[b]) + 7 * Math.abs(ba - bb);
        vS[at] = wX * Math.abs(X[a] - X[d]) + 10 * Math.abs(Y[a] - Y[d]) + 7 * Math.abs(ba - bd);
      }
    }
  }
  const plus = (P, xx, ly) => {
    const at = (ly + 2) * HW + xx + 2;
    return P[at] + P[at - 1] + P[at + 1] + P[at - HW] + P[at + HW];
  };
  const toQ22 = v14 => {
    const av = Math.abs(v14) >>> 0, q = ((av + 127) / 255) | 0;
    return (v14 + (v14 < 0 ? -q : q) + blackQ22) | 0;
  };
  const cubeQ22 = r22 => {
    const clamped = Math.max(-4194304, Math.min(6291456, r22 | 0));
    const a = Math.abs(clamped);
    const a2 = Math.floor((a * a + 2097152) / 4194304);
    const a3 = Math.floor((a2 * a + 2097152) / 4194304) | 0;
    return (((clamped < 0 ? -a3 : a3) - biasQ22 + 2) >> 2) | 0;
  };
  const mulInv = (o, cl, cm, cs) => {
    const a0 = table[o], a1 = table[o + 1], a2 = table[o + 2];
    const H = (Math.imul(a0, cl >> 11) + Math.imul(a1, cm >> 11) + Math.imul(a2, cs >> 11)) | 0;
    const L = (Math.imul(a0, cl & 2047) + Math.imul(a1, cm & 2047) + Math.imul(a2, cs & 2047)) | 0;
    return rSplit(H, L, 11, 15);
  };
  const toSrgb8 = v => {
    if (v <= 0) return 0;
    if (v >= table[oMid + 254]) return 255;
    let lo = 0;
    for (let step = 128; step > 0; step >>= 1) if (v >= table[oMid + lo + step]) lo += step;
    return v >= table[oMid + lo] ? lo + 1 : lo;
  };
  const sads = new Float64Array(4), nbs = new Float64Array(4);
  for (let row = 0; row < rowsOut; row++) {
    const gy = y0 + row, ly = gy - ry0, gyG = gy + yOff;
    const u = (ly > 0 ? ly - 1 : 0) * W, m = ly * W, d = (ly + 1 < rH ? ly + 1 : rH - 1) * W, rowEdge = (gyG & 7) === 0 || (gyG & 7) === 7;
    for (let x = 0; x < width; x++) {
      let vx = X[m + x], vy = Y[m + x], vb = (B[m + x] + vy) | 0;
      const cell = (gyG >> 3) * stride + (x >> 3);
      const k = epfCells ? epfCells[2 * cell + (rowEdge || (x & 7) === 0 || (x & 7) === 7 ? 1 : 0)] : 0;
      if (k > 0) {
        const l = x > 0 ? x - 1 : 0, r = x + 1 < W ? x + 1 : W - 1, lim = ((0x7fffffff / k) >>> 0) + 1;
        sads[0] = plus(vS, x, ly - 1); sads[1] = plus(vS, x, ly); sads[2] = plus(hS, x - 1, ly); sads[3] = plus(hS, x, ly);
        let dx = 0, dy = 0, db = 0, wSum = 512;
        nbs[0] = u + x; nbs[1] = d + x; nbs[2] = m + l; nbs[3] = m + r;
        for (let n = 0; n < 4; n++) {
          const sad = sads[n];
          if (sad >= lim) continue;
          const wt = 512 - ((sad * k) >>> 22);
          if (wt <= 0) continue;
          const nb = nbs[n];
          dx += Math.imul(wt, X[nb] - vx); dy += Math.imul(wt, Y[nb] - vy); db += Math.imul(wt, ((B[nb] + Y[nb]) | 0) - vb); wSum += wt;
        }
        const halfSum = wSum >> 1;
        vx = (vx + (((dx >= 0 ? dx + halfSum : dx - halfSum) / wSum) | 0)) | 0;
        vy = (vy + (((dy >= 0 ? dy + halfSum : dy - halfSum) / wSum) | 0)) | 0;
        vb = (vb + (((db >= 0 ? db + halfSum : db - halfSum) / wSum) | 0)) | 0;
      }
      const vx14 = q14X ? vx : q12 ? (vx << 2) : (vx << 4);
      const vy14 = q12 ? (vy << 2) : (vy << 4);
      const vb14 = q12 ? (vb << 2) : (vb << 4);
      const cl = cubeQ22(toQ22((vy14 + vx14) | 0)), cm = cubeQ22(toQ22((vy14 - vx14) | 0)), cs = cubeQ22(toQ22(vb14));
      const r8 = toSrgb8(mulInv(oInv, cl, cm, cs));
      const g8 = toSrgb8(mulInv(oInv + 3, cl, cm, cs));
      const b8 = toSrgb8(mulInv(oInv + 6, cl, cm, cs));
      outRgbaU32[row * width + x] = (r8 | (g8 << 8) | (b8 << 16) | 0xff000000) >>> 0;
    }
  }
  return outRgbaU32;
}

export function ipForward(rgba, width, height, cflScale = 1, capBytes = IP_LIMITS.bandCapBytes, gaborish = null) {
  const plan = ipBandPlan(width, height, capBytes);
  const {stride, rows, W, bands} = plan;
  const tilesX = Math.ceil(stride / 8), tiles = tilesX * Math.ceil(rows / 8);
  const cflX = new Int8Array(tiles), cflB = new Int8Array(tiles), ipHf = new Uint32Array(stride * rows);
  const cflScaleQ10 = Math.round(cflScale * 1024);
  let singlePlanes = null;
  for (const band of bands) {
    const planes = ipXybBand(rgba, width, height, W, band.wy0, band.wy1);
    if (bands.length === 1 && W * plan.H <= 1310720) singlePlanes = planes;
    for (let c = 0; c < 3; c++) ipGaborishBand(planes[c], W, band.ipBandH, gaborish, c);
    const dct8 = ipMaskDct8Band(planes, W, band.wy0, stride, band.by0, band.by1, ipHf);
    ipCflBand(dct8, stride, rows, band.by0, band.by1, cflScaleQ10, cflX, cflB);
  }
  const ipMw = ipMaskWeights(ipHf, stride, rows);
  return {cfl: {width: tilesX, x: cflX, b: cflB}, ipMw, ipHf, plan, singlePlanes};
}

export function ipPriceShapes(rgba, width, height, input, searchOpts, cfl, ipMw, quantFields = null, ids = IP_SHAPE_IDS, pruneRare = true, capBytes = IP_LIMITS.bandCapBytes, cachedPlanes = null, gaborish = null) {
  const plan = ipBandPlan(width, height, capBytes);
  const {stride, rows, W, bands} = plan;
  const T = ipSearchTables(input, searchOpts);
  const activeIds = [...new Set([0, ...ids])].filter(id => input.transforms.has(id));
  const ipShapeWords = new Map(), shapeFields = new Map(), pool = !!quantFields && mergedQuantField(searchOpts, null);
  for (const id of activeIds) {
    const {bw, bh} = input.transforms.get(id);
    ipShapeWords.set(id, new Uint32Array(Math.ceil(stride / bw) * Math.ceil(rows / bh) * 3));
    shapeFields.set(id, quantFields ? ipTileFields(quantFields, stride, rows, bw, bh, pool) : null);
  }
  for (const band of bands) {
    const planes = (bands.length === 1 && cachedPlanes) ? cachedPlanes : (() => { const p = ipXybBand(rgba, width, height, W, band.wy0, band.wy1); for (let c = 0; c < 3; c++) ipGaborishBand(p[c], W, band.ipBandH, gaborish, c); return p; })();
    for (const id of activeIds) {
      ipPriceShapeBand(planes, W, band.wy0, stride, rows, id, T, input, cfl.x, cfl.b, cfl.width, shapeFields.get(id), band.by0, band.by1, ipShapeWords.get(id));
    }
  }
  return {layout: ipChooseLayout(ipShapeWords, ipMw, T, input, stride, rows, activeIds, pruneRare, searchOpts?.teachPruneStrategies === true, quantFields, pool, searchOpts?.edgeMask ?? null, (searchOpts?.edgeMask && searchOpts?.smallChroma ? (searchOpts.smallChroma[2] ?? 1) : 0), isPooledQuantField(searchOpts, null), searchOpts?.calm32 || 0), ipShapeWords, T};
}

export function ipQuantizeImage(rgba, width, height, base, layout, input, options = {}, capBytes = IP_LIMITS.bandCapBytes) {
  const plan = ipBandPlan(width, height, capBytes);
  const {stride, rows, W, bands} = plan;
  const T = ipSearchTables(input, options);
  const comps = base.components;
  const dcDivs = Uint32Array.from([0, 1, 2], c => (c === 0 ? 8 : 4) * comps[c].quant[0]);
  const deadQ16 = ipBlockDeadZonesQ16(layout, stride, input.dead, options.deadzoneMap, options.gentleChromaDz || false, !!options.maskChroma);
  let totalLevels = 0, totalDc = 0;
  const meta = [];
  for (let i = 0; i < layout.length; i++) {
    const {id, bx, by} = layout[i], t = input.transforms.get(id);
    meta.push({idx: i, id, bx, by, w: t.w, h: t.h, bw: t.bw, bh: t.bh, lOff: totalLevels, dOff: totalDc});
    totalLevels += 3 * t.w * t.h;
    totalDc += 3 * t.bw * t.bh;
  }
  const levelsOut = new Int32Array(totalLevels), dcOut = new Int32Array(totalDc), ratesOut = new Uint32Array(layout.length);
  const pool = mergedQuantField(options, base), fields = base.quantFields ? ipBlockFields(base.quantFields, stride, meta, pool) : undefined;
  for (const band of bands) {
    const sub = meta.filter(b => b.by >= band.by0 && b.by < band.by1);
    if (!sub.length) continue;
    const planes = (bands.length === 1 && base._ipPlanes) ? base._ipPlanes : (() => { const p = ipXybBand(rgba, width, height, W, band.wy0, band.wy1); for (let c = 0; c < 3; c++) ipGaborishBand(p[c], W, band.ipBandH, base._ipGab ?? null, c); return p; })();
    ipLevelsBand(planes, W, band.wy0, stride, sub, T, input, dcDivs, base.cfl.x, base.cfl.b, base.cfl.width, fields, deadQ16, levelsOut, dcOut, ratesOut);
  }
  const tables = strategyTables(base, new Set([0, ...layout.map(b => b.id)]), options);
  const chosen = meta.map(b => {
    const size = b.w * b.h, area = b.bw * b.bh, order = naturalOrder(b.bw, b.bh);
    const subL = levelsOut.subarray(b.lOff, b.lOff + 3 * size);
    return {
      id: b.id, bx: b.bx, by: b.by, bw: b.bw, bh: b.bh, area, size, order,
      coeffs: [subL.subarray(0, size), subL.subarray(size, 2 * size), subL.subarray(2 * size, 3 * size)],
      dc: [dcOut.subarray(b.dOff, b.dOff + area), dcOut.subarray(b.dOff + area, b.dOff + 2 * area), dcOut.subarray(b.dOff + 2 * area, b.dOff + 3 * area)],
      levels: subL,
    };
  });
  const built = strategyImage(base, chosen, tables, !!options.perceptual, true, pool);
  if (options.rated) {
    const rArr = built.image.rates = options.ratesOut ?? new Float64Array(stride * rows);
    for (let i = 0; i < meta.length; i++) rArr[meta[i].by * stride + meta[i].bx] = ratesOut[i] / (1 << (T.rateShift ?? 8));
  }
  built.image._ipPacked = {meta, levelsOut, dcOut, ratesOut, input};
  return built.image;
}

export function ipRebuildRgba(image, capBytes = IP_LIMITS.bandCapBytes) {
  const {width, height, cfl, quantFields} = image;
  const plan = ipBandPlan(width, height, capBytes);
  const {stride, W, bands} = plan;
  let meta, levelsOut, dcOut;
  if (image._ipPacked) {
    ({meta, levelsOut, dcOut} = image._ipPacked);
  } else {
    const blocks = image.strategyData?.blocks ?? [];
    let lTot = 0, dTot = 0;
    meta = blocks.map((b, idx) => {
      const t = TRANSFORMS[b.id], w = t.width, h = t.height, m = {idx, id: b.id, bx: b.bx, by: b.by, w, h, bw: b.bw, bh: b.bh, lOff: lTot, dOff: dTot};
      lTot += 3 * w * h; dTot += 3 * b.area;
      return m;
    });
    levelsOut = new Int32Array(lTot); dcOut = new Int32Array(dTot);
    blocks.forEach((b, i) => {
      const m = meta[i], sz = m.w * m.h, ar = m.bw * m.bh;
      for (let c = 0; c < 3; c++) { levelsOut.set(b.coeffs[c], m.lOff + c * sz); dcOut.set(b.dc[c], m.dOff + c * ar); }
    });
  }
  const {stepById, dcStep, stepShift, dcShift, stepShiftX} = ipRebuildSteps(image, meta);
  const keepQ12 = stepShift === 3 && dcShift >= 6;
  const keepQ14X = keepQ12 && stepShiftX === 5;
  const epfCells = ipEpfCells(image, meta, stride, plan.rows, keepQ12);
  const fields = quantFields ? ipBlockFields(quantFields, stride, meta, mergedQuantField(null, image)) : undefined;
  const outBytes = new Uint8ClampedArray(width * height * 4);
  const outU32 = new Uint32Array(outBytes.buffer);
  for (const band of bands) {
    if (band.y0 >= height) break;
    const ry0 = band.wy0, ry1 = band.wy1, rH = ry1 - ry0;
    const sub = meta.filter(b => b.by * 8 < ry1 && (b.by + b.bh) * 8 > ry0);
    const rawPlanes = ipDeqIdctBand(sub, levelsOut, dcOut, stepById, dcStep, cfl.x, cfl.b, cfl.width, fields, stride, W, ry0, ry1, stepShift, dcShift, stepShiftX);
    const gabPlanes = image.gab ? rawPlanes.map((p, ch) => ipGabFwdBand(p, W, rH, Array.isArray(image.gab[ch]) ? ipGabWeightsQ20(image.gab[ch]) : null)) : rawPlanes;
    const sliceRows = Math.min(height, band.y1) - band.y0;
    ipEpfSrgbBand(gabPlanes, W, rH, ry0, band.y0, band.y1, width, height, epfCells, stride, outU32.subarray(band.y0 * width, (band.y0 + sliceRows) * width), 0, keepQ12, keepQ14X);
  }
  return outBytes;
}

export function ipRebuildCells(image, reference, yOnly = false, capBytes = IP_LIMITS.bandCapBytes) {
  const rgba = ipRebuildRgba(image, capBytes);
  return s2CellSums(reference, {rgba}, image.width, image.height, yOnly);
}

export function ipKernelEstimate(width, height, effort = 8) {
  const plan = ipBandPlan(width, height);
  const {stride, rows, W, H, bands} = plan, n = W * H, blocks = stride * rows, nb = bands.length;
  const dzMaps = effort >= 9 ? 18 : 6, qProbes = effort >= 9 ? 12 : 5;
  const ipStages = [
    {
      kernel: 'ip_xyb + ip_gab (x4) + ip_mask_dct8 + ip_cfl + ip_mw',
      wgSize: '256 / 64',
      wgBytes: 1536,
      storageBufs: 6,
      dispatches: nb * 15 + 2,
      invocations: 1,
      aluOpsM: Math.round((n * (38 + 12 * 36 + 3 * 128) + blocks * 640) / 1e6),
      dramMB: Number(((nb * (n / nb) * (4 + 3 * 4 * 9 * 2 + 24) + blocks * 8) / 1048576).toFixed(1)),
      readbackKB: Number(((Math.ceil(stride / 8) * Math.ceil(rows / 8) * 8 + blocks * 2) / 1024).toFixed(1)),
    },
    {
      kernel: 'ip_price (7 shapes in 9.25 KiB workgroup SRAM)',
      wgSize: '64',
      wgBytes: 9472,
      storageBufs: 6,
      dispatches: nb * 7,
      invocations: effort >= 9 ? 2 : 1,
      aluOpsM: Math.round((blocks * 2.56 * (3 * 512 + 3 * 64 * 18) * (effort >= 9 ? 2 : 1)) / 1e6),
      dramMB: Number((((effort >= 9 ? 2 : 1) * (n * 12 * 3 + blocks * 2.56 * 12)) / 1048576).toFixed(1)),
      readbackKB: Number(((blocks * 2.56 * 12 * (effort >= 9 ? 2 : 1)) / 1024).toFixed(1)),
    },
    {
      kernel: 'ip_levels (AC + lowM DC + R8 rate)',
      wgSize: '64',
      wgBytes: 9216,
      storageBufs: 6,
      dispatches: nb,
      invocations: dzMaps + qProbes,
      aluOpsM: Math.round((n * 3 * 96 * (dzMaps + qProbes)) / 1e6),
      dramMB: Number((((dzMaps + qProbes) * (n * 12 + n * 12)) / 1048576).toFixed(1)),
      readbackKB: Number(((blocks * 4 * dzMaps) / 1024).toFixed(1)),
    },
    {
      kernel: 'ip_deq_idct + ip_gab_fwd + ip_epf_srgb + s2_cells (fused in VRAM)',
      wgSize: '64 / 256',
      wgBytes: 8192,
      storageBufs: 6,
      dispatches: nb * 5 + 54,
      invocations: dzMaps,
      aluOpsM: Math.round((n * 420 * dzMaps) / 1e6),
      dramMB: Number(((dzMaps * n * 44) / 1048576).toFixed(1)),
      readbackKB: Number(((dzMaps * blocks * 236) / 1024).toFixed(1)),
    },
  ];
  const totalAluM = ipStages.reduce((s, x) => s + x.aluOpsM, 0);
  const totalDramMB = ipStages.reduce((s, x) => s + x.dramMB, 0);
  const ipSubmits = effort >= 9 ? 7 : 4;
  const maliEstGpuMs = Math.round(totalAluM / 320 + totalDramMB / 32 + ipSubmits * 58);
  const adrenoEstGpuMs = Math.round(totalAluM / 450 + totalDramMB / 42 + ipSubmits * 28);
  return {width, height, effort, bandCount: nb, ipSubmits, ipStages, totalAluM, totalDramMB: Number(totalDramMB.toFixed(1)), maliEstGpuMs, adrenoEstGpuMs};
}
