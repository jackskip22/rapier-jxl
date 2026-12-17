import {timed} from '../stage-trace.mjs';
// SPDX-License-Identifier: MIT
import {photoWindow} from './capture-region-look.mjs';
import {captureWindowVulnerability} from '../capture-kernels.mjs';
import {lowPhotoWindow} from '../photo-low.mjs';
import {photoXYBBands} from '../photo-bands.mjs';
import {photoCoefficientSteps, coeffLookSettle} from '../photo-dct.mjs';
import {settleSampledLook} from '../photo-sampled-look.mjs';
import {complete} from '../bits.mjs';
import {readEach, journalFact, JOIN} from '../step-journal.mjs';
import {inCall, onCallEnd} from '../call-scope.mjs';
import {smoothPhoto, smoothDecides} from './low-photo.mjs';
import {prepareKernels, ensureKernels} from '../kernels.mjs';
import {prepareRebuildKernels, shrinkRebuildKernels} from '../rebuild-kernels.mjs';
import {rebuildShown, rebuildPicture} from '../photo-rebuild.mjs';
import {lookReference, lookReferenceLinear, lookWhole, lookTiles, lookTileStream, prepareLook, over, overFrom} from '../photo-look.mjs';
import {sampleThreads} from '../photo-look-meter.mjs';
import {S2_LOOK} from '../look-table.mjs';
import {shrinkMetricPool} from '../ssimulacra2-arithmetic.mjs';
import {finitePlanes} from '../ssimulacra2-input.mjs';
import {uploadFlat, uploadGrain, grainOf, uploadBandPicture} from '../photo-v6-settings.mjs';
import {settledFacts, settledWideFacts} from './low-intent-quality.mjs';
import {linearFromTransform} from '../color-bytes.mjs';
import {P3_TRANSFORM} from '../color-transform.mjs';
import {measuredLook, worstRegionFloor, usesRegionalCalibration, LAND_KEEP, TILE_SIDE, TILE_UNDER, smallPicture, subSixScale, singleGroup, smallPictures} from '../photo-quality-table.mjs';
import {STILL_MEASURED_EFFORT} from '../effort-level.mjs';
import {wholePhotoTarget} from '../photo-whole-policy.mjs';
import {packFloorStrip, saveFloorStrips, clearFloorStrips} from '../photo-split.mjs';
import {measuredTarget} from '../photo-browser-margin.mjs';
import {qualityLanding} from '../model-weights.mjs';
import {NATIVE_STILL_CALIBRATION, filteredStillQuality, coeffLookPadding} from './native-still-prediction.mjs';
import {BAND_PIXELS, uploadCacheBudget} from '../memory-device.mjs';
import {fault} from '../fault.mjs';
import {joinedBand, ownedStrip} from '../band-rows.mjs';

const largePhotograph = f => f.preferXYB && f.shorterSide >= 2048 && (f.pixels ?? f.width * f.height) > BAND_PIXELS;

const windowLook = (reference, window, image, wide) => !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && wide
  ? reference.readLinear(finitePlanes(rebuildPicture(image, {linear: true}).linear))
  : reference.read(rebuildShown(image).rgba);

const refOf = (window, wide, cacheBytes = 0) => !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && wide
  ? lookReferenceLinear(finitePlanes(linearFromTransform(window.pixels, window.width * window.height, P3_TRANSFORM)), window.width, window.height, cacheBytes)
  : lookReference(window.pixels, window.width, window.height, cacheBytes);

function windowEligible(decision, effort) {
  const f = decision?.facts;
  return effort >= 1 && effort <= 5 && decision?.route === 'photo' && decision.quality < NATIVE_STILL_CALIBRATION.maximumLossy &&
    f.eligible && f.alpha === false && !f.palette && !f.screenLike && f.preferXYB && f.shorterSide >= 256;
}

export function ownedStillWindow(decision, effort, intent) {
  const f = decision?.facts, b = f?.blocks;
  return windowEligible(decision, effort) &&
    (largePhotograph(f) ? intent <= NATIVE_STILL_CALIBRATION.intent[2] + 1e-9
      : effort >= 3 && b && b.slope50 - b.spread50 >= NATIVE_STILL_CALIBRATION.windowGrain);
}

export const needsWideWindow = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? () => false : (decision, effort) => {
  const f = decision?.facts;
  return windowEligible(decision, effort) || effort >= 1 && effort <= 5 && decision?.route === 'photo' && decision.quality < NATIVE_STILL_CALIBRATION.maximumLossy &&
    f.eligible && f.alpha === false && !f.palette && !f.screenLike && f.preferXYB && f.shorterSide >= 128 && f.pixels <= 200000;
};

const usesModelLanding = intent => intent >= 0.3 - 1e-9 && intent <= NATIVE_STILL_CALIBRATION.intent[2] + 1e-9;
const modelStart = (decision, intent) => decision?.today !== undefined && usesModelLanding(intent);
const todayOf = decision => {
  const {today, lowFilteredQuality: _, ...rest} = decision;
  return {...rest, quality: today.quality, ...(today.lowFilteredQuality !== undefined && {lowFilteredQuality: today.lowFilteredQuality})};
};

export function needsStillWindow(decision, effort, intent) {
  return windowEligible(decision, effort) &&
    (usesRegionalCalibration(intent, effort) || modelStart(decision, intent) || ownedStillWindow(decision, effort, intent));
}

const LARGE = /* @__PURE__ */ Object.freeze({side: 256, step: 8, intent: [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.88, 0.9, 0.92],
  margin: {1: [7, 6.75, 6.25, 5.75, 4.75, 4.75, 3.75, 3.5, 5, 5.75, 6.75], 3: [5.25, 5.25, 5, 4.75, 4.25, 3.5, 3.5, 3.5, 5, 5.75, 6.75]}});
const largeMargin = (q, effort = 3) => {
  const {intent: knots} = LARGE, margin = LARGE.margin[effort >= 3 ? 3 : 1];
  if (q <= knots[0]) return margin[0];
  let i = 0;
  while (i + 2 < knots.length && knots[i + 1] < q) i++;
  return margin[i] + Math.min(1, (q - knots[i]) / (knots[i + 1] - knots[i])) * (margin[i + 1] - margin[i]);
};

const MODEL = /* @__PURE__ */ Object.freeze({lift: 0.65, hard: 0.95, least: 24});


function sampledSettleNow(intent, picture, decision, effort, signal) { return timed('sampled-settle', () => sampledSettleInner(intent, picture, decision, effort, signal)); }
function sampledSettleInner(intent, picture, decision, effort, signal) {
  const check = () => { if (signal?.aborted) throw signal.reason; };
  check();
  const {data, width, height} = picture;
  const flat = uploadFlat(data, width, height), grain = !flat && uploadGrain(data, width, height, effort);
  const start = decision.lowFilteredQuality ?? decision.quality, T = measuredLook(intent);
  const toDecision = (rq, extra) => ({
    ...decision,
    quality: Math.min(NATIVE_STILL_CALIBRATION.maximumLossy, Math.round((rq + 0.5) * 100) / 100),
    lowFilteredQuality: rq,
    ...extra,
  });
  const highQ = decision.lowHighQ ?? false;
  const aimE3 = T + coeffLookPadding(intent), seed = decision.facts?.blocks ? qualityLanding(intent, false, 3, decision.facts).quality : start;
  const res = coeffLookSettle(data, width, height, T + 0.35, seed, q => uploadBandPicture(flat, grain, q, highQ), flat);
  if (!res) return decision;
  const [[q0, s0], [q1, s1], [q2, s2]] = res.nodes;
  let capQ;
  if (aimE3 <= s0) capQ = Math.max(36, q0 - Math.min(14, (s0 - aimE3) / Math.max(0.35, (s1 - s0) / Math.max(0.5, q1 - q0))));
  else if (aimE3 <= s1) capQ = q0 + ((aimE3 - s0) / Math.max(0.02, s1 - s0)) * (q1 - q0);
  else if (aimE3 <= s2) capQ = q1 + ((aimE3 - s1) / Math.max(0.02, s2 - s1)) * (q2 - q1);
  else capQ = Math.min(99.3, q2 + Math.min(6.5, (aimE3 - s2) / Math.max(0.30, (s2 - s1) / Math.max(0.5, q2 - q1))));
  capQ = Math.max(res.quality, Math.min(99.3, Math.round(capQ * 100) / 100));
  return toDecision(Math.min(capQ, res.quality), {coeffOneCheck: true, coeffSlope: res.slope, coeffCapQ: capQ, coeffFlat: flat});
}

async function ready(check) {
  const done = await Promise.all([prepareKernels(), prepareRebuildKernels(), prepareLook()]);
  check();
  if (!done[0] || !done[1] || !ensureKernels()) throw fault('JXL_WASM', 'WebAssembly SIMD required');
}

const cachedVulnWindows = /* @__PURE__ */ new WeakMap();
let callVulnWindows = /* @__PURE__ */ new WeakMap();
onCallEnd(() => { callVulnWindows = new WeakMap(); }, () => { callVulnWindows = new WeakMap(); });
function sharedVulnWindow(data, width, height, side) {
  const owned = settledFacts.has(data) || settledWideFacts.has(data);
  const store = owned ? cachedVulnWindows : inCall() && data && typeof data === 'object' && !journalFact(data, JOIN) ? callVulnWindows : null;
  if (store) {
    const hit = store.get(data);
    if (hit && hit.width === width && hit.height === height && hit.side === side) return hit.win;
  }
  const win = photoWindow(data, width, height, undefined, 0, 0, true, side);
  if (store && win) store.set(data, {width, height, side, win});
  return win;
}

function windowProbes(data, width, height, decision, effort, smooth, colorSpace, memo, coded = effort) {
  let extra;
  if (memo) {
    memo.flat ??= uploadFlat(data, width, height);
    memo.grain ??= !memo.flat && uploadGrain(data, width, height, coded);
    extra = {uploadFlat: memo.flat, grain: memo.grain};
  }
  const one = lowPhotoWindow(data, width, height, {...decision, effort, coded, smooth, colorSpace, ...extra});
  return one ? [one] : [lowPhotoWindow(data, width, height, {...decision, effort, coded, smooth: false, colorSpace, ...extra}),
    lowPhotoWindow(data, width, height, {...decision, lowFilteredQuality: undefined, effort, coded, smooth, colorSpace, ...extra})].filter(Boolean);
}

function hardestCrop(data, width, height) {
  const side = 128;
  if (width <= side || height <= side) return null;
  const nx = Math.min(6, Math.max(2, width >> 7)), ny = Math.min(6, Math.max(2, height >> 7));
  const scratch = new Uint8Array(side * side * 4), out = new Uint8Array(side * side * 4);
  let bestScore = -1, bx = 0, by = 0;
  for (let iy = 0; iy < ny; iy++) {
    const cy0 = Math.min(height - side, Math.max(0, (Math.round(iy * (height - side) / Math.max(1, ny - 1)) + 4) & ~7));
    for (let ix = 0; ix < nx; ix++) {
      const cx0 = Math.min(width - side, Math.max(0, (Math.round(ix * (width - side) / Math.max(1, nx - 1)) + 4) & ~7));
      for (let y = 0; y < side; y++) scratch.set(data.subarray(((cy0 + y) * width + cx0) * 4, ((cy0 + y) * width + cx0 + side) * 4), y * side * 4);
      const vuln = captureWindowVulnerability(scratch, side, 0, 0, side, side, null).sum;
      if (vuln > bestScore) { bestScore = vuln; bx = cx0; by = cy0; out.set(scratch); }
    }
  }
  return {pixels: out, x: bx, y: by, width: side, height: side};
}

export async function windowsReady(signal) {
  if (signal?.aborted) throw signal.reason;
  await ready(() => { if (signal?.aborted) throw signal.reason; });
}
export function releaseSharedWindowState(sharedState) {
  if (!sharedState?.refs) return;
  for (const r of sharedState.refs.values()) r?.release?.();
  sharedState.refs.clear();
}
function sharedVulnRef(sharedState, win, totalPixels) {
  if (sharedState) {
    sharedState.refs ??= new Map();
    let r = sharedState.refs.get(win);
    if (!r) {
      const refBudget = Math.min(8 << 20, uploadCacheBudget(totalPixels));
      r = refOf(win, false, refBudget);
      sharedState.refs.set(win, r);
    }
    return {ref: r, owned: false};
  }
  const refBudget = Math.min(8 << 20, uploadCacheBudget(totalPixels));
  return {ref: refOf(win, false, refBudget > 0 ? refBudget >> 1 : 0), owned: true};
}
function evalProbeOnWin(sharedState, ref, win, probe, wide) {
  if (!wide && sharedState) {
    sharedState.scores ??= new WeakMap();
    let scores = sharedState.scores.get(win);
    if (!scores) sharedState.scores.set(win, scores = new Map());
    const key = `${probe.filtered ? 1 : 0}:${probe.quality}:${probe.lowHighQ ? 1 : 0}`;
    const hit = scores.get(key);
    if (hit !== undefined) return hit;
    const val = windowLook(ref, win, probe.image(win), false);
    scores.set(key, val);
    return val;
  }
  return windowLook(ref, win, probe.image(win), wide);
}
export function releaseWindows() { shrinkRebuildKernels(); shrinkMetricPool(); }
export const windowsNow = () => typeof document === 'undefined' && ensureKernels();
export {stillWindowNow, retainedStillWindow};

export const ordinaryStillWindow = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : async function ordinaryStillWindow(intent, picture, decision, effort, signal, wide = false, cap = null, sharedState = null) {
  if (signal?.aborted) throw signal.reason;
  await ready(() => { if (signal?.aborted) throw signal.reason; });
  try { return stillWindowNow(intent, picture, decision, effort, signal, wide, cap, sharedState); }
  finally { shrinkRebuildKernels(); shrinkMetricPool(); }
}

export function ordinaryStillWindowNow(intent, picture, decision, effort, signal, cap = null, then = reading => reading) {
  if (typeof document !== 'undefined' || !ensureKernels()) return null;
  if (!usesRegionalCalibration(intent, effort) && !modelStart(decision, intent) && !decision?.landModel) return null;
  const sharedState = {};
  try { const reading = stillWindowNow(intent, picture, decision, effort, signal, false, cap, sharedState); return reading && then(reading, sharedState); }
  finally { releaseSharedWindowState(sharedState); shrinkRebuildKernels(); shrinkMetricPool(); }
}

export const earlierStillWindow = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : async function earlierStillWindow(intent, picture, decision, effort, signal, sharedState = null, coded = effort) {
  if (signal?.aborted) throw signal.reason;
  await ready(() => { if (signal?.aborted) throw signal.reason; });
  try { return retainedStillWindow(intent, picture, decision, effort, signal, sharedState, coded); }
  finally { shrinkRebuildKernels(); shrinkMetricPool(); }
}

const FLOOR = /* @__PURE__ */ Object.freeze({margin: 3, aim: 0.3, steps: 3});

const WHOLE = Object.freeze({aim: 0.15, band: 0.6, reads: 4});
const WRITTEN_UNDER = 0.15;
const LAND = Object.freeze({up: 8, wide: 2, more: 4});
function landOnWhole(read, q0, s0, T, top, least, slope, landing = WHOLE) {
  const aim = T + landing.aim, first = {q: q0, s: s0}, seen = [first];
  let lo = s0 < T ? first : null, hi = s0 >= T ? first : null;
  const take = q => {
    const p = {q, s: read(q)};
    if (!Number.isFinite(p.s)) return null;
    seen.push(p);
    if (p.s >= T) { if (!hi || p.q < hi.q) hi = p; } else if (!lo || p.q > lo.q) lo = p;
    return p;
  };
  const propose = () => {
    const [a, b] = lo && hi ? [lo, hi] : seen.slice().sort((x, y) => Math.abs(x.s - aim) - Math.abs(y.s - aim));
    const rise = b && Math.abs(a.q - b.q) > 0.01 ? (a.s - b.s) / (a.q - b.q) : NaN;
    const from = lo ? lo.q + 0.05 : least, to = hi ? hi.q - 0.05 : top;
    if (!(from <= to)) return NaN;
    const most = Math.max(LAND.up, 1.5 * (aim - a.s) / slope);
    let q = Math.max(from, Math.min(to, a.q + Math.min(most, (aim - a.s) / (rise > 0.05 ? rise : slope))));
    if (lo && hi && hi.q - lo.q > LAND.wide) { const gap = hi.q - lo.q; q = Math.max(lo.q + gap / 4, Math.min(hi.q - gap / 4, q)); }
    q = Math.round(q * 100) / 100;
    return seen.some(p => p.q === q) ? NaN : q;
  };
  for (let n = 0; n < landing.reads && !(hi && hi.s <= T + landing.band) && !(lo && hi && hi.q - lo.q < 0.15); n++) {
    const q = propose();
    if (!Number.isFinite(q) || !take(q)) break;
    if (!hi && q >= top || !lo && q <= least) break;
  }
  for (let n = 0; hi && lo && hi.s > T + landing.band && hi.q - lo.q >= 0.15 && n < LAND.more; n++) {
    const q = propose();
    if (!Number.isFinite(q) || !take(q)) break;
  }
  for (let n = 0; !hi && lo && n < LAND.more && lo.q < top; n++) {
    const q = n + 1 === LAND.more ? top : propose();
    if (!Number.isFinite(q) || q === top && seen.some(p => p.q === top) || !take(q)) break;
  }
  return hi ?? {q: top, s: NaN};
}

const OFFSET = Object.freeze({margin: 0.15, most: 0.85, least: 0.6});
const tileOffset = (pooled, own) => Math.max(OFFSET.least, Math.min(OFFSET.most, TILE_UNDER - OFFSET.margin - Math.max(0, pooled - own)));

const SAMPLE = Object.freeze({tiles: 2, least: 6, halo: 64, steps: 2, fulls: 3, prior: -0.35, bytes: 48 << 20});

function tileSampler(data, width, height, check, held = {}) {
  const all = lookTiles(width, height), budget = held.cacheBytes ?? uploadCacheBudget(width * height);
  if (all.length < SAMPLE.least || typeof data.rect === 'function') return null;
  const cut = (x0, y0, w, h) => { const out = new Uint8Array(w * h * 4); for (let r = 0; r < h; r++) out.set(data.subarray(((y0 + r) * width + x0) * 4, ((y0 + r) * width + x0 + w) * 4), r * w * 4); return out; };
  const weigh = t => {
    let most = 0;
    for (let iy = 0; iy < 3; iy++) for (let ix = 0; ix < 3; ix++) {
      const x = Math.max(0, Math.min(width - 128, (t.x0 + Math.round(ix * Math.max(0, t.tw - 128) / 2)) & ~7));
      const y = Math.max(0, Math.min(height - 128, (t.y0 + Math.round(iy * Math.max(0, t.th - 128) / 2)) & ~7));
      most = Math.max(most, captureWindowVulnerability(data, width, x, y, 128, 128, null).sum);
    }
    return most;
  };
  const threads = S2_LOOK ? null : sampleThreads(width * height);
  const open = t => {
    const x = Math.max(0, t.x0 - SAMPLE.halo), y = Math.max(0, t.y0 - SAMPLE.halo);
    const w = Math.min(width, t.x0 + t.tw + SAMPLE.halo) - x, h = Math.min(height, t.y0 + t.th + SAMPLE.halo) - y;
    const shown = new Uint8Array(t.tw * t.th * 4), refPixels = cut(t.x0, t.y0, t.tw, t.th);
    const s = {t, win: {pixels: cut(x, y, w, h), x, y, width: w, height: h}, dx: t.x0 - x, dy: t.y0 - y, shown, refPixels,
      ref: threads ? null : lookReference(refPixels, t.tw, t.th), slot: threads ? threads.slot(refPixels, t.tw, t.th) : 0};
    s.release = () => { s.ref?.release(); if (s.slot) threads.drop(s.slot); };
    return s;
  };
  const lookAt = (s, probe, image = probe.image(s.win)) => {
    s.ref ??= lookReference(s.refPixels, s.t.tw, s.t.th);
    const rgba = rebuildPicture(image, {views: true}).rgba, w = s.win.width, {tw, th} = s.t;
    for (let r = 0; r < th; r++) s.shown.set(rgba.subarray(((s.dy + r) * w + s.dx) * 4, ((s.dy + r) * w + s.dx + tw) * 4), r * tw * 4);
    return s.ref.read(s.shown);
  };
  let set = [];
  const seen = new Map();
  const fit = want => {
    for (const s of set) if (!want.includes(s.t)) s.release();
    set = set.filter(s => want.includes(s.t));
    const next = [];
    try { for (const t of want) {
      let s = set.find(s => s.t === t);
      if (!s) { s = open(t); set.push(s); }
      next.push(s);
    } } catch (error) { for (const s of set) s.release(); set = []; throw error; }
    set = next; seen.clear();
  };
  fit(all.map(t => [weigh(t), t]).sort((a, b) => b[0] - a[0]).slice(0, SAMPLE.tiles).map(([, t]) => t));
  held.cacheBytes = Math.max(0, budget - SAMPLE.tiles * SAMPLE.bytes);
  return {
    read(key, probes) {
      let s = seen.get(key);
      if (s === undefined && threads) {
        const jobs = [];
        for (const p of probes) for (const tile of set) { const image = p.image(tile.win); jobs.push([tile, image]); threads.post(tile.slot, image, tile.dx, tile.dy, tile.win.width); check(); }
        const looks = threads.wait();
        s = Infinity;
        jobs.forEach(([tile, image], i) => { s = Math.min(s, looks[i] ?? lookAt(tile, null, image)); });
        check(); seen.set(key, s);
      }
      if (s === undefined) { s = Infinity; for (const p of probes) for (const tile of set) { s = Math.min(s, lookAt(tile, p)); check(); } seen.set(key, s); }
      return s;
    },
    refit(detail) {
      if (detail?.tiles?.length !== all.length) return;
      const want = detail.tiles.map((s, i) => [s, i]).sort((a, b) => a[0] - b[0]).slice(0, SAMPLE.tiles).map(([, i]) => all[i]);
      if (want.every(t => set.some(s => s.t === t))) return;
      fit(want);
    },
    tiles: () => set.map(s => all.indexOf(s.t)),
    count: all.length,
    release() { for (const s of set) s.release(); },
  };
}

function landSampled(sample, read, refit, q0, T, top, least, slope, landing = WHOLE) {
  const aim = T + landing.aim;
  let c = SAMPLE.prior, lo = null, hi = null, q = q0, s = NaN, done = NaN;
  for (let full = 0; full < SAMPLE.fulls; full++) {
    let m = sample(q), prev = null;
    for (let n = 0; n < SAMPLE.steps && Number.isFinite(m) && Math.abs(m + c - aim) > 0.1; n++) {
      const rise = prev && Math.abs(q - prev.q) > 0.01 ? (m - prev.m) / (q - prev.q) : NaN;
      const next = Math.round(Math.max(lo ? lo.q + 0.05 : least, Math.min(hi ? hi.q - 0.05 : top, q + (aim - c - m) / (rise > 0.05 ? rise : slope))) * 100) / 100;
      if (next === q) break;
      prev = {q, m}; q = next; m = sample(q);
    }
    if (q === done) break;
    s = read(done = q);
    if (!Number.isFinite(s)) break;
    if (s >= T) { if (!hi || q < hi.q) hi = {q, s}; if (s <= T + landing.band) return hi; } else if (!lo || q > lo.q) lo = {q, s};
    if (lo && hi && hi.q - lo.q < 0.15 || !hi && q >= top || !lo && q <= least || full + 1 === SAMPLE.fulls) break;
    refit();
    if (Number.isFinite(m = sample(q))) c = s - m;
  }
  return hi ?? (Number.isFinite(s) ? landOnWhole(read, q, s, T, top, least, slope, landing) : {q: lo ? top : q0, s});
}

function floorProbes(data, width, height, decision, memo, effort, own = false) {
  if (decision.calibratedWindow || (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && decision.coeffOneCheck)) return windowProbes(data, width, height, decision, own ? effort : 3, false, 'srgb', memo, effort);
  if (decision.facts.preferXYB) {
    const smooth = smoothDecides(decision) && (memo.smooth ??= smoothPhoto(data, width, height, decision.facts));
    return windowProbes(data, width, height, decision, 3, smooth, 'srgb', memo, effort);
  }
  const q = decision.quality;
  return [{image: ({pixels, width: w, height: h}) => complete(photoCoefficientSteps(pixels, w, h, q, 'srgb')),
    band: (from, to, scratch = false) => complete(photoCoefficientSteps(data.subarray(from * width * 4, to * width * 4), width, to - from, q, 'srgb', false, false, null, {bandScratch: scratch}))}];
}


function sliceFloorStrip(big, rowOff, h) {
  if (rowOff === 0 && h === big.height) return big;
  const stride = big.components[0].stride, br0 = rowOff >> 3, brs = Math.ceil(h / 8);
  const out = {...big, height: h, components: big.components.map(c => ({
    ...c, rows: brs, coeffs: c.coeffs.subarray(br0 * stride * 64, (br0 + brs) * stride * 64),
  }))};
  if (big.cfl) {
    const cw = big.cfl.width, tr0 = rowOff >> 6, trs = Math.ceil(h / 64);
    out.cfl = {...big.cfl, x: big.cfl.x.subarray(tr0 * cw, (tr0 + trs) * cw), b: big.cfl.b.subarray(tr0 * cw, (tr0 + trs) * cw)};
  }
  if (big.nonZero) out.nonZero = big.nonZero.map(nz => nz.subarray(br0 * stride, (br0 + brs) * stride));
  return out;
}

const tileEdges = n => {
  const at = [];
  for (let s = 0; s < n; s += TILE_SIDE) at.push(s);
  if (at.length > 1 && n - at[at.length - 1] < 8) at.pop();
  return at;
};

function bandedLook(data, width, height, probe, check, packOut = null, held = null) {
  const rows = 64, stream = (held ? (held.whole ??= lookWhole(data, width, height, held.cacheBytes)) : lookWhole(data, width, height)).begin(), strips = new Map();
  const superRows = probe.filtered && probe.splittable !== false && uploadCacheBudget(width * height) >= (32 << 20) ? 256 : 64;
  const strip = at => {
    let t = strips.get(at);
    if (!t) {
      if (superRows > 64) {
        const end = Math.min(height, at + superRows), big = probe.band(at, end, false);
        for (let sAt = at; sAt < end; sAt += 64) strips.set(sAt, sliceFloorStrip(big, sAt - at, Math.min(64, end - sAt)));
        t = strips.get(at);
      } else {
        strips.set(at, t = probe.band(at, Math.min(height, at + 64), false));
      }
    }
    return t;
  };
  const helperStep = uploadCacheBudget(width * height) >= (32 << 20) ? 64 : 32, sent = new Set();
  const threaded = probe.splittable !== false && typeof stream.pushStrip === 'function' && stream.pushStrip(null, null, helperStep);
  const step = threaded ? helperStep : 32;
  try {
    for (let y = 0; y < height; y += rows) {
      const y1 = Math.min(height, y + rows), b0 = Math.max(0, y - 64), b1 = Math.min(height, y1 + 64);
      for (const at of strips.keys()) if (at < b0) {
        if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && packOut && !packOut.has(at)) packOut.set(at, packFloorStrip(strips.get(at), at));
        strips.delete(at);
      }
      if (threaded) {
        for (let at = b0; at < b1; at += 64) if (!sent.has(at)) { sent.add(at); stream.pushStrip(at, ownedStrip(strip(at))); }
        check();
        continue;
      }
      const band = probe.splittable === false ? probe.band(b0, b1, true) : joinedBand(Array.from({length: Math.ceil((b1 - b0) / 64)}, (_, i) => strip(b0 + 64 * i)));
      for (let r = y; r < y1; r += step) {
        const r1 = Math.min(y1, r + step), skip = (r - b0) * width, count = (r1 - r) * width;
        const made = rebuildPicture(band, {views: true, sliceFrom: skip, sliceCount: count});
        const rowRgba = made.sliced ? made.rgba : made.rgba.subarray(skip * 4, (skip + count) * 4);
        stream.push(r, r1 - r, [rowRgba]);
      }
      check();
    }
    if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && packOut) for (const [at, st] of strips) if (!packOut.has(at)) packOut.set(at, packFloorStrip(st, at));
    return stream.finish()[0];
  } finally {
    stream.release();
  }
}

export function stillFloorNow(intent, picture, decision, signal, effort, sharedState = null) {
  const held = {whole: null};
  try { return timed('floor-check', () => floorNow(intent, picture, decision, signal, effort, sharedState, held)); }
  finally { held.whole?.release(); }
}

function floorNow(intent, picture, decision, signal, effort, sharedState, held) {
  const check = () => { if (signal?.aborted) throw signal.reason; };
  const {data, width, height} = picture, top = NATIVE_STILL_CALIBRATION.maximumLossy, memo = sharedState ? (sharedState.memo ??= {}) : {};
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) clearFloorStrips(data);
  let lastFloor = null;
  const markFive = (out, s) => !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) &&
    !(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) &&
    !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
    effort === STILL_MEASURED_EFFORT && Number.isFinite(s) && s >= T ? {...out, measuredScore: s, measuredFloor: T} : out;
  const keepIfMatch = out => {
    if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && lastFloor && out && out.lowFilteredOther === undefined && !out.lowBoth) {
      const q = out.lowFilteredQuality ?? (out.quality >= 85 ? out.quality - 0.5 : out.quality);
      if (q === lastFloor.quality) saveFloorStrips(data, lastFloor);
    }
    return out;
  };
  const isSmallSingle = smallPictures() && singleGroup(width, height);
  const T = isSmallSingle && smallPicture(width, height) ? wholePhotoTarget(0, intent, !subSixScale(width, height), true, Math.min(width, height) < 57) : measuredLook(intent);
  const shownUnder = over('rebuild', 0);
  const floorTarget = margin => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? T + margin : T + over('rebuild', margin) - shownUnder;
  const whole = {pixels: data, x: 0, y: 0, width, height};
  const writtenUnder = S2_LOOK ? shownUnder : WRITTEN_UNDER;
  const look = (d, win, own = false, under = shownUnder) => {
    const probes = floorProbes(data, width, height, d, memo, effort, own);
    if (!probes.length) return Infinity;
    let s = Infinity, reference = null;
    try { for (const p of probes) {
      const packOut = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && typeof data.rect !== 'function' && uploadCacheBudget(width * height) >= width * height * 8 && win === whole && probes.length === 1 && p.band && p.filtered && p.splittable !== false ? new Map() : null;
      if (win === whole && p.band) s = Math.min(s, bandedLook(data, width, height, p, check, packOut, held));
      else {
        const ref = sharedState ? sharedVulnRef(sharedState, win, width * height).ref : (reference ??= refOf(win, false));
        s = Math.min(s, evalProbeOnWin(sharedState, ref, win, p, false));
      }
      if (packOut) lastFloor = {width, height, quality: p.quality, uploadFlat: !!memo.flat, grain: grainOf(memo.grain), strips: packOut};
      check();
    } } finally { reference?.release(); }
    return win === whole ? s - under : s;
  };
  const effFiltered = d => d.quality >= 85 ? d.lowFilteredQuality ?? d.quality - 0.5 : d.lowFilteredQuality;
  const read = decision.windowRead, same = read && Math.abs(read.quality - decision.quality) < 0.006 && effFiltered(read) === effFiltered(decision);
  const vulnSide = width > 256 && height > 256 ? 256 : 128;
  const lexFastFloor = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_LEXER_QUANT === true && width >= 1024 && height >= 1024;
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && decision.coeffOneCheck) {
    const {coeffLand: _cl, coeffOneCheck: _oc, coeffSlope = 0.85, coeffCapQ = 99.3, coeffFlat: flat = false, lowFilteredOther: _o1, lowBoth: _b1, windowRead: _r1, ...clean} = decision;
    const landing = clean.lowHighQ ? MEASURED_LANDING : LOW_LANDING;
    const sampler = S2_LOOK ? null : tileSampler(data, width, height, check, held);
    if (sampler) try {
      const at = q => ({...clean, coeffOneCheck: true, quality: Math.min(top, Math.round((q + 0.5) * 100) / 100), lowFilteredQuality: q});
      const sampled = q => sampler.read('c' + q, floorProbes(data, width, height, at(q), memo, effort));
      const offsetLook = q => {
        const s = look(at(q), whole, false, writtenUnder), last = held.whole?.last, kept = sampler.tiles();
        if (!Number.isFinite(s) || last?.tiles?.length !== sampler.count) return s;
        const pooled = Math.min(...last.tiles), mine = Math.min(...kept.map(i => last.tiles[i]));
        if (pooled < mine) return s;
        const own = sampled(q);
        return Number.isFinite(own) ? Math.min(last.whole, pooled + tileOffset(mine, own)) - writtenUnder : s;
      };
      const landed = landSampled(sampled, offsetLook,
        () => sampler.refit(held.whole?.last), clean.lowFilteredQuality ?? clean.quality, T, 99.3, 36, over('slope', Math.max(0.38, coeffSlope)), landing);
      data.ahead?.(0, 0);
      const {coeffOneCheck: _one, ...out} = at(landed.q);
      return keepIfMatch(markFive(out, landed.s));
    } finally { sampler.release(); }
    const atOut = q => ({...clean, quality: Math.min(top, Math.round((q + 0.5) * 100) / 100), lowFilteredQuality: q});
    const curQ = clean.lowFilteredQuality ?? clean.quality;
    const vuln512 = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && lexFastFloor ? photoWindow(data, width, height, undefined, 0, 0, true, 512, 512) : null;
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && vuln512 && typeof data.rect === 'function') readEach([() => vuln512.pixels]);
    const vScore0 = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && vuln512 ? look({...clean, coeffOneCheck: true}, vuln512) : NaN;
    if (typeof data.rect === 'function') readEach(Array.from({length: Math.ceil(height / 32)}, (_, k) => () => data.rect(0, k * 32, width, 1)));
    const score0 = look({...clean, coeffOneCheck: true}, whole, false, writtenUnder);
    data.ahead?.(0, 0);
    if (!Number.isFinite(score0)) return clean;
    if (!S2_LOOK) {
      const landed = landOnWhole(q => look({...atOut(q), coeffOneCheck: true}, whole, false, writtenUnder), curQ, score0, T, 99.3, 36, over('slope', Math.max(0.38, coeffSlope)), landing);
      return keepIfMatch(markFive(atOut(landed.q), landed.s));
    }
    let baseQ = curQ;
    if (score0 < floorTarget(0.22)) {
      const need = (floorTarget(0.42) - score0) / over('slope', Math.max(0.38, coeffSlope));
      baseQ = Math.min(99.3, Math.round((curQ + need) * 100) / 100);
      if (score0 >= T) baseQ = Math.min(coeffCapQ, baseQ);
      else if (!(typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true)) for (let reads = 0, q0 = curQ, s0 = score0; reads < 2 && baseQ < 99.3; reads++) {
        const s1 = look({...clean, coeffOneCheck: true, quality: Math.min(top, Math.round((baseQ + 0.5) * 100) / 100), lowFilteredQuality: baseQ}, whole);
        if (!(s1 < T)) break;
        const rise = Math.max(over('slope', 0.2), (s1 - s0) / Math.max(0.05, baseQ - q0));
        q0 = baseQ; s0 = s1;
        baseQ = Math.min(99.3, Math.round((q0 + Math.max(0.05, (floorTarget(0.42) - s1) / rise)) * 100) / 100);
      }
    } else if (score0 > floorTarget(0.46) && !(Number.isFinite(vScore0) && vScore0 < T - TILE_UNDER + 0.35)) {
      const drop = (score0 - floorTarget(0.28)) / over('slope', Math.max(0.58, coeffSlope * 1.15));
      baseQ = Math.max(36, Math.min(coeffCapQ, Math.round((curQ - drop) * 100) / 100));
      if (!flat && curQ >= 85 && baseQ < 85 && score0 < floorTarget(2.2)) baseQ = 85;
    }
    if (Number.isFinite(vScore0) && vScore0 < T - TILE_UNDER + 0.12) {
      const tileLift = (T - TILE_UNDER + 0.18 - vScore0) / over('slope', Math.max(0.45, coeffSlope * 0.8));
      baseQ = Math.min(99.3, Math.max(baseQ, Math.round((curQ + tileLift) * 100) / 100));
    }
    const nextQ = baseQ;
    return keepIfMatch(atOut(nextQ));
  }
  const skipVuln = isSmallSingle && effort >= 3;
  const vulnWin = same || skipVuln || decision.calibratedWindow ? null : sharedVulnWindow(data, width, height, vulnSide) ?? photoWindow(data, width, height);
  if (!same && !skipVuln && !vulnWin && !decision.calibratedWindow) return decision;
  if (S2_LOOK && !skipVuln && !decision.calibratedWindow && (same ? read.score : look(decision, vulnWin)) >= T + over('floor', FLOOR.margin)) return decision;
  if (typeof data.rect === 'function') readEach(Array.from({length: Math.ceil(height / 32)}, (_, k) => () => data.rect(0, k * 32, width, 1)));
  const {lowFilteredOther: _o, lowBoth: _b, windowRead: _r, ...measured} = decision;
  const scoreWhole = (cand, own = false) => look(cand, whole, own);
  let d = measured, score = S2_LOOK ? scoreWhole(d) : NaN;
  if (!S2_LOOK) {
    const own = intent > 0.92 + 1e-9, q0 = measured.quality;
    const at = q => ({...measured, quality: q, ...(measured.lowFilteredQuality !== undefined &&
      {lowFilteredQuality: Math.min(top, Math.round((measured.lowFilteredQuality + q - q0) * 100) / 100)})});
    const reading = x => own ? Math.min(look(x, whole), look(x, whole, true)) : look(x, whole);
    const slope = over('slope', Math.max(0.5, 0.9 + 0.02 * (q0 - 70))), sampler = tileSampler(data, width, height, check, held);
    let landed;
    try {
      if (sampler) {
        const tiles = (x, o) => sampler.read((o ? 'o' : 'e') + x.quality, floorProbes(data, width, height, x, memo, effort, o));
        landed = landSampled(q => own ? Math.min(tiles(at(q), false), tiles(at(q), true)) : tiles(at(q), false), q => reading(at(q)),
          () => sampler.refit(held.whole?.last), q0, T, top, 8, slope);
      } else {
        const s0 = reading(measured);
        landed = s0 >= T && s0 <= T + WHOLE.band ? {q: q0, s: s0} : landOnWhole(q => reading(at(q)), q0, s0, T, top, 8, slope);
      }
    } finally { sampler?.release(); }
    data.ahead?.(0, 0);
    if (landed.q === q0 && landed.s >= T && landed.s <= T + WHOLE.band) return keepIfMatch(markFive(decision, landed.s));
    return keepIfMatch(landed.s >= T ? markFive(at(landed.q), landed.s) : {...at(top), lowFilteredQuality: undefined});
  }
  if (score >= T) {
    let best = decision, before = decision, cur = d, reading = score, prevQ = NaN, prevS = NaN;
    const stepAim = floorTarget(0.3);
    const keepBar = T + over('rebuild', LAND_KEEP) - shownUnder;
    const maxLandSteps = skipVuln ? Math.max(decision.landSteps ?? 0, 5) : (decision.landSteps ?? 0);
    if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) for (let step = 0; step < maxLandSteps && reading > floorTarget(0.6); step++) {
      const defSlope = over('slope', Math.max(0.5, 0.9 + 0.02 * (cur.quality - 70)));
      const empSlope = skipVuln && Number.isFinite(prevQ) && prevQ - cur.quality > 0.15 ? (prevS - reading) / (prevQ - cur.quality) : NaN;
      const fall = (reading - stepAim) / (Number.isFinite(empSlope) ? Math.max(0.08, Math.min(2.5, empSlope)) : defSlope);
      const lowerQ = Math.round((cur.quality - fall) * 100) / 100;
      const lower = {...cur, quality: lowerQ,
        ...(cur.lowFilteredQuality !== undefined && {lowFilteredQuality: Math.round((cur.lowFilteredQuality - fall) * 100) / 100})};
      if (!(lower.quality > 8)) break;
      const next = scoreWhole(lower);
      if (!(next >= keepBar)) break;
      prevQ = cur.quality; prevS = reading;
      before = best; best = cur = lower; reading = next;
    }
    if (best !== decision && intent > 0.92 + 1e-9 && !(scoreWhole(best, true) >= keepBar)) best = before;
    data.ahead?.(0, 0); return keepIfMatch(best);
  }
  for (let step = 0; score < T && step < FLOOR.steps && d.quality < top; step++) {
    const rise = Math.min(top, d.quality + (floorTarget(FLOOR.aim) - score) / over('slope', Math.max(0.5, 0.9 + 0.02 * (d.quality - 70)))) - d.quality;
    d = {...d, quality: Math.round((d.quality + rise) * 100) / 100,
      ...(d.lowFilteredQuality !== undefined && {lowFilteredQuality: Math.min(top, Math.round((d.lowFilteredQuality + rise) * 100) / 100)})};
    score = scoreWhole(d);
  }
  data.ahead?.(0, 0);
  const out2 = score >= T || d.quality >= top ? d : {...d, quality: top, lowFilteredQuality: undefined}; return keepIfMatch(out2);
}

export function stillFloorSync(intent, picture, decision, signal, effort) {
  if (typeof document !== 'undefined' || !ensureKernels()) return null;
  try { return stillFloorNow(intent, picture, decision, signal, effort); }
  finally { shrinkRebuildKernels(); shrinkMetricPool(); }
}

export const stillFloor = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : async function stillFloor(intent, picture, decision, signal, effort) {
  if (signal?.aborted) throw signal.reason;
  await ready(() => { if (signal?.aborted) throw signal.reason; });
  try { return stillFloorNow(intent, picture, decision, signal, effort); }
  finally { shrinkRebuildKernels(); shrinkMetricPool(); }
}

function calibratedVulnMargin(intent, facts, wide) {
  const b = facts.blocks, gr = b ? b.slope50 - b.spread50 : 0.15;
  const coarseBias = b && b.spread10 > 0.30 && b.spread50 > 1.15 ? Math.min(1, (b.spread10 - 0.25) / 0.40) : 0;
  const spreadGap = b ? Math.max(0, Math.min(1.2, b.spread50 - b.spread10 - 1.5)) : 0;
  const grainLift = Math.max(-0.18, gr - 0.08) * (gr < 0.08 ? 1.8 : 1.75 + 2.4 * coarseBias);
  const lowQ = Math.max(0, (0.85 - intent) / 0.15) * (0.20 + 0.70 * coarseBias + ((facts.pixels ?? facts.width * facts.height) > 2e6 ? 0.45 : 0));
  const highQ = Math.max(0, (intent - 0.82) / 0.08) * (0.12 + 1.15 * Math.max(0, gr - 0.12) + 0.92 * spreadGap) +
    Math.max(0, (intent - 0.90) / 0.05) * (0.22 + 0.25 * coarseBias);
  return 0.18 + grainLift + lowQ + highQ + (wide ? 0.04 : 0) + (coarseBias > 0.2 ? 0.30 * coarseBias : 0);
}

function calibrateVulnWindow(intent, picture, decision, signal, _wide, effort) { const wide = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && _wide;
  const check = () => { if (signal?.aborted) throw signal.reason; };
  check();
  const {data, width, height} = picture, {facts} = decision, colorSpace = wide ? 'display-p3' : 'srgb';
  const whole = width * height <= 160000, side = Math.min(256, width & ~7 || width, height & ~7 || height);
  const win = whole ? {pixels: data, x: 0, y: 0, width, height}
    : (wide ? photoWindow(data, width, height, undefined, 0, 0, true, side) : sharedVulnWindow(data, width, height, side)) ?? photoWindow(data, width, height);
  if (!win) return decision;
  const refBudget = Math.min(8 << 20, uploadCacheBudget(width * height));
  let ref = null;
  try {
    ref = refOf(win, wide, refBudget > 0 ? refBudget >> 1 : 0);
    const T = measuredLook(intent), Tm = overFrom('rebuild', T, measuredTarget(T));
    const aim = whole ? (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? Tm + 0.20 : overFrom('rebuild', T, measuredTarget(T) + 0.20) : Tm + over('vuln', calibratedVulnMargin(intent, facts, wide));
    const mlp = facts.blocks ? qualityLanding(intent, wide, 3, facts) : {quality: decision.lowFilteredQuality ?? decision.quality, slope: 0.85};
    const predictedSlope = over('slope', mlp.slope);
    const memo = {};
    const atQ = q => {
      const rq = Math.round(q * 100) / 100;
      return wide ? {...decision, quality: rq, lowFilteredQuality: undefined}
        : {...decision, quality: Math.min(NATIVE_STILL_CALIBRATION.maximumLossy, Math.round((rq + 0.5) * 100) / 100), lowFilteredQuality: rq};
    };
    const evalAt = q => {
      const probes = windowProbes(data, width, height, atQ(q), 3, false, colorSpace, memo, effort);
      if (!probes.length) return NaN;
      let s1 = Infinity;
      for (const p of probes) {
        s1 = Math.min(s1, windowLook(ref, win, p.image(win), wide));
        check();
      }
      return s1;
    };

    let lo = 8, hi = 99.2, loS = -Infinity, hiS = Infinity, prevQ = NaN, prevS = NaN;
    let q = Math.min(98.5, Math.max(15, Math.round(mlp.quality * 100) / 100)), settledQ = null;
    for (let i = 0; i < 2; i++) {
      const s = evalAt(q);
      if (!Number.isFinite(s)) return decision;
      if (s < aim) { if (q > lo) { lo = q; loS = s; } }
      else { if (q < hi) { hi = q; hiS = s; } }
      if (s >= aim - 0.10 && s <= aim + 0.25) { settledQ = q; break; }
      let nextQ;
      if (Number.isFinite(loS) && Number.isFinite(hiS) && hi > lo + 0.08) {
        const t = Math.max(0.12, Math.min(0.88, (aim - loS) / Math.max(0.05, hiS - loS)));
        nextQ = lo + t * (hi - lo);
      } else {
        const rawSlope = Number.isFinite(prevQ) && Math.abs(q - prevQ) > 0.1 ? (s - prevS) / (q - prevQ) : predictedSlope;
        const slope = rawSlope > over('slope', 0.2) ? Math.min(over('slope', 2.5), rawSlope) : predictedSlope;
        nextQ = q + Math.max(-16, Math.min(16, (aim - s) / slope));
      }
      prevQ = q; prevS = s;
      nextQ = Math.max(lo === 8 ? 8 : lo + 0.06, Math.min(hi === 99.2 ? 99.2 : hi - 0.06, Math.round(nextQ * 100) / 100));
      if (Math.abs(nextQ - q) < 0.06) break;
      q = nextQ;
    }
    if (settledQ === null) {
      if (Number.isFinite(loS) && Number.isFinite(hiS)) {
        const t = Math.max(0, Math.min(1, (aim + 0.04 - loS) / Math.max(0.05, hiS - loS)));
        settledQ = Math.round((lo + t * (hi - lo)) * 100) / 100;
      } else if (Number.isFinite(hiS)) {
        settledQ = Math.max(8, Math.round((hi - Math.max(0, hiS - aim) / Math.max(over('slope', 0.45), predictedSlope)) * 100) / 100);
      } else {
        settledQ = Math.min(99.2, Math.round((lo + (aim - loS) / Math.max(over('slope', 0.35), predictedSlope)) * 100) / 100);
      }
    }
    return atQ(settledQ);
  } finally {
    ref?.release?.();
  }
}

const WIDE = /* @__PURE__ */ Object.freeze({whole: 200000, exact: 0.6, hard: 0.6, keep: 0.5, aim: 0.3, down: 20, up: 10, lift: -2.4, least: 25, probes: 2, intent: [0.3, 0.92],
  side: [1280, 1920, 4096], q: [0.5, 0.7, 0.9], margin: [[1.5, 1.5, 1.5], [3.0, 1.9, 1.8], [5.8, 4.3, 3.5]]});
function wideMargin(longSide, intent) {
  const along = (at, v, x) => { if (x <= at[0]) return v[0]; for (let k = 1; k < at.length; k++) if (x <= at[k]) return v[k - 1] + (v[k] - v[k - 1]) * (x - at[k - 1]) / (at[k] - at[k - 1]); return v.at(-1); };
  const {side, q, margin} = WIDE, row = margin.map(m => along(q, m, intent));
  return along(side.map(Math.log2), row, Math.log2(Math.max(1, longSide)));
}

const wideStillWindow = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function wideStillWindow(intent, picture, decision, signal) {
  if (!(intent >= WIDE.intent[0] - 1e-9 && intent <= WIDE.intent[1] + 1e-9)) return decision;
  const check = () => { if (signal?.aborted) throw signal.reason; };
  check();
  const {data, width, height} = picture;
  const whole = width * height <= WIDE.whole, vulnSide = width > 256 && height > 256 ? 256 : 128;
  const vulnWin = whole ? {pixels: data, x: 0, y: 0, width, height} : photoWindow(data, width, height, undefined, 0, 0, true, vulnSide) ?? photoWindow(data, width, height);
  const hardWin = whole ? null : hardestCrop(data, width, height);
  if (!vulnWin) return decision;
  const T = measuredLook(intent), W = overFrom('region', T, worstRegionFloor(T));
  const margin = whole ? over('rebuild', WIDE.exact) : over('wide', wideMargin(Math.max(width, height), intent));
  const lift = over('wide', WIDE.lift);
  let vulnRef = null, hardRef = null;
  try {
    vulnRef = refOf(vulnWin, true);
    hardRef = hardWin ? refOf(hardWin, true) : null;
    const at = quality => ({...decision, quality: Math.round(quality * 100) / 100, lowFilteredQuality: undefined});
    const read = candidate => {
      const probes = windowProbes(data, width, height, candidate, 3, false, 'display-p3');
      if (!probes.length) return null;
      let vulnS = Infinity, hardS = Infinity;
      for (const p of probes) {
        vulnS = Math.min(vulnS, windowLook(vulnRef, vulnWin, p.image(vulnWin), true));
        if (hardWin) hardS = Math.min(hardS, windowLook(hardRef, hardWin, p.image(hardWin), true));
        check();
      }
      return {s: Math.min(vulnS - (T + margin), hardWin ? hardS - (W + over('hard', WIDE.hard)) : Infinity), v: vulnS - T};
    };
    const surplus = candidate => read(candidate)?.s ?? NaN;
    const slope = q => over('slope', Math.max(0.65, 0.88 + 0.02 * (q - 70)));
    const q0 = decision.quality, floor = Math.max(WIDE.least, q0 - WIDE.down), top = Math.min(NATIVE_STILL_CALIBRATION.maximumLossy, q0 + WIDE.up), r0 = read(decision), s0 = r0 ? r0.s : NaN;
    if (!Number.isFinite(s0)) return decision;
    if (whole ? s0 < 0 : r0.v < lift) {
      let q = q0, s = s0;
      for (let i = 0; i < WIDE.probes && s < 0 && q < top; i++) {
        q = Math.min(top, q + (WIDE.aim - s) / slope(q) + 0.1);
        const next = surplus(at(q));
        if (!Number.isFinite(next)) return decision;
        s = next;
      }
      return at(q);
    }
    if (!(s0 > WIDE.keep) || q0 <= floor + 0.25) return decision;
    let pass = {q: q0, s: s0}, fail = null;
    for (let i = 0; i < WIDE.probes && pass.s > WIDE.aim + 0.1; i++) {
      let q = fail ? pass.q + (fail.q - pass.q) * (pass.s - WIDE.aim) / (pass.s - fail.s) : pass.q - (pass.s - WIDE.aim) / slope(pass.q);
      q = Math.max(floor, Math.min(pass.q - 0.35, q));
      if (!(q < pass.q - 0.3)) break;
      const s = surplus(at(q));
      if (!Number.isFinite(s)) break;
      if (s >= 0) pass = {q, s}; else fail = {q, s};
    }
    return pass.q === q0 ? decision : at(pass.q);
  } finally {
    vulnRef?.release();
    hardRef?.release();
  }
}

function stillWindowNow(intent, picture, decision, effort, signal, wide, cap = null, sharedState = null) {
  const reads = new Map(), out = stillWindowRead(intent, picture, decision, effort, signal, wide, cap, sharedState, reads);
  const score = reads.get(out);
  return score === undefined ? out : {...out, windowRead: {quality: out.quality, lowFilteredQuality: out.lowFilteredQuality, score}};
}

const MEASURED_LANDING = Object.freeze({aim: 0.025, band: 0.05, reads: 4});
const LOW_LANDING = Object.freeze({aim: 0.05, band: 0.2, reads: 4});
function mosaicThenWhole(data, width, height, intent, effort, flat, grain, rq, check, highQ = true, landing = MEASURED_LANDING) {
  const shownUnder = S2_LOOK ? over('rebuild', 0) : WRITTEN_UNDER, held = {whole: null}, T = measuredLook(intent), slope = over('slope', Math.max(0.5, 0.9 + 0.02 * (rq - 70)));
  const read = q => wholeLookAt(data, width, height, q, effort, flat, grain, check, held, highQ) - shownUnder;
  const sampler = tileSampler(data, width, height, check, held);
  try {
    if (sampler) return landSampled(q => {
      const p = lowPhotoWindow(data, width, height, {quality: Math.min(99.49, Math.round((q + 0.5) * 100) / 100), effort, smooth: false, lowFilteredQuality: q, lowHighQ: highQ, uploadFlat: flat, grain});
      return p ? sampler.read('m' + q, [p]) : NaN;
    }, read, () => sampler.refit(held.whole?.last), rq, T, 99.4, 20, slope, landing).q;
    const s0 = read(rq);
    return Number.isFinite(s0) ? landOnWhole(read, rq, s0, T, 99.4, 20, slope, landing).q : rq;
  } finally { sampler?.release(); held.whole?.release(); }
}

function wholeLookAt(data, width, height, q, effort, flat, grain, check, held = null, highQ = true) {
  const probe = lowPhotoWindow(data, width, height, {quality: Math.min(99.49, Math.round((q + 0.5) * 100) / 100), effort, smooth: false, lowFilteredQuality: q, lowHighQ: highQ, uploadFlat: flat, grain});
  const own = held ?? {whole: null};
  try { return probe?.band ? bandedLook(data, width, height, probe, check, null, own) : NaN; }
  finally { if (!held) own.whole?.release(); }
}

function meterLandingNow(intent, picture, decision, signal, effort, highQ = decision.lowHighQ !== false) {
  const check = () => { if (signal?.aborted) throw signal.reason; };
  check();
  const {data, width, height} = picture;
  const flat = uploadFlat(data, width, height), grain = !flat && uploadGrain(data, width, height, effort);
  const aim = measuredLook(intent) + over('rebuild', 0), start = decision.lowFilteredQuality ?? 94;
  const seed = settleSampledLook(data, width, height, aim, start, q => uploadBandPicture(flat, grain, q, highQ), flat, check);
  const rq = mosaicThenWhole(data, width, height, intent, effort, flat, grain, seed.quality, check, highQ, highQ ? MEASURED_LANDING : LOW_LANDING);
  const {landModel: _lm, calibratedWindow: _cw, ...clean} = decision;
  return {...clean, quality: Math.min(99.49, Math.round((rq + 0.5) * 100) / 100), lowFilteredQuality: rq,
    lowHighQ: highQ, noFloor: true};
}

function stillWindowRead(intent, picture, decision, effort, signal, _wide, cap, sharedState, reads) { const wide = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && _wide;
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && wide) return wideStillWindow(intent, picture, decision, signal);
  if (decision?.landModel) return meterLandingNow(intent, picture, decision, signal, effort, decision.lowHighQ !== false);
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && decision?.coeffLand) return sampledSettleNow(intent, picture, decision, effort, signal);
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && decision?.calibratedWindow) return calibrateVulnWindow(intent, picture, decision, signal, false, effort);
  const model = modelStart(decision, intent);
  if (!usesRegionalCalibration(intent, effort) && !model) return retainedStillWindow(intent, picture, decision, effort, signal, sharedState);
  const unread = () => {
    if (!model) return decision;
    const today = todayOf(decision);
    return usesRegionalCalibration(intent, effort) || ownedStillWindow(today, effort, intent)
      ? stillWindowNow(intent, picture, today, effort, signal, wide, cap, sharedState) : today;
  };
  const check = () => { if (signal?.aborted) throw signal.reason; };
  check();
  const {data, width, height} = picture, {facts} = decision, colorSpace = wide ? 'display-p3' : 'srgb';
  const q1 = decision.quality;
  const minDownQ = model ? Math.max(MODEL.least, q1 - 7.0) : Math.max(intent * 100 - 1.5, q1 - (wide ? 9.5 : 7.0));
  const noDownRoom = q1 <= minDownQ + 0.25 || q1 - minDownQ < 0.35;
  if (wide && noDownRoom) return decision;
  const cappedAbove = !!(cap && cap.lowFilteredQuality === undefined && Math.min(q1, Math.round(q1 * 100) / 100) >= cap.quality - 0.011);
  if (cappedAbove && noDownRoom) return unread();

  const isLarge = largePhotograph(facts);
  const vulnSide = width > 256 && height > 256 ? 256 : 128;
  const vulnWin = sharedVulnWindow(data, width, height, vulnSide) ?? photoWindow(data, width, height);
  if (!vulnWin) return unread();

  const T = measuredLook(intent), W = overFrom('region', T, worstRegionFloor(T));
  const top = NATIVE_STILL_CALIBRATION.maximumLossy;
  const gray = facts.chroma < 2 && (facts.paletteSlots ?? 0) > 64 ? 2 * Math.max(0, Math.min(1, (0.8 - intent) / 0.1)) : 0;
  const liftMargin = over(isLarge ? 'large' : 'vuln', isLarge ? largeMargin(intent) + gray : 2.3 + Math.max(0, 12 - facts.gradient) / 8);

  const downGlobalBase = (vulnSide === 256 ? 2.45 : 2.85) + gray + (wide ? 0.55 : 0) + Math.max(0, 12 - facts.gradient) / 4;
  const downHardBase = 2.35 + (wide ? 0.45 : 0);
  const downGlobalMargin = over('vuln', downGlobalBase), downHardMargin = over('hard', downHardBase);

  const refBudget = Math.min(8 << 20, uploadCacheBudget(width * height));
  const makeRef = win => refOf(win, wide, refBudget > 0 ? refBudget >> 1 : 0);
  const vHolder = !wide && sharedState ? sharedVulnRef(sharedState, vulnWin, width * height) : {ref: makeRef(vulnWin), owned: true};
  const vulnRef = vHolder.ref;
  let hardWin, hardRef = null, hardReady = false;
  const ensureHard = () => {
    if (!hardReady) {
      hardWin = hardestCrop(data, width, height);
      hardRef = hardWin ? makeRef(hardWin) : null;
      hardReady = true;
    }
    return hardWin;
  };
  const probeEffort = 3, memo = !wide && sharedState ? (sharedState.memo ??= {}) : {};
  let smoothRead = memo.smooth;
  try {
    const at = quality => {
      const qRound = Math.round(quality * 100) / 100;
      const {lowFilteredQuality: _, ...rest} = decision;
      const lowFilteredQuality = wide ? undefined : filteredStillQuality(intent, facts, qRound, probeEffort);
      return {...rest, quality: qRound, ...(lowFilteredQuality !== undefined && {lowFilteredQuality})};
    };
    const probesFor = d => {
      const smooth = !wide && smoothDecides(d) && (memo.smooth = smoothRead ??= smoothPhoto(data, width, height, facts));
      return windowProbes(data, width, height, d, probeEffort, smooth, colorSpace, memo, effort);
    };
    const evalVuln = probes => {
      let vulnS = Infinity;
      for (const p of probes) {
        vulnS = Math.min(vulnS, evalProbeOnWin(sharedState, vulnRef, vulnWin, p, wide));
        check();
      }
      return vulnS;
    };
    const evalHard = probes => {
      const hw = ensureHard();
      if (!hw) return Infinity;
      let hardS = Infinity;
      for (const p of probes) {
        hardS = Math.min(hardS, windowLook(hardRef, hw, p.image(hw), wide));
        check();
      }
      return hardS;
    };

    const p1 = probesFor(decision);
    if (!p1.length) return unread();
    const vuln1 = evalVuln(p1);
    if (!Number.isFinite(vuln1)) return unread();
    let hard1;
    if (model) {
      const b = facts.blocks;
      hard1 = evalHard(p1);
      const margin = isLarge || b && b.slope50 - b.spread50 >= NATIVE_STILL_CALIBRATION.windowGrain ? liftMargin : over('vuln', MODEL.lift);
      if (vuln1 < T + margin || hardWin && hard1 < W + over('hard', MODEL.hard)) return unread();
      const {today: _, ...kept} = decision; decision = kept;
    }
    reads.set(decision, vuln1);
    if (sharedState && !wide && vulnSide === LARGE.side) {
      sharedState.vuln1 = {quality: decision.quality, lowFilteredQuality: decision.lowFilteredQuality, score: vuln1, memo};
    }

    const b = facts.blocks, wantsLift = !wide && (isLarge || b && b.slope50 - b.spread50 >= NATIVE_STILL_CALIBRATION.windowGrain);
    const liftTarget = T + liftMargin;
    if (wantsLift && vuln1 < liftTarget && q1 < top) {
      if (cappedAbove) return decision;
      const slope = over('slope', Math.max(0.5, 0.9 + 0.02 * (q1 - 70)));
      if (isLarge) {
        const q2 = Math.min(top, q1 + Math.min(LARGE.step, (liftTarget - vuln1) / slope));
        const p2 = probesFor(at(q2));
        if (!p2.length) return decision;
        const vuln2 = evalVuln(p2);
        const rise = Math.max(0.05, (vuln2 - vuln1) / Math.max(0.05, q2 - q1));
        return at(Math.min(top, (vuln2 >= liftTarget ? q1 + (liftTarget - vuln1) / rise : q2 + (liftTarget - vuln2) / rise) + 0.15));
      }
      return at(Math.min(top, q1 + (liftTarget - vuln1) / slope + 0.15));
    }
    const vulnSurplus = vuln1 - (T + downGlobalMargin);
    if (wide && !(vulnSurplus > 0.8)) return decision;

    hard1 ??= evalHard(p1);
    if (!wide && hardWin && hard1 < W + over('hard', 1.2) && q1 < top) {
      if (cappedAbove) return decision;
      const slope = over('slope', Math.max(0.5, 0.85 + 0.02 * (q1 - 70)));
      return at(Math.min(top, q1 + (W + over('hard', 1.4) - hard1) / slope));
    }

    const surplus = Math.min(vulnSurplus, hardWin ? hard1 - (W + downHardMargin) : Infinity);
    if (!(surplus > 0.8) || noDownRoom) return decision;

    const estSlope = over('slope', Math.max(0.65, 0.88 + 0.02 * (q1 - 70)));
    const q2 = Math.max(minDownQ, Math.round((q1 - Math.min(8.5, surplus / estSlope)) * 100) / 100);
    if (q1 - q2 < 0.35) return decision;
    const cand2 = at(q2), p2 = probesFor(cand2);
    if (!p2.length) return decision;
    const vuln2 = evalVuln(p2), hard2 = evalHard(p2);
    const s2Surplus = Math.min(vuln2 - (T + downGlobalMargin), hardWin ? hard2 - (W + downHardMargin) : Infinity);
    reads.set(cand2, vuln2);
    if (s2Surplus >= 0) return cand2;

    const rise = Math.max(over('slope', 0.3), (surplus - s2Surplus) / Math.max(0.1, q1 - q2));
    const q3 = Math.max(minDownQ, Math.min(q1, q2 + (0.45 - s2Surplus) / rise));
    if (q1 - q3 < 0.35) return decision;
    const cand3 = at(q3), p3 = probesFor(cand3);
    if (!p3.length) return decision;
    const hardFloor3 = (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? W + downHardMargin - 0.15 : W + over('hard', downHardBase - 0.15);
    const vulnFloor3 = (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? T + downGlobalMargin - 0.15 : T + over('vuln', downGlobalBase - 0.15);
    if (hardWin) {
      for (const p of p3) {
        const hs = windowLook(hardRef, hardWin, p.image(hardWin), wide);
        check();
        if (!(hs >= hardFloor3)) return decision;
      }
    }
    let vuln3 = Infinity;
    for (const p of p3) {
      const vs = evalProbeOnWin(sharedState, vulnRef, vulnWin, p, wide);
      check();
      if (!(vs >= vulnFloor3)) return decision;
      vuln3 = Math.min(vuln3, vs);
    }
    reads.set(cand3, vuln3);
    return cand3;
  } finally {
    if (vHolder.owned) vulnRef?.release?.();
    hardRef?.release?.();
  }
}

function retainedStillWindow(intent, picture, decision, effort, signal, sharedState = null, coded = effort) {
  const check = () => { if (signal?.aborted) throw signal.reason; };
  check();
  const {data, width, height} = picture, {facts} = decision;
  if (largePhotograph(facts)) return retainedLargeWindow(intent, picture, decision, effort, check, sharedState, coded);
  const smooth = smoothDecides(decision) && smoothPhoto(data, width, height, facts);
  const probe = lowPhotoWindow(data, width, height, {...decision, effort, coded, smooth});
  if (!probe) return decision;
  const window = photoWindow(data, width, height);
  const reference = refOf(window, false);
  let score;
  try { score = windowLook(reference, window, probe.image(window), false); } finally { reference.release(); }
  check();
  const margin = over('vuln', 2.3 + Math.max(0, 12 - facts.gradient) / 8);
  const deficit = measuredLook(intent) + margin - score;
  if (!(deficit > 0)) return decision;
  const lift = deficit / over('slope', Math.max(0.5, 0.9 + 0.02 * (probe.quality - 70))) + 0.15;
  return probe.filtered ? {...decision, lowFilteredQuality: Math.min(NATIVE_STILL_CALIBRATION.maximumLossy, probe.quality + lift)}
    : {...decision, quality: Math.min(NATIVE_STILL_CALIBRATION.maximumLossy, decision.quality + lift)};
}

function retainedLargeWindow(intent, picture, decision, effort, check, sharedState = null, coded = effort) {
  const {data, width, height} = picture, {facts} = decision;
  const window = sharedVulnWindow(data, width, height, LARGE.side);
  if (!window) return decision;
  const gray = facts.chroma < 2 && (facts.paletteSlots ?? 0) > 64 ? 2 * Math.max(0, Math.min(1, (0.8 - intent) / 0.1)) : 0;
  const target = (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? measuredLook(intent) + largeMargin(intent, effort) + gray : measuredLook(intent) + over('large', largeMargin(intent, effort) + gray);
  const top = NATIVE_STILL_CALIBRATION.maximumLossy;
  const slope = q => over('slope', Math.max(0.5, 0.9 + 0.02 * (q - 70)));
  const reused = sharedState?.vuln1 && effort === 3 &&
    sharedState.vuln1.quality === decision.quality && sharedState.vuln1.lowFilteredQuality === decision.lowFilteredQuality
    ? sharedState.vuln1 : null;
  const q1 = decision.quality;
  if (reused && (!(target > reused.score) || !Number.isFinite(reused.score) || q1 >= top)) return decision;
  const rHolder = sharedState ? sharedVulnRef(sharedState, window, width * height) : (() => {
    const refBudget = Math.min(8 << 20, uploadCacheBudget(width * height));
    return {ref: refOf(window, false, refBudget), owned: true};
  })();
  const reference = rHolder.ref;
  const memo = reused?.memo ?? (sharedState ? (sharedState.memo ??= {}) : {});
  let smoothRead = memo.smooth;
  try {
    const read = d => {
      const smooth = smoothDecides(d) && (memo.smooth = smoothRead ??= smoothPhoto(data, width, height, facts));
      let score = Infinity;
      for (const probe of windowProbes(data, width, height, d, effort, smooth, 'srgb', memo, coded)) {
        score = Math.min(score, evalProbeOnWin(sharedState, reference, window, probe, false));
        check();
      }
      return score;
    };
    const at = quality => {
      const {lowFilteredQuality: _, ...rest} = decision, lowFilteredQuality = filteredStillQuality(intent, facts, quality, effort);
      return {...rest, quality, ...(lowFilteredQuality !== undefined && {lowFilteredQuality})};
    };
    const s1 = reused ? reused.score : read(decision);
    if (!(target > s1) || !Number.isFinite(s1) || q1 >= top) return decision;
    let qa = q1, sa = s1, qb = Math.min(top, q1 + Math.min(LARGE.step, (target - s1) / slope(q1))), sb = read(at(qb));
    const line = () => { const rise = Math.max(0.05, (sb - sa) / (qb - qa)); return sb >= target ? qa + (target - sa) / rise : qb + (target - sb) / rise; };
    if (sb < target && qb < top && line() > qb + LARGE.step) {
      qa = qb; sa = sb; qb = Math.min(top, qb + Math.min(LARGE.step, (target - sb) / slope(qb))); sb = read(at(qb));
    }
    return at(Math.min(top, qb + LARGE.step, line() + 0.15));
  } finally {
    if (rHolder.owned) reference?.release?.();
  }
}
