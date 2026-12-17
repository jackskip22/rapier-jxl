// SPDX-License-Identifier: MIT
import {memoryPlan} from './memory-plan.mjs';
import {retainsWhole, WHOLE_BYTES, BANDED_BYTES, ONE_PLANE_BYTES, BAND_CACHE_BYTES, COMPACT_WHOLE, bandRetainCap, smallHost} from './memory-device.mjs';
import {fault} from './fault.mjs';
import {onCallEnd, onTransientDrop, dropTransientPools, inCall} from './call-scope.mjs';
import {shrinkSharedKernels, allocPlaneTrio, arenaHandle, allocArena, arenaHolder, kernelInstance, markArena, releaseArena, arenaTop} from './kernel-runtime.mjs';
import {complete} from './bits.mjs';
import {photoXYBSteps, gaborishPlanes} from './photo-xyb.mjs';
import {photoXYBBands, photoXYBBand, appendPhotoBand, PHOTO_BAND_MARGIN} from './photo-bands.mjs';
import {offloading} from './offload.mjs';
import {journaling} from './step-journal.mjs';
import {fineChroma, v6For, GABORISH, uploadFlat, uploadGrain, uploadBandPicture, measuredUploadPicture, highQMeasuredPicture, quantWeightsOn, quantWeightTune, singleGroup, smallPictures, SPLIT_SMALL_DC, exactGray, plainGrayTune} from './photo-v6-settings.mjs';

const JOURNAL_JOIN = /* @__PURE__ */ Symbol.for('rapier-jxl.journal.join');
export const admitV6Memory = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)
  ? (rgba, width, height) => ({known: false, fits: false, dct: false, banded: width * height > 524288})
  : function admitV6Memory(rgba, width, height, memory) {
      const inputBytes = rgba[JOURNAL_JOIN] ? rgba.byteLength : rgba.buffer?.byteLength ?? rgba.byteLength;
      if (memory?.inputBytes !== undefined && memory.inputBytes < inputBytes) throw fault('JXL_MEMORY', 'inputBytes: below retained input');
      const plan = memoryPlan(width * height, {...memory, inputBytes: memory?.inputBytes ?? inputBytes, width, height});
      if (plan.known && !plan.fits) throw fault('JXL_MEMORY', 'over memory reservation');
      return plan;
    };

export function prepareV6(rgba, width, height, color = {}, memory = {}, {banded = false, upload = false, smallest = false, effort, highQ = 0, fine = false} = {}) {
  const plan = admitV6Memory(rgba, width, height, memory), cache = plan.dct, whole = !(banded && plan.banded);
  const retain = !whole && !plan.known && (!bandRetainCap() || width * height <= COMPACT_WHOLE) && retainsWhole(width * height, BANDED_BYTES - WHOLE_BYTES + 2 * ONE_PLANE_BYTES + BAND_CACHE_BYTES);
  let wholePre;
  const prepared = {rgba, width, height, color, memory: plan,
    get pre() { if (whole && wholePre === undefined) wholePre = prePlanes(prepared, v6Options(prepared, 75)); return wholePre ?? null; },
    set pre(value) { wholePre = value; },
    whole, retain, pres: new Map(), upload, smallest, effort, highQ, fine, dct: whole && cache ? {} : null, dctPlain: cache ? {} : null};
  if (retain && !color?.transform && journaling()) {
    const held = journalPlanes;
    if (held && held.width === width && held.height === height && held.upload === upload && held.effort === effort && held.highQ === highQ && held.fine === fine && sameBytes(held.rgba, rgba)) prepared.pres = held.pres;
    else journalPlanes = {rgba: rgba.slice(), width, height, upload, effort, highQ, fine, pres: prepared.pres};
  }
  return prepared;
}
let journalPlanes = null;
const sameBytes = (a, b) => {
  if (a.length !== b.length) return false;
  const words = a.length >> 2, x = new Uint32Array(a.buffer, a.byteOffset, words), y = b.byteOffset % 4 ? null : new Uint32Array(b.buffer, b.byteOffset, words);
  if (y) { for (let i = 0; i < words; i++) if (x[i] !== y[i]) return false; }
  else for (let i = 0; i < words * 4; i++) if (a[i] !== b[i]) return false;
  for (let i = words * 4; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

export const v6Options = function v6Options(prepared, quality) {
      if ((false) || !prepared.upload) return {...v6For(prepared.width, prepared.height), ...GABORISH, ...prepared.color};
      const {rgba, width, height} = prepared;
      prepared.facts ??= {flat: uploadFlat(rgba, width, height), grain: uploadGrain(rgba, width, height, prepared.effort),
        gray: !prepared.color?.transform && (prepared.color?.space ?? 'srgb') === 'srgb' && exactGray(rgba, width, height)};
      if (prepared.smallest && quality < 70) prepared.usedSmallest = true;
      const band = uploadBandPicture(prepared.facts.flat, prepared.facts.grain, quality);
      let {fastGaborish, uploadGrain: _, ...picture} = highQMeasuredPicture(prepared.smallest ? measuredUploadPicture(band, prepared.facts.flat) : band, quality, prepared.highQ, prepared.facts.flat);
      if (prepared.fine && (prepared.effort === 5 || prepared.effort === 6)) picture = {...picture, tune: fineChroma(picture.tune)};
      if (prepared.plainGray) picture = {...picture, gaborish: null, ...(prepared.plainGray === true && {tune: plainGrayTune(picture.tune)})};
      if (prepared.smallest && !prepared.facts.flat && prepared.quantFamily !== undefined && quantWeightsOn()) {
        const qwTune = quantWeightTune(prepared.quantFamily, !!band.tune?.busy);
        if (qwTune) picture = {...picture, tune: qwTune};
      }
      const smallDc = smallPictures() && singleGroup(width, height) && quality >= SPLIT_SMALL_DC;
      return {...picture, ...(smallDc && {smallDc: true, adaptiveLF: true}), ...(prepared.facts.gray && {exactGray: true}), ...prepared.color};
    };
let bandPlaneWeak = null, deadBandHolder = null;
const bandRegions = new WeakMap(), liveBandRegions = new Set(), deadBandRegions = [];
const retiredTrios = /* @__PURE__ */ new WeakSet();
const dropDeadBandsAbove = top => {
  for (let i = deadBandRegions.length; i--;) {
    const g = deadBandRegions[i];
    if (g.base >= top) deadBandRegions.splice(i, 1);
    else if (g.end > top) g.end = top;
  }
  for (const r of liveBandRegions) if (r.end > top) liveBandRegions.delete(r);
};
const ensureBandHolder = () => {
  deadBandHolder ??= arenaHolder(() => {}, null, null, () => { deadBandRegions.length = 0; liveBandRegions.clear(); }, dropDeadBandsAbove);
};
const keepDeadBand = (base, end) => {
  ensureBandHolder();
  if (end > arenaTop()) return;
  for (let i = deadBandRegions.length; i--;) {
    const g = deadBandRegions[i];
    if (g.end === base || g.base === end) { base = Math.min(base, g.base); end = Math.max(end, g.end); deadBandRegions.splice(i, 1); }
  }
  deadBandRegions.push({base, end});
};
const takeDeadBand = size => {
  let best = -1;
  for (let i = 0; i < deadBandRegions.length; i++) {
    const g = deadBandRegions[i], at = Math.ceil(g.base / 16) * 16;
    if (at + size <= g.end && (best < 0 || g.base > deadBandRegions[best].base)) best = i;
  }
  if (best < 0) return -1;
  const g = deadBandRegions[best], at = Math.ceil(g.base / 16) * 16;
  if (at + size + 65536 <= g.end) g.base = at + size; else deadBandRegions.splice(best, 1);
  return at;
};
export function recycleBandPlanes(planes) {
  if (!planes || planes.length !== 3 || journaling()) return;
  if (planes[0]?.arenaHandle) {
    const reg = bandRegions.get(planes[0]);
    if (!reg || reg.mem !== kernelInstance().memory) return;
    retiredTrios.add(planes);
    bandRegions.delete(planes[0]);
    liveBandRegions.delete(reg);
    keepDeadBand(reg.base, reg.end);
    const top = arenaTop(), topGap = deadBandRegions.find(g => g.end === top);
    if (topGap) {
      let floor = topGap.base;
      for (const r of liveBandRegions) if (r.end > floor) floor = r.end;
      if (floor < top) releaseArena(floor);
    }
    return;
  }
  if (!(planes[0] instanceof Float64Array)) return;
  retiredTrios.add(planes);
  bandPlaneWeak = new WeakRef(planes.map(p => p.byteOffset === 0 && p.byteLength === p.buffer.byteLength ? p : new Float64Array(p.buffer)));
}
export function takeBandPlanes(need) {
  const wantShared = (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && offloading('score-band')) && typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated !== false;
  const free = bandPlaneWeak?.deref() ?? null;
  bandPlaneWeak = null;
  if (free && free[0].length >= need && (!wantShared || free[0].buffer instanceof SharedArrayBuffer))
    return free.map(p => p.length === need ? p : p.subarray(0, need));
  if (!wantShared && inCall()) {
    ensureBandHolder();
    const bytes = need * 8, span = bytes * 3, gap = takeDeadBand(span);
    const base = gap >= 0 ? gap : allocArena(span, 16);
    const planes = [arenaHandle(Float64Array, base, need), arenaHandle(Float64Array, base + bytes, need), arenaHandle(Float64Array, base + bytes * 2, need)];
    const reg = {mem: kernelInstance().memory, base, end: base + span};
    bandRegions.set(planes[0], reg);
    liveBandRegions.add(reg);
    return planes;
  }
  return [0, 1, 2].map(() => wantShared ? new Float64Array(new SharedArrayBuffer(need * 8)) : new Float64Array(need));
}
const prePlanes = (prepared, options) => {
  let planes = prepared.pres.get(options.gaborish);
  if (planes && retiredTrios.has(planes)) { prepared.pres.delete(options.gaborish); planes = undefined; }
  if (!planes) {
    const share = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && offloading('score-band');
    const into = !journaling() && (!prepared.whole || share)
      ? takeBandPlanes(Math.ceil(prepared.width / 8) * 8 * Math.ceil(prepared.height / 8) * 8) : null;
    prepared.pres.set(options.gaborish, planes = gaborishPlanes(prepared.rgba, prepared.width, prepared.height, options, into));
    for (const p of planes) if (!p.arenaHandle) p.buffer.wholePlane = true;
    if (into) prepared.pooledPlanes = planes;
  }
  return planes;
};

let sharedGabPool = null, sharedGabOwner = null;
const dropSharedGaborishPool = (hard = false) => {
  sharedGabOwner = null;
  if (!sharedGabPool) return;
  if (hard || !sharedGabPool.arena) { sharedGabPool = null; return; }
  if (sharedGabPool.end === arenaTop()) { releaseArena(sharedGabPool.mark); sharedGabPool = null; }
};
onCallEnd(() => dropSharedGaborishPool(true), () => dropSharedGaborishPool(true));
onTransientDrop(() => dropSharedGaborishPool(false));
export function gaborishRows(data, width, height, options, sparse = false, into = null, scratch = null) {
  const W = Math.ceil(width / 8) * 8, M = PHOTO_BAND_MARGIN, windows = sparse ? new Map() : null, useShared = !into && !sparse, self = {};
  const defaultCap = useShared && width * height > 2097152 && smallHost() && !retainsWhole(width * height, ONE_PLANE_BYTES) ? 48 : 256;
  let band = null, pool = into, windowed = 0;
  return (y0, y1, x0, x1) => {
    if (y0 < 0) { if (useShared && sharedGabOwner === self) { dropSharedGaborishPool(); band = pool = null; } return null; }
    if (band && (!useShared || sharedGabOwner === self) && y0 >= band.top && y1 <= band.top + band.rows && (!band.cols || x0 >= band.cols[0] && x1 <= band.cols[1])) return band;
    if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && sparse && x1 !== undefined && windowed < width * height) {
      y0 = Math.floor(y0 / 32) * 32; y1 = Math.ceil(y1 / 32) * 32; x0 = Math.floor(x0 / 32) * 32; x1 = Math.ceil(x1 / 32) * 32;
      const key = `${x0}:${x1}:${y0}:${y1}`, kept = windows.get(key);
      if (kept) return kept;
      const from = Math.max(0, Math.floor((y0 - M) / 8) * 8), to = Math.min(height, y1 + M), c0 = Math.max(0, Math.floor((x0 - M) / 8) * 8), c1 = Math.min(width, x1 + M);
      const cw = c1 - c0, crop = new Uint8Array(cw * (to - from) * 4);
      windowed += cw * (to - from);
      for (let y = from; y < to; y++) crop.set(data.subarray((y * width + c0) * 4, (y * width + c1) * 4), (y - from) * cw * 4);
      const planes = gaborishPlanes(crop, cw, to - from, options), Wc = Math.ceil(cw / 8) * 8, rows = Math.ceil((to - from) / 8) * 8;
      const win = {top: from, rows: Math.min(rows, y1 - from), cols: [x0, x1], left: c0, stride: Wc, planes};
      if (windows.size >= 32) windows.delete(windows.keys().next().value);
      windows.set(key, win);
      return win;
    }
    if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && sparse === 'whole') return band = {top: 0, rows: Math.ceil(height / 8) * 8, planes: gaborishPlanes(data, width, height, options)};
    band = null;
    const cap = into ? Math.max(64, Math.floor(into[0].length / W) - 2 * M) : defaultCap, step = cap < 256 ? 8 : 64;
    const top = Math.floor(y0 / step) * step, rows = Math.max(Math.min(256, cap), Math.ceil((y1 - top) / step) * step);
    const from = Math.max(0, top - M), to = Math.min(height, top + rows + M), need = W * Math.ceil((to - from) / 8) * 8;
    if (useShared) {
      const live = sharedGabPool && (!sharedGabPool.arena || (sharedGabPool.mem === kernelInstance().memory && sharedGabPool.end <= arenaTop()));
      if (!live || sharedGabPool.planes[0].length < need) {
        if (live && sharedGabPool.arena && sharedGabPool.end === arenaTop()) releaseArena(sharedGabPool.mark);
        if (inCall()) {
          const mark = markArena(), planes = allocPlaneTrio(need, Float64Array);
          sharedGabPool = {arena: true, planes, mem: kernelInstance().memory, mark, end: arenaTop()};
        } else {
          sharedGabPool = {arena: false, planes: [0, 1, 2].map(() => new Float64Array(need))};
        }
      }
      pool = sharedGabPool.planes; sharedGabOwner = self;
    } else if (!pool || pool[0].length < need) {
      if (into) throw fault('JXL_INTERNAL', 'photo-v6:workspace');
      pool = inCall() ? allocPlaneTrio(need, Float64Array) : [0, 1, 2].map(() => new Float64Array(need));
    }
    const planes = gaborishPlanes(data.subarray(from * width * 4, to * width * 4), width, to - from, options, pool, scratch);
    return band = {top, rows, planes: planes.map(p => p.subarray((top - from) * W))};
  };
}

export function photoV6Image(prepared, quality, cache = true) { return v6Image(prepared, quality, {}, cache); }

export function v6Image(prepared, quality, extra = {}, cache = true) {
  const {rgba, width, height} = prepared, options = {...v6Options(prepared, quality), ...(extra.lowScale !== undefined && {lowScale: extra.lowScale}), ...(extra.recipe && {recipe: extra.recipe}), ...(extra.calibrationRow ? {calibrationRow: extra.calibrationRow} : {})};
  const pre = prepared.whole === false && !prepared.retain || !prepared.pres ? prepared.pre : prePlanes(prepared, options);
  if (pre) return complete(photoXYBSteps(rgba, width, height, quality, {...options, pre, dctCache: cache ? dctOf(prepared, options) : null, ...extra}));
  const image = bandedImage(rgba, width, height, quality, extra.noLevels ? {...options, noLevels: true} : options, extra.fieldScale, extra.sharpness);
  if (extra.keepPlanes) image.planeRows = gaborishRows(rgba, width, height, options);
  return image;
}

const dctOf = (prepared, options) => {
  if (!prepared.dct) return null;
  prepared.dcts ??= new Map();
  let d = prepared.dcts.get(options.gaborish);
  if (!d) prepared.dcts.set(options.gaborish, d = prepared.dcts.size ? {} : prepared.dct);
  return d;
};
function bandedImage(data, width, height, quality, options, field, sharpness = options?.sharpness) {
  if (width * height > 2097152) { dropTransientPools(); shrinkSharedKernels(); }
  if (!field && !sharpness) return complete(photoXYBBands(data, width, height, quality, options));
  const bandHeight = Math.max(64, Math.floor((width * height > 2097152 ? 524288 : 1048576) / width / 64) * 64), stride = Math.ceil(width / 8), rows = Math.ceil(height / 8);
  const quantFields = field ? new Int32Array(field.length) : null;
  let image;
  for (let y = 0; y < height; y += bandHeight) {
    const h = Math.min(bandHeight, height - y), from = Math.max(0, y - PHOTO_BAND_MARGIN), to = Math.min(height, y + h + PHOTO_BAND_MARGIN);
    const b0 = y / 8 * stride, b1 = Math.ceil((y + h) / 8) * stride;
    const result = photoXYBBand(data.subarray(from * width * 4, to * width * 4), width, h, quality,
      {...options, ...(field && {fieldScale: field.subarray(b0, b1)}), ...(sharpness && {sharpness: sharpness.subarray(b0, b1)})}, y - from);
    if (quantFields) quantFields.set(result.quantFields, b0);
    image = appendPhotoBand(image, result, width, height, y, data, undefined, null, !!options?.noLevels);
  }
  if (quantFields) image.quantFields = quantFields;
  if (sharpness) image.sharpness = sharpness.length === stride * rows ? sharpness : sharpness.subarray(0, stride * rows);
  return image;
}
