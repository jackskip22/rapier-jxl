// SPDX-License-Identifier: MIT
import {SMALL_SIDE, SIX_SCALE_SIDE, smallPicture, subSixScale, singleGroup, smallPictures, smallLanding} from './photo-quality-table.mjs';
import {inCall, onCallEnd} from './call-scope.mjs';
let grainMemo = /* @__PURE__ */ new WeakMap();
let exactGrayMemo = /* @__PURE__ */ new WeakMap();
let colorEdgesMemo = /* @__PURE__ */ new WeakMap();
let ecTileScratch = null;
const clearSettingMemos = () => {
  grainMemo = new WeakMap(); exactGrayMemo = new WeakMap(); colorEdgesMemo = new WeakMap();
  ecTileScratch = null;
};
const memoTarget = data => ArrayBuffer.isView(data) && data.buffer ? data.buffer : data;
const memoOffset = data => ArrayBuffer.isView(data) ? data.byteOffset : 0;
const memoByteLen = data => ArrayBuffer.isView(data) ? data.byteLength : (data?.length ?? 0);
function settingMemoGet(memo, data, width, height) {
  const list = memo.get(memoTarget(data));
  if (!list) return undefined;
  const off = memoOffset(data), len = memoByteLen(data);
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.off === off && e.len === len && e.width === width && e.height === height) return e;
  }
  return undefined;
}
function settingMemoSet(memo, data, entry) {
  const key = memoTarget(data);
  let list = memo.get(key);
  if (!list) { memo.set(key, [entry]); return; }
  list.unshift(entry);
  if (list.length > 8) list.length = 8;
}
function memoHash(data) {
  const n = data.length >>> 0;
  let a = 0x811c9dc5 | 0, b = n | 0, i = 0;
  if (ArrayBuffer.isView(data) && data.BYTES_PER_ELEMENT === 1 && (data.byteOffset & 3) === 0) {
    const w = new Uint32Array(data.buffer, data.byteOffset, n >>> 2);
    for (let k = 0; k < w.length; k++) { const v = w[k]; a = Math.imul(a ^ v, 16777619); b = (Math.imul(b, 31) + v) | 0; }
    i = w.length << 2;
  }
  for (; i < n; i++) { const v = data[i]; a = Math.imul(a ^ v, 16777619); b = (Math.imul(b, 31) + v) | 0; }
  return [a, b];
}
onCallEnd(clearSettingMemos, clearSettingMemos);
export {SMALL_SIDE, SIX_SCALE_SIDE, smallPicture, subSixScale, singleGroup, smallPictures, smallLanding};
import {QUANT_SHAPE} from './photo-dct.mjs';
import {sharedFlatSamples} from './screen-samples.mjs';
import {readEach, journalFact, JOIN, FACTS} from './step-journal.mjs';

const DEFAULT_DCT8 = [[3150.0, 0.0, -0.4, -0.4, -0.4, -2.0], [560.0, 0.0, -0.3, -0.3, -0.3, -0.3], [512.0, -2.0, -1.0, 0.0, -1.0, -2.0]];
function defaultWeight(c, x, y) {
  const p = DEFAULT_DCT8[c], bands = [p[0]];
  for (let i = 1; i < p.length; i++) bands.push(bands[i - 1] * (p[i] > 0 ? 1 + p[i] : 1 / (1 - p[i])));
  const dx = x / 7, dy = y / 7, at = Math.sqrt(dx * dx + dy * dy) * (bands.length - 1) / 1.4142135623730951;
  const i = Math.min(bands.length - 2, Math.floor(at));
  return bands[i] * Math.pow(bands[i + 1] / bands[i], at - i);
}
const baseStep = (c, k) => [0.84, 7, 5.6][c] * QUANT_SHAPE[k] * (1 + [1, 0, 5][c] * Math.sqrt(((k & 7) * (k & 7) + (k >> 3) * (k >> 3)) / 98));
let chroma;
function chromaTable() {
  if (!chroma) {
    const luma = (1 / defaultWeight(1, 1, 0)) / baseStep(1, 1);
    chroma = Float64Array.from({length: 192}, (_, i) => {
      const c = i >> 6, k = i & 63; return k ? (1 / defaultWeight(c, k & 7, k >> 3)) / baseStep(c, k) / luma : 1;
    });
  }
  return chroma;
}

export const V6 = {
  tune: (c, k) => {
    const r = Math.sqrt(((k & 7) * (k & 7) + (k >> 3) * (k >> 3)) / 98);
    return chromaTable()[c * 64 + k] * [1.3, 1, 1.675][c] * (1 + [0.45, 0.45, 0][c] * r) * (1 + [-0.15, 0.05, 0][c] * r * r);
  },
  deadzone: [0.72, 0.76, 0.485, 0.575, 0.54, 0.6], epfScale: 3, dcScale: [1.675, 1.35, 1.675], cflScale: 0.7,
};
export const SMALL_V6 = {...V6, tune: (c, k) => c === 2 ? 0.5 * baseStep(1, k) * V6.tune(1, k) / baseStep(2, k) : V6.tune(c, k),
  dcScale: [1.675, 1.35, 0.4], deadzone: [0.72, 0.76, 0.485, 0.575, 0.485, 0.575], epfScale: 1.5, smallFloor: true};
export const SMALL_V6_FINE = {...SMALL_V6, dcScale: [1.05, 1.2, 0.4], smallDc: true, adaptiveLF: true, fineFrom: 70, fineTo: 99.7,
  coarse: Object.freeze({dcScale: SMALL_V6.dcScale, smallDc: false, adaptiveLF: undefined})};
export const SPLIT_SMALL_DC = 90;
const SINGLE_GROUP_V6 = {...V6, smallDc: true, adaptiveLF: true, fineFrom: SPLIT_SMALL_DC,
  coarse: Object.freeze({smallDc: false, adaptiveLF: undefined})};
export const v6For = (width, height) => smallPictures()
  ? (subSixScale(width, height) ? SMALL_V6_FINE : singleGroup(width, height) ? SINGLE_GROUP_V6 : V6)
  : (smallPicture(width, height) ? SMALL_V6 : V6);
export const GABORISH = {gaborish: {strength: 1, tilt: 1}, epfScale: 2};
export const profiledUploadPicture = (width, height, picture, color) =>
  ({...v6For(width, height), ...GABORISH, tune: picture.tune, calibrationRow: picture.calibrationRow,
    ...(picture.uploadGrain !== undefined && {uploadGrain: picture.uploadGrain}), ...color});
const E7_GRAIN = Object.freeze({epfScale: 1.5});
export function grainRegime(data, width, height) {
  const {flatShare, curvature} = grainSample(data, width, height);
  return flatShare < 0.25 && curvature < 0.95 ? E7_GRAIN : null;
}
export const grainOf = grain => grain === 2 || grain === 3 || grain === 4 || grain === 5 ? grain : !!grain;
export const grainy = grain => grain === true || grain === 2;
const calmPhoto = grain => grain === false || grain === 4;
function grainLevel(data, width, height, effort) {
  const {flatShare, curvature, sharpShare} = grainSample(data, width, height);
  const regime = flatShare < 0.25 && curvature < 0.95;
  const untapered = curvature >= 0.95 && (flatShare >= 0.25 || curvature > 1.25 || sharpShare < 0.05);
  if (!lumaLow) return regime ? true : untapered ? 3 : false;
  const keep = regime && flatShare < BUSY_FLAT
    || effort !== undefined && effort !== 4 && effort !== 5 && width * height < LUMA_LOW_MIN_PIXELS;
  return keep ? (regime ? 2 : untapered ? 5 : 4) : (regime ? true : untapered ? 3 : false);
}
export const grainSteps = (width, height) => [Math.max(1, Math.floor((height - 2) / 64)), Math.max(1, Math.floor((width - 2) / 64))];
export function grainRow(sums, up, row, down, width, stepX) {
  const luma = (rgba, i) => 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  for (let x = 1; x < width - 1; x += stepX) {
    const i = x * 4, c = luma(row, i), l = luma(row, i - 4), r = luma(row, i + 4), u = luma(up, i), d = luma(down, i);
    const g = Math.abs(r - l) + Math.abs(d - u), lap = Math.abs(4 * c - l - r - u - d);
    sums[0] += lap; sums[1] += g; sums[3]++;
    if (g < 2) sums[2]++;
    if (lap > 48) sums[4] = (sums[4] || 0) + 1;
  }
}
export const grainShares = ([curvature, gradient, flat, total, sharp = 0]) => total > 0
  ? {flatShare: flat / total, curvature: curvature / (gradient + 1e-9), sharpShare: sharp / total}
  : {flatShare: 1, curvature: 0, sharpShare: 0};
export function grainSample(data, width, height) {
  const known = journalFact(data, FACTS)?.grain;
  if (known) return known;
  const canMemo = inCall() && data && typeof data === 'object' && !journalFact(data, JOIN);
  if (canMemo) {
    const hit = settingMemoGet(grainMemo, data, width, height);
    if (hit && hit.view === data) return hit.value;
  }
  const [stepY, stepX] = grainSteps(width, height), stride = width * 4, sums = [0, 0, 0, 0, 0];
  if (journalFact(data, JOIN)) { const at = []; for (let y = 1; y < height - 1; y += stepY) at.push(y); readEach(at.map(y => () => data.subarray((y - 1) * stride, (y + 2) * stride)[JOIN])); }
  for (let y = 1; y < height - 1; y += stepY) {
    const rows = data.subarray((y - 1) * stride, (y + 2) * stride);
    grainRow(sums, rows.subarray(0, stride), rows.subarray(stride, 2 * stride), rows.subarray(2 * stride), width, stepX);
  }
  const res = grainShares(sums);
  if (canMemo) settingMemoSet(grainMemo, data, {off: memoOffset(data), len: memoByteLen(data), width, height, value: res, view: data});
  return res;
}

export function exactGray(data, width, height) {
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || !(width > 0 && height > 0)) return false;
  const known = journalFact(data, FACTS)?.scans?.[0];
  if (known && (known.pass > 0 || known.p >= width * height)) return known.grey;
  const canMemo = inCall() && !journalFact(data, JOIN);
  if (canMemo) {
    const hit = settingMemoGet(exactGrayMemo, data, width, height);
    if (hit && (hit.view === data || !hit.value && (data[hit.at] !== data[hit.at + 1] || data[hit.at] !== data[hit.at + 2]))) return hit.value;
  }
  const end = width * height * 4;
  let gray = true, at = 0;
  if (journalFact(data, JOIN)) {
    const stride = width * 4;
    for (let y = 0; y < height && gray; y++) {
      const row = data.subarray(y * stride, (y + 1) * stride);
      for (let i = 0; i < stride; i += 4) if (row[i] !== row[i + 1] || row[i] !== row[i + 2]) { gray = false; break; }
    }
  } else {
    for (let i = 0; i < end; i += 4) if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) { gray = false; at = i; break; }
  }
  if (canMemo) settingMemoSet(exactGrayMemo, data, {off: memoOffset(data), len: memoByteLen(data), width, height, value: gray, at, view: data});
  return gray;
}

export const UPLOAD_HIGH = 85;
const BUTTER_RAMP = 5;
const butterTables = /* @__PURE__ */ (() => (typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true)
  && !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_BUTTER_TABLES === false))();
const lumaLow = /* @__PURE__ */ (() => butterTables && !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_LUMA_LOW === false))();
const BUSY_FLAT = 0.06;
export const chromaScale = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)
  && globalThis.__RAPIER_JXL_CHROMA_SCALE === false);
const CX_RAD = 0.24, CB_RAD = 0.42;
const makeUploadTune = (LOW_Y, MID_Y, cxRad, cbRad = 0) => (c, k, q) => {
  const base = V6.tune(c, k);
  if (q <= 50) return base;
  const kx = k & 7, ky = k >> 3, is90 = q >= UPLOAD_HIGH, butter = is90 && butterTables ? Math.min(1, (q - UPLOAD_HIGH) / BUTTER_RAMP) : 0;
  const mix = (from, to) => from + (to - from) * butter;
  const [lx, ly, lb] = is90 ? [mix(0.64, 1), mix(0.60, LOW_Y), mix(0.60, 1)] : [0.58, 0.58, 0.54];
  const b2 = is90 ? mix(0.78, 1) : 0.68;
  const low = k && kx < 2 && ky < 2 ? [lx, ly, lb][c]
    : c === 2 && k && kx < 3 && ky < 3 ? b2 : 1;
  const scale = q < 70 ? 1 + (low - 1) * (q - 50) / 20 : low;
  const r = Math.sqrt((kx * kx + ky * ky) / 98);
  const rad = c === 2 ? cbRad : cxRad;
  const hiSlope = c === 1 ? 0.04 : rad && (kx >= 3 || ky >= 3) ? mix(0.06, rad) : 0.06;
  const hi = is90 && k && (kx >= 2 || ky >= 2) ? 1 + hiSlope * r : 1;
  const luma = c === 1 && k && (kx >= 2 || ky >= 2) ? mix(1, 0.85) * (kx < 4 && ky < 4 ? mix(1, MID_Y) : 1) : 1;
  return base * scale * hi * luma;
};
const uploadTuneOn = lumaLow ? makeUploadTune(0.75, 0.9, CX_RAD, CB_RAD) : makeUploadTune(1, 1, CX_RAD, CB_RAD);
const uploadTuneOff = lumaLow ? makeUploadTune(0.75, 0.9, 0) : makeUploadTune(1, 1, 0);
const uploadTune = chromaScale() ? uploadTuneOn : uploadTuneOff;
const busyTuneOn = lumaLow ? Object.assign(makeUploadTune(1, 1, CX_RAD, CB_RAD), {busy: true}) : uploadTuneOn;
const busyTuneOff = lumaLow ? Object.assign(makeUploadTune(1, 1, 0), {busy: true}) : uploadTuneOff;
export const UPLOAD_BUSY_TUNE = chromaScale() ? busyTuneOn : busyTuneOff;
export const uploadProfileTune = (kind, grain = true) => {
  const cs = chromaScale() && grainy(grain);
  return kind === 2 ? (cs ? busyTuneOn : busyTuneOff) : (cs ? uploadTuneOn : uploadTuneOff);
};
const makeLeanTune = cs => (c, k, q) => {
  const kx = k & 7, ky = k >> 3, is90 = q >= UPLOAD_HIGH;
  const butter = cs && is90 && butterTables ? Math.min(1, (q - UPLOAD_HIGH) / BUTTER_RAMP) : 0;
  const mix = (from, to) => from + (to - from) * butter;
  const [lx, ly, lb] = is90 ? [mix(0.64, 1), 0.60, mix(0.60, 1)] : [0.58, 0.58, 0.54];
  const low = k && kx < 2 && ky < 2 ? [lx, ly, lb][c] : c === 2 && k && kx < 3 && ky < 3 ? (is90 ? mix(0.78, 1) : 0.68) : 1;
  const r = Math.sqrt((kx * kx + ky * ky) / 98);
  const hiSlope = c === 1 ? 0.04 : (kx >= 3 || ky >= 3) ? mix(0.06, c === 2 ? CB_RAD : CX_RAD) : 0.06;
  const hi = is90 && k && (kx >= 2 || ky >= 2) ? 1 + hiSlope * r : 1;
  return V6.tune(c, k) * low * hi;
};
const leanTuneOn = makeLeanTune(true), leanTuneOff = makeLeanTune(false);
const measuredTuneOn = butterTables ? (c, k, q) => q >= UPLOAD_HIGH ? uploadTuneOn(c, k, q) : leanTuneOn(c, k, q) : leanTuneOn;
const measuredTuneOff = butterTables ? (c, k, q) => q >= UPLOAD_HIGH ? uploadTuneOff(c, k, q) : leanTuneOff(c, k, q) : leanTuneOff;
const keptMeasuredTuneOn = butterTables ? (c, k, q) => q >= UPLOAD_HIGH ? busyTuneOn(c, k, q) : leanTuneOn(c, k, q) : leanTuneOn;
const keptMeasuredTuneOff = butterTables ? (c, k, q) => q >= UPLOAD_HIGH ? busyTuneOff(c, k, q) : leanTuneOff(c, k, q) : leanTuneOff;
export const measuredUploadPicture = (picture, flat) => {
  const cs = chromaScale() && (picture.uploadGrain === undefined || grainy(picture.uploadGrain)), busy = !!picture.tune?.busy;
  return {...picture, dcRamp: [1.88, 1.50, 1.88],
    ...(!flat && {tune: busy ? (cs ? keptMeasuredTuneOn : keptMeasuredTuneOff) : (cs ? measuredTuneOn : measuredTuneOff)})};
};
const leanTune = chromaScale() ? leanTuneOn : leanTuneOff;
export const quantWeightsOn = () => butterTables &&
  !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_QUANT_WEIGHTS === false);
const coarseHfTune = baseFn => (c, k, q) => {
  const v = q >= UPLOAD_HIGH ? baseFn(c, k, q) : leanTune(c, k, q);
  if (!k || c !== 1 || q < UPLOAD_HIGH) return v;
  const kx = k & 7, ky = k >> 3, r = Math.sqrt((kx * kx + ky * ky) / 98);
  return v * Math.exp(0.25 * (r - 0.32));
};
const isoBlendTune = (c, k, q) => {
  if (!k || q < 70) return leanTune(c, k, q);
  const kx = k & 7, ky = k >> 3, r = Math.sqrt((kx * kx + ky * ky) / 98);
  const v6Mod = [1.3, 1, 1.675][c] * (1 + [0.45, 0.45, 0][c] * r) * (1 + [-0.15, 0.05, 0][c] * r * r);
  return (V6.tune(c, k) / v6Mod) * [0.88, 0.92, 1.15][c] * (kx < 2 && ky < 2 && c === 1 ? 0.82 : 1);
};
const QW_TUNES = /* @__PURE__ */ Object.freeze([
  (c, k, q) => q >= UPLOAD_HIGH ? uploadTune(c, k, q) : leanTune(c, k, q),
  coarseHfTune(uploadTune),
  coarseHfTune(UPLOAD_BUSY_TUNE),
  isoBlendTune,
]);
export const quantWeightTune = (family, busy) => family === 0 ? QW_TUNES[0]
  : family === 1 ? (busy ? QW_TUNES[2] : QW_TUNES[1])
  : family === 2 ? QW_TUNES[3] : null;
export const quantWeightBlockExtras = family => family === 2
  ? {compactDct8: true, dct8Bands: 6, tableBands: 4, largeTilt: 0.30} : null;
const plainGrayTunes = /* @__PURE__ */ new WeakMap();
export function plainGrayTune(base) {
  if (typeof base !== 'function') return base;
  let tuned = plainGrayTunes.get(base);
  if (!tuned) {
    tuned = (c, k, q) => {
      const v = base(c, k, q);
      if (c !== 1 || !k) return v;
      const r = Math.sqrt(((k & 7) * (k & 7) + (k >> 3) * (k >> 3)) / 98);
      return v / Math.sqrt((1 + 0.45 * r) * (1 + 0.05 * r * r));
    };
    if (base.busy) tuned.busy = true;
    plainGrayTunes.set(base, tuned);
  }
  return tuned;
}
const UPLOAD_DEADZONE = [0.68, 0.72, 0.455, 0.545, 0.50, 0.56];
const GAB_90 = butterTables ? [0.115169525, 0.061248592] : [0.075, 0.028];
export const UPLOAD_GAB_90 = {...GABORISH.gaborish, iterations: 2, boost: 1.4, weights: [GAB_90, GAB_90, GAB_90]};
const GAB_95 = [GAB_90[0] * 0.6, GAB_90[1] * 0.6];
export const UPLOAD_GAB_95 = /* @__PURE__ */ Object.freeze({...GABORISH.gaborish, iterations: 2, boost: 1.24, weights: Object.freeze([GAB_95, GAB_95, GAB_95])});
const GAB_92 = [GAB_90[0] * 0.5, GAB_90[1] * 0.5];
export const UPLOAD_GAB_92 = /* @__PURE__ */ Object.freeze({...GABORISH.gaborish, iterations: 2, boost: 1.18, weights: Object.freeze([GAB_92, GAB_92, GAB_92])});
export const highQFilterTaper = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)
  && globalThis.__RAPIER_JXL_HIGHQ_FILTER_TAPER === false);
export const highQSmallBlocks = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)
  && globalThis.__RAPIER_JXL_HIGHQ_SMALL_BLOCKS === false);
export const highQMode = (intent, data, width, height) => {
  if (!highQFilterTaper() || !(intent >= 0.95 - 1e-9)) return 0;
  const mode = intent >= 0.97 - 1e-9 ? 2 : 1;
  if (data && width > 2 && height > 2) {
    const {flatShare, curvature, sharpShare} = grainSample(data, width, height);
    if (!(curvature >= 0.6 && sharpShare >= 0.015 && flatShare >= 0.01)) return 0;
    if (mode === 1 && sharpShare < 0.04) return 0;
  }
  return mode;
};
export const highQMeasuredPicture = (picture, quality, mode = 0, flat = false) => {
  if (!highQFilterTaper() || !mode || !(quality >= UPLOAD_HIGH)) return picture;
  if (mode >= 2) return {...picture, epfScale: 0, highQEpf: true, gaborish: flat ? null : UPLOAD_GAB_92};
  return {...picture, epfScale: 0, highQEpf: true, gaborish: UPLOAD_GAB_95};
};
export const UPLOAD_PICTURE = {...V6, ...GABORISH, deadzone: UPLOAD_DEADZONE, cflScale: 0.75, tune: uploadTune,
  calibrationRow: 'upload', gaborish: {...GABORISH.gaborish, iterations: 2, boost: 1.6}, fastGaborish: true};
export const UPLOAD_FLAT_PICTURE = {...UPLOAD_PICTURE, deadzone: V6.deadzone, cflScale: V6.cflScale, tune: V6.tune, calibrationRow: false};
export const uploadFlat = (data, width, height) => sharedFlatSamples(data, width, height) > 32;
const FINE_HIGH_Q = [0.7, 0.7], FINE_SIX = [0.65, 0.7], FINE_FROM = 85;
const fineTunes = /* @__PURE__ */ new WeakMap();
export const fineChroma = (tune, [fx, fb] = FINE_SIX) => {
  if (typeof tune !== 'function') return tune;
  let fine = fineTunes.get(tune);
  if (!fine) {
    fine = Object.assign((c, k, q) => tune(c, k, q) * (q > FINE_FROM ? (c === 0 ? fx : c === 2 ? fb : 1) : 1), {...(tune.busy && {busy: true})});
    fineTunes.set(tune, fine);
  }
  return fine;
};
export const HIGH_Q_PICTURE = /* @__PURE__ */ ({...V6, tune: fineChroma(V6.tune, FINE_HIGH_Q), gaborish: UPLOAD_GAB_90, fastGaborish: true});
export const uploadBandPicture = (flat, grain, quality, highQ = false) => {
  if (flat) return UPLOAD_FLAT_PICTURE;
  if (highQ) return HIGH_Q_PICTURE;
  const g = grainy(grain), cs = chromaScale() && g, busy = grain === 2 || grain === 4 || grain === 5;
  return {
    ...UPLOAD_PICTURE, uploadGrain: grainOf(grain),
    tune: busy ? (cs ? busyTuneOn : busyTuneOff) : (cs ? uploadTuneOn : uploadTuneOff),
    epfScale: quality >= UPLOAD_HIGH ? (g ? 1.0 : 1.5) : (g ? 1.5 : 2.0),
    gaborish: quality >= UPLOAD_HIGH ? UPLOAD_GAB_90 : UPLOAD_PICTURE.gaborish,
  };
};
export const uploadGrain = (data, width, height, effort) => !uploadFlat(data, width, height) && grainLevel(data, width, height, effort);
export const uploadPicture = (data, width, height, quality, highQ = false, effort) =>
  uploadBandPicture(uploadFlat(data, width, height), grainLevel(data, width, height, effort), quality, highQ);
export const SMALL_PIXELS = 1 << 20;
export const LUMA_LOW_MIN_PIXELS = 2e6;
export const SMALL_CLUSTERS = {maxClusters: 64, newClusterCost: 100, seeds: 64, passes: 1, mapLz: false};
export const UPLOAD_CLUSTERS = {maxClusters: 64, newClusterCost: 85, seeds: 128, passes: 1, switchCost: 5, mapLz: true};
const wide32Blocks = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_WIDE32_BLOCKS === true;
export function smoothTileLayout(width, height) {
  const bw = Math.ceil(width / 8), bh = Math.ceil(height / 8), covered = new Uint8Array(bw * bh), out = [];
  const mark = (bx, by, w, h, id) => {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) covered[(by + dy) * bw + bx + dx] = 1;
    out.push({id, bx, by});
  };
  for (let by = 0; by + 4 <= bh; by += 4) for (let bx = 0; bx + 4 <= bw; bx += 4) mark(bx, by, 4, 4, 5);
  for (let by = 0; by + 2 <= bh; by += 2) for (let bx = 0; bx + 2 <= bw; bx += 2)
    if (!covered[by * bw + bx] && !covered[by * bw + bx + 1] && !covered[(by + 1) * bw + bx] && !covered[(by + 1) * bw + bx + 1]) mark(bx, by, 2, 2, 4);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) if (!covered[by * bw + bx]) out.push({id: 0, bx, by});
  return out.sort((a, b) => (a.by - b.by) || (a.bx - b.bx));
}
export const blockSearchOptions = (data, width, height, deadzone = v6For(width, height).deadzone) => ({perceptual: true, deadzone,
  ids: [4, 5, 6, 7, 3, 12, 13, ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && wide32Blocks() && width * height >= SMALL_PIXELS ? [10, 11] : [])], model: 'simple', rate: [1.0, 3, 2, 0.6], lambda: 0.28, sizeScale: 1});
export const chromaParity = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)
  && globalThis.__RAPIER_JXL_CHROMA_PARITY === false);
export const chromaDzMode = (grain = true, flat = false, intent = 0.9) => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)
  && globalThis.__RAPIER_JXL_CHROMA_DZ === false) ? (!flat && calmPhoto(grain) && !(intent > 0.95 + 1e-9) ? 3 : 2) : true;

export const edgeColorOn = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)
  && globalThis.__RAPIER_JXL_EDGE_COLOR === false);
export const SMALL_EDGE_CHROMA = /* @__PURE__ */ Object.freeze([0.36, 0.26]);
export const GRAPHIC_EDGE_CHROMA = /* @__PURE__ */ Object.freeze([0.34, 0.24]);
export const SUB98_EDGE_CHROMA = /* @__PURE__ */ Object.freeze([0.36, 0.26, 3]);
export const SUB98_GRAPHIC_CHROMA = /* @__PURE__ */ Object.freeze([0.34, 0.24, 3]);
export const CANOPY_EDGE_CHROMA = /* @__PURE__ */ Object.freeze([0.57, 0.59, 2]);
let _ecTables = null;
function ecTables() {
  if (_ecTables) return _ecTables;
  const cbrt = v => {
    let r = Math.sqrt(Math.sqrt(v));
    for (let i = 0; i < 7; i++) r = (2 * r + v / (r * r)) / 3;
    return r;
  };
  const lin = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    if (i <= 10) { lin[i] = Math.round((v / 12.92) * 262144); continue; }
    const b = (v + 0.055) / 1.055, sq = b * b;
    let f = Math.sqrt(Math.sqrt(sq));
    for (let n = 0; n < 12; n++) f = (4 * f + sq / (f * f * f * f)) / 5;
    lin[i] = Math.round(sq * f * 262144);
  }
  const bias = 0.0037930732552754493, rb = cbrt(bias);
  const root = new Int32Array(4098);
  for (let k = 0; k <= 4096; k++) root[k] = Math.round((cbrt((k * 64) / 262144 + bias) - rb) * 255 * 64);
  const cube = new Int32Array(2049);
  for (let k = 0; k <= 2048; k++) {
    const o = (k * 16) / (255 * 64) + rb;
    cube[k] = Math.max(0, Math.min(393216, Math.round((o * o * o - bias) * 262144)));
  }
  const srgb = new Uint8Array(1025);
  for (let k = 0, s = 0; k <= 1024; k++) {
    const target = k << 8;
    while (s < 255 && (lin[s] + lin[s + 1]) <= target * 2) s++;
    srgb[k] = s;
  }
  return _ecTables = {lin, root, cube, srgb};
}
export function measureColorEdges(data, width, height) {
  if (width < 16 || height < 16) return null;
  const canMemo = inCall() && data && typeof data === 'object' && !journalFact(data, JOIN);
  let hash = null;
  if (canMemo) {
    const hit = settingMemoGet(colorEdgesMemo, data, width, height);
    if (hit && hit.view === data) return hit.value;
    if (hit) { hash = memoHash(data); if (hit.h0 === hash[0] && hit.h1 === hash[1]) return hit.value; }
  }
  const value = measureColorEdgesInner(data, width, height);
  if (canMemo) { hash ??= memoHash(data); settingMemoSet(colorEdgesMemo, data, {off: memoOffset(data), len: memoByteLen(data), width, height, h0: hash[0], h1: hash[1], view: data, value}); }
  return value;
}
function ecFillRect(data, width, gx0, gy0, bufX, bufY, bufB, lin, root, yA, yB, xA, xB, step) {
  const tileW = 70, pStep = step << 2;
  for (let ly = yA; ly <= yB; ly += step) {
    let p = ((gy0 + ly) * width + gx0 + xA) * 4;
    const row = ly * tileW;
    for (let lx = xA; lx <= xB; lx += step, p += pStep) {
      const idx = row + lx;
      if (bufY[idx] >= 0) continue;
      const lr = lin[data[p]], lg = lin[data[p + 1]], lb = lin[data[p + 2]];
      let v = (1229 * lr + 2548 * lg + 319 * lb + 2048) >> 12;
      let c = v <= 0 ? 0 : v >= 262144 ? 262144 : v, i = c >>> 6;
      const l = root[i] + (((root[i + 1] - root[i]) * (c & 63) + 32) >> 6);
      v = (942 * lr + 2834 * lg + 319 * lb + 2048) >> 12;
      c = v <= 0 ? 0 : v >= 262144 ? 262144 : v; i = c >>> 6;
      const m = root[i] + (((root[i + 1] - root[i]) * (c & 63) + 32) >> 6);
      v = (997 * lr + 839 * lg + 2260 * lb + 2048) >> 12;
      c = v <= 0 ? 0 : v >= 262144 ? 262144 : v; i = c >>> 6;
      const s = root[i] + (((root[i + 1] - root[i]) * (c & 63) + 32) >> 6);
      const yv = (l + m) >> 1;
      bufX[idx] = (l - m) >> 1; bufY[idx] = yv; bufB[idx] = s - yv;
    }
  }
}
function ecCanopyPeak(data, width, bx, by, fx, fb, lin, root, cube, srgb, blkX, blkY, blkB) {
  let sumX = 0, sumY = 0, sumB = 0;
  for (let dy = 0; dy < 8; dy++) {
    let p = ((by * 8 + dy) * width + bx * 8) * 4;
    const r0 = dy << 3;
    for (let dx = 0; dx < 8; dx++, p += 4) {
      const lr = lin[data[p]], lg = lin[data[p + 1]], lb = lin[data[p + 2]];
      let v = (1229 * lr + 2548 * lg + 319 * lb + 2048) >> 12;
      let c = v <= 0 ? 0 : v >= 262144 ? 262144 : v, i = c >>> 6;
      const l = root[i] + (((root[i + 1] - root[i]) * (c & 63) + 32) >> 6);
      v = (942 * lr + 2834 * lg + 319 * lb + 2048) >> 12;
      c = v <= 0 ? 0 : v >= 262144 ? 262144 : v; i = c >>> 6;
      const m = root[i] + (((root[i + 1] - root[i]) * (c & 63) + 32) >> 6);
      v = (997 * lr + 839 * lg + 2260 * lb + 2048) >> 12;
      c = v <= 0 ? 0 : v >= 262144 ? 262144 : v; i = c >>> 6;
      const s = root[i] + (((root[i + 1] - root[i]) * (c & 63) + 32) >> 6);
      const xv = (l - m) >> 1, yv = (l + m) >> 1, bv = s - yv;
      blkX[r0 + dx] = xv; blkY[r0 + dx] = yv; blkB[r0 + dx] = bv;
      sumX += xv; sumY += yv; sumB += bv;
    }
  }
  const mX = sumX >> 6, mY = sumY >> 6, mB = sumB >> 6;
  let sxU = 0, sxV = 0, sbU = 0, sbV = 0;
  for (let dy = 0; dy < 8; dy++) {
    const cy = 2 * dy - 7, r0 = dy << 3;
    for (let dx = 0; dx < 8; dx++) {
      const cx = 2 * dx - 7, dyv = blkY[r0 + dx] - mY;
      const rx = (blkX[r0 + dx] - mX) - ((fx * dyv) >> 7);
      const rb = (blkB[r0 + dx] - mB) - ((fb * dyv) >> 7);
      sxU += rx * cx; sxV += rx * cy; sbU += rb * cx; sbV += rb * cy;
    }
  }
  let peakCe2 = 0;
  for (let dy = 0; dy < 8; dy++) {
    const cy = 2 * dy - 7, r0 = dy << 3;
    let p = ((by * 8 + dy) * width + bx * 8) * 4;
    for (let dx = 0; dx < 8; dx++, p += 4) {
      const cx = 2 * dx - 7, yv = blkY[r0 + dx], dyv = yv - mY;
      const xHat = mX + ((fx * dyv) >> 7) + ((sxU * cx + sxV * cy) / 1344 | 0);
      const bHat = mB + ((fb * dyv) >> 7) + ((sbU * cx + sbV * cy) / 1344 | 0);
      let q = yv + xHat, c = q <= 0 ? 0 : q >= 32768 ? 32768 : q, idx = c >>> 4;
      const L = cube[idx] + (((cube[idx + 1] - cube[idx]) * (c & 15) + 8) >> 4);
      q = yv - xHat; c = q <= 0 ? 0 : q >= 32768 ? 32768 : q; idx = c >>> 4;
      const M = cube[idx] + (((cube[idx + 1] - cube[idx]) * (c & 15) + 8) >> 4);
      q = yv + bHat; c = q <= 0 ? 0 : q >= 32768 ? 32768 : q; idx = c >>> 4;
      const S = cube[idx] + (((cube[idx + 1] - cube[idx]) * (c & 15) + 8) >> 4);
      let l = (45185 * L - 40415 * M - 674 * S + 2048) >> 12;
      const rH = srgb[l <= 0 ? 0 : l >= 262144 ? 1024 : (l + 128) >>> 8];
      l = (-13329 * L + 18099 * M - 674 * S + 2048) >> 12;
      const gH = srgb[l <= 0 ? 0 : l >= 262144 ? 1024 : (l + 128) >>> 8];
      l = (-14987 * L + 11112 * M + 7971 * S + 2048) >> 12;
      const bH = srgb[l <= 0 ? 0 : l >= 262144 ? 1024 : (l + 128) >>> 8];
      const dr = rH - data[p], dg = gH - data[p + 1], db = bH - data[p + 2];
      const s3 = dr + dg + db, ce2 = 3 * (dr * dr + dg * dg + db * db) - s3 * s3;
      if (ce2 > peakCe2) peakCe2 = ce2;
    }
  }
  return peakCe2;
}
function measureColorEdgesInner(data, width, height) {
  const stride = (width + 7) >> 3, rows = (height + 7) >> 3, total = stride * rows;
  const tw = (stride + 7) >> 3, th = (rows + 7) >> 3;
  const candToe = new Uint16Array(total), candMinLo = new Uint8Array(total).fill(255), candTile = new Uint8Array(tw * th);
  let nCand = 0, spanSum = 0, spanCnt = 0, flatCells = 0;
  for (let by = 0; by < rows; by++) {
    const y0 = by > 0 ? by * 8 - 1 : 0, y1 = by * 8 + 8 < height ? by * 8 + 8 : height - 1;
    for (let bx = 0; bx < stride; bx++) {
      const x0 = bx > 0 ? bx * 8 - 1 : 0, x1 = bx * 8 + 8 < width ? bx * 8 + 8 : width - 1;
      let maxSpan = 0, rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
      for (let y = y0; y <= y1; y++) {
        let p = (y * width + x0) * 4;
        for (let x = x0; x <= x1; x++, p += 4) {
          const r = data[p], g = data[p + 1], b = data[p + 2];
          if (r < rMin) rMin = r; if (r > rMax) rMax = r;
          if (g < gMin) gMin = g; if (g > gMax) gMax = g;
          if (b < bMin) bMin = b; if (b > bMax) bMax = b;
          const hi = r > g ? (r > b ? r : b) : (g > b ? g : b);
          const lo = r < g ? (r < b ? r : b) : (g < b ? g : b);
          const sp = hi - lo;
          if (sp > maxSpan) maxSpan = sp;
        }
      }
      spanSum += maxSpan; spanCnt++;
      if (rMax - rMin <= 4 && gMax - gMin <= 4 && bMax - bMin <= 4) flatCells++;
      if (maxSpan >= 96 && (rMax - rMin >= 32 || gMax - gMin >= 32 || bMax - bMin >= 32)) {
        let maxToe = 0, minLo = 255;
        for (let y = y0; y <= y1; y++) {
          let p = (y * width + x0) * 4;
          for (let x = x0; x <= x1; x++, p += 4) {
            const r = data[p], g = data[p + 1], b = data[p + 2];
            const hi = r > g ? (r > b ? r : b) : (g > b ? g : b);
            const lo = r < g ? (r < b ? r : b) : (g < b ? g : b);
            const sp = hi - lo;
            if (lo < minLo) minLo = lo;
            if (maxToe < 580 && (sp << 6) >= (maxToe + 1) * (lo + 20)) {
              const ts = ((sp << 6) / (lo + 20)) | 0;
              maxToe = ts > 580 ? 580 : ts;
            }
          }
        }
        const ci = by * stride + bx;
        candToe[ci] = maxToe;
        candMinLo[ci] = minLo;
        candTile[(by >> 3) * tw + (bx >> 3)] = 1;
        nCand++;
      }
    }
  }
  if (nCand < 8) return null;
  const meanCellSpan = spanSum / Math.max(1, spanCnt);
  const highChromaGraphic = meanCellSpan >= 85 && total <= 4096;
  const mayCanopy = !highChromaGraphic && flatCells * 5 < total;
  const {lin, root, cube, srgb} = ecTables();
  const tileW = 70;
  let ts = inCall() ? ecTileScratch : null;
  if (!ts) {
    ts = {bufX: new Int16Array(tileW * tileW), bufY: new Int16Array(tileW * tileW), bufB: new Int16Array(tileW * tileW)};
    if (inCall()) ecTileScratch = ts;
  }
  const {bufX, bufY, bufB} = ts;
  const hits = [], canopyCands = mayCanopy ? [] : null;
  let skyTwigCount = 0;
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      if (!candTile[ty * tw + tx]) continue;
      const gx0 = Math.max(0, tx * 64 - 2), gy0 = Math.max(0, ty * 64 - 2);
      const gx1 = Math.min(width - 1, tx * 64 + 66), gy1 = Math.min(height - 1, ty * 64 + 66);
      const gw = gx1 - gx0 + 1, gh = gy1 - gy0 + 1;
      bufY.fill(-1, 0, gh * tileW);
      const cy0 = ty * 64 - gy0, cx0 = tx * 64 - gx0;
      const cy1 = Math.min(height, ty * 64 + 64) - gy0, cx1 = Math.min(width, tx * 64 + 64) - gx0;
      if (cy0 < cy1 - 2 && cx0 < cx1 - 2) ecFillRect(data, width, gx0, gy0, bufX, bufY, bufB, lin, root, cy0, cy1 - 1, cx0, cx1 - 1, 2);
      let yy = 0, yx = 0, yb = 0;
      for (let ly = cy0; ly < cy1 - 2; ly += 2) {
        const r0 = ly * tileW, r2 = (ly + 2) * tileW;
        for (let lx = cx0; lx < cx1 - 2; lx += 2) {
          const dy1 = bufY[r0 + lx + 2] - bufY[r0 + lx], dx1 = bufX[r0 + lx + 2] - bufX[r0 + lx], db1 = bufB[r0 + lx + 2] - bufB[r0 + lx];
          const dy2 = bufY[r2 + lx] - bufY[r0 + lx], dx2 = bufX[r2 + lx] - bufX[r0 + lx], db2 = bufB[r2 + lx] - bufB[r0 + lx];
          yy += (dy1 * dy1 + dy2 * dy2) >> 6; yx += (dy1 * dx1 + dy2 * dx2) >> 6; yb += (dy1 * db1 + dy2 * db2) >> 6;
        }
      }
      const denom = yy + 4096;
      const fx = Math.max(-192, Math.min(192, Math.trunc((yx * 96) / denom)));
      const fb = Math.max(-192, Math.min(192, Math.trunc((yb * 96) / denom)));
      const byEnd = Math.min(rows, ty * 8 + 8), bxEnd = Math.min(stride, tx * 8 + 8);
      for (let by = ty * 8; by < byEnd; by++) {
        for (let bx = tx * 8; bx < bxEnd; bx++) {
          const ci = by * stride + bx, toe = candToe[ci];
          if (!toe) continue;
          const py0 = Math.max(0, by * 8 - 1) - gy0, py1 = Math.min(height - 1, by * 8 + 8) - gy0;
          const px0 = Math.max(0, bx * 8 - 1) - gx0, px1 = Math.min(width - 1, bx * 8 + 8) - gx0;
          ecFillRect(data, width, gx0, gy0, bufX, bufY, bufB, lin, root, py0, py1, px0, px1, 1);
          let maxCh = 0, hasSat = false, minY = 32767, maxY = 0, minB = 32767, maxB = -32767, whiteN = 0, darkN = 0, skyN = 0, hiSkyN = 0, sampleN = 0;
          for (let ly = py0; ly <= py1; ly++) {
            const row = ly * tileW;
            for (let lx = px0; lx <= px1; lx++) {
              sampleN++;
              const xv = bufX[row + lx], yv = bufY[row + lx], bv = bufB[row + lx];
              const ch = 12 * (xv < 0 ? -xv : xv) + (bv < 0 ? -bv : bv);
              if (yv < minY) minY = yv; if (yv > maxY) maxY = yv;
              if (bv < minB) minB = bv; if (bv > maxB) maxB = bv;
              if (ch > maxCh) maxCh = ch;
              if (!hasSat && (ch << 8) >= 64 * (yv + 2048)) hasSat = true;
              if (yv >= 13600 && ch <= 320) whiteN++;
              if (yv <= 2600 && ch <= 520) darkN++;
              if (bv >= 650 && xv <= 10) { skyN++; if (bv >= 1600) hiSkyN++; }
            }
          }
          if (hiSkyN >= 3 && minB <= 450 && maxB - minB >= 2000 && maxY - minY >= 3200) skyTwigCount++;
          if (mayCanopy && bx * 8 + 8 <= width && by * 8 + 8 <= height && (maxB - minB >= 1400 || maxCh >= 2150)) {
            canopyCands.push(bx, by, ci, fx, fb);
          }
          if (maxCh < 2150 || !hasSat) continue;
          if (whiteN * 4 >= sampleN && maxCh < 4800) continue;
          if (darkN * 3 >= sampleN && skyN * 4 < sampleN) continue;
          ecFillRect(data, width, gx0, gy0, bufX, bufY, bufB, lin, root, py0 > 0 ? py0 - 1 : 0, py1 + 2 < gh ? py1 + 2 : gh - 1, px0 > 0 ? px0 - 1 : 0, px1 + 2 < gw ? px1 + 2 : gw - 1, 1);
          let top1 = 0, top2 = 0, top3 = 0, lTop1 = 0, lTop2 = 0, lTop3 = 0;
          for (let ly = py0; ly <= py1; ly++) {
            const rM = Math.max(0, ly - 1) * tileW, row = ly * tileW, rP = Math.min(gh - 1, ly + 1) * tileW, r2 = Math.min(gh - 1, ly + 2) * tileW;
            for (let lx = px0; lx <= px1; lx++) {
              const lxM = Math.max(0, lx - 1), lxP = Math.min(gw - 1, lx + 1), lx2 = Math.min(gw - 1, lx + 2);
              const i0 = row + lx, xv = bufX[i0], yv = bufY[i0], bv = bufB[i0];
              const dyH2 = bufY[row + lx2] - yv, sH2 = 9 * Math.abs((bufX[row + lx2] - xv) - ((fx * dyH2) >> 7)) + Math.abs((bufB[row + lx2] - bv) - ((fb * dyH2) >> 7));
              const dyV2 = bufY[r2 + lx] - yv,   sV2 = 9 * Math.abs((bufX[r2 + lx] - xv) - ((fx * dyV2) >> 7)) + Math.abs((bufB[r2 + lx] - bv) - ((fb * dyV2) >> 7));
              const bs = Math.max(sH2, sV2);
              if (bs > top3) { if (bs > top1) { top3 = top2; top2 = top1; top1 = bs; } else if (bs > top2) { top3 = top2; top2 = bs; } else top3 = bs; }
              const dyLH = bufY[row + lxP] + bufY[row + lxM] - 2 * yv;
              const lH = 9 * Math.abs((bufX[row + lxP] + bufX[row + lxM] - 2 * xv) - ((fx * dyLH) >> 7)) + Math.abs((bufB[row + lxP] + bufB[row + lxM] - 2 * bv) - ((fb * dyLH) >> 7));
              const dyLV = bufY[rP + lx] + bufY[rM + lx] - 2 * yv;
              const lV = 9 * Math.abs((bufX[rP + lx] + bufX[rM + lx] - 2 * xv) - ((fx * dyLV) >> 7)) + Math.abs((bufB[rP + lx] + bufB[rM + lx] - 2 * bv) - ((fb * dyLV) >> 7));
              const bl = Math.max(lH, lV);
              if (bl > lTop3) { if (bl > lTop1) { lTop3 = lTop2; lTop2 = lTop1; lTop1 = bl; } else if (bl > lTop2) { lTop3 = lTop2; lTop2 = bl; } else lTop3 = bl; }
            }
          }
          const stepRisk = (top3 * (toe + 64)) >> 8;
          const skyTwig = skyN * 4 >= sampleN && minY <= 5200 && (maxY - minY > 2600);
          if (skyTwig && candMinLo[ci] > 28) continue;
          const req = skyTwig ? 1750 : 1050;
          if (top3 >= 450 && lTop3 >= 145 && stepRisk >= req) hits.push([stepRisk, ci]);
        }
      }
    }
  }
  const denseCanopy = mayCanopy && skyTwigCount * 6 >= total;
  if (denseCanopy && canopyCands.length >= 80) {
    const canopyCells = [];
    const blkX = bufX.subarray(0, 64), blkY = bufY.subarray(0, 64), blkB = bufB.subarray(0, 64);
    for (let k = 0; k < canopyCands.length; k += 5) {
      const peakCe2 = ecCanopyPeak(data, width, canopyCands[k], canopyCands[k + 1], canopyCands[k + 3], canopyCands[k + 4], lin, root, cube, srgb, blkX, blkY, blkB);
      if (peakCe2 >= 2400) canopyCells.push([peakCe2, canopyCands[k + 2]]);
    }
    if (canopyCells.length >= 16) {
      canopyCells.sort((a, b) => (b[0] - a[0]) || (a[1] - b[1]));
      hits.sort((a, b) => (b[0] - a[0]) || (a[1] - b[1]));
      const fineCap = Math.min(canopyCells.length, Math.max(16, Math.ceil(total * 0.0091)));
      const mask = new Uint8Array(total);
      let active = 0;
      for (let i = 0; i < fineCap; i++) {
        const ci = canopyCells[i][1];
        if (!mask[ci]) { mask[ci] = 2; active++; }
      }
      const hitCap = Math.min(hits.length, 96);
      for (let i = 0; i < hitCap; i++) {
        const ci = hits[i][1];
        if (!mask[ci]) { mask[ci] = 2; active++; }
      }
      return {mask, active, total, share: active / total, graphic: false, canopy: true};
    }
  }
  if (hits.length < 8 || hits.length * 360 < total) return null;
  const cap = highChromaGraphic ? Math.ceil(total * 0.16) : Math.min(96, Math.max(16, Math.floor(total * 0.008)));
  if (hits.length > cap) {
    hits.sort((a, b) => (b[0] - a[0]) || (a[1] - b[1]));
    hits.length = cap;
  }
  const mask = new Uint8Array(total);
  for (let i = 0; i < hits.length; i++) mask[hits[i][1]] = 1;
  return {mask, active: hits.length, total, share: hits.length / total, graphic: highChromaGraphic, canopy: false};
}

export const v6Trace = typeof __RAPIER_JXL_PROBES__ === 'undefined' ? label => { const t = globalThis.__jxlTrace; if (t) t.push([label, performance.now()]); } : () => {};
