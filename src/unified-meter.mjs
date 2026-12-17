// SPDX-License-Identifier: MIT
//   Copyright (c) 2024, the Graphics and Displays group, University of Cambridge (MIT License).
import {kernelInstance, allocArena, arenaTop, releaseArena, arenaHolder, dropHolder, takeArena} from './kernel-runtime.mjs';
import {wasmBytes} from './wasm-text.mjs';
import {BESPOKE_METER, CSF_25_Q11} from './unified-meter-bytes.mjs';
import {wasmModule, compileWasm, wasmFailure} from './wasm-modules.mjs';

const EPS = 1e-5;
const EPS_4 = 1e-20;
const EPS_SQRT = 0.0031622776601683794;
const EPS_025 = 0.05623413251903491;
const PI = 3.141592653589793;
const SQRT2 = 1.4142135623730951;
const LN2 = 0.6931471805599453;
const INV_LN2 = 1.4426950408889634;

const MASK_P = 2.264355182647705;
const EPS_MASK_P = 4.766768785436754e-12;
const MASK_Q = /* @__PURE__ */ Object.freeze([1.302622675895691, 2.8885908126831055, 3.6807713508605957]);
const EPS_MASK_Q = /* @__PURE__ */ Object.freeze([3.0682208759891406e-7, 3.6061678448558755e-15, 3.945874295190332e-19]);
const MASK_C_SCALE = 0.16014112700938743;
const D_MAX_LIN = 366.6447430102025;
const IMAGE_INT = 0.577918291091919;
const JOD_A = 0.0439569391310215;
const JOD_EXP = 0.9302042722702026;
const JOD_A_P = 0.051620614619428414;
const LOG2_L_MIN = -7.643856189774724;
const LOG2_L_INV_STEP = 1.4810165753861086;
const BASEBAND_W = /* @__PURE__ */ Object.freeze([0.0036334486212581396, 1.6627724170684814, 4.11874532699585]);

const PU_K = /* @__PURE__ */ Object.freeze([
  0.01854402167877106, 0.03416694194322773, 0.05633176393657594, 0.08310853927786038,
  0.10971929421192511, 0.12961803070952713, 0.13702281648422548,
]);

const XCM_W = /* @__PURE__ */ Object.freeze([
  0.8769089458834433, 0.01604034463545801, 0.05012429937984367,
  5.919844938912757, 1.269329944731316, 0.15181155885781344,
  14.043563899807165, 0.49821121962186676, 0.697692072309742,
]);

const RGB2DKL = /* @__PURE__ */ Object.freeze([
  0.23320121074479758, 0.7288307890491413, 0.0889958693406463,
  0.12762077123680748, -0.08706808759459367, -0.03677739061602718,
  -0.21482250859101304, -0.6262536922063917, 0.8514033269512837,
]);

export const BESPOKE_DISPLAY_25 = /* @__PURE__ */ Object.freeze({
  maxLuminance: 200, contrast: 1000, ambientLux: 250, reflectivity: 0.005, exposure: 1, ppd: 25.23,
});

let f64Dv = null;
const getF64Dv = () => f64Dv ??= new DataView(new ArrayBuffer(8));

export function exactLog2(x) {
  const dv = getF64Dv();
  dv.setFloat64(0, x, true);
  const hi = dv.getUint32(4, true);
  let e = ((hi >>> 20) & 0x7ff) - 1023;
  dv.setUint32(4, (hi & 0x000fffff) | 0x3ff00000, true);
  let m = dv.getFloat64(0, true);
  if (m > SQRT2) { m *= 0.5; e += 1; }
  const u = (m - 1) / (m + 1), u2 = u * u;
  let s = 1 / 17;
  s = 1 / 15 + u2 * s;
  s = 1 / 13 + u2 * s;
  s = 1 / 11 + u2 * s;
  s = 1 / 9 + u2 * s;
  s = 1 / 7 + u2 * s;
  s = 1 / 5 + u2 * s;
  s = 1 / 3 + u2 * s;
  s = 1 + u2 * s;
  return e + (2 * u * s) * INV_LN2;
}

export function exactExp2(y) {
  const k = Math.floor(y + 0.5);
  if (k <= -1023) return 0;
  if (k >= 1024) return Infinity;
  const r = (y - k) * LN2;
  let p = 1 / 6227020800;
  p = 1 / 479001600 + r * p;
  p = 1 / 39916800 + r * p;
  p = 1 / 3628800 + r * p;
  p = 1 / 362880 + r * p;
  p = 1 / 40320 + r * p;
  p = 1 / 5040 + r * p;
  p = 1 / 720 + r * p;
  p = 1 / 120 + r * p;
  p = 1 / 24 + r * p;
  p = 1 / 6 + r * p;
  p = 0.5 + r * p;
  p = 1 + r * p;
  p = 1 + r * p;
  const dv = getF64Dv();
  dv.setUint32(0, 0, true);
  dv.setUint32(4, (k + 1023) << 20, true);
  return p * dv.getFloat64(0, true);
}

const exactPow = (x, p) => x <= 0 ? 0 : exactExp2(p * exactLog2(x));

let cachedSrgbLin = null;
function getSrgbLin() {
  if (cachedSrgbLin) return cachedSrgbLin;
  const out = new Float64Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    out[i] = v > 0.04045 ? exactPow((v + 0.055) / 1.055, 2.4) : v / 12.92;
  }
  return cachedSrgbLin = out;
}

const isLinearInput = input => input != null && !ArrayBuffer.isView(input);

function checkedPixels(width, height) {
  const pixels = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 ||
      !Number.isSafeInteger(pixels) || pixels > 0x7fffffff / 12) {
    throw new RangeError('Linear meter input needs positive integer dimensions within the Wasm address range');
  }
  return pixels;
}

function checkedBytes(input, pixels) {
  if (!(input instanceof Uint8Array || input instanceof Uint8ClampedArray) ||
      (input.length !== pixels * 3 && input.length !== pixels * 4)) {
    throw new TypeError('Meter byte input must contain exactly RGB or RGBA samples');
  }
  return input.length / pixels;
}

function checkedPlanes(input, pixels) {
  if (input?.colorSpace !== 'linear-srgb' || !Array.isArray(input.planes) || input.planes.length !== 3 ||
      input.planes.some(p => !(p instanceof Float32Array || p instanceof Float64Array) || p.length !== pixels)) {
    throw new TypeError('Linear meter input needs three Float32 or Float64 planes in normalized linear-srgb');
  }
  return input.planes;
}

export function bespokeSrgbToLinear(input, width, height) {
  const pixels = checkedPixels(width, height), stride = checkedBytes(input, pixels), table = getSrgbLin();
  const planes = [new Float64Array(pixels), new Float64Array(pixels), new Float64Array(pixels)];
  for (let i = 0, p = 0; i < pixels; i++, p += stride) {
    planes[0][i] = table[input[p]];
    planes[1][i] = table[input[p + 1]];
    planes[2][i] = table[input[p + 2]];
  }
  return {planes, colorSpace: 'linear-srgb'};
}

function linearRowsWriter(f32, disp, width) {
  const yPeak = disp.maxLuminance;
  const contrast = disp.minLuminance != null ? yPeak / disp.minLuminance : (disp.contrast ?? 1000);
  const yBlack = yPeak / contrast, yRefl = ((disp.ambientLux ?? 0) / PI) * (disp.reflectivity ?? 0.005);
  const exposure = disp.exposure ?? 1, f = Math.fround;
  function stageLinearRows(input, output, planeBytes, count) {
    const [r, g, b] = input.planes, out = output >> 2, pitch = planeBytes >> 2;
    for (let i = 0, total = count * width; i < total; i++) {
      let lr = r[i], lg = g[i], lb = b[i];
      if (!Number.isFinite(lr) || !Number.isFinite(lg) || !Number.isFinite(lb)) {
        throw new TypeError('Linear meter samples must be finite');
      }
      if (exposure !== 1) {
        lr = Math.min(1, lr * exposure);
        lg = Math.min(1, lg * exposure);
        lb = Math.min(1, lb * exposure);
      }
      const yr = (yPeak - yBlack) * lr + yBlack + yRefl;
      const yg = (yPeak - yBlack) * lg + yBlack + yRefl;
      const yb = (yPeak - yBlack) * lb + yBlack + yRefl;
      const o = out + i;
      for (let c = 0; c < 3; c++) {
        const k = c * 3;
        const value = f(f(f(RGB2DKL[k] * yr) + f(RGB2DKL[k + 1] * yg)) + f(RGB2DKL[k + 2] * yb));
        if (!Number.isFinite(value)) throw new RangeError('Linear meter sample exceeds binary32 display range');
        f32[o + c * pitch] = value;
      }
    }
  }
  return stageLinearRows;
}

function getModule() {
  return wasmModule('unified', () => wasmBytes(BESPOKE_METER));
}
export async function prepareMeter() {
  if (await compileWasm('unified', () => wasmBytes(BESPOKE_METER))) return true;
  throw wasmFailure('unified') ?? new Error('Unified meter WebAssembly preparation failed');
}

const L_START = 10;
const L_COUNT = 15;
let cachedCsf25 = null;
function getCsf25() {
  if (cachedCsf25) return cachedCsf25;
  const bin = atob(CSF_25_Q11);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const dv = new DataView(u8.buffer);
  const inv = 1 / 2048;
  const out = Array.from({length: 3}, () => Array.from({length: 7}, () => new Float64Array(L_COUNT)));
  let idx = 0;
  for (let c = 0; c < 3; c++) {
    let prevFi0 = 0;
    for (let fi = 0; fi < 7; fi++) {
      let p1 = 0, p2 = 0;
      for (let k = 0; k < L_COUNT; k++) {
        const d = dv.getInt16(idx * 2, true);
        idx++;
        const pred = k === 0 ? prevFi0 : (k === 1 ? p1 : 2 * p1 - p2);
        const q = d + pred;
        out[c][fi][k] = q * inv;
        if (k === 0) prevFi0 = q;
        p2 = p1; p1 = q;
      }
    }
  }
  return cachedCsf25 = out;
}

function csfCurveAnchor25(cc, freqSlot, gain) {
  const addLog2 = exactLog2(gain);
  const out = new Float32Array(33);
  const knots = getCsf25()[cc][freqSlot];
  for (let l = 0; l < 32; l++) {
    const k = Math.max(0, Math.min(L_COUNT - 1, l - L_START));
    out[l] = knots[k] + addLog2;
  }
  out[32] = out[31];
  return out;
}

export function planPyramid25(width, height, ppd = 25.23) {
  const minDim = Math.min(width, height);
  const maxLevels = (31 - Math.clz32(minDim | 0)) - 1;
  const halfPpd = ppd * 0.5;
  let maxBand = maxLevels;
  let pow2 = 1.0;
  for (let i = 0; i < 15; i++) {
    const freq = (i === 0 ? 1.0 : 0.3228 * pow2) * halfPpd;
    if (freq <= 0.2) { maxBand = i; break; }
    if (i >= 1) pow2 *= 0.5;
  }
  const pyrHeight = Math.max(0, Math.min(maxBand + 1, maxLevels));
  const numBands = pyrHeight + 1;
  const freqSlots = new Int32Array(numBands);
  for (let b = 0; b < pyrHeight; b++) freqSlots[b] = Math.min(5, b);
  freqSlots[pyrHeight] = 6;
  const shapes = [];
  let cw = width, ch = height;
  for (let b = 0; b < numBands; b++) {
    shapes.push([ch, cw]);
    cw = (cw + 1) >> 1;
    ch = (ch + 1) >> 1;
  }
  return {pyrHeight, numBands, freqSlots, shapes};
}

const CFG_BASE = 0;
const CFG_SIZE = 16384;
const SUMS_AT = 15360;
const align16 = n => n + (-n & 15);

function writeDisplayConfig(f32View, display, asymC0, asymStrength) {
  const yPeak = display.maxLuminance;
  const contrast = display.minLuminance != null ? yPeak / display.minLuminance : (display.contrast ?? 1000);
  const yBlack = yPeak / contrast;
  const yRefl = ((display.ambientLux ?? 0) / PI) * (display.reflectivity ?? 0.005);
  const exposure = display.exposure ?? 1;
  const srgbLin = getSrgbLin();
  for (let i = 0; i < 256; i++) {
    let lin = srgbLin[i];
    if (exposure !== 1) lin = Math.min(1, lin * exposure);
    const lum = (yPeak - yBlack) * lin + yBlack + yRefl;
    for (let k = 0; k < 3; k++) {
      const base = (k * 256 + i) * 4;
      f32View[base] = RGB2DKL[k] * lum;
      f32View[base + 1] = RGB2DKL[3 + k] * lum;
      f32View[base + 2] = RGB2DKL[6 + k] * lum;
      f32View[base + 3] = 0;
    }
  }
  for (let i = 0; i < 7; i++) {
    f32View[3072 + i] = PU_K[i];
    f32View[3080 + i] = PU_K[i] * MASK_C_SCALE;
  }
  for (let i = 0; i < 9; i++) f32View[3088 + i] = XCM_W[i];
  f32View[3097] = MASK_P;
  f32View[3098] = EPS_MASK_P;
  f32View[3099] = MASK_Q[0];
  f32View[3100] = MASK_Q[1];
  f32View[3101] = MASK_Q[2];
  f32View[3102] = EPS_MASK_Q[0];
  f32View[3103] = EPS_MASK_Q[1];
  f32View[3104] = EPS_MASK_Q[2];
  f32View[3105] = D_MAX_LIN;
  f32View[3106] = LOG2_L_MIN;
  f32View[3107] = LOG2_L_INV_STEP;
  f32View[3108] = MASK_C_SCALE;
  f32View[3109] = asymC0;
  f32View[3110] = asymStrength;
}

function refScratchBytes(w) {
  const wOut = (w + 1) >> 1;
  const rowPitch = ((w + 19) & ~3) * 4;
  const cPitch = ((wOut + 19) & ~3) * 4;
  const referenceRows = 48 + 3 + 3 + 6 + 6 + 3;
  return 128 + referenceRows * rowPitch + cPitch;
}

export function finishJodFromBands(qPerCh, numBands, pyrHeight) {
  const qSc = new Float64Array(3);
  for (let cc = 0; cc < 3; cc++) {
    let s4 = 0;
    for (let b = 0; b < numBands; b++) {
      const bw = b === pyrHeight ? BASEBAND_W[cc] : 1.0;
      const v = qPerCh[cc][b] * bw + EPS;
      const v2 = v * v;
      s4 += v2 * v2 - EPS_4;
    }
    qSc[cc] = Math.sqrt(Math.sqrt(s4 + EPS)) - EPS_025;
  }
  let sCh4 = 0;
  for (let cc = 0; cc < 3; cc++) {
    const v = qSc[cc] + EPS;
    const v2 = v * v;
    sCh4 += v2 * v2 - EPS_4;
  }
  const qTc = Math.sqrt(Math.sqrt(sCh4 + EPS)) - EPS_025;
  const q = qTc * IMAGE_INT;
  const jod = q <= 0.1 ? 10.0 - JOD_A_P * q : 10.0 - JOD_A * exactPow(q, JOD_EXP);
  return {jod, q, qTc, qSc, qPerCh};
}

const liveMeters = new Set();
const deadMeters = [];
let deadHolder = null;
const dropDeadAbove = top => { for (let i = deadMeters.length; i--;) if (deadMeters[i].end > top) deadMeters.splice(i, 1); };
const keepDead = (base, end) => {
  deadHolder ??= arenaHolder(() => {}, null, null, () => { deadMeters.length = 0; }, dropDeadAbove);
  if (end > arenaTop()) return;
  for (let i = deadMeters.length; i--;) {
    const g = deadMeters[i];
    if (g.end === base || g.base === end) { base = Math.min(base, g.base); end = Math.max(end, g.end); deadMeters.splice(i, 1); }
  }
  deadMeters.push({base, end});
};
const takeDead = size => {
  let best = -1;
  for (let i = 0; i < deadMeters.length; i++) {
    const g = deadMeters[i], at = Math.ceil(g.base / 64) * 64;
    if (at + size <= g.end && (best < 0 || g.base > deadMeters[best].base)) best = i;
  }
  if (best < 0) return -1;
  const g = deadMeters[best], at = Math.ceil(g.base / 64) * 64;
  if (at + size + 65536 <= g.end) g.base = at + size; else deadMeters.splice(best, 1);
  return at;
};
export function bandCurvesOf(numBands, pyrHeight, freqSlots) {
  const chGains = [1.0, 1.45, 1.0], out = [];
  for (let b = 0; b < numBands; b++) {
    const bandMul = (b > 0 && b < pyrHeight) ? 2.0 : 1.0, isBase = b === pyrHeight;
    out.push([
      csfCurveAnchor25(0, freqSlots[b], isBase ? 1.0 : bandMul * chGains[0]),
      csfCurveAnchor25(1, freqSlots[b], isBase ? 1.0 : bandMul * chGains[1]),
      csfCurveAnchor25(2, freqSlots[b], isBase ? 1.0 : bandMul * chGains[2]),
    ]);
  }
  return out;
}

const SPAN_FINE = 3848, SPAN_COARSE = 3849, SPAN_MASK = 3850, STRIP_HALO = 48, STRIP_TOP = 3, STRIP_ROWS = 512;

let cachedMeterMod = null, cachedMeterMem = null, cachedMeterExp = null, meterCacheHooked = false;
const meterNoop = () => {};
const clearMeterCache = () => { cachedMeterMod = null; cachedMeterMem = null; cachedMeterExp = null; };
const meterExportsFor = (mod, mem) => {
  if (!meterCacheHooked) {
    meterCacheHooked = true;
    arenaHolder(meterNoop, null, null, clearMeterCache);
  }
  if (mod !== cachedMeterMod || mem !== cachedMeterMem || !cachedMeterExp) {
    cachedMeterExp = new WebAssembly.Instance(mod, {env: {memory: mem}}).exports;
    cachedMeterMod = mod;
    cachedMeterMem = mem;
  }
  return cachedMeterExp;
};
export function unifiedMeterBands(width, height, {
  display = BESPOKE_DISPLAY_25, ppd = null, asymC0 = 1.0, asymStrength = 0.45,
  matchBug = true, linear = false, linearInput = false, bandRows = 64, keepMasks = false,
  rows = null, bottom = 0, top = null, kernelModule = null,
  wantCells = false, views = 1, cellsViews = views, mode = null, coarse = false, masks = null, wantMasks = false,
  poolTiles = null, fieldWeights = null,
} = {}, allocationOnly = false) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      width > 0x3fffffff || height > 0x3fffffff || !Number.isSafeInteger(bandRows) || bandRows < 1)
    throw new RangeError('unifiedMeterBands: dimensions or bandRows');
  const planarInput = Boolean(linear || linearInput);
  const disp = ppd != null ? {...display, ppd} : display;
  const {pyrHeight, numBands, freqSlots, shapes} = planPyramid25(width, height, disp.ppd);
  const hi = top ?? pyrHeight, strip = hi < pyrHeight, [from, to] = rows ?? [0, height], unit = 1 << hi;
  if (!Number.isInteger(bottom) || !Number.isInteger(hi) || bottom < 0 || hi < 0 ||
      (pyrHeight ? bottom >= hi : bottom !== 0 || hi !== 0) || hi > pyrHeight ||
      !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > height ||
      (strip ? bottom || hi > STRIP_TOP || from % unit || (to % unit && to !== height) : from || to !== height))
    throw new Error('unifiedMeterBands: rows');
  const needCells = Boolean(wantCells);
  if (needCells && (strip || bottom)) throw new Error('unifiedMeterBands: strip fields require the full stream');
  const two = views === 2;
  if ((views !== 1 && !two) || (two && bottom) || ((masks || wantMasks) && !strip)) throw new Error('unifiedMeterBands: views');
  const holdMasks = keepMasks || !!masks || wantMasks;
  if (coarse && (two || strip || bottom || needCells || !pyrHeight)) throw new Error('unifiedMeterBands: coarse');
  const keepRef = keepMasks && !strip && !bottom;
  const cellStride = Math.ceil(width / 8), cellRows = Math.ceil(height / 8), cellCount = cellStride * cellRows;
  const cellPlaneBytes = Math.ceil(cellCount * 4 / 16) * 16, maxCellBands = Math.min(4, pyrHeight);
  let cursor = CFG_SIZE;
  const take = bytes => {
    const at = cursor;
    cursor += Math.ceil((bytes + 16) / 16) * 16;
    if (!Number.isSafeInteger(bytes) || bytes < 0 || cursor > 0x7fffffff)
      throw new RangeError('unifiedMeterBands: arena exceeds Wasm32 address arithmetic');
    return at;
  };
  const levels = [];
  let first = strip ? Math.max(0, from - STRIP_HALO) : 0, end = strip ? Math.min(height, to + STRIP_HALO) : shapes[bottom][0];
  for (let b = bottom; b <= hi; b++) {
    const [h, w] = shapes[b], rowBytes = w * 4;
    const held = b === hi || (b === bottom && bottom > 0);
    const cap = held ? end - first : Math.min(end - first, Math.ceil(bandRows / (1 << b)) + 32);
    const L = levels[b] = {b, w, h, rowBytes, cap, span: cap * rowBytes, first, end, a: first, n: first, placed: 0,
      ref: take(cap * rowBytes * 3), dist: take(cap * rowBytes * 3), dist2: two ? take(cap * rowBytes * 3) : 0,
      own0: strip ? from >> b : 0, own1: strip && to < height ? to >> b : h};
    if (b < hi) {
      const skip = h <= 6 || w <= 6;
      L.quad = skip ? 0 : 1;
      L.pad = skip ? 0 : 6;
      L.smH = L.quad ? (h + 1) >> 1 : h;
      L.smRow = (((L.quad ? (w + 1) >> 1 : w) + 7) & ~7) * 2;
      L.q0 = L.own0 >> L.quad;
      L.qEnd = L.own1 === h ? L.smH : L.own1 >> L.quad;
      L.load0 = Math.max(0, (L.q0 << L.quad) - L.pad);
      L.smA0 = L.load0 >> L.quad;
      L.smCap = coarse && !b ? 0 : Math.min(L.smH, ((holdMasks ? end - first : cap) >> L.quad) + 2);
      L.smSpan = L.smCap * L.smRow;
      L.sm = take(L.smSpan * 6); L.ring = take(refScratchBytes(w)); L.sums = take(24); L.rowsAt = take(h * 24);
      L.cells = needCells && b < maxCellBands ? take(cellPlaneBytes * 3) : 0;
      if (two && needCells && cellsViews === 2) L.cells2 = b < maxCellBands ? take(cellPlaneBytes * 3) : 0;
      if (poolTiles) {
        L.colStep = 1024 >> b; L.fused = L.colStep >= 4 && L.colStep % 4 === 0; L.colCount = poolTiles.xs.length - 1;
        if (L.fused) { L.tCols = L.colCount ? take(h * L.colCount * 24) : 0; if (two) L.tCols2 = L.colCount ? take(h * L.colCount * 24) : 0; }
        else { L.tRows = poolTiles.xs.map(() => take(h * 24)); if (two) L.tRows2 = poolTiles.xs.map(() => take(h * 24)); }
      }
      if (two) { L.sums2 = take(24); L.rowsAt2 = take(h * 24); }
      L.rp = keepRef && !(coarse && !b) ? take(h * ((w + 3) & ~3) * 12) : 0;
      L.smA = L.smA0; L.masked = L.q0; L.loaded = L.load0; L.scored = L.own0;
      first = first ? (first + 3) >> 1 : 0;
      end = end === h ? shapes[b + 1][0] : (end - 1) >> 1;
    }
  }
  let rowsScratch = bottom ? take(shapes[0][0] * 24) : 0, scratch = take(refScratchBytes(shapes[bottom][1]));
  let byteStage = take(width * Math.min(bandRows, height) * 4);
  let poolScratch = poolTiles ? take(Math.ceil(width / (1 << pyrHeight) + 2) * Math.ceil(height / (1 << pyrHeight) + 2) * 12 * 2) : 0;
  const colEdge = (b, j, n) => j + 1 < poolTiles.xs.length ? poolTiles.xs[j + 1] >> b : n;
  const columnRows = (L, view, j, r0, r1) => {
    const out = new Float64Array((r1 - r0) * 3);
    if (!L.fused) { const at = (view ? L.tRows2 : L.tRows)[j] >> 3; out.set(f64.subarray(at + r0 * 3, at + r1 * 3)); return out; }
    const cols = (view ? L.tCols2 : L.tCols) >> 3, rowsAt = (view ? L.rowsAt2 : L.rowsAt) >> 3, n = L.colCount;
    for (let r = r0; r < r1; r++) for (let c = 0; c < 3; c++)
      out[(r - r0) * 3 + c] = (j < n ? f64[cols + (r * n + j) * 3 + c] : f64[rowsAt + r * 3 + c]) - (j ? f64[cols + (r * n + j - 1) * 3 + c] : 0);
    return out;
  };
  let refReadyAt = keepRef ? take(4) : 0;
  const pages = Math.ceil(cursor / 65536);
  if (allocationOnly) return pages * 65536;
  const pairs = bandCurvesOf(numBands, pyrHeight, freqSlots).map(channels => channels.map(curve => {
    const out = new Float32Array(66);
    for (let i = 0; i < 33; i++) {
      out[2 * i] = curve[i];
      if (i < 32) out[2 * i + 1] = curve[i + 1] - curve[i];
    }
    return out;
  }));
  const placedRows = bottom ? new Uint8Array(levels[bottom].h) : null;
  const effectiveDisplay = Object.fromEntries(['maxLuminance', 'minLuminance', 'contrast', 'ambientLux', 'reflectivity', 'exposure', 'ppd'].map(key => [key, disp[key]]));
  const identity = JSON.stringify({version: 1, width, height, disp: effectiveDisplay, asymC0, asymStrength,
    matchBug, bandRows, keepMasks, from, to, bottom, hi, wantCells,
    ...(planarInput ? {linearInput: true} : {}), ...(two ? {views: 2} : {}), ...(two && needCells && cellsViews !== 2 ? {cellsViews} : {}), ...(coarse ? {coarse: true} : {}),
    ...(poolTiles ? {poolTiles: {xs: poolTiles.xs, ys: poolTiles.ys}} : {})},
    (_key, value) => Object.is(value, -0) ? 'negative-zero' : value);
  const identityBytes = new TextEncoder().encode(identity);
  const snapshotHeader = 14336;
  if (identityBytes.length > SUMS_AT - snapshotHeader - 4) throw new RangeError('unifiedMeterBands: snapshot identity');
  let memory = kernelInstance().memory, base = 0, cfgAt = CFG_BASE, sumsAt = SUMS_AT, resident = false, saved = null;
  const size = pages * 65536;
  let exports = meterExportsFor(kernelModule ?? getModule(), memory);
  if (exports.bespokeRefLevel.length < 12) throw new Error('unifiedMeterBands: kernel without row windows');
  let u8 = null, f32 = null, f64 = null, i32 = null, stageLinearRows = null;
  const refresh = () => {
    u8 = new Uint8Array(memory.buffer); f32 = new Float32Array(memory.buffer); f64 = new Float64Array(memory.buffer);
    i32 = new Int32Array(memory.buffer);
    stageLinearRows = planarInput ? linearRowsWriter(f32, disp, width) : null;
  };
  const shiftLevel = (L, d) => {
    if (L.ref) L.ref += d;
    if (L.dist) L.dist += d;
    if (L.dist2) L.dist2 += d;
    if (L.sm) L.sm += d;
    if (L.ring) L.ring += d;
    if (L.sums) L.sums += d;
    if (L.rowsAt) L.rowsAt += d;
    if (L.cells) L.cells += d;
    if (L.cells2) L.cells2 += d;
    if (L.tCols) L.tCols += d;
    if (L.tCols2) L.tCols2 += d;
    if (L.sums2) L.sums2 += d;
    if (L.rowsAt2) L.rowsAt2 += d;
    if (L.rp) L.rp += d;
  };
  const move = d => {
    if (!d) return;
    for (let b = bottom; b <= hi; b++) {
      const L = levels[b];
      shiftLevel(L, d);
      if (L.tRows) L.tRows = L.tRows.map(at => at + d);
      if (L.tRows2) L.tRows2 = L.tRows2.map(at => at + d);
    }
    if (rowsScratch) rowsScratch += d;
    if (poolScratch) poolScratch += d;
    if (refReadyAt) refReadyAt += d;
    scratch += d; byteStage += d; base += d; cfgAt = base + CFG_BASE; sumsAt = base + SUMS_AT;
  };
  const span = unifiedMeterRegionSpan(size);
  const take0 = () => {
    const now = kernelInstance().memory;
    if (now !== memory) { memory = now; exports = meterExportsFor(kernelModule ?? getModule(), now); }
    takeArena(holder);
    const gap = takeDead(span);
    move((gap >= 0 ? gap : allocArena(span, 64)) - base); refresh(); resident = true; liveMeters.add(region);
  };
  const region = {get end() { return base + span; }};
  const keepRegion = () => {
    if (!resident) return;
    if (u8.buffer !== memory.buffer) refresh();
    saved = u8.slice(base, base + size); resident = false; liveMeters.delete(region);
  };
  const holder = arenaHolder(() => {}, null, null, keepRegion, top => { if (top < base + span) keepRegion(); });
  take0();
  u8.fill(0, base, base + size);
  writeDisplayConfig(new Float32Array(memory.buffer, base + CFG_BASE, CFG_SIZE >> 2), disp, asymC0, asymStrength);
  i32[(base + snapshotHeader) >> 2] = identityBytes.length;
  u8.set(identityBytes, base + snapshotHeader + 4);
  const mb = matchBug ? 1 : 0;
  let refReady = false, activeTwo = two, activeCells = needCells;
  const applyMode = m => {
    if (!m) { activeTwo = two; activeCells = needCells; return; }
    if ((m.views === 2 && !two) || (m.views !== 1 && m.views !== 2) || (m.wantCells && !wantCells))
      throw new Error('unifiedMeterBands: mode');
    activeTwo = m.views === 2;
    activeCells = Boolean(m.wantCells);
  };
  if (mode) applyMode(mode);
  const maskRows = L => [L.sm + (L.q0 - L.smA0) * L.smRow, (L.qEnd - L.q0) * L.smRow];
  if (masks) {
    if (!Array.isArray(masks) || masks.length !== hi) throw new RangeError('unifiedMeterBands: masks');
    for (let b = 0; b < hi; b++) {
      const L = levels[b], [at, bytes] = maskRows(L), m = masks[b];
      if (!(m instanceof Uint8Array) || m.length !== 6 * bytes) throw new RangeError('unifiedMeterBands: masks');
      for (let p = 0; p < 6; p++) u8.set(m.subarray(p * bytes, (p + 1) * bytes), at + p * L.smSpan);
      L.masked = L.qEnd; L.loaded = L.h;
    }
  }
  const based = (L, ptr) => ptr - L.a * L.rowBytes;
  const spans = (L, U) => { const c = cfgAt >> 2; i32[c + SPAN_FINE] = L.span; i32[c + SPAN_COARSE] = U.span; i32[c + SPAN_MASK] = L.smSpan; };
  const setCurves = b => {
    for (let c = 0; c < 3; c++) f32.set(pairs[b][c], (cfgAt >> 2) + 3328 + c * 66);
  };
  const alive = () => {
    if (!exports) throw new Error('unifiedMeterBands released');
    if (!resident) { take0(); u8.set(saved, base); saved = null; }
    else { takeArena(holder); if (u8.buffer !== memory.buffer) refresh(); }
  };

  const keep = L => {
    let k = L.n;
    if (L.b < hi) k = coarse && !L.b ? Math.min(k, 2 * levels[1].n - 2) : Math.min(L.scored, L.loaded, 2 * levels[L.b + 1].n - 2);
    if (L.b > bottom && !(coarse && L.b === 1)) { const F = levels[L.b - 1]; k = Math.min(k, (F.scored >> 1) - 1, (F.loaded >> 1) - 1); }
    return Math.max(L.a, k);
  };
  const room = (L, add) => {
    if (L.n + add - L.a <= L.cap) return;
    const k = keep(L), drop = (k - L.a) * L.rowBytes, live = (L.n - L.a) * L.rowBytes;
    if (L.n + add - k > L.cap) throw new Error('unifiedMeterBands: window');
    for (const base of activeTwo ? [L.ref, L.dist, L.dist2] : [L.ref, L.dist]) for (let p = 0; p < 3; p++) u8.copyWithin(base + p * L.span, base + p * L.span + drop, base + p * L.span + live);
    L.a = k;
  };
  const roomMasks = (L, endRow) => {
    if (endRow - L.smA <= L.smCap) return;
    const k = Math.max(L.smA, Math.min(L.scored, L.loaded) >> L.quad), drop = (k - L.smA) * L.smRow;
    if (endRow - k > L.smCap) throw new Error('unifiedMeterBands: masks');
    for (let p = 0; p < 6; p++) u8.copyWithin(L.sm + p * L.smSpan, L.sm + p * L.smSpan + drop, L.sm + (p + 1) * L.smSpan);
    L.smA = k;
  };

  function pump(b) {
    const L = levels[b], U = levels[b + 1];
    const j1 = L.n === L.h ? U.h : Math.max(U.n, (L.n - 1) >> 1);
    if (j1 > U.n) {
      room(U, j1 - U.n);
      spans(L, U);
      if (!refReady) exports.bespokeReduce(L.w, L.h, based(L, L.ref), based(U, U.ref), cfgAt, scratch, mb, 0, U.n, U.w, j1);
      exports.bespokeReduce(L.w, L.h, based(L, L.dist), based(U, U.dist), cfgAt, scratch, mb, 0, U.n, U.w, j1);
      if (activeTwo) exports.bespokeReduce(L.w, L.h, based(L, L.dist2), based(U, U.dist2), cfgAt, scratch, mb, 0, U.n, U.w, j1);
      U.n = j1;
      if (b + 1 < hi) pump(b + 1);
    }
    if (coarse && !b) return;
    const ready = U.n === U.h ? L.n : Math.max(0, Math.min(L.n, 2 * (U.n - 1)));
    const q1 = Math.min(L.qEnd, ready === L.h ? L.smH : L.quad ? (ready - L.pad) >> 1 : ready - L.pad);
    if (q1 > L.masked) {
      const last = L.quad ? Math.min(2 * q1 - 1, L.h - 1) : q1 - 1, needH = Math.min(last + L.pad, L.h - 1);
      roomMasks(L, (needH >> L.quad) + 1);
      spans(L, U);
      setCurves(b);
      exports.bespokeRefLevel(L.w, L.h, based(L, L.ref), based(U, U.ref), L.rp, L.sm - L.smA * L.smRow, L.quad,
        cfgAt, L.ring, L.masked, q1, L.loaded);
      L.loaded = Math.min(L.h, L.quad ? (needH + 2) & ~1 : needH + 1);
      L.masked = q1;
    }
    const y1 = Math.min(L.own1, ready, L.masked === L.smH ? L.h : L.masked << L.quad);
    if (y1 > L.scored) {
      spans(L, U);
      const fused = poolTiles && L.fused && L.colCount;
      exports.bespokeCandBand(L.w, L.h, based(L, L.dist), based(U, U.dist), L.rp, L.sm - L.smA * L.smRow, L.quad,
        based(L, L.ref), based(U, U.ref), cfgAt, scratch, L.sums, 0, L.scored, L.w, y1,
        activeCells ? L.cells : 0, 3 - b, cellStride, cellPlaneBytes, L.scored !== L.own0, L.rowsAt, fused ? L.tCols : 0, L.colStep, L.colCount);
      if (poolTiles && !L.fused) for (const [dist, out] of activeTwo ? [['dist', L.tRows], ['dist2', L.tRows2]] : [['dist', L.tRows]])
        for (let j = 0; j < poolTiles.xs.length; j++) exports.bespokeCandBand(L.w, L.h, based(L, L[dist]), based(U, U[dist]), L.rp, L.sm - L.smA * L.smRow, L.quad,
          based(L, L.ref), based(U, U.ref), cfgAt, scratch, sumsAt, poolTiles.xs[j] >> b, L.scored, colEdge(b, j, L.w), y1,
          0, 3 - b, cellStride, cellPlaneBytes, 0, out[j], 0, 0, 0);
      if (activeTwo) exports.bespokeCandBand(L.w, L.h, based(L, L.dist2), based(U, U.dist2), L.rp, L.sm - L.smA * L.smRow, L.quad,
        based(L, L.ref), based(U, U.ref), cfgAt, scratch, L.sums2, 0, L.scored, L.w, y1,
        activeCells ? (L.cells2 ?? 0) : 0, 3 - b, cellStride, cellPlaneBytes, L.scored !== L.own0, L.rowsAt2, fused ? L.tCols2 : 0, L.colStep, L.colCount);
      L.scored = y1;
    }
  }

  const inputKind = (source, count) => {
    if (isLinearInput(source)) {
      if (!planarInput) throw new Error('unifiedMeterBands: pass linearInput: true for plane rows');
      checkedPlanes(source, count * width);
      return 1;
    }
    if (!(source instanceof Uint8Array || source instanceof Uint8ClampedArray))
      throw new TypeError('unifiedMeterBands: rows must be RGB or RGBA bytes');
    const stride = source.length / (count * width);
    if (stride !== 3 && stride !== 4) throw new RangeError('unifiedMeterBands: row length');
    return stride;
  };
  const stage = (L, base, source, count, stride) => {
    const at = base + (L.n - L.a) * L.rowBytes;
    if (stride === 1) {
      stageLinearRows(source, at, L.span, count);
    } else {
      u8.set(source, byteStage);
      exports.bespokeDkl(byteStage, stride, count * width, cfgAt, at, at + L.span, at + 2 * L.span);
    }
  };
  const PLACE = ['a', 'n', 'placed', 'smA', 'masked', 'loaded', 'scored'];

  const validateSnapshot = snapshot => {
    if (!snapshot || (snapshot.version != null && snapshot.version !== 1) ||
        (snapshot.identity != null && snapshot.identity !== identity) ||
        !(snapshot.arena instanceof Uint8Array) || snapshot.arena.length !== cursor ||
        !(snapshot.place instanceof Int32Array) || snapshot.place.length !== (hi - bottom + 1) * PLACE.length ||
        (placedRows && (!(snapshot.placedRows instanceof Uint8Array) || snapshot.placedRows.length !== placedRows.length)))
      throw new Error('unifiedMeterBands: place');
    const {arena, place} = snapshot;
    const savedWords = new DataView(arena.buffer, arena.byteOffset, arena.byteLength);
    const referenceReady = keepRef ? savedWords.getInt32(refReadyAt - base, true) : 0;
    if (referenceReady !== 0 && referenceReady !== 1) throw new Error('unifiedMeterBands: reference state');
    const headerLength = savedWords.getInt32(snapshotHeader, true);
    if (headerLength !== identityBytes.length ||
        identityBytes.some((value, index) => value !== arena[snapshotHeader + 4 + index]))
      throw new Error('unifiedMeterBands: snapshot layout');
    const state = [];
    for (let b = bottom, j = 0; b <= hi; b++, j += PLACE.length) {
      const L = levels[b], [a, n, placed, smA, masked, loaded, scored] = place.subarray(j, j + PLACE.length);
      state[b] = {a, n, placed, smA, masked, loaded, scored};
      if (a < L.first || n < a || n > L.end || n - a > L.cap ||
          ((b === hi || (b === bottom && bottom)) && a !== L.first) ||
          (b === bottom && bottom ? placed < 0 || placed > L.h : placed !== 0) ||
          (b === hi ? smA !== 0 || masked !== 0 || loaded !== 0 || scored !== 0 :
           smA < L.smA0 || smA > L.smH || masked < L.q0 || masked > L.qEnd ||
           loaded < L.load0 || loaded > L.h || scored < L.own0 || scored > L.own1))
        throw new Error('unifiedMeterBands: invalid place counters');
    }
    if (placedRows) {
      let count = 0, ready = 0;
      for (const bit of snapshot.placedRows) {
        if (bit !== 0 && bit !== 1) throw new Error('unifiedMeterBands: invalid placed rows');
        count += bit;
      }
      while (ready < placedRows.length && snapshot.placedRows[ready]) ready++;
      if (count !== state[bottom].placed || ready !== state[bottom].n)
        throw new Error('unifiedMeterBands: invalid placed rows');
    }
    for (let b = bottom; b <= hi; b++) {
      const L = levels[b], S = state[b];
      let keepFrom = S.n;
      if (b < hi) {
        const U = levels[b + 1], T = state[b + 1];
        const next = S.n === L.h ? U.h : Math.max(U.first, (S.n - 1) >> 1);
        if (T.n !== next) throw new Error('unifiedMeterBands: inconsistent place counters');
        if (coarse && !b) {
          if (S.smA !== L.smA0 || S.masked !== L.q0 || S.loaded !== L.load0 || S.scored !== L.own0)
            throw new Error('unifiedMeterBands: inconsistent coarse place counters');
          keepFrom = Math.min(S.n, 2 * T.n - 2);
        } else {
          const ready = T.n === U.h ? S.n : Math.max(0, Math.min(S.n, 2 * (T.n - 1)));
          const generated = Math.max(L.q0, Math.min(L.qEnd,
            ready === L.h ? L.smH : L.quad ? (ready - L.pad) >> 1 : ready - L.pad));
          const scored = Math.max(L.own0, Math.min(L.own1, ready,
            S.masked === L.smH ? L.h : S.masked << L.quad));
          const last = L.quad ? Math.min(2 * S.masked - 1, L.h - 1) : S.masked - 1;
          const needH = Math.min(last + L.pad, L.h - 1);
          const loaded = masks ? L.h : S.masked === L.q0 ? L.load0 :
            Math.min(L.h, L.quad ? (needH + 2) & ~1 : needH + 1);
          const maskEnd = masks ? L.qEnd : Math.ceil(S.loaded / (1 << L.quad));
          if (S.scored !== scored || S.loaded !== loaded ||
              (keepMasks || masks ? S.masked < generated || S.smA !== L.smA0 : S.masked !== generated) ||
              (masks && S.masked !== L.qEnd) ||
              (referenceReady && (S.masked !== L.qEnd || S.loaded !== L.h)) ||
              S.smA > (Math.min(S.scored, S.loaded) >> L.quad) || maskEnd - S.smA > L.smCap)
            throw new Error('unifiedMeterBands: inconsistent place counters');
          keepFrom = Math.min(S.scored, S.loaded, 2 * T.n - 2);
        }
      }
      if (b > bottom && !(coarse && b === 1)) {
        const F = state[b - 1];
        keepFrom = Math.min(keepFrom, (F.scored >> 1) - 1, (F.loaded >> 1) - 1);
      }
      if (S.a > Math.max(L.first, keepFrom)) throw new Error('unifiedMeterBands: missing retained rows');
    }
    return true;
  };

  return {
    width, height, shapes, memoryBytes: pages * 65536, first: levels[bottom].first, end: levels[bottom].end,
    get rows() { alive(); return levels[bottom].n; },
    stateBytes: cursor,
    layout: Object.freeze({version: 1, identity, numBands, pyrHeight, bottom, top: hi, bandRows, keepMasks, linearInput: planarInput}),
    push(y, count, refRows, distRows, distRows2) {
      alive();
      const L = levels[0];
      if (bottom || !Number.isInteger(y) || !Number.isInteger(count) || count < 1 || count > bandRows ||
          y !== L.n || y + count > L.end) throw new RangeError('unifiedMeterBands: order or count');
      const rStride = inputKind(refRows, count), dStride = inputKind(distRows, count), d2Stride = activeTwo ? inputKind(distRows2, count) : 0;
      room(L, count);
      if (!refReady) stage(L, L.ref, refRows, count, rStride);
      stage(L, L.dist, distRows, count, dStride);
      if (activeTwo) stage(L, L.dist2, distRows2, count, d2Stride);
      L.n += count;
      if (pyrHeight) pump(0);
    },
    place(y, ref, dist) {
      alive();
      const L = levels[bottom], count = ref.length / (3 * L.w);
      if (!bottom || !(ref instanceof Float32Array) || !(dist instanceof Float32Array) ||
          !Number.isInteger(y) || !Number.isInteger(count) || count < 1 || y < 0 || y + count > L.h || ref.length !== dist.length)
        throw new RangeError('unifiedMeterBands: placed rows');
      for (let r = y; r < y + count; r++) if (placedRows[r]) throw new Error('unifiedMeterBands: overlapping rows');
      for (let p = 0; p < 3; p++) {
        f32.set(ref.subarray(p * count * L.w, (p + 1) * count * L.w), (L.ref + p * L.span + y * L.rowBytes) >> 2);
        f32.set(dist.subarray(p * count * L.w, (p + 1) * count * L.w), (L.dist + p * L.span + y * L.rowBytes) >> 2);
      }
      placedRows.fill(1, y, y + count);
      L.placed += count;
      let ready = L.n;
      while (ready < L.h && placedRows[ready]) ready++;
      const step = Math.max(1, Math.ceil(bandRows / (1 << bottom)));
      while (L.n < ready) { L.n = Math.min(ready, L.n + step); pump(bottom); }
    },
    finish(lower = [], view = 0, lowerTiles = null, givenWeights = null) {
      alive();
      if (view && !activeTwo) throw new Error('unifiedMeterBands: view');
      if (levels[bottom].n !== levels[bottom].end) throw new Error('unifiedMeterBands: missing input');
      for (let b = bottom; b < hi; b++) if (!(coarse && !b) && levels[b].scored !== levels[b].own1) throw new Error('unifiedMeterBands: missing');
      if (strip) {
        const U = levels[hi], count = U.own1 - U.own0, cut = base => {
          const out = new Float32Array(3 * count * U.w);
          for (let p = 0; p < 3; p++) { const at = (base + p * U.span + (U.own0 - U.a) * U.rowBytes) >> 2; out.set(f32.subarray(at, at + count * U.w), p * count * U.w); }
          return out;
        };
        return {from, to, y: U.own0, ref: cut(U.ref), dist: cut(U.dist),
          rowSums: levels.slice(0, hi).map(L => f64.slice((L.rowsAt >> 3) + L.own0 * 3, (L.rowsAt >> 3) + L.own1 * 3)),
          ...(two && {dist2: cut(U.dist2), rowSums2: levels.slice(0, hi).map(L => f64.slice((L.rowsAt2 >> 3) + L.own0 * 3, (L.rowsAt2 >> 3) + L.own1 * 3))}),
          ...(poolTiles && {tileRows: levels.slice(0, hi).map(L => poolTiles.xs.map((x0, j) => columnRows(L, 0, j, L.own0, L.own1)))}),
          ...(poolTiles && two && {tileRows2: levels.slice(0, hi).map(L => poolTiles.xs.map((x0, j) => columnRows(L, 1, j, L.own0, L.own1)))}),
          ...(wantMasks && {masks: levels.slice(0, hi).map(L => {
            const [at, bytes] = maskRows(L), out = new Uint8Array(6 * bytes);
            for (let p = 0; p < 6; p++) out.set(u8.subarray(at + p * L.smSpan, at + p * L.smSpan + bytes), p * bytes);
            return out;
          })})};
      }
      const qPerCh = [0, 1, 2].map(() => new Float64Array(numBands));
      const bandSums = Array.from({length: numBands}, () => new Float64Array(3));
      const band = (b, at, n) => {
        for (let c = 0; c < 3; c++) {
          const sum = f64[(at >> 3) + c];
          bandSums[b][c] = sum;
          qPerCh[c][b] = Math.sqrt(sum / n + EPS) - EPS_SQRT;
        }
      };
      for (let b = 0; b < bottom; b++) {
        if (!(lower[b] instanceof Float64Array) || lower[b].length !== shapes[b][0] * 3)
          throw new RangeError('unifiedMeterBands: lower row totals');
        f64.set(lower[b], rowsScratch >> 3);
        exports.sumExactRows(rowsScratch, shapes[b][0], sumsAt);
        band(b, sumsAt, shapes[b][0] * shapes[b][1]);
      }
      for (let b = bottom; b < hi; b++) if (!(coarse && !b)) band(b, view ? levels[b].sums2 : levels[b].sums, levels[b].h * levels[b].w);
      const B = levels[pyrHeight];
      setCurves(pyrHeight);
      exports.bespokeBaseband(B.w, B.h, B.ref, view ? B.dist2 : B.dist, cfgAt, sumsAt);
      band(pyrHeight, sumsAt, B.w * B.h);
      if (keepRef) { refReady = true; i32[refReadyAt >> 2] = 1; }
      const base = finishJodFromBands(qPerCh, numBands, pyrHeight);
      if (poolTiles && bottom && !(Array.isArray(lowerTiles) && lowerTiles.length === bottom && lowerTiles.every((cols, b) =>
        Array.isArray(cols) && cols.length === poolTiles.xs.length && cols.every(t => t instanceof Float64Array && t.length === shapes[b][0] * 3))))
        throw new RangeError('unifiedMeterBands: lower tile row totals');
      const tileJods = poolTiles ? poolTiles.ys.map((y0, i) => poolTiles.xs.map((x0, j) => {
        const q = [0, 1, 2].map(() => new Float64Array(numBands));
        for (let b = 0; b < hi; b++) {
          const [h, w] = shapes[b], r0 = y0 >> b, r1 = i + 1 < poolTiles.ys.length ? poolTiles.ys[i + 1] >> b : h, c0 = x0 >> b, c1 = colEdge(b, j, w);
          const rows = b < bottom ? lowerTiles[b][j] : columnRows(levels[b], view, j, 0, h);
          for (let c = 0; c < 3; c++) {
            let sum = 0;
            for (let r = r0; r < r1; r++) sum += rows[r * 3 + c];
            q[c][b] = Math.sqrt(sum / ((r1 - r0) * (c1 - c0)) + EPS) - EPS_SQRT;
          }
        }
        const r0 = y0 >> pyrHeight, r1 = i + 1 < poolTiles.ys.length ? poolTiles.ys[i + 1] >> pyrHeight : B.h, c0 = x0 >> pyrHeight, c1 = colEdge(pyrHeight, j, B.w);
        const tw = c1 - c0, th = r1 - r0, n = tw * th, rP = poolScratch, dP = poolScratch + n * 12;
        for (let p = 0; p < 3; p++) for (let r = 0; r < th; r++) {
          const from = (B.ref + p * B.span + (r0 + r - B.a) * B.rowBytes) >> 2, dfrom = ((view ? B.dist2 : B.dist) + p * B.span + (r0 + r - B.a) * B.rowBytes) >> 2;
          f32.copyWithin((rP + p * n * 4 + r * tw * 4) >> 2, from + c0, from + c1);
          f32.copyWithin((dP + p * n * 4 + r * tw * 4) >> 2, dfrom + c0, dfrom + c1);
        }
        setCurves(pyrHeight);
        exports.bespokeBaseband(tw, th, rP, dP, cfgAt, sumsAt);
        for (let c = 0; c < 3; c++) q[c][pyrHeight] = Math.sqrt(f64[(sumsAt >> 3) + c] / n + EPS) - EPS_SQRT;
        return finishJodFromBands(q, numBands, pyrHeight).jod;
      })) : null;
      const out = {...base, baseJod: base.jod, guardPenalty: 0, guardedQ: base.q, maxTile: 0,
        bandSums, earlyExit: false, rejected: false, stoppedAfterBand: 0, ...(tileJods && {tileJods})};
      if (activeCells && wantCells && pyrHeight && (view ? levels[0].cells2 : levels[0].cells)) {
        const cellBands = levels.slice(0, maxCellBands).map(L => [0, 1, 2].map(c => {
          const at = ((view ? L.cells2 : L.cells) + c * cellPlaneBytes) >> 2;
          return f32.slice(at, at + cellCount);
        }));
        const cells = new Float64Array(cellCount);
        const chCells = [new Float64Array(cellCount), new Float64Array(cellCount), new Float64Array(cellCount)];
        let weights = givenWeights ?? fieldWeights;
        if (!weights) {
          const tcDen = Math.max(base.qTc + EPS_025, 1e-6);
          weights = [];
          for (let cc = 0; cc < 3; cc++) {
            const scNum = base.qSc[cc] + EPS;
            const scDen = Math.max(base.qSc[cc] + EPS_025, 1e-6);
            const chRatio = scNum / tcDen;
            const dqTc_dqSc = chRatio * chRatio * chRatio;
            weights[cc] = [];
            for (let b = 0; b < cellBands.length; b++) {
              const [bh, bw] = shapes[b];
              const nb = bh * bw;
              const qb = qPerCh[cc][b];
              const bRatio = (qb + EPS) / scDen;
              weights[cc][b] = dqTc_dqSc * (bRatio * bRatio * bRatio) / (2.0 * nb * (qb + EPS_SQRT));
            }
          }
        }
        const accumulateFieldCells = exports.accumulateFieldCells;
        const capacity = Math.min(4096, Math.floor((refScratchBytes(shapes[bottom][1]) - 16) / 20)) & ~1;
        const channel = scratch + align16(capacity * 4), total = channel + capacity * 8;
        for (let start = 0; start < cellCount; start += capacity) {
          const end = Math.min(start + capacity, cellCount), count = end - start;
          f64.fill(0, total >> 3, (total >> 3) + count);
          for (let cc = 0; cc < 3; cc++) {
            f64.fill(0, channel >> 3, (channel >> 3) + count);
            for (let b = 0; b < cellBands.length; b++) {
              if (!(weights[cc][b] > 0)) continue;
              f32.set(cellBands[b][cc].subarray(start, end), scratch >> 2);
              accumulateFieldCells(scratch, channel, total, count, weights[cc][b]);
            }
            chCells[cc].set(f64.subarray(channel >> 3, (channel >> 3) + count), start);
          }
          cells.set(f64.subarray(total >> 3, (total >> 3) + count), start);
        }
        out.cells = cells;
        out.chCells = chCells;
        out.fieldWeights = weights;
        out.cellW = cellStride;
        out.cellH = cellRows;
      }
      return out;
    },
    rewind(nextMode = null) {
      alive();
      applyMode(nextMode);
      if (placedRows) placedRows.fill(0);
      for (let b = bottom; b <= hi; b++) {
        const L = levels[b];
        L.a = L.n = L.first; L.placed = 0;
        if (b < hi) { L.scored = L.own0; if (!keepMasks && !masks) { L.smA = L.smA0; L.masked = L.q0; L.loaded = L.load0; } }
      }
    },
    save() {
      alive();
      const place = [];
      for (let b = bottom; b <= hi; b++) for (const key of PLACE) place.push(levels[b][key] ?? 0);
      return {version: 1, identity, arena: u8.slice(base, base + cursor), place: Int32Array.from(place), placedRows: placedRows?.slice() ?? null};
    },
    restore(snapshot) {
      alive();
      validateSnapshot(snapshot);
      const {arena, place} = snapshot;
      u8.set(arena, base);
      refReady = keepRef && i32[refReadyAt >> 2] === 1;
      if (placedRows) placedRows.set(snapshot.placedRows);
      let i = 0;
      for (let b = bottom; b <= hi; b++) for (const key of PLACE) { if (levels[b][key] !== undefined) levels[b][key] = place[i]; i++; }
    },
    validateSnapshot(snapshot) { alive(); return validateSnapshot(snapshot); },
    refMaskM0(b) {
      alive();
      if (strip || !keepMasks || !refReady || b < bottom || b >= hi) return null;
      const L = levels[b];
      if (!L || L.smA !== 0) return null;
      const rowU16 = L.smRow >> 1;
      return {data: new Uint16Array(memory.buffer, L.sm + 3 * L.smSpan, L.smH * rowU16).slice(), w: L.quad ? (L.w + 1) >> 1 : L.w, h: L.smH, rowU16};
    },
    release() {
      const wasResident = resident;
      resident = false;
      dropHolder(holder);
      if (exports && wasResident) {
        liveMeters.delete(region);
        if (arenaTop() === base + span) releaseArena(Math.max(base, ...[...liveMeters].map(r => r.end)));
        else keepDead(base, base + span);
      }
      exports = null; stageLinearRows = null; memory = null; u8 = null; f32 = null; f64 = null; i32 = null; saved = null;
    },
  };
}

export const unifiedMeterBandBytes = (width, height, options) => unifiedMeterBands(width, height, options, true);
export const unifiedMeterRegionSpan = size => size < 1 << 26 ? size : (g => Math.ceil(size / g) * g)(2 ** (Math.floor(Math.log2(size)) - 2));

export function unifiedMeterStripMaskBytes(width, height, from, to, {ppd = null, display = BESPOKE_DISPLAY_25} = {}) {
  const {shapes} = planPyramid25(width, height, ppd ?? display.ppd), out = [];
  for (let b = 0; b < STRIP_TOP; b++) {
    const [h, w] = shapes[b], quad = h > 6 && w > 6 ? 1 : 0, own1 = to < height ? to >> b : h;
    out.push(6 * ((own1 === h ? (quad ? (h + 1) >> 1 : h) : own1 >> quad) - ((from >> b) >> quad)) * ((((quad ? (w + 1) >> 1 : w) + 7) & ~7) * 2));
  }
  return out;
}

export function unifiedMeterJoin(parts, width, height, options) {
  const stream = unifiedMeterBands(width, height, {...options, bottom: STRIP_TOP});
  try {
    if (!Array.isArray(parts) || !parts.length) throw new Error('unifiedMeterJoin: missing parts');
    const sorted = parts.slice().sort((a, b) => a.from - b.from);
    let next = 0;
    for (const part of sorted) {
      if (!part || !Number.isInteger(part.from) || !Number.isInteger(part.to) || part.from !== next ||
          part.to <= part.from || part.to > height || part.from % 8 || (part.to !== height && part.to % 8) ||
          part.y !== (part.from >> STRIP_TOP) || !Array.isArray(part.rowSums) || part.rowSums.length !== STRIP_TOP)
        throw new Error('unifiedMeterJoin: strip coverage');
      for (let b = 0; b < STRIP_TOP; b++) {
        const count = (part.to === height ? stream.shapes[b][0] : part.to >> b) - (part.from >> b);
        if (!(part.rowSums[b] instanceof Float64Array) || part.rowSums[b].length !== count * 3 ||
            !part.rowSums[b].every(Number.isFinite)) throw new Error('unifiedMeterJoin: row totals');
      }
      const [h, w] = stream.shapes[STRIP_TOP];
      const count = (part.to === height ? h : part.to >> STRIP_TOP) - part.y;
      if (!(part.ref instanceof Float32Array) || !(part.dist instanceof Float32Array) ||
          part.ref.length !== count * w * 3 || part.dist.length !== part.ref.length ||
          !part.ref.every(Number.isFinite) || !part.dist.every(Number.isFinite))
        throw new Error('unifiedMeterJoin: coarse planes');
      next = part.to;
    }
    if (next !== height) throw new Error('unifiedMeterJoin: missing tail');
    const lower = Array.from({length: STRIP_TOP}, (_, b) => new Float64Array(stream.shapes[b][0] * 3));
    const columns = options?.poolTiles?.xs.length ?? 0;
    const lowerTiles = columns ? Array.from({length: STRIP_TOP}, (_, b) => Array.from({length: columns}, () => new Float64Array(stream.shapes[b][0] * 3))) : null;
    for (const part of parts) {
      part.rowSums.forEach((totals, b) => lower[b].set(totals, (part.from >> b) * 3));
      if (lowerTiles) {
        if (!Array.isArray(part.tileRows) || part.tileRows.length !== STRIP_TOP) throw new Error('unifiedMeterJoin: tile row totals');
        part.tileRows.forEach((cols, b) => {
          if (!Array.isArray(cols) || cols.length !== columns) throw new Error('unifiedMeterJoin: tile row totals');
          cols.forEach((totals, j) => {
            if (!(totals instanceof Float64Array) || totals.length !== part.rowSums[b].length) throw new Error('unifiedMeterJoin: tile row totals');
            lowerTiles[b][j].set(totals, (part.from >> b) * 3);
          });
        });
      }
      stream.place(part.y, part.ref, part.dist);
    }
    return stream.finish(lower, 0, lowerTiles);
  } finally { stream.release(); }
}
