const screens860 = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_SCREENS_860__ === false);
// SPDX-License-Identifier: MIT
import {CAPTURE_DEFAULTS} from './v7/defaults.mjs';
import {unit, stage, carried, journaling, unread, PASSED, journalJoin} from './step-journal.mjs';
import {hasMemo, getMemo, setMemo, spaceKey} from './call-memo.mjs';
import {BitWriter, packSigned} from './bits.mjs';
import {captureHeld, exclusive, turn} from './turn.mjs';
import {admitOptions, admitPixels, admitSize, admitOutputSize, answer, fault, guard} from './admit.mjs';
import {abortReason, hostShort} from './fault.mjs';
import {fullFrame, groupLayout, groupRect, writeHeaderFields as generalHeader, writeModularFrameHeader as generalFrame, assembleCodestream as generalAssembly} from './frame.mjs';
import {writeCaptureHeaderFields, writeCaptureFrameHeader, assembleCaptureCodestream, writeCaptureModularHeader} from './capture-headers.mjs';
import {pixelKeys, screenColumns, screenCrop, screenRegions, viewPixels, writeScreenBackground} from './screen-crop.mjs';
import {leaf, split, writeTree, writeModularHeader as generalModular, setUiTinyTree} from './modular.mjs';
import {WEIGHTED_PREDICTOR, WEIGHTED_PROPERTY} from './weighted-policy.mjs';
import {kernelFail, captureFrameRows, capturePageGroupStats, captureCopies, captureHold, captureRelease, captureRgbaShape, captureLiterals, captureScan, captureTextDelta, captureDenseTiles, treeArena, captureWeighted, captureStripMargin as stripMarginBpp, captureResidualCopies2d as has2dResidualCopies, captureWeightedLanes, captureColourGroup, captureWeightedPieces, capturePrune, captureNearestWalk, captureRowsModel, captureRowsBits, compileCaptureKernels, requireCaptureKernels, WEIGHTED_BANDS} from './capture-kernels.mjs';
import {upTo, intervals, spatialLookup, LITERAL_CONFIGS, SMALL, log2x32, valueCounts, sortedCode, DISTANCE_CONFIGS, distancePrice, distanceCode, countTokens, writeChannels, learnedRuns, writeCaptureStream, letGoStreamKeys, setStreamLevel, setStreamProbe} from './capture-modular-stream.mjs';
import {capturePatches, capturePeel, captureCardPeel, fillPatches, writeAtlasFrameHeader, writeCapturePatches, writePatchedFrameHeader} from './capture-patches.mjs';
import {buildCode, compactCode, prefixCodeBits, hybridToken, uintConfig, writeHistograms, smallCoding, setSmallCoding, jobSmall} from './prefix.mjs';
import {SCREEN_SPECIAL_DISTANCES} from './screen-codes.mjs';
import {screenLike, sharedFlatSamples, screenFlatShortCircuit, screenCardPeel} from './screen-samples.mjs';
import './prefix-small.mjs';

const SMALL_FLOOR = 1 << 16, NEAREST_LIMIT = 4096, DIM = 1024, PALETTE_LIMIT = 16384, RARE_PALETTE = 8192, SMALL_PICTURE = 1 << 18;
const NEVER = 1 << 30;
export const DEFAULT_EFFORT = CAPTURE_DEFAULTS.effort;
const PEEL_UP_TO = 2100000;
const L3 = {indexDepth: 24, lazyUnder: NEVER, nice: NEVER, tree: {split: 96, min: 128, nodes: 48}, prices: 4, weighted: 'sample',
  palette: 'scan', routes: 'rare', alphaPlane: 'soft', patches: 'peel', peelLeast: 0.01, peelUpTo: PEEL_UP_TO, patchesAbove: 'one', smallBoth: true, floor: false, oneFrame: true, smallGroups: true, fineTiles: true, compareTiles: true, needs: [], textDelta: false,
  lane: true, channelsToo: true};
const L3_ANS = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)
  ? {...L3, ans: true, needs: ['ans']} : null;
export const losslessE3 = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_LOSSLESS_E3 === true;
const L3_ANS_E3 = L3_ANS && {...L3_ANS, indexDepth: 28, tree: {split: 96, min: 128, nodes: 56}, prices: 8};
const l3Ans = () => ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && losslessE3()) ? L3_ANS_E3 : L3_ANS;
const L4 = {...L3, textDelta: false, rowCopies: true, indexRamp: true, patches: 'peel', peelLeast: undefined, peelUpTo: Infinity, indexDepth: 64, tree: {split: 96, min: 128, nodes: 96}, prices: 50, routes: 'all', alphaPlane: 'all', floor: true, smallGroups: false, fineTiles: false, compareTiles: false};
const L5 = {...L4, smallBoth: false, weighted: 'both', palette: 'both', rcts: [6]};
function deepLevels() {
  const L6 = {...L5, trees: 'learned', needs: ['trees'], peelLeast: 0.004};
  const L7 = {...L6, ans: true, gpu: true, treeContexts: true, needs: ['ans', 'trees']};
  const NINE = [{peelLeast: 0}, {minCopy: 5}, {glyph: 10}, {common: 32}, {minCopy: 4}, {glyph: 24}, {common: 8}, {lazyUnder: 8},
    {learnRcts: [6, 0, 1, 2, 3, 4, 5], learn: {samples: 1 << 22}}, {signs: true, tree: {split: 32, min: 32, nodes: 384}}, {morton: true},
    {channels: true}, {indexPredict: true}];
  const E8 = {...L7, also: NINE.slice(0, 4).map(delta => ({...L7, ...delta, delta}))};
  const E9 = {...L7, needs: ['ans', 'trees', 'signs'], combine: true, also: NINE.map(delta => ({...L7, ...delta, delta}))};
  return [L6, L7, E8, E9];
}
const FLOOR2 = {...L3, smallBoth: false, lane: false, channelsToo: false, textDelta: false, indexDepth: 16, lazyUnder: 32, routes: 'one', alphaPlane: 'never', patches: false, patchesAbove: false, fineTiles: false, compareTiles: false};
const L1 = {...L3, smallBoth: false, patchesAbove: false, compareTiles: false, lane: false, channelsToo: false, textDelta: false, routes: 'one', alphaPlane: 'never'};
export const LEVELS = [null, L1, {...L1, channelsToo: true, smallBoth: true},
  L3, ...((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true || typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) ? [] : [L4, L5]), ...(!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ? deepLevels() : [])];
const L1_COMPARE = {indexDepth: 4, lazyUnder: 0, nice: 16, tree: {split: 96, min: 512, nodes: 16}, prices: 2, weighted: 'sample',
  palette: 'scan', routes: 'one', alphaPlane: 'never', patches: false, floor: false, oneFrame: true, smallGroups: true, needs: [], textDelta: false,
  lane: false, channelsToo: false, gradient: true};
export const captureCompareLevel = effort => effort === 1 ? {[CAPTURE_LEVEL]: L1_COMPARE} : null;
let L = L3;
setStreamLevel(L3);
let shapeFloor = null;
export const CAPTURE_TOOLS = Symbol('capture tools');
export const CAPTURE_TOOLS_LEAN = Object.freeze({top: 5, next: 'jpegxl/capture-complete'});
let tools = CAPTURE_TOOLS_LEAN;
let steerNine = null;
export function useCaptureSteer(fn) { steerNine = fn; }
const writeHeaderFields = typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true ? writeCaptureHeaderFields : generalHeader;
const writeModularFrameHeader = typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true ? writeCaptureFrameHeader : generalFrame;
const writeModularHeader = typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true ? writeCaptureModularHeader : generalModular;
const assembleCodestream = typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true ? assembleCaptureCodestream : generalAssembly;

export {compileCaptureKernels};
export const CAPTURE_PREDICTOR_PROBE = /* @__PURE__ */ Symbol('capture predictor choices');
export const CAPTURE_BASE = Symbol('capture base layer');
export const CAPTURE_FLOOR = /* @__PURE__ */ Symbol('capture channel floor');
export const CAPTURE_SIZES = /* @__PURE__ */ Symbol('capture candidate sizes');
export const CAPTURE_LIMIT = /* @__PURE__ */ Symbol('capture size limit');
export const CAPTURE_SMALL_FLOOR = /* @__PURE__ */ Symbol('capture small exact floor');
export const CAPTURE_PATCHES = Symbol('capture patches');
const CAPTURE_PATCH_SLOT = Symbol('capture patch slot');
export const frameCapture = (frame, floor) => !frame ? {} : floor?.alpha ? {[CAPTURE_PATCHES]: false} : {[CAPTURE_PATCH_SLOT]: 1};
export const CAPTURE_TIMING = /* @__PURE__ */ Symbol('capture stage timing');
export const CAPTURE_HELPERS = Symbol('capture helpers');
export const CAPTURE_GPU = /* @__PURE__ */ Symbol('capture gpu');
export const CAPTURE_TRACE = /* @__PURE__ */ Symbol('capture byte trace');
export const CAPTURE_LEVEL = Symbol('capture level');
let timing = null, inner = 0;
function timed(stage, work) {
  if (typeof __RAPIER_JXL_PROBES__ !== 'undefined' || !timing) return work();
  const t0 = performance.now(), outer = inner;
  inner = 0;
  try { return work(); } finally {
    const spent = performance.now() - t0;
    timing[stage] = (timing[stage] || 0) + spent - inner; inner = outer + spent;
  }
}
if (typeof __RAPIER_JXL_PROBES__ === 'undefined') setStreamProbe({timed, timing: () => timing});
const losslessScreens = () => !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) &&
  !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
  !(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true);
const writeCodecChannels = (out, models, trace) => {
  setUiTinyTree(Boolean(L.ui860));
  try {
    return writeChannels(out, models, trace, (typeof __RAPIER_JXL_CAPTURE_LEAN__ === 'undefined' || !__RAPIER_JXL_CAPTURE_LEAN__) && L.ans && !(screens860() && L.ui860 && models.reduce((sum, m) => sum + m.count, 0) <= 512) ? tools.ans : null);
  } finally { setUiTinyTree(false); }
};

function scanColours(rgba, stride, x0, y0, w, h, limit, rows = false, blank = null) {
  if (limit === 0) return null;
  const scan = captureScan(pixelKeys(rgba), stride, x0, y0, w, h, Math.min(limit, w * h), rows, blank);
  if (scan === undefined) throw kernelFail();
  return scan;
}
const spreadBits = v => { v &= 255; v = (v | v << 8) & 0x00f00f; v = (v | v << 4) & 0x0c30c3; return (v | v << 2) & 0x249249; };
const mortonKey = c => ((c >>> 24) * 16777216 + (spreadBits(c) << 2 | spreadBits(c >>> 8) << 1 | spreadBits(c >>> 16))) >>> 0;
const rgbaKey = c => ((c & 255) << 24 | (c >>> 8 & 255) << 16 | (c >>> 16 & 255) << 8 | c >>> 24) >>> 0;
function captureSkewEligible(freq, total) {
  const sorted = freq.slice().sort(), n = freq.length;
  let top8 = 0;
  for (let i = Math.max(0, n - 8); i < n; i++) top8 += sorted[i];
  return !(top8 * 4 < total * 3 || sorted[n - 1] * 20 > total * 13);
}
function captureSkewBits(freq, total, bits, from, to) {
  const whole = log2x32(total);
  for (let i = from; i < to; i++) if (freq[i]) bits[i] = Math.max(32, whole - log2x32(freq[i]));
}
function captureSkewCopyCost(d, w) {
  const codes = spatialLookup(w)[1], spatial = d < codes.length && codes[d] >= 0;
  return 32 * (d === 1 || d === w ? 6 : spatial ? 10 : 7 + 31 - Math.clz32(d + 119)) + 32;
}

function pruneSkewCopies(model, n) {
  const {plane, stride, origin, width: w, height: h, minimum, count, pieceValue: V, pieceDistance: D} = model, total = w * h;
  let copies = 0;
  for (let k = 0; k < count; k++) if (D[k]) copies++;
  if (copies * 16 < total) return;
  const freq = new Uint32Array(n);
  for (let y = 0, row = origin; y < h; y++, row += stride) for (let x = 0; x < w; x++) freq[plane[row + x]]++;
  if (!captureSkewEligible(freq, total)) return;
  const bits = new Uint16Array(n);
  captureSkewBits(freq, total, bits, 0, n);
  const expand = new Uint8Array(count);
  let expanded = 0, kept = 0;
  for (let k = 0, x = 0, y = 0; k < count; k++) {
    const d = D[k];
    if (!d) { if (++x === w) { x = 0; y++; } continue; }
    const len = V[k] + minimum, copy = captureSkewCopyCost(d, w);
    let literal = 0;
    for (let j = 0, cx = x, i = origin + y * stride + x; j < len && literal <= copy; j++) {
      literal += bits[plane[i]];
      if (++cx === w) { cx = 0; i += stride - w + 1; } else i++;
    }
    if (literal <= copy) { expand[k] = 1; expanded += len - 1; } else kept++;
    x += len; while (x >= w) { x -= w; y++; }
  }
  if (!expanded) return;
  if (kept * 64 < copies) expand.fill(1);
  let size = 0;
  for (let k = 0; k < count; k++) size += D[k] && expand[k] ? V[k] + minimum : 1;
  const value = new Int32Array(size), distance = new Int32Array(size);
  for (let k = 0, j = 0, p = 0; k < count; k++) {
    if (D[k] && expand[k]) {
      for (let e = p + V[k] + minimum; p < e; p++) value[j++] = 2 * plane[origin + (p / w | 0) * stride + p % w];
      continue;
    }
    value[j] = V[k]; distance[j++] = D[k]; p += D[k] ? V[k] + minimum : 1;
  }
  model.count = size; model.pieceValue = value; model.pieceDistance = distance; model.pieceContext = new Uint8Array(size);
}

function paletteModel(colours, models, shape) {
  const opt = (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true)) && Boolean(L.optLz);
  if (!opt) for (const m of models) if (m.kind === 'index' && !m.group) timed('prune', () => pruneSkewCopies(m, colours.length));
  const n = colours.length, uses = captureLiterals(models, n);
  const morton = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) &&
    !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && L.morton;
  let commonCut = L.common ?? 16;
  if (screens860() && L.ui860 && L.common === undefined && opt && L.autoCommon8 && n <= 2048) commonCut = 8;
  const {order, sorted, remap, commonCount} = buildPaletteOrder(colours, uses, commonCut, morton ? 'morton' : 'rgba', true);
  const rare = order.length - commonCount;
  const rows = m => ((typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && L.rowCopies ? channelModel(m.plane, m.width, m.height, 'rows', 1, models[0]?.minimum ?? 3, true, m.width, 0, false, true)
    : channelModel(m.plane, m.width, m.height, 'rows');
  let meta = paletteMeta(sorted, shape), model = rows(meta);
  if (rare >= 16 && rare >= 2 * commonCount && rare <= (opt ? PALETTE_LIMIT : NEAREST_LIMIT)) {
    const from = commonCount, walk = order.slice();
    walked(colours, order, from, walk);
    const path = new Uint32Array(walk.length);
    for (let j = 0; j < walk.length; j++) path[j] = colours[walk[j]];
    const other = paletteMeta(path, shape), otherModel = rows(other);
    if (rowsBits(otherModel) < rowsBits(model)) {
      meta = other; model = otherModel;
      for (let j = 0; j < walk.length; j++) { order[j] = walk[j]; remap[walk[j]] = j; }
    }
  }
  captureLiterals(models, n, remap);
  for (const m of models) {
    timed('tree', () => learnContexts(m, remap, commonCount, order.length));
    if (opt && m.optMatches) timed('copies', () => optLzContextReParse(m, remap, order.length));
  }
  return {meta, model};
}

const TEXT_DELTA_PREDICTOR = 4;
function textDeltaCandidate(frame, width, height) {
  const stride = frame.stride ?? width, x = frame.x ?? 0, y = frame.y ?? 0;
  const built = captureTextDelta(frame.colours, frame.indices, stride, x, y, width, height);
  if (!built) return null;
  const pixels = width * height, mean = built.novel ? built.l1 / built.novel : 0;
  const hitRate = built.hits / pixels, novelRate = built.novel / pixels;
  if (!(hitRate >= 0.9 && mean <= 32 && novelRate >= 0.04) && !(mean <= 8 && novelRate >= 0.5)) return null;
  return built;
}
function deltaPaletteModel(deltas, count, channels, models, shape, predictor) {
  for (const m of models) if (m.kind === 'index' && !m.group) timed('prune', () => pruneSkewCopies(m, count));
  const uses = captureLiterals(models, count), common = [];
  let rare = 0;
  const keyOf = i => {
    const o = i * channels;
    return (deltas[o] + 256) * 65536 + (deltas[o + 1] + 256) * 256 + (deltas[o + 2] + 256);
  };
  for (let i = 0; i < count; i++) if (uses[i] >= (L.common ?? 16)) common.push(i); else if (uses[i]) rare++;
  common.sort((a, b) => uses[b] - uses[a] || keyOf(a) - keyOf(b));
  for (let lo = 4; lo < common.length; lo *= 2) {
    const hi = Math.min(common.length, lo * 2), slice = common.slice(lo, hi).sort((a, b) => keyOf(a) - keyOf(b));
    for (let j = lo; j < hi; j++) common[j] = slice[j - lo];
  }
  const keys = new Float64Array(rare);
  for (let i = 0, j = 0; i < count; i++) if (uses[i] && uses[i] < (L.common ?? 16)) keys[j++] = keyOf(i) * 65536 + i;
  keys.sort();
  const order = new Int32Array(common.length + rare), remap = new Int32Array(count);
  order.set(common);
  for (let j = 0; j < rare; j++) order[common.length + j] = keys[j] % 65536;
  const n = order.length, rows = new Int32Array(n * channels);
  for (let j = 0; j < n; j++) {
    remap[order[j]] = j;
    const o = order[j] * channels;
    for (let c = 0; c < channels; c++) rows[c * n + j] = deltas[o + c];
  }
  captureLiterals(models, count, remap);
  for (const m of models) timed('tree', () => learnContexts(m, remap, common.length, n));
  return {meta: {plane: rows, width: n, height: channels, transform: {type: 'palette', beginC: 0, numC: channels, nbColors: 0, nbDeltas: n, predictor}},
    model: channelModel(rows, n, channels, 'rows')};
}

const TREE_TOKENS = 128;

export function learnIndexContexts(model, remap, common, total, {split: splitCost, min, nodes, signs = false}) {
  const w = model.width, plane = model.plane, count = model.count, h = model.height;
  const indexCuts = [];
  for (let a = 0, b = 1; a < common - 1; [a, b] = [b, a + b]) if (!indexCuts.includes(a)) indexCuts.push(a);
  if (common) indexCuts.push(common - 1);
  for (let k = 1; k < 4; k++) { const c = common + Math.floor((total - common) * k / 4) - 1; if (c > (indexCuts[indexCuts.length - 1] ?? -1)) indexCuts.push(c); }
  const spread = n => { const cuts = []; for (let k = 1; k < 16; k++) { const c = Math.floor(n * k / 16) - 1; if (c > (cuts[cuts.length - 1] ?? -1)) cuts.push(c); } return cuts; };
  const cuts = [spread(h), spread(w), indexCuts, indexCuts];
  const binsOf = (list, n) => { const bins = new Uint8Array(n); for (let v = 0, b = 0; v < n; v++) { while (b < list.length && v > list[b]) b++; bins[v] = b; } return bins; };
  const yBin = binsOf(cuts[0], h), xBin = binsOf(cuts[1], w), indexBin = binsOf(indexCuts, total), binOf = new Uint8Array(remap.length);
  for (let i = 0; i < remap.length; i++) binOf[i] = indexBin[remap[i]];
  if (signs) cuts.push([-1, 0], [-1, 0], [-1, 0]);
  const span = (Math.max(...cuts.map(c => c.length)) + 1) * TREE_TOKENS, arena = treeArena(count, span, cuts.length, {w, h, colours: remap.length});
  arena.bin(plane, model.stride, model.origin, model.pieceValue, model.pieceDistance, model.minimum, yBin, xBin, binOf, remap);
  const records = arena.learn(cuts, splitCost, min, nodes, model.pieceContext), leaves = [];
  let r = 0;
  const node = () => {
    const property = records[r++], cut = records[r++];
    if (property < 0) { const l = leaf(0); l.local = cut; leaves.push(l); return l; }
    const n = split(TREE_PROPERTY[property], cuts[property][cut], null, null);
    n.left = node(); n.right = node();
    return n;
  };
  model.tree = node();
  model.leaves = leaves; model.classes = leaves.length;
}

function learnContexts(model, remap, common, total) {
  const signs = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && Boolean(L.signs && tools.signs);
  learnIndexContexts(model, remap, common, total, {...L.tree, signs});
}

const TREE_PROPERTY = [2, 3, 7, 6, 10, 11, 12];

let lastWalk = null;
function walked(colours, order, from, walk) {
  const w = lastWalk;
  if (w && w.from === from && w.order.length === order.length && w.colours.length === colours.length && w.order.every((v, i) => v === order[i] && w.colours[v] === colours[v])) {
    walk.set(w.walk); return;
  }
  captureNearestWalk(colours, order.subarray(from), walk.subarray(from), colours[from ? order[from - 1] : order[from]]);
  lastWalk = {from, order: order.slice(), colours: colours.slice(), walk: walk.slice()};
}

function rowsBits({count, pieceValue: V, pieceDistance: D, pieceContext: C, classes}) {
  return captureRowsBits(V, D, C, count, classes, (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__));
}
function rowsPieces(values, w, h, contexts, classes, minimum) {
  const n = w * h, plain = {count: n, value: values, distance: new Int32Array(n), context: contexts};
  const c = captureCopies(Uint16Array.from(values), w, 0, w, h, contexts, L.indexDepth, minimum, 1, spatialLookup(w)[0], L.lazyUnder, L.nice);
  const bits = p => rowsBits({count: p.count, pieceValue: p.value, pieceDistance: p.distance, pieceContext: p.context, classes});
  return bits(c) + 32 < bits(plain) ? c : plain;
}
function paletteMeta(colours, shape) {
  const n = colours.length, channels = shape.channels, rows = new Int32Array(n * channels);
  for (let c = 0; c < channels; c++) for (let i = 0; i < n; i++)
    rows[c * n + i] = (colours[i] >>> (8 * (shape.colour === 1 && c === 1 ? 3 : c))) & 255;
  return {plane: rows, width: n, height: channels, transform: {type: 'palette', beginC: 0, numC: channels, nbColors: n}};
}

const SMOOTH_CUTS = [-13, -3, -1, 0, 2, 12];
function smoothBin(value) {
  const magnitude = Math.abs(value);
  return (magnitude > 0) + (magnitude > 2) + (magnitude > 12);
}


function predictSmooth(plane, w, h, values, contexts, step) {
  const bound = (step - 1) >> 1;
  for (let i = 0, x = 0, y = 0, size = w * h; i < size; i++, x++) {
    if (x === w) { x = 0; y++; }
    const west = x ? plane[i - 1] : y ? plane[i - w] : 0, north = y ? plane[i - w] : west,
      northWest = x && y ? plane[i - w - 1] : west;
    const low = west < north ? west : north, high = west < north ? north : west, gradient = west + north - northWest;
    const prediction = gradient < low ? low : gradient > high ? high : gradient;
    let residual = plane[i] - prediction;
    if (step > 1) {
      residual = residual >= 0 ? (residual + bound) / step | 0 : -((bound - residual) / step | 0);
      plane[i] = prediction + residual * step;
    }
    values[i] = packSigned(residual);
    contexts[i] = smoothBin(west - northWest) * 4 + smoothBin(northWest - north);
  }
}

const stripMargins = /* @__PURE__ */ new WeakMap();
function useWeighted(plane, w, h) {
  const cached = stripMargins.get(plane);
  if (cached !== undefined) return cached.chooseW ? 1 : 0;
  const m = stripMarginBpp(plane, w, h, h);
  if (typeof plane.constant === 'boolean') stripMargins.set(plane, m);
  return m.chooseW;
}
function useWeightedGroup(planes, w, h) {
  if (w * h < 4096 || h < 8) return true;
  let sumM = 0;
  for (let c = 0; c < 3; c++) if (!constantPlane(planes[c])) {
    const p = planes[c];
    let m = stripMargins.get(p);
    if (m === undefined) { m = stripMarginBpp(p, w, h, 2); if (typeof p.constant === 'boolean') stripMargins.set(p, m); }
    sumM += m.marginBpp;
  }
  return sumM > 0.02;
}

function singletonFastCopies(plane, w, h) {
  const last = h - 8, positions = [last, Math.floor(2 * last / 3), Math.floor(last / 3), 0];
  let previous = -1, copies = 0, fast = 0;
  const bits = model => {
    const writer = new BitWriter(256);
    writeCaptureStream(writer, [model], null);
    return writer.bitLength;
  };
  for (const y of positions) {
    if (y === previous) continue;
    previous = y;
    const strip = plane.subarray(y * w, (y + 8) * w);
    Object.defineProperty(strip, 'constant', {value: false});
    copies += bits(channelModel(strip, w, 8, 'smooth', 1, 4, false));
    fast += bits(gradientModel(captureWeightedLanes([strip], w, 8, 4, SMALL, true)[0], strip, w, 4));
  }
  return fast < copies;
}

function smoothTree(leaves, step) {
  return intervals(10, SMOOTH_CUTS, a => intervals(11, SMOOTH_CUTS, b => {
    const node = leaf(5, 0, step);
    node.local = Math.abs(a - 3) * 4 + Math.abs(b - 3); leaves.push(node);
    return node;
  }));
}


function channelModel(plane, w, h, kind, step = 1, minimum = 3, weighted = true, stride = w, origin = 0, searched = kind === 'index', rowCopies = false) {
  if (kind === 'smooth' && !searched && constantPlane(plane)) {
    const tree = leaf(0, plane[0]); tree.local = 0;
    return {kind, tree, leaves: [tree], classes: 1, width: w, plane, minimum, count: 1, constant: true, pieceValue: Int32Array.of(0), pieceDistance: Int32Array.of(0), pieceContext: Uint8Array.of(0)};
  }
  if (kind === 'smooth' && step === 1 && weighted) {
    return weightedModel(captureWeightedPieces(plane, w, h, minimum, weighted === 2 ? 8 : 0), plane, w, minimum);
  }
  const fastSmooth = kind === 'smooth' && step === 1;
  const n = w * h, values = kind === 'index' || fastSmooth ? plane : kind === 'rows' ? new Int32Array(n) : new Uint16Array(n);
  const contexts = kind === 'index' || fastSmooth ? null : new Uint8Array(n), leaves = [], scale = kind === 'index' ? 2 : 1;
  let tree, classes = 1;
  if (kind === 'index') {
    tree = leaf(0);
  } else if (kind === 'rows') {
    classes = 3 * h;
    const chosen = captureRowsModel(plane, w, h, values, contexts);
    const node = local => { const l = leaf([1, 2, 5][chosen[local]]); l.local = local; leaves.push(l); return l; };
    tree = intervals(2, upTo(h - 1), row => row ? split(11, 8, node(row * 3 + 2),
      split(11, 0, node(row * 3 + 1), split(11, -1, node(row * 3), split(11, -9, node(row * 3 + 1), node(row * 3 + 2))))) : node(0));
  } else { if (!fastSmooth) predictSmooth(plane, w, h, values, contexts, step); tree = smoothTree(leaves, step); classes = 16; }
  if (classes === 1) { tree.local = 0; leaves.push(tree); }
  const useOptLz = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) &&
    !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
    !(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) &&
    kind === 'index' && searched && Boolean(L.optLz);
  const opt = useOptLz ? optLzParse(values, stride, origin, w, h, minimum) : null;
  const {count, value: pieceValue, distance: pieceDistance, context: pieceContext} = opt ?? (kind === 'rows'
    ? ((typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && rowCopies ? rowsPieces(values, w, h, contexts, classes, minimum) : {count: n, value: values, distance: new Int32Array(n), context: contexts}
    : captureCopies(values, stride, origin, w, h, contexts, searched ? L.indexDepth : 0, minimum, scale, spatialLookup(w)[0], L.lazyUnder, L.nice));
  const model = {kind, tree, leaves, classes, width: w, height: h, stride, origin, plane, minimum, count, pieceValue, pieceDistance, pieceContext,
    ...(opt && {optMatches: opt.matches, optPlane: opt.compact})};
  if (kind === 'index' && searched && !opt) timed('prune', () => pruneCopies(model));
  return model;
}

export function pruneCopies(model) {
  const {count, pieceValue: V, pieceDistance: D, plane, width: w, height: h, stride, origin, minimum} = model;
  const pruned = capturePrune(V, D, count, plane, w, h, stride, origin, minimum, (freq, top, symbols, kept, bits, lengths, distances) => {
    const whole = Math.log2(symbols), each = Math.log2(kept);
    for (let v = 0; v <= top; v++) bits[v] = freq[v] ? whole - Math.log2(freq[v]) : 0;
    for (let t = 0; t < 256; t++) { lengths[t] = lengths[t] ? whole - Math.log2(lengths[t]) : 0; distances[t] = distances[t] ? each - Math.log2(distances[t]) : 0; }
  });
  if (!pruned) return;
  model.count = pruned.count; model.pieceValue = pruned.value; model.pieceDistance = pruned.distance; model.pieceContext = new Uint8Array(pruned.count);
}

function weightedModel({count, value, distance, context}, plane, w, minimum) {
  const leaves = [], tree = intervals(WEIGHTED_PROPERTY, WEIGHTED_BANDS, band => { const node = leaf(WEIGHTED_PREDICTOR); node.local = band; leaves.push(node); return node; });
  return {kind: 'smooth', tree, leaves, classes: WEIGHTED_BANDS.length + 1, width: w, plane, minimum, count, pieceValue: value, pieceDistance: distance, pieceContext: context};
}
function gradientModel({count, value, distance, context}, plane, w, minimum) {
  const leaves = [], tree = smoothTree(leaves, 1);
  return {kind: 'smooth', tree, leaves, classes: 16, width: w, plane, minimum, count, pieceValue: value, pieceDistance: distance, pieceContext: context};
}
const constantPlane = plane => { if (plane.constant !== undefined) return plane.constant; const v0 = plane[0]; for (let i = 1; i < plane.length; i++) if (plane[i] !== v0) return false; return true; };
const activeSmallPalette = (coding = null) => (!screenFlatShortCircuit() || !coding || L === coding.level || Boolean(L.ui860)) && !L.combined && (!L.delta || Boolean(L.delta.common || L.delta.minCopy || (screens860() && L.delta.optLz)));
const activeSmallChannels = (coding = null) => !(screenFlatShortCircuit() && coding?.screenFlat) && (!L.patches || L === L3 || Boolean(L.ans && !L.delta && !L.combined));

function compactRowsResiduals(plane, n, channels, p0, p1, values, contexts) {
  let score = 0;
  for (let y = 0; y < channels; y++) {
    const predKind = y ? p1 : p0, ctx = p0 === p1 ? 0 : y ? 1 : 0, row = y * n;
    for (let x = 0; x < n; x++) {
      const i = row + x;
      const west = x ? plane[i - 1] : y ? plane[i - n] : 0;
      const north = y ? plane[i - n] : west;
      const nw = x && y ? plane[i - n - 1] : west;
      let pred = 0;
      if (predKind === 1) pred = west;
      else if (predKind === 2) pred = north;
      else if (predKind === 5) {
        const lo = west < north ? west : north, hi = west < north ? north : west, g = west + north - nw;
        pred = g < lo ? lo : g > hi ? hi : g;
      }
      const packed = packSigned(plane[i] - pred);
      values[i] = packed;
      contexts[i] = ctx;
      score += packed ? 32 - Math.clz32(packed) : 1;
    }
  }
  return score;
}

function compactRowsModel(meta, mode, minimum, allowCopies) {
  const {plane, width: n, height: channels} = meta, m = n * channels;
  const values = new Int32Array(m), contexts = new Uint8Array(m), tmpV = new Int32Array(m), tmpC = new Uint8Array(m);
  let bestP0 = 1, bestP1 = 5, bestScore = Infinity;
  if (mode === 1 || channels === 1) {
    for (const p of (screens860() && L.ui860 ? (channels === 1 ? [1, 0] : [1, 5, 2, 0]) : [5, 1, 2, 0])) {
      const s = compactRowsResiduals(plane, n, channels, p, p, tmpV, tmpC);
      if (s < bestScore) { bestScore = s; bestP0 = bestP1 = p; }
    }
  } else {
    for (const p0 of [1, 0]) for (const p1 of [5, 2, 1, 0]) {
      const s = compactRowsResiduals(plane, n, channels, p0, p1, tmpV, tmpC);
      if (s < bestScore) { bestScore = s; bestP0 = p0; bestP1 = p1; }
    }
  }
  compactRowsResiduals(plane, n, channels, bestP0, bestP1, values, contexts);
  const leaves = [];
  let tree, classes = 1;
  if (bestP0 === bestP1 || channels === 1) {
    tree = leaf(bestP0); tree.local = 0; leaves.push(tree);
  } else {
    const l0 = leaf(bestP0), l1 = leaf(bestP1);
    l0.local = 0; l1.local = 1; leaves.push(l1, l0);
    tree = split(2, 0, l1, l0); classes = 2;
  }
  const canCopy = allowCopies && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__) && m >= 12;
  const pieces = canCopy ? rowsPieces(values, n, channels, contexts, classes, minimum) : {count: m, value: values, distance: new Int32Array(m), context: contexts};
  return {kind: 'rows', tree, leaves, classes, width: n, height: channels, stride: n, origin: 0, plane, minimum,
    count: pieces.count, pieceValue: pieces.value, pieceDistance: pieces.distance, pieceContext: pieces.context};
}

function buildPaletteOrder(colours, uses, commonCut, keyMode, retainOrder = false) {
  const n = colours.length, common = [];
  let rare = 0;
  for (let i = 0; i < n; i++) if (uses[i] >= commonCut) common.push(i); else if (uses[i]) rare++;
  common.sort((a, b) => uses[b] - uses[a] || colours[a] - colours[b]);
  for (let lo = 4; lo < common.length; lo *= 2) {
    const hi = Math.min(common.length, lo * 2), slice = common.slice(lo, hi).sort((a, b) => rgbaKey(colours[a]) - rgbaKey(colours[b]));
    for (let j = lo; j < hi; j++) common[j] = slice[j - lo];
  }
  const keys = new Float64Array(rare);
  const lumaKey = c => ((c & 255) * 299 + (c >>> 8 & 255) * 587 + (c >>> 16 & 255) * 114) * 256 + (c >>> 24);
  for (let i = 0, j = 0; i < n; i++) if (uses[i] && uses[i] < commonCut) {
    const c = colours[i];
    const k = keyMode === 'morton' ? mortonKey(c) : (keyMode === 'luma' || keyMode === 'lumaDesc' || keyMode === 'ycocg') ? lumaKey(c) : rgbaKey(c);
    keys[j++] = k * 65536 + i;
  }
  keys.sort();
  if (keyMode === 'lumaDesc') keys.reverse();
  const order = new Int32Array(common.length + rare);
  order.set(common);
  for (let j = 0; j < rare; j++) order[common.length + j] = keys[j] % 65536;
  if (keyMode === 'walk' && rare >= 2 && rare <= 384) {
    const walk = order.slice();
    walked(colours, order, common.length, walk);
    order.set(walk);
  } else if ((keyMode === 'ycocg' || keyMode === 'octaveYcocg') && order.length >= 3 && order.length <= 256) {
    const stepCost = (a, b) => {
      const ar = a & 255, ag = a >>> 8 & 255, ab = a >>> 16 & 255, aco = ar - ab, at = ab + (aco >> 1), acg = ag - at, ay = at + (acg >> 1);
      const br = b & 255, bg = b >>> 8 & 255, bb = b >>> 16 & 255, bco = br - bb, bt = bb + (bco >> 1), bcg = bg - bt, by = bt + (bcg >> 1);
      const rc = d => d === 0 ? 1 : 3 + (32 - Math.clz32(packSigned(d)));
      return rc(by - ay) + rc(bco - aco) + rc(bcg - acg);
    };
    const tspSlice = (fromIdx, toIdx) => {
      if (toIdx - fromIdx < 2) return;
      const rem = Array.from(order.subarray(fromIdx, toIdx)), w = [];
      let prev = fromIdx > 0 ? colours[order[fromIdx - 1]] : colours[rem[0]];
      while (rem.length) {
        let bk = 0, bd = Infinity;
        for (let k = 0; k < rem.length; k++) { const d = stepCost(prev, colours[rem[k]]); if (d < bd) { bd = d; bk = k; } }
        const chosen = rem.splice(bk, 1)[0];
        w.push(chosen); prev = colours[chosen];
      }
      for (let pass = 0; pass < 3; pass++) {
        let imp = false;
        for (let i = 0; i < w.length - 1; i++) {
          const pA = i === 0 ? (fromIdx > 0 ? colours[order[fromIdx - 1]] : null) : colours[w[i - 1]];
          for (let j = i + 1; j < w.length; j++) {
            const pD = j + 1 < w.length ? colours[w[j + 1]] : null;
            const oldC = (pA !== null ? stepCost(pA, colours[w[i]]) : 0) + (pD !== null ? stepCost(colours[w[j]], pD) : 0);
            const newC = (pA !== null ? stepCost(pA, colours[w[j]]) : 0) + (pD !== null ? stepCost(colours[w[i]], pD) : 0);
            if (newC < oldC) {
              for (let l = i, r = j; l < r; l++, r--) { const t = w[l]; w[l] = w[r]; w[r] = t; }
              imp = true;
            }
          }
        }
        if (!imp) break;
      }
      order.set(w, fromIdx);
    };
    if (keyMode === 'octaveYcocg') {
      const allUsed = [];
      for (let i = 0; i < n; i++) if (uses[i]) allUsed.push(i);
      allUsed.sort((a, b) => uses[b] - uses[a] || lumaKey(colours[a]) - lumaKey(colours[b]));
      order.set(allUsed);
      const cutHi = commonCut === 2 ? 16 : 32;
      for (let lo = 2; lo < Math.min(order.length, cutHi); lo *= 2) tspSlice(lo, Math.min(order.length, lo * 2));
      if (order.length > cutHi) tspSlice(cutHi, order.length);
    } else {
      for (let lo = 2; lo < common.length; lo *= 2) tspSlice(lo, Math.min(common.length, lo * 2));
      tspSlice(common.length, order.length);
    }
  }
  const sorted = new Uint32Array(order.length), remap = new Int32Array(n);
  for (let j = 0; j < order.length; j++) { sorted[j] = colours[order[j]]; remap[order[j]] = j; }
  const result = {sorted, remap, commonCount: common.length, totalCount: order.length};
  if (retainOrder) result.order = order;
  return result;
}

function compactRampIndex(plane, stride, origin, w, h, remap, minimum) {
  const remapped = new Int16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) remapped[y * w + x] = remap[plane[origin + y * stride + x]];
  const t = leaf(5); t.local = 0;
  const c = captureCopies(remapped, w, 0, w, h, null, L.indexDepth, minimum, 1, spatialLookup(w)[0], L.lazyUnder, L.nice);
  return {kind: 'smooth', group: true, tree: t, leaves: [t], classes: 1, width: w, height: h, stride: w, origin: 0,
    plane: remapped, minimum, count: c.count, pieceValue: c.value, pieceDistance: c.distance, pieceContext: c.context.fill(0)};
}

function refinePaletteHuffman(cand, sortedCols) {
  const m0Base = cand.models[0], m1Base = cand.models[1], mCols = sortedCols.length;
  if (mCols < 4 || mCols > 128 || m0Base.classes !== 1 || m1Base.classes !== 1 || m0Base.count !== mCols * 3) return null;
  const rP = new Int16Array(mCols), gP = new Int16Array(mCols), bP = new Int16Array(mCols);
  for (let i = 0; i < mCols; i++) { const c = sortedCols[i]; rP[i] = c & 255; gP[i] = c >>> 8 & 255; bP[i] = c >>> 16 & 255; }
  const [y0, y1, y2] = forwardRct([rP, gP, bP], 6);
  const colCnt = new Uint32Array(mCols), cfg0 = uintConfig(2, 0, 0), cfg1 = uintConfig(1, 0, 1), lenCfg = uintConfig(0, 0, 0), tk = [0, 0, 0];
  const tok0 = new Uint8Array(512), raw0 = new Uint8Array(512);
  for (let v = 0; v < 512; v++) { hybridToken(cfg0, v, tk); tok0[v] = tk[0]; raw0[v] = tk[1]; }
  const tok1 = new Uint8Array(mCols), raw1 = new Uint8Array(mCols);
  let maxLit1 = 7;
  for (let i = 0; i < mCols; i++) { hybridToken(cfg1, 2 * i, tk); tok1[i] = tk[0]; raw1[i] = tk[1]; if (tk[0] > maxLit1) maxLit1 = tk[0]; }
  const minSym = maxLit1 + 1, baseFreq1 = new Uint32Array(minSym + 64);
  for (let k = 0; k < m1Base.count; k++) {
    if (m1Base.pieceDistance[k]) {
      hybridToken(lenCfg, m1Base.pieceValue[k], tk);
      if (minSym + tk[0] < baseFreq1.length) baseFreq1[minSym + tk[0]]++;
    } else if ((m1Base.pieceValue[k] & 1) === 0) colCnt[m1Base.pieceValue[k] >>> 1]++;
    else { hybridToken(cfg1, m1Base.pieceValue[k], tk); baseFreq1[tk[0]]++; }
  }
  const freq0 = new Uint32Array(64), freq1 = new Uint32Array(baseFreq1.length), used0 = [], used1 = [];
  const perm = Int32Array.from({length: mCols}, (_, i) => i);
  let cachedB1 = -1, cachedR1 = 0;
  const computeIdxCost = () => {
    freq1.set(baseFreq1);
    let r1 = 0;
    for (let pos = 0; pos < mCols; pos++) {
      const cnt = colCnt[perm[pos]];
      if (cnt) { freq1[tok1[pos]] += cnt; r1 += cnt * raw1[pos]; }
    }
    used1.length = 0;
    for (let s = 0; s < freq1.length; s++) if (freq1[s]) used1.push(s);
    const cd1 = compactCode(freq1, used1);
    let b1 = prefixCodeBits(cd1.lengths, cd1.alphabetSize);
    for (let i = 0; i < used1.length; i++) { const s = used1[i]; b1 += freq1[s] * cd1.lengths[s]; }
    cachedB1 = b1; cachedR1 = r1;
  };
  const scorePerm = sameIdxBucket => {
    freq0.fill(0);
    let r0 = 0;
    for (let x = 0; x < mCols; x++) {
      const c = perm[x], prev = x ? perm[x - 1] : -1;
      const d0 = packSigned(y0[c] - (x ? y0[prev] : 0));
      const d1 = packSigned(y1[c] - (x ? y1[prev] : y0[c]));
      const d2 = packSigned(y2[c] - (x ? y2[prev] : y1[c]));
      freq0[tok0[d0]]++; freq0[tok0[d1]]++; freq0[tok0[d2]]++;
      r0 += raw0[d0] + raw0[d1] + raw0[d2];
    }
    used0.length = 0;
    for (let s = 0; s < 64; s++) if (freq0[s]) used0.push(s);
    const cd0 = compactCode(freq0, used0);
    let b0 = prefixCodeBits(cd0.lengths, cd0.alphabetSize);
    for (let i = 0; i < used0.length; i++) { const s = used0[i]; b0 += freq0[s] * cd0.lengths[s]; }
    if (!sameIdxBucket || cachedB1 < 0) computeIdxCost();
    return b0 + r0 + cachedB1 + cachedR1;
  };
  let bestScore = scorePerm(false), anyImp = false;
  for (let pass = 0; pass < 3; pass++) {
    let imp = false;
    for (let i = 1; i < mCols - 1; i++) {
      for (let j = i + 1; j < mCols; j++) {
        const sameB = tok1[i] === tok1[j] && raw1[i] === raw1[j];
        const prevB1 = cachedB1, prevR1 = cachedR1;
        const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
        const sc = scorePerm(sameB);
        if (sc < bestScore) { bestScore = sc; imp = true; anyImp = true; }
        else { perm[j] = perm[i]; perm[i] = t; cachedB1 = prevB1; cachedR1 = prevR1; }
      }
    }
    if (!imp) break;
  }
  for (let i = 1; i < mCols; i++) {
    const v = perm[i];
    let bestPos = i;
    for (let pos = 1; pos < mCols; pos++) {
      if (pos === i) continue;
      const prevB1 = cachedB1, prevR1 = cachedR1;
      if (pos < i) { for (let k = i; k > pos; k--) perm[k] = perm[k - 1]; perm[pos] = v; }
      else { for (let k = i; k < pos; k++) perm[k] = perm[k + 1]; perm[pos] = v; }
      const loB = pos < i ? pos : i, hiB = pos < i ? i : pos;
      const sc = scorePerm(tok1[loB] === tok1[hiB] && raw1[loB] === raw1[hiB]);
      if (sc < bestScore) { bestScore = sc; bestPos = pos; anyImp = true; }
      if (pos < i) { for (let k = pos; k < i; k++) perm[k] = perm[k + 1]; perm[i] = v; }
      else { for (let k = pos; k > i; k--) perm[k] = perm[k - 1]; perm[i] = v; }
      cachedB1 = prevB1; cachedR1 = prevR1;
    }
    if (bestPos !== i) {
      if (bestPos < i) { for (let k = i; k > bestPos; k--) perm[k] = perm[k - 1]; perm[bestPos] = v; }
      else { for (let k = i; k < bestPos; k++) perm[k] = perm[k + 1]; perm[bestPos] = v; }
      computeIdxCost();
    }
  }
  if (!anyImp) return null;
  const inv = new Int32Array(mCols);
  for (let i = 0; i < mCols; i++) inv[perm[i]] = i;
  const rPl = new Int32Array(mCols * 3);
  for (let i = 0; i < mCols; i++) { const c = perm[i]; rPl[i] = y0[c]; rPl[mCols + i] = y1[c]; rPl[2 * mCols + i] = y2[c]; }
  const vals = new Int32Array(mCols * 3), ctxs = new Uint8Array(mCols * 3);
  for (let y = 0; y < 3; y++) for (let x = 0; x < mCols; x++) {
    const idx = y * mCols + x, W = x ? rPl[idx - 1] : y ? rPl[idx - mCols] : 0;
    vals[idx] = packSigned(rPl[idx] - W);
  }
  const lf = leaf(1); lf.local = 0;
  const m0 = {...m0Base, tree: lf, leaves: [lf], classes: 1, plane: rPl, count: mCols * 3, pieceValue: vals, pieceDistance: new Int32Array(mCols * 3), pieceContext: ctxs};
  const pv1 = m1Base.pieceValue.slice();
  for (let k = 0; k < m1Base.count; k++) if (!m1Base.pieceDistance[k] && (pv1[k] & 1) === 0) pv1[k] = 2 * inv[pv1[k] >>> 1];
  return {transforms: cand.transforms, models: [m0, {...m1Base, pieceValue: pv1}]};
}

function smallPaletteCandidates(colours, baseSnap, palShape, coding = null) {
  const n = colours.length;
  if (!activeSmallPalette(coding) || n < 2 || n > 1024 || baseSnap.width * baseSnap.height > SMALL_FLOOR) return [];
  const cloneSnap = snap => ({
    kind: 'index', tree: leaf(0), leaves: [], classes: 1,
    width: snap.width, height: snap.height, stride: snap.stride, origin: snap.origin,
    plane: snap.plane, minimum: snap.minimum, count: snap.count,
    pieceValue: snap.pieceValue.slice(), pieceDistance: snap.pieceDistance.slice(),
    pieceContext: new Uint8Array(snap.count),
    ...(snap.optMatches && {optMatches: snap.optMatches, optPlane: snap.optPlane}),
  });
  const scratch = cloneSnap(baseSnap);
  if (!baseSnap.group && !L.optLz) pruneSkewCopies(scratch, n);
  const uses = captureLiterals([scratch], n);
  let totalLits = 0;
  for (let i = 0; i < n; i++) totalLits += uses[i];
  const stdCut = L.common ?? 16, scaledCut = Math.max(2, Math.min(stdCut, totalLits >> 5));
  if (screenFlatShortCircuit() && coding?.screenFlat && !(screens860() && L.ui860 && coding?.exactUi)) {
    const ord = buildPaletteOrder(colours, uses, stdCut, 'walk'), meta = paletteMeta(ord.sorted, palShape);
    const r = compactRowsModel(meta, palShape.channels > 1 ? 2 : 1, scratch.minimum, true);
    const oneIdx = cloneSnap(scratch), oneTree = leaf(0);
    oneTree.local = 0; oneIdx.tree = oneTree; oneIdx.leaves = [oneTree]; oneIdx.classes = 1;
    captureLiterals([oneIdx], n, ord.remap);
    return [{transforms: [meta.transform], models: [r, {...oneIdx, group: true}]}];
  }
  const deltaOnly = Boolean(L.delta && (!screens860() || L.delta.common || L.delta.minCopy));
  const tinyOpt = screens860() && Boolean(L.ui860) && Boolean(L.optLz) && (L.common === undefined || L.common === 8) && baseSnap.width * baseSnap.height <= 1024 && n <= 256;
  const orderSpecs = tinyOpt
    ? (palShape.colour === 1
        ? [[stdCut, 'lumaDesc'], [8, 'lumaDesc'], [stdCut, 'walk'], [Infinity, 'walk']]
        : [[1, 'octaveYcocg'], [2, 'octaveYcocg'], [8, 'ycocg'], [stdCut, 'walk']])
    : deltaOnly
      ? [[stdCut, 'walk'], [scaledCut, 'morton']]
      : [[stdCut, 'rgba'], [stdCut, 'walk'], [scaledCut, 'walk'], [scaledCut, 'morton'], ...(!deltaOnly && n <= 256 ? [[Infinity, 'walk'], [Infinity, 'luma'], [1 << 30, 'rgba']] : [])];
  const seenOrders = new Set(), orders = [];
  for (const [cut, mode] of orderSpecs) {
    const ord = buildPaletteOrder(colours, uses, cut, mode);
    const sig = `${ord.commonCount}:${ord.sorted[0]}:${ord.sorted[ord.sorted.length >> 2]}:${ord.sorted[ord.sorted.length >> 1]}:${ord.sorted[ord.sorted.length - 1]}`;
    if (seenOrders.has(sig)) continue;
    seenOrders.add(sig);
    orders.push({ord, smoothAll: cut >= 1 << 29});
  }
  const tinyRgb = tinyOpt && palShape.colour === 3 && !palShape.alpha;
  const buildYccMeta = sortedCols => {
    const mCols = sortedCols.length, rP = new Int16Array(mCols), gP = new Int16Array(mCols), bP = new Int16Array(mCols);
    for (let i = 0; i < mCols; i++) { const c = sortedCols[i]; rP[i] = c & 255; gP[i] = c >>> 8 & 255; bP[i] = c >>> 16 & 255; }
    const tr = forwardRct([rP, gP, bP], 6), rPl = new Int32Array(mCols * 3);
    for (let ch = 0; ch < 3; ch++) rPl.set(tr[ch], ch * mCols);
    return {plane: rPl, width: mCols, height: 3, transform: {type: 'palette', beginC: 0, numC: 3, nbColors: mCols}};
  };
  const out = [];
  for (let oi = 0; oi < orders.length; oi++) {
    const {ord, smoothAll} = orders[oi], meta = paletteMeta(ord.sorted, palShape);
    const r1 = compactRowsModel(meta, 1, scratch.minimum, true);
    const r2 = palShape.channels > 1 ? compactRowsModel(meta, 2, scratch.minimum, true) : null;
    const makeOneIdx = maxD => {
      const idx = cloneSnap(scratch), oneTree = leaf(0);
      oneTree.local = 0; idx.tree = oneTree; idx.leaves = [oneTree]; idx.classes = 1;
      captureLiterals([idx], n, ord.remap);
      if (idx.optMatches) optLzContextReParse(idx, ord.remap, ord.totalCount, maxD);
      return {...idx, group: true};
    };
    const idxVariants = tinyOpt && oi < 3 && scratch.optMatches ? [makeOneIdx(0), makeOneIdx(4), makeOneIdx(2)] : [makeOneIdx(0)];
    for (const oneIdx of idxVariants) {
      out.push({transforms: [meta.transform], models: [r1, oneIdx]});
      if (r2 && !tinyRgb) out.push({transforms: [meta.transform], models: [r2, oneIdx]});
      if (tinyRgb) {
        const yMeta = buildYccMeta(ord.sorted), rr1 = compactRowsModel(yMeta, 1, scratch.minimum, true), rr2 = compactRowsModel(yMeta, 2, scratch.minimum, true);
        const yTfs = [{type: 'rct', beginC: 0, rctType: 6}, yMeta.transform];
        const baseYccCand = {transforms: yTfs, models: [rr1, oneIdx], sortedCols: ord.sorted};
        out.push(baseYccCand, {transforms: yTfs, models: [rr2, oneIdx]});
        const iw = oneIdx.width, ih = oneIdx.height, inpx = iw * ih, minL = oneIdx.minimum, cRef = new Uint8Array(inpx);
        for (let k = 0, pos = 0; k < oneIdx.count; k++) {
          const d = oneIdx.pieceDistance[k];
          if (d) { const l = oneIdx.pieceValue[k] + minL; for (let t = 0; t < l; t++) if (pos - d + t >= 0) cRef[pos - d + t] = 1; pos += l; }
          else pos++;
        }
        const mCols = ord.sorted.length, sPl = yMeta.plane;
        const c0 = new Int16Array(inpx), c1 = new Int16Array(inpx), c2 = new Int16Array(inpx);
        for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
          const pi = y * iw + x, ci = ord.remap[baseSnap.plane[baseSnap.origin + y * baseSnap.stride + x]];
          c0[pi] = sPl[ci]; c1[pi] = sPl[mCols + ci]; c2[pi] = sPl[2 * mCols + ci];
        }
        const selOk = (pl, x, y) => {
          const i = y * iw + x, W = x ? pl[i - 1] : y ? pl[i - iw] : 0, N = y ? pl[i - iw] : W, NW = x && y ? pl[i - iw - 1] : W;
          return (Math.abs(N - NW) < Math.abs(W - NW) ? W : N) === pl[i];
        };
        let hits = 0;
        const npv = oneIdx.pieceValue.slice(), usedCol = new Uint8Array(mCols);
        for (let k = 0, pos = 0; k < oneIdx.count; k++) {
          const d = oneIdx.pieceDistance[k];
          if (d) {
            const l = oneIdx.pieceValue[k] + minL;
            for (let t = 0; t < l; t++) { const sp = pos + t; usedCol[ord.remap[baseSnap.plane[baseSnap.origin + ((sp / iw) | 0) * baseSnap.stride + (sp % iw)]]] = 1; }
            pos += l; continue;
          }
          const x = pos % iw, y = (pos / iw) | 0;
          if (pos > 0 && !cRef[pos] && npv[k] >= 2 && selOk(c0, x, y) && selOk(c1, x, y) && selOk(c2, x, y)) { npv[k] = 1; hits++; }
          else usedCol[npv[k] >>> 1] = 1;
          pos++;
        }
        if (hits >= 1) {
          const keptCols = [], colMap = new Int32Array(mCols);
          for (let ci = 0; ci < mCols; ci++) if (usedCol[ci]) { colMap[ci] = keptCols.length; keptCols.push(ord.sorted[ci]); }
          const kc = keptCols.length, kSorted = Uint32Array.from(keptCols);
          if (kc < mCols) for (let k = 0; k < oneIdx.count; k++) if (!oneIdx.pieceDistance[k] && npv[k] !== 1) npv[k] = 2 * colMap[npv[k] >>> 1];
          const pMeta = buildYccMeta(kSorted);
          pMeta.transform = {type: 'palette', beginC: 0, numC: 3, nbColors: kc, nbDeltas: 0, predictor: 4};
          const pTfs = [{type: 'rct', beginC: 0, rctType: 6}, pMeta.transform];
          const pr1 = compactRowsModel(pMeta, 1, scratch.minimum, true);
          out.push({transforms: pTfs, models: [pr1, {...oneIdx, pieceValue: npv}], sortedCols: kSorted});
        }
      }
    }
    if (smoothAll && baseSnap.width * baseSnap.height <= 16384) {
      const ramp = compactRampIndex(baseSnap.plane, baseSnap.stride, baseSnap.origin, baseSnap.width, baseSnap.height, ord.remap, scratch.minimum);
      out.push({transforms: [meta.transform], models: [r2 ?? r1, ramp]});
    }
    if (oi < 2 && scratch.count >= 128) {
      const lrnIdx = cloneSnap(scratch);
      captureLiterals([lrnIdx], n, ord.remap);
      const prevL = L;
      L = {...L, tree: {split: 320, min: 64, nodes: 12}};
      try { learnContexts(lrnIdx, ord.remap, ord.commonCount, ord.totalCount); } finally { L = prevL; }
      if (lrnIdx.classes > 1) {
        if (lrnIdx.optMatches) optLzContextReParse(lrnIdx, ord.remap, ord.totalCount, 0);
        out.push({transforms: [meta.transform], models: [r1, {...lrnIdx, group: false}]});
        if (r2) out.push({transforms: [meta.transform], models: [r2, {...lrnIdx, group: true}]});
      }
    }
  }
  return out;
}

const COMPACT_WEIGHTED_CUTS = [-12, -1, 0, 11];
function smallChannelCandidates(rgba, stride, x, y, w, h, shape, coding) {
  const n = w * h;
  if (!activeSmallChannels(coding) || n > SMALL_FLOOR || coding.pixels > SMALL_FLOOR || coding.maxError !== 0 || L.gradient) return [];
  const alphaPlane = shape.alpha ? samplePlane(rgba, stride, x, y, w, h, 3) : null;
  const spatial = spatialLookup(w)[0], copyDepth = Math.min(L.indexDepth || 16, 16);
  const withChainCopies = model => {
    const u16 = Uint16Array.from(model.pieceValue);
    const c = captureCopies(u16, w, 0, w, h, model.pieceContext, copyDepth, 4, 1, spatial);
    return {...model, count: c.count, pieceValue: c.value, pieceDistance: c.distance, pieceContext: c.context};
  };
  const makeConst = plane => {
    const t = leaf(0, plane[0]); t.local = 0;
    return {kind: 'smooth', tree: t, leaves: [t], classes: 1, width: w, height: h, plane, minimum: 4, count: 1, constant: true,
      pieceValue: Int32Array.of(0), pieceDistance: Int32Array.of(0), pieceContext: Uint8Array.of(0)};
  };
  const makeWeighted1 = (plane, res) => {
    const t = leaf(WEIGHTED_PREDICTOR); t.local = 0;
    return {kind: 'smooth', tree: t, leaves: [t], classes: 1, width: w, height: h, plane, minimum: 4, count: n,
      pieceValue: Int32Array.from(res), pieceDistance: new Int32Array(n), pieceContext: new Uint8Array(n)};
  };
  const makeWeighted3 = (plane, res, props) => {
    const leaves = [], tree = intervals(WEIGHTED_PROPERTY, COMPACT_WEIGHTED_CUTS, b => {
      const nd = leaf(WEIGHTED_PREDICTOR); nd.local = Math.abs(b - 2); leaves.push(nd); return nd;
    });
    const ctx = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const p = props[i]; ctx[i] = p === 0 ? 0 : p >= -11 && p <= 11 ? 1 : 2; }
    return {kind: 'smooth', tree, leaves, classes: 3, width: w, height: h, plane, minimum: 4, count: n,
      pieceValue: Int32Array.from(res), pieceDistance: new Int32Array(n), pieceContext: ctx};
  };
  const makeGrad2Copies = plane => {
    const c = captureCopies(plane, w, 0, w, h, null, copyDepth, 4, 1, spatial);
    for (let i = 0; i < c.count; i++) c.context[i] = Number(c.context[i] !== 0);
    const lFlat = leaf(5), lEdgeA = leaf(5), lEdgeB = leaf(5), lEdgeC = leaf(5), lEdgeD = leaf(5);
    lFlat.local = 0; lEdgeA.local = 1; lEdgeB.local = 1; lEdgeC.local = 1; lEdgeD.local = 1;
    const leaves = [lEdgeA, lEdgeC, lFlat, lEdgeD, lEdgeB];
    const inner = split(11, 0, lEdgeC, split(11, -1, lFlat, lEdgeD));
    const tree = split(10, 0, lEdgeA, split(10, -1, inner, lEdgeB));
    return {kind: 'smooth', tree, leaves, classes: 2, width: w, height: h, plane, minimum: 4, count: c.count,
      pieceValue: c.value, pieceDistance: c.distance, pieceContext: c.context};
  };
  const buildSet = (planes, transforms) => {
    const allPlanes = alphaPlane ? [...planes, alphaPlane] : planes;
    const wInfo = allPlanes.map(pl => {
      if (constantPlane(pl)) return {constModel: makeConst(pl)};
      const res = new Uint32Array(n), props = new Int32Array(n);
      captureWeighted(null, null, pl, w, h, 0, undefined, res, props);
      return {pl, res, props};
    });
    const mW1 = wInfo.map(info => info.constModel ?? makeWeighted1(info.pl, info.res));
    const mW1Copies = wInfo.map((info, idx) => info.constModel ?? withChainCopies(mW1[idx]));
    const mW3 = wInfo.map(info => info.constModel ?? makeWeighted3(info.pl, info.res, info.props));
    const mW3Copies = wInfo.map((info, idx) => info.constModel ?? withChainCopies(mW3[idx]));
    const mG2Copies = allPlanes.map(pl => constantPlane(pl) ? makeConst(pl) : makeGrad2Copies(pl));
    return [
      {transforms, models: mW1},
      {transforms, models: mW1Copies},
      {transforms, models: mW3},
      {transforms, models: mW3Copies},
      {transforms, models: mG2Copies},
    ];
  };
  if (shape.colour === 1) return buildSet([samplePlane(rgba, stride, x, y, w, h, 0)], []);
  const words = pixelKeys(rgba);
  const getGroup = rctArg => {
    const key = rctArg >= 0 ? rctArg : 'rank:0';
    let cg = coding.rctGroups?.get(key);
    if (!cg) {
      cg = captureColourGroup(words, stride, x, y, w, h, rctArg, 0);
      coding.rctGroups?.set(key, cg);
      if (rctArg < 0) coding.rctGroups?.set(cg.rct, cg);
    }
    return cg;
  };
  const ranked = getGroup(-1), rcts = [...new Set([ranked.rct, 6, 10])].slice(0, 2);
  const out = [];
  for (const rct of rcts) {
    const cg = getGroup(rct);
    out.push(...buildSet(cg.planes, [{type: 'rct', beginC: 0, rctType: cg.rct}]));
  }
  return out;
}


function samplePlane(rgba, stride, x, y, w, h, c) {
  const plane = new Int16Array(w * h);
  for (let at = 0, col = 0, p = (y * stride + x) * 4 + c, n = w * h; at < n; at++, col++, p += 4) {
    if (col === w) { col = 0; p += (stride - w) * 4; }
    plane[at] = rgba[p];
  }
  return plane;
}
const COLOUR_CHANNELS = ['green', 'blue-green', 'red-green'];

let paletteChannels = false;
export function forwardRct(planes, type) {
  const p = Math.floor(type / 7), custom = type % 7, kind = custom >> 1, n = planes[0].length;
  const first = planes[p % 3], second = planes[(p + 1 + Math.floor(p / 3)) % 3], third = planes[(p + 2 - Math.floor(p / 3)) % 3];
  const out = [new Int16Array(n), new Int16Array(n), new Int16Array(n)], [a, b, c] = out;
  for (let i = 0; i < n; i++) {
    const F = first[i], S = second[i], T = third[i];
    if (custom === 6) { const co = F - T, tmp = T + (co >> 1), cg = S - tmp; a[i] = tmp + (cg >> 1); b[i] = co; c[i] = cg; continue; }
    a[i] = F; b[i] = kind === 1 ? S - F : kind === 2 ? S - (F + T >> 1) : S; c[i] = custom & 1 ? T - F : T;
  }
  for (const plane of out) { let same = true; for (let i = 1; i < n && same; i++) same = plane[i] === plane[0]; Object.defineProperty(plane, 'constant', {value: same}); }
  return out;
}
function* groupChannels(rgba, stride, x, y, w, h, shape, coding, single = false, mode = L.weighted, rct = -1, learn = L.learn, scanOnly = false) {
  const {maxError} = coding, onPredictor = typeof __RAPIER_JXL_PROBES__ === 'undefined' ? coding.onPredictor : null;
  const answered = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !(typeof __RAPIER_JXL_NO_GPU__ !== 'undefined' && __RAPIER_JXL_NO_GPU__ === true) && coding.gpu?.pixels === rgba ? coding.gpu.map : null;
  const scanned = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !single ? answered?.get(answerKey(x, y, w, h, 10, 'scan')) : undefined;
  const groupCachedScan = coding.groupScanKnown ? coding.groupScanValue : undefined;
  const kept = !single && groupCachedScan === undefined && scanned === undefined && sized.pixels === rgba ? takeScan(`${x},${y},${w},${h}`) : undefined;
  const scan = single || (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) && (paletteChannels || (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && L.noGroupScan) ? null : groupCachedScan !== undefined ? groupCachedScan : scanned !== undefined ? scanned : kept !== undefined ? kept : groupScan(rgba, stride, x, y, w, h);
  if (coding.groupScanCache && !single && !paletteChannels) { coding.groupScanKnown = true; coding.groupScanValue = scan; }
  if (scan) {
    const index = timed('copies', () => channelModel(scan.indices, w, h, 'index', 1, L.minCopy ?? 3)); index.group = true;
    const snap = !coding.legacy && single && coding.pixels <= SMALL_FLOOR && scan.colours.length <= 1024 ? {width: w, height: h, stride: w, origin: 0, plane: scan.indices, minimum: index.minimum, count: index.count, pieceValue: index.pieceValue.slice(), pieceDistance: index.pieceDistance.slice(), group: true} : null;
    const {meta, model} = timed('palette', () => paletteModel(scan.colours, [index], shape));
    return {transforms: [meta.transform], models: [model, index], palette: true, paletteSnap: snap && {colours: scan.colours, snap}};
  }
  if (scanOnly) return {palette: false};
  const step = 2 * maxError + 1, words = shape.colour === 3 ? pixelKeys(rgba) : null;
  const ownWp = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && (mode === 'learned' || mode === 'runs') ? learn?.wp ?? null : null;
  let colourGroup = null;
  if (step === 1 && shape.colour === 3) {
    const rank = rct < 0 && !L.gradient && !L.learnOnly && (L.weighted === 'both' || w * h >= SMALL_FLOOR) && mode !== 'learned' && mode !== 'runs';
    const rctArg = rct < 0 && !rank ? 10 : (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? rct % 42 : rct, share = L.weighted === 'both' ? 0 : 0.02, rctKey = rctArg >= 0 ? rctArg : `rank:${share}`;
    colourGroup = coding.rctGroups?.get(rctKey);
    if (!colourGroup) {
      colourGroup = timed('sample', () => captureColourGroup(words, stride, x, y, w, h, rctArg, share));
      coding.rctGroups?.set(rctKey, colourGroup);
      if (rctArg < 0) coding.rctGroups?.set(colourGroup.rct, colourGroup);
    }
    if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && rct >= 42) colourGroup = {rct, planes: forwardRct(colourGroup.planes, Math.floor(rct / 42) - 1)};
    rct = colourGroup.rct;
  } else if (rct < 0) rct = 10;
  const take = name => answered?.get(answerKey(x, y, w, h, rct, name));
  const sample = c => samplePlane(rgba, stride, x, y, w, h, c);
  const models = [], lanes = [], learnedAt = [], coded = [];
  let singletonPlane = null, apart = false;
  if (step > 1) coding.stepped = true;
  const colour = function* (plane, channel, forceChoice = null, s = step) {
    if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && L.references) coded.push(plane);
    if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && s === 1 && (mode === 'learned' || mode === 'runs') && !constantPlane(plane)) {
      const given = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && ownWp ? undefined : take(channel);
      const references = L.references ? coded.slice(0, -1).reverse() : [];
      let learned = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && L.deviceTrees && tools.trees.steps ? yield* tools.trees.steps(plane, w, h, given, {...learn, device: L.deviceTrees}, references)
        : timed('trees', () => tools.trees.model(plane, w, h, given, learn, references));
      if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && learned && mode === 'runs') learned = learnedRuns(learned, w, h);
      if (learned) { onPredictor?.(channel, 'learned'); models.push(learned); learnedAt.push(models.length - 1); return true; }
    }
    if (s === 1 && (L.gradient || mode === 'lane' || forceChoice === 'lane') && !constantPlane(plane)) {
      onPredictor?.(channel, 'gradient');
      lanes.push({plane, at: models.length, weighted: 0}); models.push(null);
      return false;
    }
    const weighted = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && ownWp ? 0 : s === 1 ? (forceChoice === 'weighted' ? 1 : forceChoice === 'copies2d' || mode === 'never' || mode === 'lane' ? 0 : mode === 'always' ? 1 : timed('sample', () => useWeighted(plane, w, h))) : 0;
    if (s === 1) onPredictor?.(channel, weighted ? 'weighted' : 'gradient');
    if (s === 1 && !weighted && plane === singletonPlane && timed('sample', () => singletonFastCopies(plane, w, h))) {
      lanes.push({plane, at: models.length, weighted: 0, sampledFast: true}); models.push(null);
      return false;
    }
    if (s === 1 && weighted && !constantPlane(plane)) { lanes.push({plane, at: models.length, weighted, channel}); models.push(null); }
    else models.push(timed(weighted ? 'weighted' : 'gradient', () => channelModel(plane, w, h, 'smooth', s, 4, weighted)));
    return Boolean(weighted);
  };
  let transforms = [];
  if (shape.colour === 1) yield* colour(sample(0), 'gray');
  else {
    const n = w * h;
    if (step === 1) {
      const planes = colourGroup.planes;
      const changing = !L.gradient && (mode === 'sample' || mode === 'apart') ? planes.filter(plane => !plane.constant) : null;
      singletonPlane = changing?.length === 1 ? changing[0] : null;
      if (changing?.length > 1) {
        const copy2d = timed('sample', () => has2dResidualCopies(planes, w, h));
        const chooseW = !copy2d && timed('sample', () => useWeightedGroup(planes, w, h));
        const fc = mode === 'apart' && !copy2d ? null : copy2d ? 'copies2d' : chooseW ? 'weighted' : 'lane';
        if (mode === 'sample' && !copy2d) apart = planes.some(plane => !plane.constant && !!timed('sample', () => useWeighted(plane, w, h)) !== chooseW);
        yield* colour(planes[0], 'green', fc);
        yield* colour(planes[1], 'blue-green', fc);
        yield* colour(planes[2], 'red-green', fc);
      } else if (singletonPlane) {
        yield* colour(planes[0], 'green', planes[0] === singletonPlane ? null : 'weighted');
        yield* colour(planes[1], 'blue-green', planes[1] === singletonPlane ? null : 'weighted');
        yield* colour(planes[2], 'red-green', planes[2] === singletonPlane ? null : 'weighted');
      } else {
        if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) &&
            (mode === 'learned' || mode === 'runs') && !ownWp && tools.trees?.warm) {
          const batch = planes.filter((p, idx) => !constantPlane(p) && !take(COLOUR_CHANNELS[idx]));
          if (batch.length >= 2) timed('weighted', () => tools.trees.warm(batch, w, h));
        }
        const greenWeighted = yield* colour(planes[0], 'green');
        yield* colour(planes[1], 'blue-green', greenWeighted ? 'weighted' : null);
        yield* colour(planes[2], 'red-green', greenWeighted ? 'weighted' : null);
      }
    } else {
      const green = new Int16Array(n), blue = new Int16Array(n), red = new Int16Array(n);
      for (let at = 0, col = 0, p = y * stride + x; at < n; at++, col++, p++) {
        if (col === w) { col = 0; p += stride - w; }
        const word = words[p];
        green[at] = word >>> 8 & 255; blue[at] = word >>> 16 & 255; red[at] = word & 255;
      }
      const greenWeighted = yield* colour(green, 'green');
      for (let i = 0; i < n; i++) { blue[i] -= green[i]; red[i] -= green[i]; }
      yield* colour(blue, 'blue-green', greenWeighted ? 'weighted' : null);
      yield* colour(red, 'red-green', greenWeighted ? 'weighted' : null);
    }
    transforms = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && step === 1 && rct >= 42
      ? [{type: 'rct', beginC: 0, rctType: rct % 42}, {type: 'rct', beginC: 0, rctType: Math.floor(rct / 42) - 1}]
      : [{type: 'rct', beginC: 0, rctType: step === 1 ? rct : 10}];
  }
  if (shape.alpha) yield* colour(sample(3), 'alpha', L.gradient ? 'lane' : null, 1);
  timed('weighted', () => {
    for (const gradient of [false, true]) {
      const batch = lanes.filter(lane => !lane.weighted === gradient);
      if (!batch.length) continue;
      const answers = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !gradient && batch.length > 1 ? batch.map(lane => take(lane.channel)) : null;
      const pieces = batch.length > 1 || gradient && !L.gradient && (mode === 'lane' || lanes.length > 1 || batch[0].sampledFast) ? captureWeightedLanes(batch.map(lane => lane.plane), w, h, 4, SMALL, gradient, answers?.every(Boolean) ? answers : null) : null;
      batch.forEach((lane, c) => { models[lane.at] = pieces ? (gradient ? gradientModel : weightedModel)(pieces[c], lane.plane, w, 4) : channelModel(lane.plane, w, h, 'smooth', 1, 4, lane.weighted); });
    }
  });
  return {transforms, models, learnedAt, rct, apart, wp: (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && ownWp ? ownWp.values : null};
}

const SMALL_DIM = 256;
export function captureSplitCopies(words, width, height) {
  const columns = Math.ceil(Math.max(0, width - SMALL_DIM) / DIM);
  if (!columns) return false;
  const bands = columns * Math.ceil(height / SMALL_DIM), count = Math.min(32, bands);
  let extra = 0, samples = 0;
  for (let i = 0; i < count; i++) {
    const first = Math.floor(i * bands / count), end = Math.floor((i + 1) * bands / count);
    const band = first + ((Math.imul(i + 1, 0x9e3779b1) >>> 0) % (end - first));
    const row = Math.floor(band / columns), x = band % columns * DIM, top = row * SMALL_DIM;
    const available = Math.min(SMALL_DIM, height - top), h = Math.min(8, available), w = Math.min(DIM, width - x);
    const y = top + Math.floor((available - h) * (1 + row * 13 % 31) / 32);
    const scan = captureScan(words, width, x, y, w, h, w * h, false);
    if (!scan) throw kernelFail();
    const pieces = (offset, across) => captureCopies(scan.indices, w, offset, across, h, null, 24, 3, 1, spatialLookup(across)[0]).count;
    extra -= pieces(0, w);
    for (let offset = 0; offset < w; offset += SMALL_DIM) extra += pieces(offset, Math.min(SMALL_DIM, w - offset));
    samples += w * h;
  }
  return extra * SMALL_DIM >= samples;
}
const PALETTE_LOG_CUTS = [17110, 17867, 18658, 19484, 20347, 21248, 22189, 23171, 24197, 25268, 26387, 27555, 28775, 30049, 31379];
function paletteLog16(count) {
  const e = 31 - Math.clz32(count), mantissa = count << (14 - e);
  let fraction = 0;
  while (fraction < 15 && mantissa >= PALETTE_LOG_CUTS[fraction]) fraction++;
  return e * 16 + fraction;
}

function fixedGroupBits(words, stride, x, y, w, h, colours) {
  const area = w * h;
  if (colours === 1) return 136;
  const stats = capturePageGroupStats(words, stride, x, y, w, h);
  const scaled = column => Math.floor(stats[column] * area / stats[0]);
  if (!colours) {
    const short = Math.floor((stats[9] - stats[10]) * area / stats[0]);
    return 2020 + Math.floor((22 * scaled(11) + 18 * short + 8 * scaled(8) + 12 * scaled(7)) / 16);
  }
  const price = paletteLog16(colours), unseen = scaled(6);
  return 2020 + Math.floor((100 * colours + 16 * scaled(2) + 5 * scaled(4) + 181 * scaled(3) +
    2 * Math.floor(scaled(5) * price / 16) + 14 * unseen + 22 * Math.floor(unseen * price / 16)) / 16);
}

function wideCopiesPay(words, width, height) {
  if (!captureSplitCopies(words, width, height)) return false;
  const cost = dim => {
    let fits = 0, groups = 0, bits = 0;
    for (let y = 0; y < height; y += dim) for (let x = 0; x < width; x += dim) {
      const w = Math.min(dim, width - x), h = Math.min(dim, height - y), limit = Math.min(PALETTE_LIMIT, Math.floor(w * h / 20));
      const scan = limit ? captureScan(words, width, x, y, w, h, limit, false) : null;
      if (scan === undefined) throw kernelFail();
      if (scan) fits++;
      groups++;
      bits += 32 + fixedGroupBits(words, width, x, y, w, h, scan?.colours.length ?? 0);
    }
    return {fits, groups, bits};
  };
  const wide = cost(DIM);
  return captureGroupThreshold(DIM, wide.fits, wide.groups) && wide.bits < cost(SMALL_DIM).bits;
}
const captureGroupThreshold = (dim, fits, groups) => dim === DIM ? 2 * fits > groups : L.fineTiles ? 2 * fits >= groups : 4 * fits >= 3 * groups;
const coarseFits = (fits, groups) => 4 * fits >= 3 * groups;
let marginalFrame = null;
const sized = {pixels: null, scans: new Map()};
const takeScan = key => { const scan = sized.scans.get(key); sized.scans.delete(key); return scan; };
let stepCache = null;
const stepCached = (map, key, read) => {
  if (!stepCache || journaling()) return read();
  if (map.has(key)) return map.get(key);
  const value = read();
  map.set(key, value);
  return value;
};
const scanOf = (rgba, stride, x, y, w, h, limit, rows = false) => {
  if (!stepCache || journaling()) return scanColours(rgba, stride, x, y, w, h, limit, rows);
  let byRect = stepCache.scans.get(rgba);
  if (!byRect) stepCache.scans.set(rgba, byRect = new Map());
  const baseKey = `${stride}:${x},${y},${w},${h},${limit}`, fullKey = `${baseKey},${rows ? 1 : 0}`;
  if (byRect.has(fullKey)) return byRect.get(fullKey);
  const altKey = `${baseKey},${rows ? 0 : 1}`;
  if (byRect.has(altKey)) {
    const alt = byRect.get(altKey);
    if (alt === null) { byRect.set(fullKey, null); return null; }
    if (!rows) { const plain = {colours: alt.colours, indices: alt.indices, first: undefined, last: undefined}; byRect.set(fullKey, plain); return plain; }
  }
  const found = scanColours(rgba, stride, x, y, w, h, limit, rows);
  const kept = found && rows ? {...found, indices: found.indices.slice()} : found;
  byRect.set(fullKey, kept);
  return kept;
};
const groupScan = (rgba, stride, x, y, w, h) => timed('scan', () => scanOf(rgba, stride, x, y, w, h, Math.min(PALETTE_LIMIT, (w * h) / 20 | 0)));
export const captureGroupCache = () => ({pixels: sized.pixels !== null, scans: sized.scans.size});
const isRows = source => source !== null && typeof source === 'object' && typeof source.rows === 'function';
const ROW_BAND = DIM;
function readRows(source, y, count) {
  const rows = source.rows(y, count);
  if (!(rows instanceof Uint8Array || rows instanceof Uint8ClampedArray) || rows.length !== count * source.width * 4)
    throw fault('JXL_INPUT', 'row source: width-sized RGBA8 rows');
  return rows;
}
const wholeOf = new WeakMap();
function wholeRows(source) {
  let whole = wholeOf.get(source);
  if (!whole) wholeOf.set(source, whole = readRows(source, 0, source.height));
  return whole;
}
const streamsRows = coding => coding.oneFrame && !coding.base && coding.effort <= 3 && !(coding.maxError === 0 ? coding.patches ?? coding.level.patches : false);
export function captureRowFacts(width, height) {
  return {width, height, count: 0, colours: new Uint32Array(PALETTE_LIMIT), first: new Int32Array(PALETTE_LIMIT),
    last: new Int32Array(PALETTE_LIMIT), seen: new Map(), indices: null, scanning: true, margin: 0, grey: true, opaque: true,
    fits: groupLayout(width, height, DIM).single ? null : [0, 0]};
}
function captureRowBand(facts, rows, y) {
  const {width, height} = facts, words = pixelKeys(rows), h = words.length / width;
  if (!y) {
    const m = facts.margin = words[0];
    facts.grey = !((m ^ m >>> 8) & 0xffff); facts.opaque = m >>> 24 === 255;
  }
  for (let i = 0; i < words.length && (facts.grey || facts.opaque); i++) {
    const key = words[i];
    if (key >>> 24 !== 255) facts.opaque = false;
    if ((key ^ key >>> 8) & 0xffff) facts.grey = false;
  }
  if (facts.scanning) {
    const {colours, first, last, seen} = facts, limit = Math.min(PALETTE_LIMIT, width * height), total = width * height;
    let indices = facts.indices ??= new Uint16Array(Math.min(total, Math.max(width * 16, 65536)));
    let count = facts.count;
    scan: for (let row = 0, at = 0; row < h; row++) {
      const need = y * width + at + width;
      if (need > indices.length) {
        const grown = new Uint16Array(Math.min(total, Math.max(need, indices.length * 2)));
        grown.set(indices); facts.indices = indices = grown;
      }
      for (let x = 0; x < width; x++, at++) {
        const key = words[at];
        let c = seen.get(key);
        if (c === undefined) {
          if (count === limit) { facts.scanning = false; break scan; }
          c = count++; seen.set(key, c); colours[c] = key; first[c] = y + row;
        }
        indices[y * width + at] = c; last[c] = y + row;
      }
    }
    facts.count = count;
    if (!facts.scanning) { facts.indices = null; facts.seen = null; }
  }
  if (facts.fits) [DIM, SMALL_DIM].forEach((dim, k) => {
    const layout = groupLayout(width, height, dim);
    for (let g = 0; g < layout.groupsX * layout.groupsY; g++) {
      const [gx, gy, gw, gh] = groupRect(layout, width, height, g, dim);
      if (gy < y || gy >= y + h) continue;
      if (timed('scan', () => scanColours(rows, width, gx, gy - y, gw, gh, Math.min(PALETTE_LIMIT, (gw * gh) / 20 | 0)))) facts.fits[k]++;
    }
  });
}
const rowFactsOf = new WeakMap();
const seenOf = facts => facts.scanning ? new Map(Array.from(facts.colours.subarray(0, facts.count), (key, c) => [key, c])) : null;
function* rowFacts(source) {
  let facts = journaling() ? null : rowFactsOf.get(source);
  if (facts) return facts;
  if (journaling()) {
    facts = yield* stage('row-facts', function* () {
      let saved = null;
      for (let y = 0; y < source.height; y += ROW_BAND) {
        const from = saved, band = yield* carried('row-band', () => {
          const next = from ? {...from, colours: from.colours.slice(), first: from.first.slice(), last: from.last.slice(),
            indices: from.indices?.slice() ?? null, fits: from.fits?.slice() ?? null, seen: seenOf(from)} : captureRowFacts(source.width, source.height);
          captureRowBand(next, readRows(source, y, Math.min(ROW_BAND, source.height - y)), y);
          return {...next, seen: null};
        });
        if (band !== PASSED) saved = band;
        yield 0;
      }
      return saved;
    });
    facts = {...facts, seen: seenOf(facts)};
  } else {
    facts = captureRowFacts(source.width, source.height);
    for (let y = 0; y < source.height; y += ROW_BAND) {
      captureRowBand(facts, readRows(source, y, Math.min(ROW_BAND, source.height - y)), y);
      yield 0;
    }
  }
  rowFactsOf.set(source, facts);
  return facts;
}
const rowScan = facts => facts.scanning ? {colours: facts.colours.slice(0, facts.count), indices: facts.indices,
  first: facts.first.slice(0, facts.count), last: facts.last.slice(0, facts.count)} : null;
function rowDim({width, height, fits}) {
  if (!L.smallGroups || !fits) return DIM;
  const groups = dim => { const layout = groupLayout(width, height, dim); return layout.single ? 0 : layout.groupsX * layout.groupsY; };
  const fine = groups(SMALL_DIM) && captureGroupThreshold(SMALL_DIM, fits[1], groups(SMALL_DIM));
  if (groups(DIM) && captureGroupThreshold(DIM, fits[0], groups(DIM))) return L.finerTiles !== false && fine && fits[1] * groups(DIM) > fits[0] * groups(SMALL_DIM) ? SMALL_DIM : DIM;
  return fine ? SMALL_DIM : DIM;
}

function groupSize(pixels, stride, px, py, width, height) {
  sized.pixels = null; sized.scans.clear();
  if (!L.smallGroups || groupLayout(width, height, DIM).single) return DIM;
  sized.pixels = pixels;
  const fit = (dim, enough) => {
    const layout = groupLayout(width, height, dim), groups = layout.groupsX * layout.groupsY;
    if (layout.single) return false;
    let fits = 0;
    for (let g = 0; g < groups; g++) {
      const [x, y, w, h] = groupRect(layout, width, height, g, dim);
      const scan = groupScan(pixels, stride, px + x, py + y, w, h);
      sized.scans.set(`${px + x},${py + y},${w},${h}`, scan);
      if (scan) fits++;
      if (enough(fits, g + 1, groups)) return true;
      if (!enough(fits + groups - g - 1, groups, groups)) return false;
    }
    return false;
  };
  const most = (fits, seen, groups) => captureGroupThreshold(DIM, fits, groups), nearlyAll = (fits, seen, groups) => captureGroupThreshold(SMALL_DIM, fits, groups);
  captureHold(pixelKeys(pixels));
  try {
    if (fit(DIM, most)) {
      const count = dim => {
        const layout = groupLayout(width, height, dim), groups = layout.groupsX * layout.groupsY, scans = new Map();
        let fits = 0;
        for (let g = 0; g < groups; g++) {
          const [x, y, w, h] = groupRect(layout, width, height, g, dim), key = `${px + x},${py + y},${w},${h}`;
          const scan = sized.scans.has(key) ? sized.scans.get(key) : groupScan(pixels, stride, px + x, py + y, w, h);
          scans.set(key, scan);
          if (scan) fits++;
        }
        return {fits, groups, scans};
      };
      if (L.finerTiles === false) return DIM;
      const wide = count(DIM), fine = groupLayout(width, height, SMALL_DIM).single ? null : count(SMALL_DIM);
      const finer = fine && captureGroupThreshold(SMALL_DIM, fine.fits, fine.groups) && fine.fits * wide.groups > wide.fits * fine.groups;
      sized.scans.clear();
      for (const [key, scan] of (finer ? fine : wide).scans) sized.scans.set(key, scan);
      return finer ? SMALL_DIM : DIM;
    }
    sized.scans.clear();
    if (L.fineTiles) {
      const coarse = (fits, seen, groups) => coarseFits(fits, groups) ? true : seen === groups && captureGroupThreshold(SMALL_DIM, fits, groups) ? 'fine' : false;
      let found = false;
      const layout = groupLayout(width, height, SMALL_DIM), groups = layout.groupsX * layout.groupsY;
      if (!layout.single) {
        let fits = 0;
        for (let g = 0; g < groups; g++) {
          const [x, y, w, h] = groupRect(layout, width, height, g, SMALL_DIM);
          const scan = groupScan(pixels, stride, px + x, py + y, w, h);
          sized.scans.set(`${px + x},${py + y},${w},${h}`, scan);
          if (scan) fits++;
          found = coarse(fits, g + 1, groups);
          if (found) break;
          if (!captureGroupThreshold(SMALL_DIM, fits + groups - g - 1, groups)) break;
        }
      }
      if (found) { if (found === 'fine' && width * height <= PEEL_UP_TO) marginalFrame = pixels; return SMALL_DIM; }
    } else if (fit(SMALL_DIM, nearlyAll)) return SMALL_DIM;
    sized.pixels = null; sized.scans.clear();
    return DIM;
  } catch (error) { sized.pixels = null; sized.scans.clear(); throw error; } finally { captureRelease(); }
}

const capturePredictorModes = level => (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__) && level.weighted === 'both' ? ['lane', 'always'] : [level.weighted];

function captureGroupAlternatives(level, palette, colour, maxError, single, learned, alpha) {
  const modes = capturePredictorModes(level), choices = [];
  if (!palette) {
    for (const mode of modes.slice(1)) choices.push({mode, single, rct: 10});
    if (level.lane && !level.gradient && !modes.includes('lane') && maxError === 0) choices.push({mode: 'lane', single, rct: 10});
    if (level.weighted === 'both') choices.push({mode: 'sample', single, rct: -1}, ...(alpha ? [{mode: 'sample', single, rct: 10}] : []));
    if ((typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__) && colour !== 1 && maxError === 0)
      for (const rct of level.rcts ?? []) for (const mode of modes) choices.push({mode, single, rct});
    if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && level.trees === 'learned' && learned && maxError === 0)
      if (level.learnSets) { for (const set of level.learnSets) for (const rct of set.rcts) choices.push({mode: 'learned', single, rct, learn: set.learn}); }
      else for (const rct of level.learnOnly ?? [10, ...level.learnRcts ?? []]) choices.push({mode: 'learned', single, rct});
  } else if ((level.channelsToo && maxError === 0) || ((typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && level.palette === 'both')
    for (const mode of modes) choices.push({mode, single: true, rct: 10});
  return choices;
}

const setAt = (sets, learn) => sets ? sets.findIndex(set => set.learn === learn || Object.keys(set.learn).every(k => k === 'wp' || set.learn[k] === learn[k])) : -1;
const choiceLabel = (c, L) => {
  if (!c.learn) return `${c.mode}/${c.rct}`;
  const at = setAt(L.learnSets, c.learn);
  return `${c.mode}/${c.rct}/${at >= 0 ? at : `g${setAt(L.groupWpSets, c.learn)}`}${c.learn.wp ? '/own-wp' : ''}`;
};
function groupSections(...args) { const steps = groupSectionsSteps(...args); let step; while (!(step = steps.next()).done); return step.value; }
function* groupSectionsSteps(write, pixels, stride, x, y, w, h, shape, outerCoding, single = false, plainGlobal = false) {
  const coding = {...outerCoding, groupScanCache: true, groupScanKnown: false, groupScanValue: null, rctGroups: new Map()};
  try { return yield* groupCandidatesSteps(write, pixels, stride, x, y, w, h, shape, coding, single, plainGlobal); }
  finally { if (coding.stepped) outerCoding.stepped = true; }
}
function* groupCandidatesSteps(write, pixels, stride, x, y, w, h, shape, coding, single, plainGlobal) {
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) paletteChannels = false;
  const planned = coding.maxError === 0 && !L.gradient && !L.needs.length;
  let best = null, chosen = null, last = null;
  const taught = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) ? (typeof globalThis.__RAPIER_JXL_TEACH === 'function' ? globalThis.__RAPIER_JXL_TEACH : null) : null, sizes = taught && [];
  let label = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) ? 'first' : null;
  const keep = bytes => { if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && sizes) sizes.push([label, bytes.length]); if (!best || bytes.length < best.length) { best = bytes; if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true)) chosen = last; } };
  if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && coding.chose) { const inner = write; write = (channels, p) => { last = channels; return inner(channels, p); }; }
  const deferred = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !!L.fixedFallback;
  const fixed = () => groupChannels(pixels, stride, x, y, w, h, shape, coding, single, capturePredictorModes(L)[0]);
  const first = yield* (deferred ? groupChannels(pixels, stride, x, y, w, h, shape, coding, single, capturePredictorModes(L)[0], 10, L.learn, true) : fixed());
  const topRct = L.weighted === 'both' ? first.rct ?? -1 : -1;
  const fallback = deferred && !first.palette;
  if (!fallback) keep(write(first, planned));
  const learnAll = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !!L.learnSets && first.palette;
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) paletteChannels = learnAll;
  const choices = captureGroupAlternatives(L, !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && learnAll ? false : first.palette, shape.colour, coding.maxError, single, !!tools.trees, shape.alpha);
  let seen = null;
  if (first.apart && !first.palette) choices.unshift({mode: 'apart', single, rct: first.rct ?? 10});
  if (!first.palette && topRct >= 0 && topRct !== 10) {
    choices.unshift({mode: 'always', single, rct: topRct},
      {mode: 'lane', single, rct: 10}, ...(shape.alpha ? [{mode: 'sample', single, rct: topRct}] : []));
    seen = new Set(!fallback ? [`${capturePredictorModes(L)[0]}/${first.rct}/${+single}`] : []);
  }
  if (steerNine && L.learnedNine && !L.groupWp && !first.palette && shape.colour === 3 &&
      (!shape.alpha || L.learnedNine[3]) &&
      coding.maxError === 0 && w * h > 65536) {
    const plan = shape.alpha
      ? {keepFixed: false, allLearned: false, keepR1: false}
      : steerNine(pixels, stride, x, y, w, h, L.learnedNine[0], L.learnedNine[1]);
    if (!plan.allLearned || !plan.keepFixed) {
      const firstNine = L.learnSets?.[0]?.learn, r0 = L.learnedNine[0], r1 = L.learnedNine[1];
      const eightLearn = L.learnSets?.[L.learnedNine[2] ?? 2]?.learn;
      const filtered = choices.filter(c => {
        if (c.mode !== 'learned') return plan.keepFixed;
        if (plan.allLearned) return true;
        if (c.learn === firstNine && c.rct === r0) return true;
        if (plan.keepR1 && c.learn === eightLearn && c.rct === r1) return true;
        return false;
      });
      if (filtered.length) {
        if (filtered.length === 1 && !taught && filtered[0].mode === 'learned' && filtered[0].learn?.retainWeighted) {
          filtered[0] = {...filtered[0], learn: {...filtered[0].learn, retainWeighted: false}};
        }
        choices.splice(0, choices.length, ...filtered);
      }
    }
  }
  if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && L.groupWp && !first.palette && shape.colour === 3 && coding.maxError === 0) {
    const base = choices.some(c => c.mode === 'learned') ? L.groupWpSets.flatMap(set => set.rcts.map(rct => ({mode: 'learned', single, rct, learn: set.learn}))) : [];
    const own = base.length ? L.groupWp(captureColourGroup(pixelKeys(pixels), stride, x, y, w, h, base[0].rct).planes, w, h) : null;
    if (L.groupWpOnly) choices.splice(0, choices.length, ...choices.filter(c => c.mode !== 'learned'));
    if (own) choices.push(...base.map(c => ({...c, learn: {...c.learn, wp: own}})));
  }
  let tried = 0;
  yield 1 / (choices.length + 2);
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) &&
      single && plainGlobal && coding.helpers && !coding.gpu && !coding.trace && coding.maxError === 0 && L.noRuns &&
      w * h >= 65536 && choices.length >= 2 && choices.every(c => c.mode === 'learned')) {
    const tagged = choices.map(c => ({...c, paletteChannels: !!learnAll}));
    const parallelBytes = yield {singleCandidates: {pixels, stride, rect: {x, y, width: w, height: h}, level: L, shape, choices: tagged}};
    if (Array.isArray(parallelBytes) && parallelBytes.length === choices.length && parallelBytes.every(b => b instanceof Uint8Array)) {
      const from = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && sizes ? sizes.length : 0;
      for (const bytes of parallelBytes) {
        if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && sizes) label = choiceLabel(choices[sizes.length - from], L);
        keep(planned ? {length: bytes.length, finish: () => bytes} : bytes);
      }
      if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) paletteChannels = false;
      if (fallback && !best) { if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)) label = 'fixed'; keep(write(fixed(), planned)); }
      if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && sizes) taught({decision: 'lossless-group', rect: [x, y, w, h], candidates: sizes});
      return planned ? best.finish() : best;
    }
  }
  for (const choice of choices) {
    yield (++tried + 1) / (choices.length + 2);
    if (seen && choice.mode !== 'learned') {
      const key = `${choice.mode}/${choice.rct}/${+Boolean(choice.single)}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const channels = yield* groupChannels(pixels, stride, x, y, w, h, shape, coding, choice.single, choice.mode, choice.rct, choice.learn);
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && sizes) label = choiceLabel(choice, L);
    if (!!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) || choice.mode !== 'learned') keep(write(channels, planned));
    else {
      keep(write(channels, planned));
      if (!L.noRuns) {
        const models = channels.models.slice();
        for (const at of channels.learnedAt) models[at] = learnedRuns(models[at], w, h);
        if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && sizes) label += '/runs';
        keep(write({...channels, models}, planned));
      }
    }
  }
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) paletteChannels = false;
  if (fallback && !best) { if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)) label = 'fixed'; keep(write(yield* fixed(), planned)); }
  if (!coding.legacy && single && coding.pixels <= SMALL_FLOOR && first.paletteSnap && coding.maxError === 0) {
    for (const cand of smallPaletteCandidates(first.paletteSnap.colours, first.paletteSnap.snap, shape, coding)) keep(write(cand, planned));
  }
  if (!coding.legacy && single && coding.pixels <= SMALL_FLOOR && !first.palette && coding.maxError === 0 && !L.gradient) {
    for (const cand of smallChannelCandidates(pixels, stride, x, y, w, h, shape, coding)) keep(write(cand, planned));
  }
  if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && sizes) taught({decision: 'lossless-group', rect: [x, y, w, h], candidates: sizes});
  if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && coding.chose) coding.chose(chosen?.models?.length === 3 && chosen.transforms.length && chosen.transforms.every(t => t.type === 'rct') ? {transforms: chosen.transforms, wp: chosen.wp ?? null} : null);
  return planned ? best.finish() : best;
}

function shapeOf(keys, margin = keys[0], rgb = false, width = keys.length, height = 1, stride = width, origin = 0) {
  const floor = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) ? shapeFloor : null;
  let grey = !rgb && !(floor?.colour >= 3) && !((margin ^ margin >>> 8) & 0xffff);
  let opaque = !floor?.alpha && margin >>> 24 === 255;
  if (grey || opaque) ({grey, opaque} = captureRgbaShape(keys, width, height, stride, origin, grey, opaque));
  return shapeFrom(grey, opaque);
}
export function captureStillShape(data, width, height, floor = null) { if (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) return null;
  const outer = shapeFloor;
  shapeFloor = floor;
  try { return shapeOf(pixelKeys(data), undefined, false, width, height, width, 0); } finally { shapeFloor = outer; }
}
function shapeFrom(grey, opaque) {
  const colour = grey ? 1 : 3;
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && shapeFloor) {
    const floored = Math.max(colour, shapeFloor.colour ?? 1), alpha = !opaque || !!shapeFloor.alpha;
    return {colour: floored, alpha, channels: floored + (alpha ? 1 : 0)};
  }
  return {colour, alpha: !opaque, channels: colour + (opaque ? 0 : 1)};
}

function rgbFrame(frame, width, height, least) {
  const {colours} = frame, keys = new Map(), remap = new Uint16Array(colours.length), rgb = [];
  const rows = captureFrameRows(frame, width, height);
  if (rows.soft() < width * height * least) return null;
  for (let i = 0; i < colours.length; i++) {
    const key = (colours[i] | 0xff000000) >>> 0;
    let j = keys.get(key);
    if (j === undefined) { j = rgb.length; keys.set(key, j); rgb.push(key); }
    remap[i] = j;
  }
  const {plane, alpha} = rows.remap(remap);
  return {colours: Uint32Array.from(rgb), indices: plane, alpha};
}

const answerKey = (x, y, w, h, rct, name) => COLOUR_CHANNELS.includes(name) ? `${x},${y},${w},${h},${rct},${name}` : `${x},${y},${w},${h},${name}`;
const GPU_SAMPLES = 1 << 22;
function* askSteps(pixels, stride, px, py, layout, width, height, shape, coding, from, held) { if (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) return null;
  const gpu = coding.gpu, groups = layout.groupsX * layout.groupsY, rcts = [10, ...L.rcts ?? []], words = pixelKeys(pixels);
  const planes = [], asked = [];
  let g = from;
  for (let samples = 0; g < groups; g++) {
    const [gx, gy, w, h] = groupRect(layout, width, height, g, DIM), x = px + gx, y = py + gy;
    const need = w * h * ((shape.colour === 1 ? 1 : 3 * rcts.length) + (shape.alpha ? 1 : 0));
    if (g > from && samples + need > GPU_SAMPLES) break;
    samples += need;
    const scan = timed('scan', () => scanColours(pixels, stride, x, y, w, h, Math.min(PALETTE_LIMIT, (w * h) / 20 | 0)));
    const own = held[g] = [answerKey(x, y, w, h, 10, 'scan')];
    gpu.map.set(own[0], scan);
    if (scan) continue;
    const add = (plane, rct, name) => {
      if (constantPlane(plane)) return;
      const key = answerKey(x, y, w, h, rct, name);
      planes.push({plane, width: w, height: h}); asked.push(key); own.push(key);
    };
    if (shape.colour === 1) add(samplePlane(pixels, stride, x, y, w, h, 0), 10, 'gray');
    else for (const rct of rcts) captureColourGroup(words, stride, x, y, w, h, rct).planes.forEach((plane, c) => add(plane, rct, COLOUR_CHANNELS[c]));
    if (shape.alpha) add(samplePlane(pixels, stride, x, y, w, h, 3), 10, 'alpha');
  }
  return {to: g, asked, handle: planes.length ? yield {gpu: {kind: 'weighted', planes}, ahead: true} : null};
}
function* takeSteps({asked, handle}, gpu) { if (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) return null;
  const given = typeof handle?.then === 'function' ? yield {await: handle} : handle;
  if (Array.isArray(given) && given.length === asked.length) asked.forEach((key, i) => gpu.map.set(key, given[i]));
}

const OPT_TOK = [0, 0, 0];
let optTables = null;
const optLzTables = () => optTables ||= (() => {
  const dist = uintConfig(7, 2, 0), len = uintConfig(4, 1, 1), tok = new Uint8Array(257), raw = new Uint8Array(257), t = [0, 0, 0];
  for (let i = 0; i <= 256; i++) { hybridToken(len, i, t); tok[i] = Math.min(127, t[0]); raw[i] = t[1]; }
  return {dist, len, lenTok: {tok, raw}};
})();
function findOptMatches(plane, w, h, minLen, maxChain = 64, spCap = 32) {
  const n = w * h, [, sCodes] = spatialLookup(w), sLen = sCodes.length, spDists = [];
  for (let i = 0; i < SCREEN_SPECIAL_DISTANCES.length && spDists.length < spCap; i += 2) {
    const d = SCREEN_SPECIAL_DISTANCES[i] + w * SCREEN_SPECIAL_DISTANCES[i + 1];
    if (d >= 1 && !spDists.includes(d)) spDists.push(d);
  }
  const topSp = Int32Array.from(spDists), runLen = new Int32Array(n), upRun = new Int32Array(n);
  if (n) {
    runLen[n - 1] = 1;
    for (let i = n - 2; i >= 0; i--) runLen[i] = plane[i] === plane[i + 1] ? runLen[i + 1] + 1 : 1;
    for (let i = n - 1; i >= w; i--) upRun[i] = plane[i] === plane[i - w] ? (i + 1 < n ? upRun[i + 1] + 1 : 1) : 0;
  }
  const HBITS = 17, HMASK = (1 << HBITS) - 1, MAX_MATCH = 2048;
  const head3 = new Int32Array(1 << HBITS).fill(-1), prev3 = new Int32Array(n).fill(-1), mOff = new Int32Array(n + 1);
  let cap = Math.max(1024, n), cD = new Int32Array(cap), cL = new Int32Array(cap), cLen = 0, maxD = 1;
  const push = (d, l) => {
    if (cLen === cap) { cap <<= 1; const nd = new Int32Array(cap), nl = new Int32Array(cap); nd.set(cD); nl.set(cL); cD = nd; cL = nl; }
    cD[cLen] = d; cL[cLen] = l; cLen++;
    if (d > maxD) maxD = d;
  };
  const hash3 = i => (Math.imul(plane[i] ^ Math.imul(plane[i + 1], 0x9e3779b1) ^ Math.imul(plane[i + 2], 0x85ebca77), 0x27d4eb2f) >>> (32 - HBITS)) & HMASK;
  const nearAll = Boolean(L.ui860) && n <= 1024;
  for (let i = 0; i < n; ) {
    mOff[i] = cLen;
    const rem = n - i;
    if (rem < minLen) { i++; continue; }
    const v0 = plane[i];
    if (i && plane[i - 1] === v0 && runLen[i] >= 64) {
      const rl = runLen[i];
      push(1, rl);
      if (i + 2 < n) { const h3 = hash3(i); prev3[i] = head3[h3]; head3[h3] = i; }
      const skipTo = i + rl - 4;
      for (let t = i + 1; t < skipTo; t++) mOff[t] = cLen;
      if (skipTo - 1 > i && skipTo + 1 < n) { const h3 = hash3(skipTo - 1); prev3[skipTo - 1] = head3[h3]; head3[h3] = skipTo - 1; }
      i = skipTo; continue;
    }
    const v1 = plane[i + 1], v2 = plane[i + 2], lim = rem < MAX_MATCH ? rem : MAX_MATCH;
    let bestL = minLen - 1;
    if (i && plane[i - 1] === v0 && runLen[i] > bestL) { const l = runLen[i] < lim ? runLen[i] : lim; push(1, l); bestL = l; }
    if (upRun[i] >= minLen && (nearAll || upRun[i] > bestL)) { const l = upRun[i] < lim ? upRun[i] : lim; push(w, l); if (l > bestL) bestL = l; }
    if (bestL < lim) {
      for (let k = 0; k < topSp.length; k++) {
        const d = topSp[k];
        if (d > i || d === 1 || d === w) continue;
        const j = i - d, keepNear = nearAll && k < 6;
        if ((!keepNear && plane[j + bestL] !== plane[i + bestL]) || plane[j] !== v0 || plane[j + 1] !== v1 || plane[j + 2] !== v2) continue;
        let l = 3;
        while (l < lim && plane[j + l] === plane[i + l]) l++;
        if (keepNear ? l >= minLen : l > bestL) { push(d, l); if (l > bestL) { bestL = l; if (bestL >= lim && !keepNear) break; } }
      }
    }
    const h3 = hash3(i);
    if (bestL < lim && bestL < 256) {
      for (let j = head3[h3], steps = 0; j >= 0 && steps < maxChain; j = prev3[j], steps++) {
        if (plane[j + bestL] !== plane[i + bestL] || plane[j] !== v0 || plane[j + 1] !== v1 || plane[j + 2] !== v2) continue;
        let l = 3;
        while (l < lim && plane[j + l] === plane[i + l]) l++;
        if (l > bestL) { push(i - j, l); bestL = l; if (bestL >= 256 || bestL >= lim) break; }
      }
    }
    prev3[i] = head3[h3]; head3[h3] = i;
    i++;
  }
  mOff[n] = cLen;
  return {mOff, cD: cD.subarray(0, cLen), cL: cL.subarray(0, cLen), sCodes, sLen, maxD};
}
function optDpParse(n, matches, minLen, litBitArr, lenBitFn, distBitFn, plane, remPlane, pixCtx) {
  const {mOff, cD, cL} = matches, dp = new Float64Array(n + 1), cLen = new Int32Array(n), cDist = new Int32Array(n);
  dp[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    let best = litBitArr[i] + dp[i + 1], bL = 0, bD = 0;
    for (let k = mOff[i], e = mOff[i + 1]; k < e; k++) {
      const d = cD[k], maxL = cL[k], dc = distBitFn(d);
      let c = dc + lenBitFn(i, maxL) + dp[i + maxL];
      if (c < best) { best = c; bL = maxL; bD = d; }
      if (maxL > minLen) {
        c = dc + lenBitFn(i, maxL - 1) + dp[i + maxL - 1];
        if (c < best) { best = c; bL = maxL - 1; bD = d; }
        if (maxL - 2 >= minLen) { c = dc + lenBitFn(i, maxL - 2) + dp[i + maxL - 2]; if (c < best) { best = c; bL = maxL - 2; bD = d; } }
        if (maxL <= 24) for (let l = minLen; l < maxL - 2; l++) { c = dc + lenBitFn(i, l) + dp[i + l]; if (c < best) { best = c; bL = l; bD = d; } }
        else { c = dc + lenBitFn(i, minLen) + dp[i + minLen]; if (c < best) { best = c; bL = minLen; bD = d; } }
      }
    }
    dp[i] = best; cLen[i] = bL; cDist[i] = bD;
  }
  let count = 0;
  for (let i = 0; i < n; ) { count++; i += cDist[i] ? cLen[i] : 1; }
  const value = new Int32Array(count), distance = new Int32Array(count), context = new Uint8Array(count);
  for (let i = 0, k = 0; i < n; k++) {
    if (pixCtx) context[k] = pixCtx[i];
    if (cDist[i]) { value[k] = cLen[i] - minLen; distance[k] = cDist[i]; i += cLen[i]; }
    else { value[k] = 2 * (remPlane ? remPlane[i] : plane[i]); distance[k] = 0; i++; }
  }
  return {count, value, distance, context};
}
function optDpParseLut(n, matches, minLen, litBitArr, lenTable, distTable, plane, remPlane, pixCtx, lenFallback) {
  const {mOff, cD, cL} = matches, dp = new Float64Array(n + 1), cLen = new Int32Array(n), cDist = new Int32Array(n);
  const fullLen = n <= 4096;
  dp[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    let best = litBitArr[i] + dp[i + 1], bL = 0, bD = 0;
    const lBase = (pixCtx ? pixCtx[i] * 2049 : 0) - minLen;
    for (let k = mOff[i], e = mOff[i + 1]; k < e; k++) {
      const d = cD[k], dc = distTable[d];
      if (dc >= 1e8) continue;
      const maxL = cL[k];
      if (fullLen && maxL <= 64) {
        for (let l = minLen; l <= maxL; l++) { const c = dc + lenTable[lBase + l] + dp[i + l]; if (c < best) { best = c; bL = l; bD = d; } }
        continue;
      }
      let c = dc + (maxL - minLen <= 2048 ? lenTable[lBase + maxL] : lenFallback(i, maxL - minLen)) + dp[i + maxL];
      if (c < best) { best = c; bL = maxL; bD = d; }
      if (maxL > minLen) {
        const l1 = maxL - 1, l2 = maxL - 2;
        c = dc + (l1 - minLen <= 2048 ? lenTable[lBase + l1] : lenFallback(i, l1 - minLen)) + dp[i + l1];
        if (c < best) { best = c; bL = l1; bD = d; }
        if (l2 >= minLen) { c = dc + (l2 - minLen <= 2048 ? lenTable[lBase + l2] : lenFallback(i, l2 - minLen)) + dp[i + l2]; if (c < best) { best = c; bL = l2; bD = d; } }
        if (maxL <= 24) for (let l = minLen; l < l2; l++) { c = dc + lenTable[lBase + l] + dp[i + l]; if (c < best) { best = c; bL = l; bD = d; } }
        else { c = dc + lenTable[lBase + minLen] + dp[i + minLen]; if (c < best) { best = c; bL = minLen; bD = d; } }
      }
    }
    dp[i] = best; cLen[i] = bL; cDist[i] = bD;
  }
  let count = 0;
  for (let i = 0; i < n; ) { count++; i += cDist[i] ? cLen[i] : 1; }
  const value = new Int32Array(count), distance = new Int32Array(count), context = new Uint8Array(count);
  for (let i = 0, k = 0; i < n; k++) {
    if (pixCtx) context[k] = pixCtx[i];
    if (cDist[i]) { value[k] = cLen[i] - minLen; distance[k] = cDist[i]; i += cLen[i]; }
    else { value[k] = 2 * (remPlane ? remPlane[i] : plane[i]); distance[k] = 0; i++; }
  }
  return {count, value, distance, context};
}
function buildDistLut(maxD, sCodes, sLen, dBit, OPT_DIST_CFG, allowDist = null) {
  const lut = new Float32Array(maxD + 1);
  if (!dBit) {
    for (let d = 1; d <= maxD; d++) {
      const sc = d < sLen && sCodes[d] >= 0 ? sCodes[d] : -1;
      lut[d] = sc >= 0 ? (sc < 2 ? 3 : sc < 12 ? 5.5 : 8) : 7.5 + Math.log2(d + 120);
    }
    return lut;
  }
  const dTok = new Uint8Array(2048), dRaw = new Uint8Array(2048);
  for (let v = 0; v < 2048; v++) { hybridToken(OPT_DIST_CFG, v, OPT_TOK); dTok[v] = Math.min(255, OPT_TOK[0]); dRaw[v] = OPT_TOK[1]; }
  for (let d = 1; d <= maxD; d++) {
    if (allowDist && !allowDist.has(d)) { lut[d] = 1e9; continue; }
    if (d < sLen && sCodes[d] >= 0) { lut[d] = dBit[sCodes[d]]; continue; }
    const ds = d + 119;
    if (ds < 2048) lut[d] = dBit[dTok[ds]] + dRaw[ds];
    else { hybridToken(OPT_DIST_CFG, ds, OPT_TOK); lut[d] = dBit[Math.min(255, OPT_TOK[0])] + OPT_TOK[1]; }
  }
  return lut;
}
function optLzParse(values, stride, origin, w, h, minLen) {
  const {dist: OPT_DIST_CFG, len: OPT_LEN_CFG, lenTok: OPT_LEN_TOK} = optLzTables();
  const n = w * h, uiMode = Boolean(L.ui860), fast = uiMode && Boolean(L.optFast) && n > 65536;
  let compact = values;
  if (stride !== w || origin !== 0 || !(values instanceof Uint16Array)) {
    compact = new Uint16Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) compact[y * w + x] = values[origin + y * stride + x];
  }
  let top = 0;
  for (let i = 0; i < n; i++) if (compact[i] > top) top = compact[i];
  const nCol = top + 1;
  let matches = null;
  const maxChain = uiMode ? (L.optChain ?? (fast ? 12 : 64)) : 64, spCap = fast ? 14 : 32;
  const cacheMap = stepCache?.optMatches && values !== baseBuffer ? stepCache.optMatches : null;
  const cacheKey = cacheMap ? `${stride}:${origin}:${w}:${h}:${minLen}:${maxChain}:${uiMode ? 1 : 0}` : null;
  if (cacheMap) {
    const byBuf = cacheMap.get(values);
    matches = byBuf?.get(cacheKey) ?? null;
  }
  if (!matches) {
    matches = findOptMatches(compact, w, h, minLen, maxChain, spCap);
    if (cacheMap && cacheMap.size < 4) {
      let byBuf = cacheMap.get(values);
      if (!byBuf) { byBuf = new Map(); cacheMap.set(values, byBuf); }
      if (byBuf.size < 4) byBuf.set(cacheKey, matches);
    }
  }
  const {sCodes, sLen, maxD} = matches;
  const litFreq = new Uint32Array(nCol), litCost = new Float32Array(nCol), litArr = new Float32Array(n);
  for (let i = 0; i < n; i++) litFreq[compact[i]]++;
  for (let c = 0; c < nCol; c++) litCost[c] = litFreq[c] ? Math.max(1, Math.log2(n / litFreq[c])) : 16;
  for (let i = 0; i < n; i++) litArr[i] = litCost[compact[i]];
  if (!uiMode) {
    let p = optDpParse(n, matches, minLen, litArr, (_, l) => 4 + Math.log2(l - minLen + 2),
      d => { const sc = d < sLen && sCodes[d] >= 0 ? sCodes[d] : -1; return sc >= 0 ? (sc < 2 ? 3 : sc < 12 ? 5.5 : 8) : 7.5 + Math.log2(d + 120); }, compact, null, null);
    const lF = new Uint32Array(nCol), lenF = new Uint32Array(128), dF = new Uint32Array(256);
    let totS = 0, totD = 0;
    for (let k = 0; k < p.count; k++) {
      if (p.distance[k]) {
        const dl = p.value[k];
        lenF[dl <= 256 ? OPT_LEN_TOK.tok[dl] : (hybridToken(OPT_LEN_CFG, dl, OPT_TOK), Math.min(127, OPT_TOK[0]))]++; totS++;
        const ds = p.distance[k] < sLen && sCodes[p.distance[k]] >= 0 ? sCodes[p.distance[k]] : p.distance[k] + 119;
        hybridToken(OPT_DIST_CFG, ds, OPT_TOK); dF[Math.min(255, OPT_TOK[0])]++; totD++;
      } else { lF[p.value[k] >>> 1]++; totS++; }
    }
    const logS = Math.log2(Math.max(1, totS)), logD = Math.log2(Math.max(1, totD)), lenBit = new Float32Array(128), dBit = new Float32Array(256);
    for (let c = 0; c < nCol; c++) litCost[c] = lF[c] ? Math.max(0.5, logS - Math.log2(lF[c])) : logS + 2;
    for (let i = 0; i < n; i++) litArr[i] = litCost[compact[i]];
    for (let s = 0; s < 128; s++) lenBit[s] = lenF[s] ? Math.max(0.5, logS - Math.log2(lenF[s])) : logS + 2;
    for (let s = 0; s < 256; s++) dBit[s] = dF[s] ? Math.max(0.5, logD - Math.log2(dF[s])) : logD + 2;
    const lenLut = new Float32Array(257);
    for (let dl = 0; dl <= 256; dl++) lenLut[dl] = lenBit[OPT_LEN_TOK.tok[dl]] + OPT_LEN_TOK.raw[dl];
    p = optDpParse(n, matches, minLen, litArr,
      (_, l) => { const dl = l - minLen; if (dl <= 256) return lenLut[dl]; hybridToken(OPT_LEN_CFG, dl, OPT_TOK); return lenBit[Math.min(127, OPT_TOK[0])] + OPT_TOK[1]; },
      d => { if (d < sLen && sCodes[d] >= 0) return dBit[sCodes[d]]; hybridToken(OPT_DIST_CFG, d + 119, OPT_TOK); return dBit[Math.min(255, OPT_TOK[0])] + OPT_TOK[1]; },
      compact, null, null);
    return {...p, matches, compact};
  }
  const lenLut0 = new Float32Array(2049);
  for (let dl = 0; dl <= 2048; dl++) lenLut0[dl] = 4 + Math.log2(dl + 2);
  let p = optDpParseLut(n, matches, minLen, litArr, lenLut0, buildDistLut(maxD, sCodes, sLen, null, OPT_DIST_CFG), compact, null, null, (_, dl) => 4 + Math.log2(dl + 2));
  if (fast) return {...p, matches, compact};
  const lF = new Uint32Array(nCol), lenF = new Uint32Array(128), dF = new Uint32Array(256);
  let totS = 0, totD = 0;
  for (let k = 0; k < p.count; k++) {
    if (p.distance[k]) {
      const dl = p.value[k];
      lenF[dl <= 256 ? OPT_LEN_TOK.tok[dl] : (hybridToken(OPT_LEN_CFG, dl, OPT_TOK), Math.min(127, OPT_TOK[0]))]++; totS++;
      const ds = p.distance[k] < sLen && sCodes[p.distance[k]] >= 0 ? sCodes[p.distance[k]] : p.distance[k] + 119;
      hybridToken(OPT_DIST_CFG, ds, OPT_TOK); dF[Math.min(255, OPT_TOK[0])]++; totD++;
    } else { lF[p.value[k] >>> 1]++; totS++; }
  }
  const logS = Math.log2(Math.max(1, totS)), logD = Math.log2(Math.max(1, totD)), lenBit = new Float32Array(128), dBit = new Float32Array(256);
  for (let c = 0; c < nCol; c++) litCost[c] = lF[c] ? Math.max(0.5, logS - Math.log2(lF[c])) : logS + 2;
  for (let i = 0; i < n; i++) litArr[i] = litCost[compact[i]];
  for (let s = 0; s < 128; s++) lenBit[s] = lenF[s] ? Math.max(0.5, logS - Math.log2(lenF[s])) : logS + 2;
  for (let s = 0; s < 256; s++) dBit[s] = dF[s] ? Math.max(0.5, logD - Math.log2(dF[s])) : logD + 2;
  const lenLut1 = new Float32Array(2049);
  for (let dl = 0; dl <= 256; dl++) lenLut1[dl] = lenBit[OPT_LEN_TOK.tok[dl]] + OPT_LEN_TOK.raw[dl];
  for (let dl = 257; dl <= 2048; dl++) { hybridToken(OPT_LEN_CFG, dl, OPT_TOK); lenLut1[dl] = lenBit[Math.min(127, OPT_TOK[0])] + OPT_TOK[1]; }
  p = optDpParseLut(n, matches, minLen, litArr, lenLut1, buildDistLut(maxD, sCodes, sLen, dBit, OPT_DIST_CFG), compact, null, null,
    (_, dl) => { hybridToken(OPT_LEN_CFG, dl, OPT_TOK); return lenBit[Math.min(127, OPT_TOK[0])] + OPT_TOK[1]; });
  return {...p, matches, compact};
}
function optLzContextReParse(m, remap, total, maxDistSyms = 0) {
  const {dist: OPT_DIST_CFG, len: OPT_LEN_CFG, lenTok: OPT_LEN_TOK} = optLzTables();
  const matches = m.optMatches, plane = m.optPlane, w = m.width, h = m.height, n = w * h, C = m.classes, minLen = m.minimum, uiMode = Boolean(L.ui860);
  m.optMatches = m.optPlane = null;
  if (!matches || !plane) return;
  const rem = new Int32Array(n);
  for (let i = 0; i < n; i++) rem[i] = remap[plane[i]];
  const flat = [];
  const emit = node => {
    const idx = flat.length; flat.push(0, 0, 0, 0);
    if (node.left) { flat[idx] = node.property; flat[idx + 1] = node.splitval; flat[idx + 2] = emit(node.left); flat[idx + 3] = emit(node.right); }
    else { flat[idx] = -1; flat[idx + 1] = node.local; }
    return idx;
  };
  emit(m.tree);
  const f = Int32Array.from(flat), pixCtx = new Uint8Array(n);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const W = x ? rem[i - 1] : y ? rem[i - w] : 0, N = y ? rem[i - w] : W, NW = x && y ? rem[i - w - 1] : W, NE = y && x + 1 < w ? rem[i - w + 1] : N;
    let k = 0;
    for (;;) {
      const p = f[k];
      if (p < 0) { pixCtx[i] = f[k + 1]; break; }
      const v = p === 2 ? y : p === 3 ? x : p === 7 ? W : p === 6 ? N : p === 10 ? W - NW : p === 11 ? NW - N : N - NE;
      k = v > f[k + 1] ? f[k + 2] : f[k + 3];
    }
  }
  if (!uiMode) {
    const {sCodes, sLen} = matches, litArr = new Float32Array(n), tokIdx = new Uint8Array(total), rawIdx = new Uint8Array(total);
    for (let j = 0; j < total; j++) { hybridToken(OPT_LEN_CFG, 2 * j, OPT_TOK); tokIdx[j] = Math.min(127, OPT_TOK[0]); rawIdx[j] = OPT_TOK[1]; }
    const {tok: lTok, raw: lRaw} = OPT_LEN_TOK;
    for (let rp = 0; rp < 2; rp++) {
      const ctxTot = new Uint32Array(C), ctxLitF = new Uint32Array(C * 128), ctxLenF = new Uint32Array(C * 128), dF = new Uint32Array(256);
      let totD = 0;
      for (let k = 0; k < m.count; k++) {
        const c = m.pieceContext[k]; ctxTot[c]++;
        if (m.pieceDistance[k]) {
          const dl = m.pieceValue[k];
          ctxLenF[c * 128 + (dl <= 256 ? lTok[dl] : (hybridToken(OPT_LEN_CFG, dl, OPT_TOK), Math.min(127, OPT_TOK[0])))]++;
          const ds = m.pieceDistance[k] < sLen && sCodes[m.pieceDistance[k]] >= 0 ? sCodes[m.pieceDistance[k]] : m.pieceDistance[k] + 119;
          hybridToken(OPT_DIST_CFG, ds, OPT_TOK); dF[Math.min(255, OPT_TOK[0])]++; totD++;
        } else { hybridToken(OPT_LEN_CFG, m.pieceValue[k], OPT_TOK); ctxLitF[c * 128 + Math.min(127, OPT_TOK[0])]++; }
      }
      const ctxLitBit = new Float32Array(C * 128), ctxLenBit = new Float32Array(C * 128);
      for (let c = 0; c < C; c++) {
        const logC = Math.log2(Math.max(1, ctxTot[c])), base = c * 128;
        for (let s = 0; s < 128; s++) {
          ctxLitBit[base + s] = ctxLitF[base + s] ? Math.max(0.2, logC - Math.log2(ctxLitF[base + s])) : logC + 3;
          ctxLenBit[base + s] = ctxLenF[base + s] ? Math.max(0.2, logC - Math.log2(ctxLenF[base + s])) : logC + 3;
        }
      }
      for (let i = 0; i < n; i++) { const idx = rem[i]; litArr[i] = ctxLitBit[pixCtx[i] * 128 + tokIdx[idx]] + rawIdx[idx]; }
      const logD = Math.log2(Math.max(1, totD)), dBit = new Float32Array(256);
      for (let s = 0; s < 256; s++) dBit[s] = dF[s] ? Math.max(0.25, logD - Math.log2(dF[s])) : logD + 3;
      const p = optDpParse(n, matches, minLen, litArr,
        (i, l) => { const dl = l - minLen; if (dl <= 256) return ctxLenBit[pixCtx[i] * 128 + lTok[dl]] + lRaw[dl]; hybridToken(OPT_LEN_CFG, dl, OPT_TOK); return ctxLenBit[pixCtx[i] * 128 + Math.min(127, OPT_TOK[0])] + OPT_TOK[1]; },
        d => { if (d < sLen && sCodes[d] >= 0) return dBit[sCodes[d]]; hybridToken(OPT_DIST_CFG, d + 119, OPT_TOK); return dBit[Math.min(255, OPT_TOK[0])] + OPT_TOK[1]; },
        plane, rem, pixCtx);
      m.count = p.count; m.pieceValue = p.value; m.pieceDistance = p.distance; m.pieceContext = p.context;
    }
    return;
  }
  const exactHuff = n <= 1024 && (maxDistSyms === 1 || maxDistSyms === 2);
  const litCfg = exactHuff ? uintConfig(1, 0, 1) : OPT_LEN_CFG, lenCfg = exactHuff ? uintConfig(0, 0, 0) : OPT_LEN_CFG;
  const sCodes = matches.sCodes, sLen = sCodes.length;
  const litArr = new Float32Array(n), tokIdx = new Uint8Array(total), rawIdx = new Uint8Array(total);
  for (let j = 0; j < total; j++) { hybridToken(litCfg, 2 * j, OPT_TOK); tokIdx[j] = Math.min(127, OPT_TOK[0]); rawIdx[j] = OPT_TOK[1]; }
  const lTok = new Uint8Array(2049), lRaw = new Uint8Array(2049);
  for (let dl = 0; dl <= 2048; dl++) { hybridToken(lenCfg, dl, OPT_TOK); lTok[dl] = Math.min(127, OPT_TOK[0]); lRaw[dl] = OPT_TOK[1]; }
  const allowDist = (maxDistSyms === 2 || maxDistSyms === 4) ? new Set([1, w]) : null;
  const passes = Boolean(L.optFast) && n > 65536 ? 1 : 2;
  const ctxLenLut = new Float32Array(C * 2049);
  for (let rp = 0; rp < passes; rp++) {
    const ctxTot = new Uint32Array(C), ctxLitF = new Uint32Array(C * 128), ctxLenF = new Uint32Array(C * 128), dF = new Uint32Array(256);
    let totD = 0;
    for (let k = 0; k < m.count; k++) {
      const c = m.pieceContext[k]; ctxTot[c]++;
      if (m.pieceDistance[k]) {
        const dl = m.pieceValue[k], pd = m.pieceDistance[k];
        ctxLenF[c * 128 + lTok[dl <= 2048 ? dl : 2048]]++;
        const ds = pd < sLen && sCodes[pd] >= 0 ? sCodes[pd] : pd + 119;
        hybridToken(OPT_DIST_CFG, ds, OPT_TOK); dF[Math.min(255, OPT_TOK[0])]++; totD++;
      } else { hybridToken(litCfg, m.pieceValue[k], OPT_TOK); ctxLitF[c * 128 + Math.min(127, OPT_TOK[0])]++; }
    }
    const ctxLitBit = new Float32Array(C * 128), ctxLenBit = new Float32Array(C * 128), dBit = new Float32Array(256);
    if (exactHuff) {
      const dUsed = [];
      for (let s = 0; s < 256; s++) if (dF[s]) dUsed.push(s);
      const dCode = dUsed.length ? compactCode(dF, dUsed) : null;
      for (let s = 0; s < 256; s++) dBit[s] = dCode && dF[s] ? Math.max(1, dCode.lengths[s]) : 11;
      for (let c = 0; c < C; c++) {
        const base = c * 128;
        let mSym = 8;
        for (let s = 0; s < 128; s++) if (ctxLitF[base + s]) mSym = Math.max(mSym, s + 1);
        const sF = new Uint32Array(mSym + 128), sUsed = [];
        for (let s = 0; s < mSym; s++) if (ctxLitF[base + s]) { sF[s] = ctxLitF[base + s]; sUsed.push(s); }
        for (let s = 0; s < 128; s++) if (ctxLenF[base + s]) { sF[mSym + s] = ctxLenF[base + s]; sUsed.push(mSym + s); }
        const sCode = sUsed.length ? compactCode(sF, sUsed) : null;
        for (let s = 0; s < 128; s++) {
          ctxLitBit[base + s] = sCode && s < mSym && ctxLitF[base + s] ? sCode.lengths[s] : 11;
          ctxLenBit[base + s] = sCode && ctxLenF[base + s] ? sCode.lengths[mSym + s] : 11;
        }
      }
    } else {
      for (let c = 0; c < C; c++) {
        const logC = Math.log2(Math.max(1, ctxTot[c])), base = c * 128;
        for (let s = 0; s < 128; s++) {
          ctxLitBit[base + s] = ctxLitF[base + s] ? Math.max(0.2, logC - Math.log2(ctxLitF[base + s])) : logC + 3;
          ctxLenBit[base + s] = ctxLenF[base + s] ? Math.max(0.2, logC - Math.log2(ctxLenF[base + s])) : logC + 3;
        }
      }
      const logD = Math.log2(Math.max(1, totD));
      for (let s = 0; s < 256; s++) dBit[s] = dF[s] ? Math.max(0.25, logD - Math.log2(dF[s])) : logD + 3;
    }
    for (let c = 0; c < C; c++) {
      const b128 = c * 128, bLut = c * 2049;
      for (let dl = 0; dl <= 2048; dl++) ctxLenLut[bLut + dl] = ctxLenBit[b128 + lTok[dl]] + lRaw[dl];
    }
    for (let i = 0; i < n; i++) { const idx = rem[i]; litArr[i] = ctxLitBit[pixCtx[i] * 128 + tokIdx[idx]] + rawIdx[idx]; }
    const p = optDpParseLut(n, matches, minLen, litArr, ctxLenLut, buildDistLut(matches.maxD, sCodes, sLen, dBit, OPT_DIST_CFG, allowDist), plane, rem, pixCtx,
      (i, dl) => { hybridToken(lenCfg, dl, OPT_TOK); return ctxLenBit[pixCtx[i] * 128 + Math.min(127, OPT_TOK[0])] + OPT_TOK[1]; });
    m.count = p.count; m.pieceValue = p.value; m.pieceDistance = p.distance; m.pieceContext = p.context;
  }
}

function lightOrder(colours) {
  const n = colours.length, key = c => ((c & 255) * 299 + (c >>> 8 & 255) * 587 + (c >>> 16 & 255) * 114) * 256 + (c >>> 24);
  const order = Array.from({length: n}, (_, i) => i).sort((a, b) => key(colours[a]) - key(colours[b]) || a - b);
  const remap = new Int32Array(n), sorted = new Uint32Array(n);
  order.forEach((from, to) => { remap[from] = to; sorted[to] = colours[from]; });
  return {remap, palette: shape => { const meta = paletteMeta(sorted, shape); return {meta, model: channelModel(meta.plane, meta.width, meta.height, 'rows')}; }};
}
function keyOrder(colours) {
  const n = colours.length, order = Array.from({length: n}, (_, i) => i).sort((a, b) => colours[a] - colours[b]);
  const remap = new Int32Array(n), sorted = new Uint32Array(n);
  order.forEach((from, to) => { remap[from] = to; sorted[to] = colours[from]; });
  return {remap, palette: shape => { const meta = paletteMeta(sorted, shape);
    return {meta, model: channelModel(meta.plane, meta.width, meta.height, 'rows', 1, L.minCopy ?? 3, true, meta.width, 0, false, true)}; }};
}
function rampIndices(indices, stride, origin, w, h, remap) {
  const plane = new Int16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) plane[y * w + x] = remap[indices[origin + y * stride + x]];
  return channelModel(plane, w, h, 'smooth', 1, L.minCopy ?? 3, false, w, 0, true);
}
function predictedIndices(indices, stride, origin, w, h, remap) {
  const plane = new Int16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) plane[y * w + x] = remap[indices[origin + y * stride + x]];
  const learned = tools.trees.model(plane, w, h);
  if (!learned) return channelModel(plane, w, h, 'smooth', 1, 4, 1);
  const c = captureCopies(Uint16Array.from(learned.pieceValue), w, 0, w, h, learned.pieceContext, 0, 4, 1, spatialLookup(w)[0]);
  return {...learned, count: c.count, pieceValue: c.value, pieceDistance: c.distance, pieceContext: c.context};
}

function* captureFrameSteps(pixels, width, height, shape, coding, frame, header, placement, pStride = width, px = 0, py = 0) {
  const written = yield* stage('frame', function* () {
    const frameCoding = {...coding, stepped: false};
    const file = yield* frameSteps(pixels, width, height, shape, frameCoding, frame, header, placement, pStride, px, py);
    return {file, stepped: frameCoding.stepped, header: {bytes: header.bytes, at: header.at, acc: header.acc, pending: header.pending}};
  });
  if (written.stepped) coding.stepped = true;
  Object.assign(header, written.header);
  return written.file;
}
function* frameSteps(pixels, width, height, shape, coding, frame, header, placement, pStride = width, px = 0, py = 0) {
  if (L.alphaPlane !== 'never' && frame && frame.alpha === undefined && shape.alpha && shape.colour === 3) {
    const rgb = rgbFrame(frame, width, height, L.alphaPlane === 'soft' ? 1 / 8 : 0), copy = new BitWriter(header.bytes.length);
    copy.append(header);
    const one = yield* within(captureFrameSteps(pixels, width, height, shape, coding, {...frame, alpha: null}, header, placement, pStride, px, py));
    if (!rgb) return least(one);
    const two = yield* under(one, captureFrameSteps(pixels, width, height, shape, coding, rgb, copy, placement, pStride, px, py));
    return least(one, two);
  }
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && L.indexPredict && frame && frame.predicted === undefined &&
    !frame.alpha && coding.maxError === 0 && tools.trees && frame.colours.length > 2) {
    const copy = new BitWriter(header.bytes.length);
    copy.append(header);
    const one = yield* within(captureFrameSteps(pixels, width, height, shape, coding, {...frame, predicted: false}, header, placement, pStride, px, py));
    const two = yield* under(one, captureFrameSteps(pixels, width, height, shape, coding, {...frame, predicted: true}, copy, placement, pStride, px, py));
    return least(one, two);
  }
  if (((typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && L.indexRamp && frame && frame.predicted === undefined &&
    !frame.alpha && coding.maxError === 0 && frame.colours.length >= 256 &&
    !(losslessScreens() && L.delta && (L.delta.common || L.delta.morton || L.delta.signs || L.delta.optLz))) {
    const copy = new BitWriter(header.bytes.length);
    copy.append(header);
    const one = yield* within(captureFrameSteps(pixels, width, height, shape, coding, {...frame, predicted: false}, header, placement, pStride, px, py));
    const two = yield* under(one, captureFrameSteps(pixels, width, height, shape, coding, {...frame, predicted: 'ramp'}, copy, placement, pStride, px, py));
    return least(one, two);
  }
  if (typeof __RAPIER_JXL_VERSION__ === 'undefined' && L.textDelta && frame && frame.predicted === undefined &&
    !frame.alpha && !shape.alpha && coding.maxError === 0 && shape.colour === 3 && frame.colours.length >= 32) {
    const delta = textDeltaCandidate(frame, width, height);
    if (delta) {
      const copy = new BitWriter(header.bytes.length);
      copy.append(header);
      const one = yield* within(captureFrameSteps(pixels, width, height, shape, coding, {...frame, predicted: false}, header, placement, pStride, px, py));
      const two = yield* under(one, captureFrameSteps(pixels, width, height, shape, coding,
        {...frame, indices: delta.indices, deltas: delta.deltas, deltaCount: delta.count, stride: width, x: 0, y: 0, predicted: 'select'},
        copy, placement, pStride, px, py));
      return least(one, two);
    }
  }
  captureRelease();
  const rows = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) && !frame && isRows(pixels);
  if (rows && (pStride !== pixels.width || px || py || width !== pixels.width || height !== pixels.height)) throw fault('JXL_INTERNAL', 'capture:row-source-whole');
  marginalFrame = null;
  const dim = placement.dim ?? (L.forceLargeDim && !frame && !rows ? DIM : frame ? DIM : rows ? rowDim(rowFactsOf.get(pixels)) : groupSize(pixels, pStride, px, py, width, height)), shift = 31 - Math.clz32(dim >> 7);
  const marginal = marginalFrame === pixels && placement.dim === undefined;
  marginalFrame = null;
  try {
    if (!frame && !rows && coding.maxError === 0 && placement.dim === undefined && (marginal || L.compareTiles && width * height > SMALL_FLOOR && width * height <= SMALL_PICTURE && (width > SMALL_DIM || height > SMALL_DIM))) {
      const altDim = dim === SMALL_DIM ? DIM : SMALL_DIM;
      const clone = new BitWriter(header.bytes.length, header.maxBytes);
      clone.append(header);
      const one = yield* within(scaledSteps(captureFrameSteps(pixels, width, height, shape, coding, null, header, {...placement, dim}, pStride, px, py), 0, 1 / 2));
      const two = yield* under(one, scaledSteps(captureFrameSteps(pixels, width, height, shape, coding, null, clone, {...placement, dim: altDim}, pStride, px, py), 1 / 2, 1 / 2));
      const best = least(one, two);
      if (best !== one) Object.assign(header, {bytes: clone.bytes, at: clone.at, acc: clone.acc, pending: clone.pending});
      return best;
    }
    if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && L.largerGroups &&
      !frame && coding.maxError === 0 && placement.dim === undefined && dim === SMALL_DIM) {
      const resource = error => error?.name !== 'AbortError' && (error?.code === 'JXL_SIZE' || error?.code === 'JXL_MEMORY') && !hostShort(error);
      let copy;
      try {
        const clone = new BitWriter(header.bytes.length, header.maxBytes);
        clone.append(header); copy = clone;
      } catch (error) {
        if (journaling() || !resource(error)) throw error;
        yield* unit('large-group-refusal', () => null);
      }
      if (copy) {
        const one = yield* within(scaledSteps(captureFrameSteps(pixels, width, height, shape, coding, null, header,
          {...placement, dim: SMALL_DIM}, pStride, px, py), 0, 1 / 2));
        let two = null;
        try {
          two = yield* under(one, scaledSteps(captureFrameSteps(pixels, width, height, shape, coding, null, copy,
            {...placement, dim: DIM}, pStride, px, py), 1 / 2, 1 / 2));
        } catch (error) {
          if (!one || !resource(error)) throw error;
          if (!journaling()) yield* unit('large-group-refusal', () => null);
        }
        const best = least(one, two);
        if (best !== one) Object.assign(header, {bytes: copy.bytes, at: copy.at, acc: copy.acc, pending: copy.pending});
        return best;
      }
    }
    const layout = groupLayout(width, height, dim), groups = layout.groupsX * layout.groupsY, sections = [];
    const strips = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && L.strips && !frame && !rows && !journaling() && coding.maxError === 0 && shape.colour === 3 && !shape.alpha &&
      dim === DIM && !placement.prefix && !placement.frameHeader && !placement.crop && placement.last !== false && !px && !py && pStride === width &&
      layout.groupsX > 1 && (layout.groupsY > 1 || layout.groupsX > 3) ? {header: new BitWriter(header.bytes.length, header.maxBytes), choices: new Array(groups).fill(null), chosen: null} : null;
    if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && strips) strips.header.append(header);
    if (placement.frameHeader) placement.frameHeader(header, shift);
    else writeModularFrameHeader(header, {alpha: shape.alpha, shift, ...placement});
    let total = 0;
    const append = bytes => { total += bytes.length; admitOutputSize(total); if (total > ceiling) throw OVER; sections.push(bytes); };
    const lit = ((typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && frame?.predicted === 'ramp' ? keyOrder(frame.colours) : !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && frame?.predicted === true ? lightOrder(frame.colours) : null;
    let indexModels = null;
    if (frame) {
      indexModels = new Array(groups);
      for (let g = 0; g < groups; g++) indexModels[g] = yield* unit('index-model', () => {
        const [x, y, w, h] = groupRect(layout, width, height, g, dim), {stride = width, x: fx = 0, y: fy = 0} = frame;
        if (((typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && frame.predicted === 'ramp') return timed('copies', () => rampIndices(frame.indices, stride, (fy + y) * stride + fx + x, w, h, lit.remap));
        if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && lit) return timed('trees', () => predictedIndices(frame.indices, stride, (fy + y) * stride + fx + x, w, h, lit.remap));
        return timed('copies', () => channelModel(frame.indices, w, h, 'index', 1, L.minCopy ?? 3, true, stride, (fy + y) * stride + fx + x));
      });
    }
    const alphaModels = frame?.alpha ? Array.from({length: groups}, (_, g) => {
      const [x, y, w, h] = groupRect(layout, width, height, g, dim);
      const plane = new Int16Array(w * h);
      for (let row = 0; row < h; row++) plane.set(frame.alpha.subarray((y + row) * width + x, (y + row) * width + x + w), row * w);
      return timed('gradient', () => channelModel(plane, w, h, 'smooth', 1, indexModels[g].minimum, false, w, 0, true));
    }) : null;
    const singleSnap = !coding.legacy && frame && layout.single && activeSmallPalette(coding) && !frame.alpha && !lit && frame.predicted !== 'select' && coding.pixels <= SMALL_FLOOR && width * height <= SMALL_FLOOR && frame.colours.length <= 1024
      ? {width: indexModels[0].width, height: indexModels[0].height, stride: indexModels[0].stride, origin: indexModels[0].origin,
         plane: indexModels[0].plane, minimum: indexModels[0].minimum, count: indexModels[0].count,
         pieceValue: indexModels[0].pieceValue.slice(), pieceDistance: indexModels[0].pieceDistance.slice(), group: false, ...(indexModels[0].optMatches && {optMatches: indexModels[0].optMatches, optPlane: indexModels[0].optPlane})} : null;
    const palette = frame ? yield* unit('palette', () => typeof __RAPIER_JXL_VERSION__ === 'undefined' && frame.predicted === 'select'
      ? {...timed('palette', () => deltaPaletteModel(frame.deltas, frame.deltaCount, shape.channels, indexModels, shape, TEXT_DELTA_PREDICTOR)), models: indexModels}
      : lit ? {...lit.palette(shape), models: indexModels}
      : {...timed('palette', () => paletteModel(frame.colours, indexModels, frame.alpha ? {colour: 3, alpha: false, channels: 3} : shape)), models: indexModels}) : null;
    if (palette) indexModels = palette.models;
    if (layout.single) {
      const stream = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? singleSection(width, height, coding, placement.prefix) : ({transforms, models, wp = null}, planned = false) => {
        const global = new BitWriter(width * height + 256);
        placement.prefix?.(global);
        global.write(1, 1); global.write(1, 1);
        const write = timed('histograms', () => writeCodecChannels(global, planned ? models.map(m => ({...m})) : models, coding.trace));
        writeModularHeader(global, {transforms, weighted: wp});
        return finishSection(global, write, planned);
      };
      const asked = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && tasked(coding, frame, rows, placement) ? yield* groupSteps(pixels, pStride, [{x: px, y: py, width, height, single: true}], shape) : null;
      if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && asked) return fits(assembleCodestream(header, asked));
      if (frame) {
        const planned = coding.maxError === 0 && (Boolean(L.ui860) || !L.needs.length) && !coding.trace;
        let bestSec = stream({transforms: [palette.meta.transform], models: [palette.model, indexModels[0], ...alphaModels ?? []]}, planned), bestYccCand = null;
        if (singleSnap && coding.maxError === 0) {
          for (const cand of smallPaletteCandidates(frame.colours, singleSnap, shape, coding)) {
            const sec = stream(cand, planned);
            if (sec.length < bestSec.length) { bestSec = sec; if (cand.sortedCols) bestYccCand = cand; }
            else if (cand.sortedCols && !bestYccCand && sec.length <= bestSec.length + 1) bestYccCand = cand;
          }
          if (bestYccCand && L.ui860 && width * height <= 1024) {
            const refCand = refinePaletteHuffman(bestYccCand, bestYccCand.sortedCols);
            if (refCand) {
              const refSec = stream(refCand, planned);
              if (refSec.length < bestSec.length) bestSec = refSec;
            }
          }
        }
        return fits(assembleCodestream(header, [planned ? bestSec.finish() : bestSec]));
      }
      const singleRes = journaling() ? groupSections(stream, rows ? wholeRows(pixels) : pixels, pStride, px, py, width, height, shape, coding, true, !placement.prefix)
        : yield* groupSectionsSteps(stream, rows ? wholeRows(pixels) : pixels, pStride, px, py, width, height, shape, coding, true, !placement.prefix);
      return fits(assembleCodestream(header, [singleRes]));
    }
    append(yield* unit('global', () => {
      const global = new BitWriter(1024);
      placement.prefix?.(global);
      global.write(1, 1); global.write(1, 1);
      if (frame) {
        const write = timed('histograms', () => writeCodecChannels(global, [palette.model], coding.trace));
        writeModularHeader(global, {transforms: [palette.meta.transform]});
        timed('write', write);
      } else {
        writeHistograms(global, {contextMap: new Uint8Array(writeTree(global, leaf(0)).length),
          histograms: [{config: LITERAL_CONFIGS[0], code: buildCode(new Uint32Array(1))}]});
        writeModularHeader(global);
      }
      return global.finish();
    }));
    for (let i = 0; i < layout.dcGroupsX * layout.dcGroupsY + 1; i++) sections.push(new Uint8Array(0));
    let written = null;
    if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !rows && helped(coding, frame, groups) && (!((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && strips) || tasked(coding, frame, rows, placement)) && (dim === DIM || dim === 256 || (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && tasked(coding, frame, rows, placement))) {
      const rects = frameRects(width, height, px, py, dim), kept = coding.kept;
      if (kept?.pixels === pixels && kept.level === L && rects.every(r => kept.map.has(rectKey(r)))) written = rects.map(r => kept.map.get(rectKey(r)));
      else written = yield* groupSteps(pixels, pStride, rects, shape);
    }
    const gpu = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !(typeof __RAPIER_JXL_NO_GPU__ !== 'undefined' && __RAPIER_JXL_NO_GPU__ === true) && !written && !rows && coding.gpu && !frame && dim === DIM && coding.maxError === 0 && !L.gradient && width * height >= tools.gpu.pixels ? coding.gpu : null;
    const held = gpu ? new Array(groups) : null;
    let batch = null, ahead = null, band = null, bandY = -1;
    if (gpu) gpu.pixels = pixels;
    if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && strips) coding.chose = choice => { strips.chosen = choice; };
    try {
      for (let g = 0; g < groups; g++) {
        if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && gpu && (!batch || g >= batch.to)) {
          batch = ahead ?? (yield* askSteps(pixels, pStride, px, py, layout, width, height, shape, coding, g, held));
          ahead = batch.to < groups ? yield* askSteps(pixels, pStride, px, py, layout, width, height, shape, coding, batch.to, held) : null;
          yield* takeSteps(batch, gpu);
        }
        const [x, y, w, h] = groupRect(layout, width, height, g, dim);
        const groupOut = written ? written[g] : !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && L.deviceTrees && !frame && !rows && !journaling()
          ? yield* requestsOf(groupSectionsSteps(groupSection(w, h, coding), pixels, pStride, px + x, py + y, w, h, shape, coding)) : yield* unit('group', () => {
          const groupCoding = {...coding, stepped: false};
          const section = groupSection(w, h, groupCoding);
          let bytes;
          if (frame) bytes = section({transforms: [], models: alphaModels ? [indexModels[g], alphaModels[g]] : [indexModels[g]]});
          else if (!rows) bytes = groupSections(section, pixels, pStride, px + x, py + y, w, h, shape, groupCoding);
          else if (typeof pixels.rect === 'function') {
            if (g + 1 < groups) { const [x2, y2, w2, h2] = groupRect(layout, width, height, g + 1, dim); pixels.ahead?.(y2 * width * 4, (y2 + h2) * width * 4, x2, w2); }
            bytes = groupSections(section, pixels.rect(x, y, w, h), w, 0, 0, w, h, shape, groupCoding);
          } else {
            if (y !== bandY) { band = null; band = readRows(pixels, y, h); bandY = y; }
            bytes = groupSections(section, band, width, x, 0, w, h, shape, groupCoding);
          }
          return groupCoding.stepped ? {bytes, stepped: true} : bytes;
        }, undefined, false, true);
        const groupRes = groupOut instanceof Uint8Array ? groupOut : (coding.stepped = true, groupOut.bytes);
        append(groupRes);
        if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && strips) { strips.choices[g] = written ? written.choices?.[g] ?? null : strips.chosen; strips.chosen = null; }
        if (frame) { indexModels[g] = null; if (alphaModels) alphaModels[g] = null; }
        if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && gpu) { for (const key of held[g]) gpu.map.delete(key); held[g] = null; }
        yield (g + 1) / groups;
      }
    } finally { if (gpu) { gpu.map.clear(); gpu.pixels = null; } if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && strips) delete coding.chose; }
    const one = fits(assembleCodestream(header, sections, 5, journaling() && !layout.single ? journalJoin : null));
    if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && strips) {
      const file = yield* scaledSteps(L.strips.steps({pixels, width, height, shape, header: strips.header, dim, shift, sections, choices: strips.choices, helped: tasked(coding, frame, rows, placement)},
        {...L.strips.learn, treeContexts: L.treeContexts}), 1, 0);
      if (file && file.length < one.length) return fits(file);
    }
    return one;
  } finally { sized.pixels = null; sized.scans.clear(); }
}

const helped = (coding, frame, groups) => coding.helpers && !frame && coding.maxError === 0 && !coding.trace && !coding.onPredictor && groups > 1;
const tasked = (coding, frame, rows, placement) => !!L.groupTasks && coding.helpers && !frame && !rows && coding.maxError === 0 && !coding.trace && !coding.onPredictor && !placement.prefix && !journaling();
const rectKey = r => `${r.x},${r.y},${r.width},${r.height}`;
function frameRects(width, height, px, py, dim = DIM) {
  const layout = groupLayout(width, height, dim);
  return Array.from({length: layout.groupsX * layout.groupsY}, (_, g) => {
    const [x, y, w, h] = groupRect(layout, width, height, g, dim);
    return {x: px + x, y: py + y, width: w, height: h};
  });
}
function* groupSteps(pixels, stride, rects, shape) {
  const given = yield {groups: {pixels, stride, rects, level: L, shape}};
  return Array.isArray(given) && given.length === rects.length && given.every(bytes => bytes instanceof Uint8Array) ? given : null;
}

const groupSection = (w, h, coding) => (channels, planned = false) => {
  const out = new BitWriter(w * h + 256);
  writeModularHeader(out, {useGlobalTree: false, transforms: channels.transforms, weighted: channels.wp});
  const write = timed('histograms', () => writeCodecChannels(out, planned ? channels.models.map(m => ({...m})) : channels.models, coding.trace));
  return finishSection(out, write, planned);
};
const singleSection = (width, height, coding, prefix) => ({transforms, models, wp = null}, planned = false) => {
  const global = new BitWriter(width * height + 256);
  prefix?.(global);
  global.write(1, 1); global.write(1, 1);
  const write = timed('histograms', () => writeCodecChannels(global, planned ? models.map(m => ({...m})) : models, coding.trace));
  writeModularHeader(global, {transforms, weighted: wp});
  return finishSection(global, write, planned);
};
function finishSection(out, write, planned) {
  const finish = () => { timed('write', write); return out.finish(); };
  return planned ? {length: Math.ceil((out.bitLength + write.bits()) / 8), finish} : finish();
}
export function captureGroupBytes(pixels, stride, {x, y, width, height}, level, shape, kit = CAPTURE_TOOLS_LEAN) {
  requireCaptureKernels();
  const outerLevel = L, outerTools = tools, coding = {maxError: 0};
  L = level; tools = kit; setStreamLevel(L);
  try { return groupSections(groupSection(width, height, coding), pixels, stride, x, y, width, height, shape, coding); }
  finally { L = outerLevel; tools = outerTools; setStreamLevel(L); if (!stepping) letGo(kit); }
}
export function captureSingleCandidateBytes(pixels, stride, {x, y, width, height}, level, shape, choice, kit = CAPTURE_TOOLS_LEAN) {
  requireCaptureKernels();
  const outerLevel = L, outerTools = tools, outerPal = paletteChannels;
  const coding = {maxError: 0, groupScanCache: true, groupScanKnown: false, groupScanValue: null, rctGroups: new Map()};
  L = level; tools = kit; setStreamLevel(L); paletteChannels = !!choice.paletteChannels;
  try {
    const steps = groupChannels(pixels, stride, x, y, width, height, shape, coding, choice.single, choice.mode, choice.rct, choice.learn);
    let step;
    while (!(step = steps.next()).done);
    const channels = step.value, global = new BitWriter(width * height + 256);
    global.write(1, 1); global.write(1, 1);
    const write = writeCodecChannels(global, channels.models);
    writeModularHeader(global, {transforms: channels.transforms, weighted: channels.wp});
    write();
    const bytes = global.finish();
    return bytes;
  } finally { L = outerLevel; tools = outerTools; paletteChannels = outerPal; setStreamLevel(L); if (!stepping) letGo(kit); }
}

export function* captureGroupSteps(pixels, stride, {x, y, width, height, single = false}, level, shape, kit) {
  requireCaptureKernels();
  let choice = null;
  const outerLevel = L, outerTools = tools, coding = {maxError: 0, chose: chosen => { choice = chosen; }}, held = stepping;
  L = level; tools = kit; setStreamLevel(L); stepping = true;
  try {
    const write = single ? singleSection(width, height, coding) : groupSection(width, height, coding);
    const bytes = yield* requestsOf(groupSectionsSteps(write, pixels, stride, x, y, width, height, shape, coding, single));
    return {bytes, choice};
  } finally { L = outerLevel; tools = outerTools; setStreamLevel(L); stepping = held; if (!stepping) letGo(kit); }
}


export {LITERAL_CONFIGS, DISTANCE_CONFIGS, valueCounts, countTokens, sortedCode, distancePrice, distanceCode, spatialLookup, intervals};
export {rowsBits as captureRowsBits};

function* requestsOf(steps) {
  let step, reply;
  try { while (!(step = steps.next(reply)).done) reply = typeof step.value === 'number' ? undefined : yield step.value; }
  finally { if (!step?.done) steps.return(); }
  return step.value;
}
function* scaledSteps(steps, start, span) {
  let step, reply;
  try {
    while (!(step = steps.next(reply)).done) {
      if (typeof step.value === 'number') { yield start + span * step.value; reply = undefined; }
      else reply = yield step.value;
    }
  } finally { if (!step?.done) steps.return(); }
  return step.value;
}

const MIN_BAND = 16;
function screenBands(scan, width, height) {
  if (!scan || height < 2 * MIN_BAND) return null;
  const n = scan.colours.length, {first, last} = scan;
  const starts = new Int32Array(height), ends = new Int32Array(height);
  for (let c = 0; c < n; c++) { starts[first[c]]++; ends[last[c]]++; }
  let above = 0, closed = 0, row = 0, shared = 1, side = 0;
  for (let y = 1; y <= height - MIN_BAND; y++) {
    above += starts[y - 1]; closed += ends[y - 1];
    if (y < MIN_BAND) continue;
    const both = above - closed, smaller = Math.min(above, n - closed);
    if (both * side < shared * smaller) { row = y; shared = both; side = smaller; }
  }
  return row && 10 * shared < side ? [0, row, height] : null;
}

function* captureSteps(source, imageWidth, imageHeight, colorSpace, coding) {
  let levelHeld = null;
  const t0 = typeof __RAPIER_JXL_PROBES__ === 'undefined' && coding.timing ? performance.now() : 0;
  if (typeof __RAPIER_JXL_PROBES__ === 'undefined') { timing = coding.timing ?? null; inner = 0; }
  if (((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) && isRows(source) && !streamsRows(coding)) source = wholeRows(source);
  const words = unread(source) || ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) && isRows(source) ? null : pixelKeys(source);
  if (words && words.buffer === source.buffer) captureHold(words);
  try {
    const marking = coding.maxError === 0 && (!coding.base || coding.patches);
    const many = marking && coding.patches === undefined && imageWidth * imageHeight > (L.peelUpTo ?? Infinity) &&
      !(yield* unit('many-colours', () => !!scanOf(source, imageWidth, 0, 0, imageWidth, imageHeight, PALETTE_LIMIT)));
    if (many && L.fineTiles && L.finerTiles !== false && (yield* unit('split-copies', () => stepCached(stepCache?.wideCopies, source, () => wideCopiesPay(words ?? pixelKeys(source), imageWidth, imageHeight))))) {
      levelHeld = L; L = {...L, finerTiles: false, patchesAbove: 'one'}; setStreamLevel(L);
    }
    const mode = marking ? coding.patches ?? (many ? L.patchesAbove : L.patches) : false;
    const peel = (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__) && mode === 'peel' ? yield* unit('peel', () => {
      const leastShare = imageWidth * imageHeight <= 131072 && L.peelLeast !== undefined ? 0 : L.peelLeast ?? 0.03;
      const found = timed('patches', () => capturePeel(source, imageWidth, imageHeight, leastShare, L.glyph, Boolean(L.ui860)));
      if (found && L.peelMinRepeats && (found.placements - found.groups.length < L.peelMinRepeats || (found.placements - found.groups.length) * 10 < found.placements)) return null;
      if (found) found.scan = scanColours(found.body, imageWidth, 0, 0, imageWidth, imageHeight, PALETTE_LIMIT);
      return found;
    }) : null;
    let base;
    if (!peel) base = yield* markSteps(source, imageWidth, imageHeight, colorSpace, coding, mode);
    else {
      const peeled = yield* scaledSteps(patchedSteps(source, imageWidth, imageHeight, colorSpace, coding, peel), 0, 1 / 2);
      const outer = ceiling;
      ceiling = peeled.length;
      try {
        const other = yield* scaledSteps(within(markSteps(source, imageWidth, imageHeight, colorSpace, coding, mode, imageWidth * imageHeight > 131072 ? peel : null)), 1 / 2, 1 / 2);
        base = other && other.length <= peeled.length ? other : peeled;
      } finally { ceiling = outer; }
    }
    if (!(typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)) return base;
    if (!base || !screenCardPeel() || mode !== 'peel' ||
        (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) ||
        (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ||
        (typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) ||
        many || (peel && imageWidth * imageHeight > PEEL_UP_TO) || !(source instanceof Uint8Array || source instanceof Uint8ClampedArray) || imageWidth * imageHeight <= 65536) return base;
    const leastShare = imageWidth * imageHeight <= 131072 && L.peelLeast !== undefined ? 0 : L.peelLeast ?? 0.015;
    const card = yield* unit('card-peel', () => stepCached(stepCache?.cardPeel, source, () => {
      const found = timed('patches', () => captureCardPeel(source, imageWidth, imageHeight, peel, peel ? Math.max(0.015, leastShare ?? 0.01) : (imageWidth * imageHeight <= 131072 && L.peelLeast !== undefined ? 0.005 : L.peelLeast ?? 0.01)));
      if (found) found.scan = scanColours(found.body, imageWidth, 0, 0, imageWidth, imageHeight, PALETTE_LIMIT);
      return found;
    }));
    if (!card || card.paid === false) return base;
    const firstTry = card.paid === undefined;
    const limitLen = firstTry ? Math.floor(base.length * 1.015) : base.length;
    const outerCard = ceiling;
    ceiling = ceiling < Infinity ? Math.min(ceiling, limitLen) : limitLen;
    try {
      const cardBytes = yield* within(patchedSteps(source, imageWidth, imageHeight, colorSpace, coding, card));
      if (firstTry) card.paid = Boolean(cardBytes && cardBytes.length <= limitLen);
      return cardBytes && cardBytes.length < base.length ? cardBytes : base;
    } finally { ceiling = outerCard; }
  } finally {
    if (levelHeld) { L = levelHeld; setStreamLevel(L); }
    captureRelease();
    if (typeof __RAPIER_JXL_PROBES__ === 'undefined' && timing) { timing.total = (timing.total || 0) + performance.now() - t0; timing = null; }
  }
}

const patchLeast = (effort, pixels = Infinity) => pixels <= 131072 ? 0.005 : effort <= 3 ? 0.03 : effort <= 5 ? 0.01 : 0.005;
const patchSaving = pixels => pixels <= 131072 ? 48 : 800;

function* markSteps(source, imageWidth, imageHeight, colorSpace, coding, mode, peeled = null) {
  const patches = mode ? yield* unit('patches', () => timed('patches', () => stepCached(stepCache?.patches, source, () => capturePatches(source, imageWidth, imageHeight, patchLeast(coding.effort, imageWidth * imageHeight), patchSaving(imageWidth * imageHeight))))) : null;
  const past = peeled && !peeled.scan && coding.effort <= 5;
  if (past && (!patches || patches.cover <= peeled.cover)) return null;
  if (!patches) return yield* pageSteps(source, imageWidth, imageHeight, colorSpace, coding);
  const alone = imageWidth * imageHeight > SMALL_PICTURE && patches.cover >= 0.045 && (yield* unit('one-palette', () => stepCached(stepCache?.onePalette, source, () => onePalette(source, imageWidth, imageHeight))));
  if (alone && patches.cover < 2 * patches.width * patches.height / (imageWidth * imageHeight))
    return yield* pageSteps(source, imageWidth, imageHeight, colorSpace, coding);
  const patched = yield* scaledSteps(within(patchedSteps(source, imageWidth, imageHeight, colorSpace, coding, patches)), 0, alone ? 1 : 1 / 2);
  if (!patched || past) return peeled ? patched : yield* pageSteps(source, imageWidth, imageHeight, colorSpace, coding);
  if (alone && patches.dictionary <= patched.length * 4) return patched;
  const outer = ceiling;
  ceiling = patched.length;
  try {
    const plain = yield* scaledSteps(within(pageSteps(source, imageWidth, imageHeight, colorSpace, coding)), 1 / 2, 1 / 2);
    return plain && plain.length <= patched.length ? plain : patched;
  } finally { ceiling = outer; }
}

function onePalette(source, width, height) {
  const {x = 0, y = 0, width: w = width, height: h = height} = screenCrop(source, width, height) ?? {};
  const scan = scanOf(source, width, x, y, w, h, PALETTE_LIMIT, true);
  return !(!scan || scan.colours.length * 32 > w * h || screenBands(scan, w, h) ||
    scan.colours.length > RARE_PALETTE && rareRegions(scan, w, h));
}

function* patchedSteps(source, width, height, colorSpace, coding, patches) {
  const peeled = (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__) && patches.peel;
  let scan = yield* unit('scan', () => {
    const found = peeled ? scanOf(source, width, 0, 0, width, height, PALETTE_LIMIT)
      : scanColours(source, width, 0, 0, width, height, PALETTE_LIMIT);
    if (found && !peeled) fillPatches(found.indices, width, patches);
    return found;
  });
  const shape = shapeOf(scan ? scan.colours : pixelKeys(source), undefined, coding.base);
  const header = new BitWriter(128), atlasScan = patches.photoPeel ? null : yield* unit('atlas-scan', () => scanOf(patches.atlas, patches.width, 0, 0, patches.width, patches.height, PALETTE_LIMIT));
  writeHeaderFields(header, width, height, shape.colour, shape.alpha, {colorSpace});
  const atlas = yield* scaledSteps(captureFrameSteps(atlasScan ? null : patches.atlas, patches.width, patches.height, shape, coding, atlasScan,
    header, {frameHeader: (w, shift) => writeAtlasFrameHeader(w, shape.alpha, patches.width, patches.height, shift, coding.patchSlot)}), 0, 1 / 4);
  let pixels = peeled || scan ? null : new Uint8Array(source);
  if (peeled) { pixels = patches.body; scan = patches.scan; if (scan) pixels = null; }
  else if (!scan) fillPatches(pixelKeys(pixels), width, patches);
  const outer = ceiling;
  ceiling = outer - atlas.length;
  let body;
  try {
    body = yield* scaledSteps(captureFrameSteps(pixels, width, height, shape, coding, scan, new BitWriter(64),
      {frameHeader: (w, shift) => writePatchedFrameHeader(w, shape.alpha, shift, coding.reference ? 1 : 0), prefix: w => writeCapturePatches(w, patches, shape.alpha, coding.patchSlot)}), 1 / 4, 3 / 4);
  } finally { ceiling = outer; }
  return concatenate([atlas, body]);
}

function* atlasSteps(atlas, width, height, imageWidth, imageHeight, colorSpace, coding, dim) { if (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) return null;
  const scan = scanOf(atlas, width, 0, 0, width, height, PALETTE_LIMIT);
  const shape = shapeOf(scan ? scan.colours : pixelKeys(atlas), undefined, true), header = new BitWriter(128);
  writeHeaderFields(header, imageWidth, imageHeight, 3, false, {colorSpace});
  return yield* captureFrameSteps(scan ? null : atlas, width, height, shape, coding, scan, header,
    {frameHeader: (w, shift) => writeAtlasFrameHeader(w, false, width, height, shift), ...dim && {dim}});
}

function capturePaletteChoice(colours, area, base, channels, repeated) {
  if (!colours || !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && channels && colours > 1) return 'channels';
  if (base !== true && area <= SMALL_PICTURE && colours > 512 && colours * 32 <= area) {
    if (repeated === undefined) return 'repeats';
    if (repeated * 4 < area) return 'channels';
  }
  return colours * 32 > area ? 'compare' : 'palette';
}

function* pageSteps(source, imageWidth, imageHeight, colorSpace, coding) {
  const facts = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) && isRows(source) ? yield* rowFacts(source) : null;
  const crop = typeof __RAPIER_JXL_VERSION__ !== 'undefined' || coding.oneFrame ? null : yield* unit('crop', () => timed('crop', () => screenCrop(source, imageWidth, imageHeight)));
  const width = crop ? crop.width : imageWidth, height = crop ? crop.height : imageHeight;
  let scan = facts ? rowScan(facts) : yield* unit('scan', () => timed('scan', () => scanOf(source, imageWidth, crop?.x ?? 0, crop?.y ?? 0, width, height, PALETTE_LIMIT, true)));
  const header = new BitWriter(128);
  if (!crop && !coding.reference && scan?.colours.length === 1) {
    const shape = shapeOf(scan.colours, undefined, coding.base);
    writeHeaderFields(header, imageWidth, imageHeight, shape.colour, shape.alpha, {colorSpace});
    const m = facts?.margin;
    writeScreenBackground(header, imageWidth, imageHeight, shape, facts ? Uint8Array.of(m & 255, m >>> 8 & 255, m >>> 16 & 255, m >>> 24) : source.subarray(0, 4), undefined, true);
    return header.finish();
  }
  let choice = capturePaletteChoice(scan?.colours.length ?? 0, width * height, coding.base, L.channels);
  if (choice === 'repeats') choice = capturePaletteChoice(scan.colours.length, width * height, coding.base, L.channels, yield* unit('repeats', () => repeats(scan.indices, width)));
  if (choice === 'channels') scan = null;
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && choice === 'palette' && L.learnSets && scan.colours.length > 1) {
    const held = L.paletteBytes instanceof Uint8Array && !crop && !coding.reference ? L.paletteBytes : null;
    const palette = held ?? (yield* scaledSteps(within(routeSteps(source, imageWidth, imageHeight, colorSpace, coding, header, crop, scan)), 0, 1 / 2));
    return least(palette, palette && (width * height > 16384 || coding.legacy) && L.estimate >= L.gate * palette.length ? null
      : yield* scaledSteps(under(palette, routeSteps(source, imageWidth, imageHeight, colorSpace, coding, new BitWriter(128), crop, null)), 1 / 2, 1 / 2));
  }
  if (choice === 'compare') {
    const channels = yield* scaledSteps(within(routeSteps(source, imageWidth, imageHeight, colorSpace, coding, header, crop, null)), 0, 1 / 2);
    const palette = yield* scaledSteps(under(channels, routeSteps(source, imageWidth, imageHeight, colorSpace, coding, new BitWriter(128), crop, scan)), 1 / 2, 1 / 2);
    return least(channels, palette);
  }
  if (choice === 'palette' && !coding.legacy && !L.ui860 && activeSmallChannels(coding) && !coding.base && width * height <= 16384 && scan.colours.length > 8 && !(screenFlatShortCircuit() && (source instanceof Uint8Array || source instanceof Uint8ClampedArray) && screenLike(source, imageWidth, imageHeight) && scan.colours.length * 16 <= width * height)) {
    const palette = yield* scaledSteps(within(routeSteps(source, imageWidth, imageHeight, colorSpace, coding, header, crop, scan)), 0, 1 / 2);
    const channels = yield* scaledSteps(under(palette, routeSteps(source, imageWidth, imageHeight, colorSpace, coding, new BitWriter(128), crop, null)), 1 / 2, 1 / 2);
    return least(palette, channels);
  }
  return yield* routeSteps(source, imageWidth, imageHeight, colorSpace, coding, header, crop, scan);
}

function repeats(indices, width) {
  const n = indices.length, last = new Int32Array(1 << 16);
  let same = 0;
  for (let i = 0; i < n; i++) {
    const x = i % width;
    if (x && indices[i] === indices[i - 1] || i >= width && indices[i] === indices[i - width]) { same++; continue; }
    if (i + 4 > n) continue;
    const a = indices[i], b = indices[i + 1], c = indices[i + 2], d = indices[i + 3];
    const h = Math.imul(a ^ Math.imul(b, 0x9e3779b1) ^ Math.imul(c, 0x85ebca77) ^ Math.imul(d, 0xc2b2ae3d), 0x27d4eb2f) >>> 16, j = last[h] - 1;
    if (j >= 0 && indices[j] === a && indices[j + 1] === b && indices[j + 2] === c && indices[j + 3] === d) same++;
    last[h] = i + 1;
  }
  return same;
}

function* routeSteps(source, imageWidth, imageHeight, colorSpace, coding, header, crop, scan) {
  if (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true ||
      typeof __RAPIER_JXL_VERSION__ !== 'undefined') {
    if (L.routes === 'all' || L.routes === 'rare' && imageWidth * imageHeight <= SMALL_PICTURE || scan && L.routes !== 'one')
      return least(yield* scaledSteps(within(pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, header, null, null, scan)), 0, 1 / 2));
    return yield* pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, header, null, null, scan);
  }
  const width = crop ? crop.width : imageWidth, height = crop ? crop.height : imageHeight;
  const bands = typeof __RAPIER_JXL_VERSION__ !== 'undefined' || coding.oneFrame ? null : yield* unit('bands', () => screenBands(scan, width, height));
  const rare = typeof __RAPIER_JXL_VERSION__ === 'undefined' && !coding.oneFrame && coding.effort > 3 && !coding.base && (!scan || scan.colours.length > RARE_PALETTE) ? yield* unit('rare', () => timed('rare', () => rarePartition(source, imageWidth, scan, width, height, crop?.x ?? 0, crop?.y ?? 0))) : null;
  if (L.routes === 'all' || L.routes === 'rare' && width * height <= SMALL_PICTURE)
    return yield* everyRoute(source, imageWidth, imageHeight, colorSpace, coding, crop, scan, bands, rare);
  if (typeof __RAPIER_JXL_VERSION__ === 'undefined' && rare) {
    if (scan) return yield* pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, header, null, crop, null, rare);
    if (L.routes === 'one') return yield* pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, header, null, crop, null);
    if (rare.regions.length >= 6) return yield* pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, header, null, crop, null, rare);
    const automatic = {};
    const first = yield* scaledSteps(within(pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, header, null, crop, null, undefined, undefined, automatic)), 0, 1 / 3);
    let second = null;
    if (!automatic.unsplit) second = yield* scaledSteps(under(first, pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, new BitWriter(128), null, crop, null, false)), 1 / 3, 1 / 3);
    else yield 2 / 3;
    const third = yield* scaledSteps(under(second && (!first || second.length < first.length) ? second : first, pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, new BitWriter(128), null, crop, null, rare)), 2 / 3, 1 / 3);
    return least(first, second, third);
  }
  if (typeof __RAPIER_JXL_VERSION__ === 'undefined' && bands) return yield* bandSteps(source, imageWidth, imageHeight, colorSpace, coding, header, crop, scan, bands);
  if (!scan || L.routes === 'one') return yield* pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, header, null, crop, scan);
  const automatic = {};
  const best = yield* scaledSteps(within(pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, header, null, crop, scan, undefined, undefined, automatic)), 0, 1 / 2);
  if (automatic.unsplit) return least(best);
  const unsplit = yield* scaledSteps(under(best, pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, new BitWriter(128), null, crop, scan, false)), 1 / 2, 1 / 2);
  return least(best, unsplit);
}

function* everyRoute(source, imageWidth, imageHeight, colorSpace, coding, crop, scan, bands, rare) {
  const routes = [], automatic = {};
  if (typeof __RAPIER_JXL_VERSION__ === 'undefined' && bands) routes.push(h => bandSteps(source, imageWidth, imageHeight, colorSpace, coding, h, crop, scan, bands));
  routes.push(h => pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, h, null, crop, scan, undefined, undefined, automatic),
    h => automatic.unsplit ? null : pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, h, null, crop, scan, false));
  if (typeof __RAPIER_JXL_VERSION__ === 'undefined' && rare) routes.push(h => pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, h, null, crop, null, rare));
  let best = null;
  for (let i = 0; i < routes.length; i++) {
    const steps = routes[i](new BitWriter(128));
    if (!steps) continue;
    const candidate = yield* scaledSteps(under(best, steps), i / routes.length, 1 / routes.length);
    if (candidate && (!best || candidate.length < best.length)) best = candidate;
  }
  return least(best);
}

function* bandSteps(source, imageWidth, imageHeight, colorSpace, coding, header, crop, scan, bands) {
  const width = crop ? crop.width : imageWidth;
  const shape = shapeOf(scan.colours, crop ? pixelKeys(crop.background)[0] : undefined, coding.base), frames = [], count = bands.length - 1;
  writeHeaderFields(header, imageWidth, imageHeight, shape.colour, shape.alpha, {colorSpace});
  if (crop) writeScreenBackground(header, imageWidth, imageHeight, shape, crop.background);
  for (let b = 0; b < count; b++) {
    const y = bands[b], rows = bands[b + 1] - y, band = {x: crop?.x ?? 0, y: (crop?.y ?? 0) + y, shape, last: b + 1 === count, canvas: {width: imageWidth, height: imageHeight}};
    const view = {stride: imageWidth, origin: band.y * imageWidth + band.x}, words = pixelKeys(source);
    if (b && words.buffer === source.buffer) captureHold(words);
    frames.push(yield* scaledSteps(pictureSteps(source, width, rows, colorSpace, coding, b ? new BitWriter(64) : header, band,
      timed('crop', () => screenCrop(source, width, rows, view.stride, view.origin)), {colours: scan.colours, indices: scan.indices.subarray(y * width, (y + rows) * width)},
      undefined, view), b / count, 1 / count));
  }
  return concatenate(frames);
}

function rareRegions(scan, width, height, channelTiles) {
  if (width * height < 4096) return null;
  const TILE = 16, tx = Math.ceil(width / TILE), ty = Math.ceil(height / TILE);
  const dense = channelTiles ?? new Uint8Array(tx * ty);
  if (!channelTiles) {
    const {colours, indices} = scan, freq = new Uint32Array(colours.length), rareColour = new Uint8Array(colours.length);
    let run = indices[0], length = 0;
    for (let i = 0; i < indices.length; i++) { const v = indices[i]; if (v === run) length++; else { freq[run] += length; run = v; length = 1; } }
    freq[run] += length;
    for (let c = 0; c < colours.length; c++) rareColour[c] = freq[c] <= 2 ? 1 : 0;
    for (let by = 0; by < ty; by++) for (let bx = 0; bx < tx; bx++) {
      let rare = 0;
      for (let y = by * TILE, ye = Math.min(height, y + TILE); y < ye; y++)
        for (let i = y * width + bx * TILE, ie = y * width + Math.min(width, bx * TILE + TILE); i < ie; i++) rare += rareColour[indices[i]];
      dense[by * tx + bx] = rare > 16;
    }
  }
  const regions = [];
  for (let i = 0; i < tx * ty; i++) if (dense[i]) {
    let x0 = tx, y0 = ty, x1 = -1, y1 = -1; const stack = [i]; dense[i] = 0;
    while (stack.length) {
      const j = stack.pop(), jx = j % tx, jy = j / tx | 0;
      x0 = Math.min(x0, jx); x1 = Math.max(x1, jx); y0 = Math.min(y0, jy); y1 = Math.max(y1, jy);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = jx + dx, ny = jy + dy, k = ny * tx + nx;
        if (nx >= 0 && ny >= 0 && nx < tx && ny < ty && dense[k]) { dense[k] = 0; stack.push(k); }
      }
    }
    const x = x0 * TILE, y = y0 * TILE, w = Math.min(width, (x1 + 1) * TILE) - x, h = Math.min(height, (y1 + 1) * TILE) - y;
    if (w * h >= 4096 && w * h * 2 <= width * height) regions.push({x, y, width: w, height: h});
  }
  for (let merged = true; merged;) {
    merged = false;
    for (let a = 0; a < regions.length && !merged; a++) for (let b = a + 1; b < regions.length && !merged; b++) {
      const p = regions[a], q = regions[b], top = Math.max(p.y, q.y), bottom = Math.min(p.y + p.height, q.y + q.height);
      if ((bottom - top) * 2 < Math.min(p.height, q.height)) continue;
      const x = Math.min(p.x, q.x), y = Math.min(p.y, q.y);
      regions[a] = {x, y, width: Math.max(p.x + p.width, q.x + q.width) - x, height: Math.max(p.y + p.height, q.y + q.height) - y};
      regions.splice(b, 1); merged = true;
    }
  }
  if (!regions.length) return null;
  if (channelTiles) {
    let area = 0;
    for (const r of regions) area += r.width * r.height;
    return area * 2 > width * height ? null : regions;
  }
  for (const r of regions) {
    const left = r.x / TILE, right = Math.ceil((r.x + r.width) / TILE), bottom = Math.ceil((r.y + r.height) / TILE);
    for (let y = r.y / TILE; y < bottom; y++) dense.fill(1, y * tx + left, y * tx + right);
  }
  const {colours, indices} = scan, outside = new Uint8Array(colours.length);
  let seen = 0;
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / TILE) * tx, start = y * width;
    for (let x = 0; x < width; x += TILE) if (!dense[row + x / TILE]) {
      for (let i = start + x, end = start + Math.min(width, x + TILE); i < end; i++) {
        const c = indices[i];
        if (!outside[c]) { outside[c] = 1; if (++seen * 4 > colours.length) return null; }
      }
    }
  }
  return regions;
}

function rarePartition(source, stride, scan, width, height, cx, cy) {
  if (width * height < 4096) return null;
  const words = pixelKeys(source);
  const regions = rareRegions(scan, width, height, scan ? null : captureDenseTiles(words, stride, cx, cy, width, height));
  if (!regions) return null;
  for (const r of regions) {
    const border = new Map(), rx = cx + r.x, ry = cy + r.y;
    for (let xx = rx; xx < rx + r.width; xx++) for (const yy of [ry, ry + r.height - 1]) { const k = words[yy * stride + xx]; border.set(k, (border.get(k) || 0) + 1); }
    let most = 0, best = words[ry * stride + rx];
    for (const [k, n] of border) if (n > most) { most = n; best = k; }
    r.background = best; r.x = rx; r.y = ry;
  }
  return {regions, background: regions[0].background, solid: false};
}

let baseBuffer = null;
function basePlane(n) {
  if (n > 1 << 21) return new Uint16Array(n);
  if (!baseBuffer || baseBuffer.length < n) baseBuffer = new Uint16Array(Math.max(n, 1 << 20));
  return baseBuffer.subarray(0, n);
}

let ceiling = Infinity;
const OVER = Symbol('over the patched file');
function* within(steps) {
  try { return yield* steps; } catch (error) { if (error === OVER) return null; throw error; }
}
function* under(best, steps) {
  const outer = ceiling;
  if (best) ceiling = Math.min(outer, best.length);
  try { return yield* within(steps); } finally { ceiling = outer; }
}
function least(...files) {
  let best = null;
  for (const file of files) if (file && (!best || file.length < best.length)) best = file;
  if (!best) throw OVER;
  return best;
}
const fits = bytes => { if (bytes.length > ceiling) throw OVER; return bytes; };

function concatenate(frames) {
  let length = 0;
  for (const f of frames) length += f.length;
  admitOutputSize(length);
  const out = new Uint8Array(length);
  for (let i = 0, at = 0; i < frames.length; at += frames[i++].length) out.set(frames[i], at);
  return fits(out);
}

function* pictureSteps(source, imageWidth, imageHeight, colorSpace, coding, header, band, crop, scan, forced, view = {stride: imageWidth, origin: 0}, automatic) {
  if (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) {
    const shape = band ? band.shape : scan ? shapeOf(scan.colours) : shapeOf(pixelKeys(source));
    if (!band) writeHeaderFields(header, imageWidth, imageHeight, shape.colour, shape.alpha, {colorSpace});
    const canvas = band?.canvas, rect = band && {x: band.x, y: band.y, width: imageWidth, height: imageHeight};
    const placement = band && !fullFrame(rect, canvas) ? {crop: rect, canvas} : {};
    return yield* captureFrameSteps(scan ? null : source, imageWidth, imageHeight, shape, coding, scan, header,
      !band || band.last ? placement : {...placement, last: false, reference: 1});
  }
  const width = crop ? crop.width : imageWidth, height = crop ? crop.height : imageHeight;
  const frame = band && crop && scan ? {colours: scan.colours, indices: scan.indices, stride: imageWidth, x: crop.x, y: crop.y} : scan;
  const fStride = frame?.stride ?? width, fx = frame?.x ?? 0, fy = frame?.y ?? 0;
  const vStride = view.stride, vx = view.origin % vStride, vy = (view.origin / vStride) | 0;
  const cx = crop?.x ?? 0, cy = crop?.y ?? 0;
  const at = r => band ? {...r, x: r.x + band.x, y: r.y + band.y} : r, whole = {x: 0, y: 0, width: imageWidth, height: imageHeight};
  const canvas = band?.canvas ?? {width: imageWidth, height: imageHeight}, bandCrop = band && !fullFrame(at(whole), canvas) ? at(whole) : undefined;
  const final = !band || band.last;
  let partition = typeof __RAPIER_JXL_VERSION__ !== 'undefined' ? null : forced ?? (coding.oneFrame ? null : timed('partition', () => frame && screenColumns(source, imageWidth, imageHeight, view.stride, view.origin, crop) ||
    screenRegions(source, imageWidth, imageHeight, !frame, view.stride, view.origin)));
  if (typeof __RAPIER_JXL_VERSION__ === 'undefined' && partition) {
    const x0 = cx, y0 = cy, x1 = x0 + width, y1 = y0 + height;
    const regions = partition.regions.map(r => {
      const x = Math.max(r.x, x0), y = Math.max(r.y, y0);
      return {x, y, width: Math.min(r.x + r.width, x1) - x, height: Math.min(r.y + r.height, y1) - y, background: r.background ?? partition.background};
    }).filter(r => r.width > 0 && r.height > 0 && r.width < imageWidth && (forced || r.width * r.height >= 20000));
    const solid = partition.solid && regions.length === partition.regions.length && regions.every((r, i) => r.width === partition.regions[i].width && r.height === partition.regions[i].height);
    partition = regions.length && (!frame || forced || regions.some(r => r.y * 6 <= imageHeight)) ? {...partition, regions, solid} : null;
  }
  const facts = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) && isRows(source) ? rowFactsOf.get(source) : null;
  const shape = band ? band.shape : frame ? shapeOf(frame.colours, crop ? pixelKeys(crop.background)[0] : undefined, coding.base)
    : facts ? shapeFrom(!coding.base && facts.grey, facts.opaque) : shapeOf(pixelKeys(source), crop ? pixelKeys(crop.background)[0] : undefined, coding.base,
      partition ? imageWidth : width, partition ? imageHeight : height, vStride,
      partition ? view.origin : (vy + cy) * vStride + vx + cx);
  if (!band) writeHeaderFields(header, imageWidth, imageHeight, shape.colour, shape.alpha, {colorSpace});
  const unsplit = () => {
    if (crop) writeScreenBackground(header, imageWidth, imageHeight, shape, crop.background, bandCrop, false, canvas);
    const placement = crop ? {crop: at({x: cx, y: cy, width, height}), canvas} : bandCrop ? {crop: bandCrop, canvas} : {};
    return captureFrameSteps(frame ? null : source, width, height, shape, coding, frame, header,
      final && !coding.reference ? placement : {...placement, last: false, reference: 1}, vStride, vx + cx, vy + cy);
  };
  if (typeof __RAPIER_JXL_VERSION__ !== 'undefined' || !partition) {
    if (automatic) automatic.unsplit = true;
    return yield* unsplit();
  }
  const {regions, background} = partition, frames = [];
  let body = source, base;
  const blank = fill => { for (const r of regions) for (let y = r.y; y < r.y + r.height; y++) fill(y * imageWidth + r.x, y * imageWidth + r.x + r.width); };
  const backgroundIndex = frame ? frame.colours.indexOf(background) : -1,
    marginIndex = crop ? frame ? frame.colours.indexOf(pixelKeys(crop.background)[0]) : -1 : backgroundIndex;
  if (backgroundIndex >= 0 && marginIndex >= 0) {
    const indices = basePlane(imageWidth * imageHeight), cx = crop?.x ?? 0, cy = crop?.y ?? 0;
    const margin = (from, to) => { if (to > from) indices.fill(marginIndex, from, to); };
    margin(0, cy * imageWidth);
    for (let y = 0; y < height; y++) {
      const row = (y + cy) * imageWidth;
      margin(row, row + cx);
      indices.set(frame.indices.subarray((fy + y) * fStride + fx, (fy + y) * fStride + fx + width), row + cx);
      margin(row + cx + width, row + imageWidth);
    }
    margin((cy + height) * imageWidth, imageWidth * imageHeight);
    blank((from, to) => indices.fill(backgroundIndex, from, to));
    base = {colours: frame.colours, indices};
  } else {
    if (view.origin || view.stride !== imageWidth) body = source = viewPixels(source, imageWidth, imageHeight, view.stride, view.origin);
    const allSolid = partition.solid;
    for (const r of regions) r.local = timed('scan', () => scanColours(source, imageWidth, r.x, r.y, r.width, r.height, Math.min(PALETTE_LIMIT, (r.width * r.height) / 20 | 0)));
    if (allSolid) {
      base = {colours: Uint32Array.of(background)};
    } else {
      captureRelease();
      const fills = regions.map(r => ({...r, fill: r.background ?? background}));
      base = timed('scan', () => scanColours(source, imageWidth, 0, 0, imageWidth, imageHeight, PALETTE_LIMIT, false, fills));
      body = base ? null : blanked(source, regions, imageWidth, background);
    }
  }
  const asked = frame || !!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) ? [] : regions.filter(r => !r.local).flatMap(r => helped(coding, null, frameRects(r.width, r.height, 0, 0).length) ? frameRects(r.width, r.height, r.x, r.y) : []);
  if (asked.length) {
    const given = yield* groupSteps(source, imageWidth, asked, shape);
    if (given) coding.kept = {pixels: source, level: L, map: new Map(asked.map((r, i) => [rectKey(r), given[i]]))};
  }
  const count = regions.length + 1, solidBase = base && base.colours.length === 1;
  if (solidBase) {
    const c0 = base.colours[0];
    writeScreenBackground(header, imageWidth, imageHeight, shape, Uint8Array.of(c0 & 255, c0 >>> 8 & 255, c0 >>> 16 & 255, c0 >>> 24 & 255), bandCrop, false, canvas);
  } else {
    if (!base && forced) return yield* unsplit();
    frames.push(yield* scaledSteps(captureFrameSteps(body, imageWidth, imageHeight, shape, coding, base, header,
      {...bandCrop && {crop: bandCrop, canvas}, last: false, reference: 1}), 0, 1 / count));
  }
  body = base = null;
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i], placement = {crop: at(r), canvas, last: final && !coding.reference && i + 1 === regions.length, reference: 1};
    const local = frame ? {colours: frame.colours, indices: frame.indices, stride: fStride, x: fx + r.x - cx, y: fy + r.y - cy} : r.local;
    frames.push(yield* scaledSteps(captureFrameSteps(local ? null : source, r.width, r.height, shape, coding, local,
      i === 0 && solidBase ? header : new BitWriter(64), placement, imageWidth, r.x, r.y), (i + 1) / count, 1 / count));
    r.local = null;
  }
  coding.kept = null;
  const joined = concatenate(frames);
  return joined;
}

function blanked(source, regions, imageWidth, background) {
  const body = Uint8Array.from(source), words = pixelKeys(body);
  for (const reg of regions) for (let y = reg.y; y < reg.y + reg.height; y++)
    words.fill(reg.background ?? background, y * imageWidth + reg.x, y * imageWidth + reg.x + reg.width);
  return body;
}
let smallActive = false;
export function admitCapture(data, width, height, options) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) throw fault('JXL_INPUT', 'capture options: object');
  const maxError = options.maxError ?? 0;
  if (!Number.isInteger(maxError) || maxError < 0 || maxError > 8)
    throw fault('JXL_INPUT', 'maxError: integer 0-8');
  const tools = options[CAPTURE_TOOLS] ?? CAPTURE_TOOLS_LEAN, effort = options.effort ?? DEFAULT_EFFORT;
  if (!Number.isInteger(effort) || effort < 1 || effort > 9) throw fault('JXL_INPUT', `effort: integer 1-9, default ${DEFAULT_EFFORT}`);
  const baseLevel = options[CAPTURE_LEVEL] ?? LEVELS[effort];
  const ansOverride = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && options.ans === true;
  const level = ansOverride && !baseLevel.ans ? (baseLevel === L3 ? l3Ans() : {...baseLevel, ans: true, needs: baseLevel.needs.includes('ans') ? baseLevel.needs : [...baseLevel.needs, 'ans']}) : baseLevel;
  if (effort > tools.top || level.needs.some(tool => !tools[tool]))
    throw fault('JXL_UNSUPPORTED', `effort ${effort}: use ${tools.next}; available 1-${tools.top}`);
  const {colorSpace} = admitOptions({colorSpace: options.colorSpace});
  if (((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)) && isRows(data)) {
    admitSize(width, height);
    if (data.width !== width || data.height !== height) throw fault('JXL_INPUT', 'row source: picture dimensions');
  } else {
    admitPixels(data, width, height);
    if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) throw fault('JXL_INPUT', 'data: Uint8Array/Uint8ClampedArray RGBA8');
  }
  const base = options[CAPTURE_BASE];
  const exactUi = screens860() && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) &&
    !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
    maxError === 0 && (effort === 7 || effort === 8) && !options[CAPTURE_LEVEL] && !base &&
    (data instanceof Uint8Array || data instanceof Uint8ClampedArray) && sharedFlatSamples(data, width, height) >= 64;
  const legacy = !((options.small === true || smallActive || jobSmall()) && width * height <= SMALL_FLOOR && effort <= 4);
  setSmallCoding(!legacy);
  const screenFlat = screenFlatShortCircuit() && (data instanceof Uint8Array || data instanceof Uint8ClampedArray) && (screenLike(data, width, height) || Math.min(width, height) < 32);
  return {colorSpace, coding: {legacy, exactUi, customLevel: Boolean(options[CAPTURE_LEVEL]), screenFlat, maxError, onPredictor: typeof __RAPIER_JXL_PROBES__ === 'undefined' ? options[CAPTURE_PREDICTOR_PROBE] : null, base: base === true || base === 'reference',
    oneFrame: !!base || level.oneFrame === true, reference: base === 'reference', timing: typeof __RAPIER_JXL_PROBES__ === 'undefined' ? options[CAPTURE_TIMING] : null, trace: typeof __RAPIER_JXL_PROBES__ === 'undefined' ? options[CAPTURE_TRACE] : null, effort, level, tools, sizes: options[CAPTURE_SIZES], ...(ansOverride && {ans: true}),
    gpu: !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !(typeof __RAPIER_JXL_NO_GPU__ !== 'undefined' && __RAPIER_JXL_NO_GPU__ === true) && options[CAPTURE_GPU] === true && level.gpu && tools.gpu ? {pixels: null, map: new Map()} : null, helpers: options[CAPTURE_HELPERS] === true,
    patches: [false, 'one', 'peel'].includes(options[CAPTURE_PATCHES]) ? options[CAPTURE_PATCHES] : undefined,
    patchSlot: options[CAPTURE_PATCH_SLOT] === 1 && base !== 'reference' ? 1 : undefined}};
}

export function captureBandShape(data, previous) {
  const {colour, alpha} = shapeOf(pixelKeys(data));
  if (!previous) return {colour, alpha};
  return {colour: Math.max(colour, previous.colour), alpha: alpha || previous.alpha};
}
function bandSetup(data, width, rows, y, imageHeight, shape, x, coding, imageWidth) {
  const whole = {...shape, channels: shape.colour + (shape.alpha ? 1 : 0)}, crop = typeof __RAPIER_JXL_VERSION__ !== 'undefined' || coding.oneFrame ? null : screenCrop(data, width, rows);
  let scan = scanColours(data, width, 0, 0, width, rows, PALETTE_LIMIT, true);
  if (scan && scan.colours.length * 32 > width * rows) scan = null;
  return {whole, crop, scan, band: {x, y, shape: whole, last: y + rows === imageHeight, canvas: {width: imageWidth, height: imageHeight}}};
}
export function captureBand(data, width, rows, options) {
  return drain(captureBandSteps(data, width, rows, options));
}

let stepping = false;
const idle = () => { if (stepping) throw fault('JXL_INTERNAL', 'capture:active-call'); };
export const captureBusy = () => stepping;
captureHeld(captureBusy);
const SKIP_UI8 = Symbol('skip ui8');
export function* encodeCaptureSteps(data, width, height, options = {}) {
  if (screens860() && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) &&
      !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
      options?.effort === 9 && (options.maxError ?? 0) === 0 && !options[CAPTURE_LEVEL] && !options[CAPTURE_BASE] && !options[SKIP_UI8] &&
      (data instanceof Uint8Array || data instanceof Uint8ClampedArray) && sharedFlatSamples(data, width, height) >= 64) {
    const own9 = yield* scaledSteps(encodeCaptureSteps(data, width, height, {...options, [SKIP_UI8]: true}), 0, 0.85);
    const ui8 = yield* scaledSteps(captureFileSteps(data, width, height, {...options, effort: 8, [CAPTURE_SIZES]: undefined}), 0.85, 0.15);
    return ui8 && (!own9 || ui8.length < own9.length) ? ui8 : own9;
  }
  if (options?.small === true && width * height <= SMALL_FLOOR && !options[CAPTURE_LEVEL] && !options[CAPTURE_BASE]) {
    if (options.effort > 4) {
      const own = yield* scaledSteps(captureFileSteps(data, width, height, options), 0, 0.5);
      const fastSmall = screenFlatShortCircuit() && (data instanceof Uint8Array || data instanceof Uint8ClampedArray) && (screenLike(data, width, height) || Math.min(width, height) < 32);
      const low = yield* scaledSteps(smallFourSteps(data, width, height, fastSmall ? {...options, effort: 4, ans: false, [CAPTURE_LEVEL]: {...L4, floor: false}} : screenFlatShortCircuit() ? {...options, effort: 4, ans: false} : {...options, effort: 4}), 0.5, 0.5);
      return low && (!own || low.length < own.length) ? low : own;
    }
    if (options.effort === 4) return yield* smallFourSteps(data, width, height, options);
  }
  return yield* captureFileSteps(data, width, height, options);
}
function* smallFourSteps(data, width, height, options) {
  const floor = (typeof __RAPIER_JXL_CAPTURE_LEAN__ === 'undefined' || !__RAPIER_JXL_CAPTURE_LEAN__) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && options.maxError === 0 && options[CAPTURE_SMALL_FLOOR];
  const colorSpace = floor && admitOptions({colorSpace: options.colorSpace}).colorSpace;
  if (floor && floor.data === data && floor.width === width && floor.height === height && floor.colorSpace === colorSpace && floor.tools === options[CAPTURE_TOOLS]) return floor.bytes;
  const bytes = yield* captureFileSteps(data, width, height, options);
  if (floor && bytes) Object.assign(floor, {data, width, height, colorSpace, tools: options[CAPTURE_TOOLS], bytes});
  return bytes;
}
function* captureFileSteps(data, width, height, options) {
  idle();
  const {colorSpace, coding} = admitCapture(data, width, height, options);
  if (hasMemo(data) && coding.maxError === 0 && !options[CAPTURE_BASE] && !options[CAPTURE_FLOOR] && !(options[CAPTURE_LIMIT] > 0) && !options[CAPTURE_LEVEL] && options[CAPTURE_PATCHES] === undefined && options[CAPTURE_PATCH_SLOT] === undefined && !coding.gpu && !coding.helpers && !coding.timing && !coding.trace && !coding.onPredictor) {
    const space = spaceKey(colorSpace);
    if (space !== null) {
      const memoKey = `cap-exact:${width}x${height}:${space}:${coding.effort}:${!coding.legacy}:${coding.tools === CAPTURE_TOOLS_LEAN ? 0 : 1}:${screens860() ? 1 : 0}${losslessE3() ? ':' + (coding.ans ? 1 : 0) : ''}`;
      const hit = getMemo(data, memoKey);
      if (hit) { setSmallCoding(smallActive); if (coding.sizes && hit.three !== undefined) coding.sizes.three = hit.three; return hit.bytes; }
      requireCaptureKernels();
      const runCoding = coding.sizes ? coding : {...coding, sizes: {}};
      if (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) {
        const bytes = yield* smallestSteps({...runCoding, pixels: width * height}, c => captureSteps(data, width, height, colorSpace, c), true);
        if (bytes) setMemo(data, memoKey, {bytes, three: runCoding.sizes.three});
        return bytes;
      }
      shapeFloor = options[CAPTURE_FLOOR] ?? null;
      const heldSmall = smallActive; smallActive = !coding.legacy;
      try {
        const bytes = yield* smallestSteps({...runCoding, pixels: width * height}, c => captureSteps(data, width, height, colorSpace, c), true);
        if (bytes) setMemo(data, memoKey, {bytes, three: runCoding.sizes.three});
        return bytes;
      } finally { shapeFloor = null; smallActive = heldSmall; setSmallCoding(heldSmall); }
    }
  }
  requireCaptureKernels();
  if (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) return yield* smallestSteps({...coding, pixels: width * height}, c => captureSteps(data, width, height, colorSpace, c), true);
  shapeFloor = options[CAPTURE_FLOOR] ?? null;
  const heldSmall = smallActive; smallActive = !coding.legacy;
  const outer = ceiling, limit = options[CAPTURE_LIMIT];
  if (limit > 0) ceiling = limit - 1;
  try {
    const steps = smallestSteps({...coding, pixels: width * height}, c => captureSteps(data, width, height, colorSpace, c), true);
    return limit > 0 ? yield* within(steps) : yield* steps;
  } finally { shapeFloor = null; ceiling = outer; smallActive = heldSmall; setSmallCoding(heldSmall); }
}
export function* encodeAtlasSteps(atlas, width, height, imageWidth, imageHeight, options = {}, dim = undefined) { if (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) return null;
  idle();
  const {colorSpace, coding} = admitCapture(atlas, width, height, options);
  coding.legacy = true; setSmallCoding(false);
  requireCaptureKernels();
  const level = coding.tools.trees && coding.level.trees !== 'learned' ? {...coding.level, trees: 'learned'} : coding.level;
  return yield* smallestSteps({...coding, level, pixels: width * height}, c => atlasSteps(atlas, width, height, imageWidth, imageHeight, colorSpace, c, dim), false);
}
export function* captureBandSteps(data, width, rows, {y, imageHeight, imageWidth = width, shape, x = 0, header: withHeader = true, ...options}) {
  idle();
  const {colorSpace, coding} = admitCapture(data, width, rows, options);
  coding.legacy = true; setSmallCoding(false);
  requireCaptureKernels();
  const {whole, crop, scan, band} = bandSetup(data, width, rows, y, imageHeight, shape, x, coding, imageWidth);
  return yield* smallestSteps(coding, c => {
    const header = new BitWriter(y ? 64 : 128);
    if (!y && withHeader) writeHeaderFields(header, imageWidth, imageHeight, whole.colour, whole.alpha, {colorSpace});
    return pictureSteps(data, width, rows, colorSpace, c, header, band, crop, scan);
  }, false);
}

export function encodeCaptureBytes(data, width, height, options = {}) {
  const aborted = () => { if (options?.signal?.aborted) throw abortReason(options.signal); };
  aborted();
  const bytes = drain(encodeCaptureSteps(data, width, height, options), aborted);
  aborted();
  return bytes;
}
function drain(steps, check = () => {}) {
  try {
    let step;
    while (!(step = steps.next()).done) check();
    return step.value;
  } finally { steps.return(); }
}

export function capturePicture(coder, data, width, height, options, drive) {
  return drive ? drive(coder.steps(data, width, height, options)) : coder.whole(data, width, height, options);
}
const EXACT_PICTURE = {whole: encodeCaptureBytes, steps: encodeCaptureSteps};

export async function captureAnswer({data, width, height, colorSpace, effort, tools, sizes, floor, frame, limit, small, cutoutFloor}, signal, drive) {
  await compileCaptureKernels();
  const ans = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && arguments[0]?.ans;
  const makeOptions = () => {
    const out = {colorSpace, effort, small, [CAPTURE_TOOLS]: tools, [CAPTURE_SIZES]: sizes, [CAPTURE_FLOOR]: floor,
      ...frameCapture(frame, floor), [CAPTURE_LIMIT]: limit, ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && ans && {ans: true})};
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && cutoutFloor) out.cutoutFloor = true;
    return out;
  };
  const options = drive ? null : makeOptions();
  return exclusive(async () => {
    if (!drive && signal?.aborted) throw signal.reason;
    return capturePicture(EXACT_PICTURE, data, width, height, options ?? makeOptions(),
      drive ?? (signal ? steps => captureTurnSteps(steps, signal) : null));
  }, signal);
}
async function captureTurnSteps(steps, signal) {
  try {
    let step, last = performance.now();
    while (!(step = steps.next()).done) {
      if (performance.now() - last >= 8) { await turn(); last = performance.now(); }
      if (signal.aborted) throw signal.reason;
    }
    return step.value;
  } finally { steps.return(); }
}

let warmed = false;
export function warmCapture() {
  if (warmed) return;
  warmed = true;
  const page = new Uint8Array(1100 * 24 * 4), patch = new Uint8Array(48 * 48 * 4);
  for (let y = 0, at = 0; y < 24; y++) for (let x = 0; x < 1100; x++, at += 4) {
    const ink = y % 24 > 6 && y % 24 < 18 && x % 12 < 5, soft = (x * 7 + y * 3) % 61;
    page[at] = page[at + 1] = page[at + 2] = ink ? 30 + (x % 12) * 9 : 250 - (y % 24 === 20 ? soft : 0); page[at + 3] = 255;
  }
  for (let at = 0, seed = 1; at < patch.length; at += 4) {
    seed = Math.imul(seed, 1103515245) + 12345 >>> 0;
    patch[at] = seed >>> 24; patch[at + 1] = seed >>> 16 & 255; patch[at + 2] = (at >> 6) & 255; patch[at + 3] = 255;
  }
  try { encodeCaptureBytes(page, 1100, 24); encodeCaptureBytes(patch, 48, 48); } catch {}
}

export function captureCandidateLevels(coding) {
  const ui = screens860() && losslessScreens() && coding.exactUi && !coding.customLevel && !coding.level.combine;
  const fastFlag = coding.pixels > 131072;
  const e7Opt = ui ? {...coding.level, ui860: true, optLz: true, optFast: fastFlag, autoCommon8: coding.pixels >= 200000, optChain: fastFlag ? 12 : 64, also: undefined, combine: false} : null;
  const e8Delta = ui ? {...coding.level, ui860: true, common: 8, optLz: true, optFast: false, optChain: fastFlag ? 24 : 64, also: undefined, combine: false, delta: {common: 8, optLz: true}} : null;
  const levels = ((typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && coding.level.floor ? [!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && coding.ans ? l3Ans() : L3, coding.level] : [coding.level];
  if (coding.pixels <= SMALL_FLOOR && (coding.effort <= 3 || levels.length > 1)) levels.unshift(FLOOR2);
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== "undefined" && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true || typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) && coding.level.orders) levels.push({...coding.level, morton: true});
  if (ui && !coding.level.also) levels.push(e7Opt);
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && coding.level.also) {
    if (ui) {
      levels.push(e7Opt, e8Delta);
      const common32 = coding.level.also.find(c => c.common === 32);
      if (common32) levels.push(common32);
    } else {
      levels.push(...coding.level.also);
      if (losslessScreens() && coding.level.combine) levels.push({...coding.level, optLz: true, delta: {optLz: true}, also: undefined, combine: false});
    }
  }
  return {levels, own: levels.indexOf(coding.level)};
}

function captureCombinedLevel(level, levels, sizes, own) {
  const won = levels.map((candidate, k) => ({level: candidate, size: sizes[k]}))
    .filter(c => c.level.delta && c.size < sizes[own]).sort((a, b) => b.size - a.size);
  return won.length > 1 ? {...level, ...Object.assign({}, ...won.map(c => c.level.delta)), also: undefined, combine: false, combined: true} : null;
}

function* smallestSteps(coding, run, exactToo) {
  let best = null, bestExact = false;
  stepping = true;
  const outer = stepCache;
  stepCache = {patches: new Map(), cardPeel: new Map(), onePalette: new Map(), scans: new Map(), wideCopies: new Map(), ...((!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true)) && {optMatches: new Map()})};
  try {
    const {levels, own} = captureCandidateLevels(coding);
    const span = 1 / (levels.length + (coding.level.combine ? 1 : 0)) / (exactToo ? 2 : 1), sizes = [];
    for (let i = 0; i < levels.length; i++) {
      const both = levels[i].smallBoth && coding.pixels <= SMALL_FLOOR ? {...levels[i], weighted: 'both'} : levels[i];
      const level = coding.maxError > 0 && both.treeContexts ? {...both, treeContexts: false} : both;
      const uiSmall = Boolean(level.ui860) && coding.pixels <= SMALL_FLOOR;
      const candidate = {...coding, legacy: uiSmall ? false : coding.legacy, level, stepped: false, oneFrame: coding.base === true || level.oneFrame === true}, start = exactToo ? 2 * i * span : i * span;
      const prevSmall = smallCoding();
      if (uiSmall) setSmallCoding(true);
      L = level; tools = coding.tools; setStreamLevel(L);
      let bytes, kept;
      try {
        const written = yield* stage('candidate', function* () {
          const file = yield* scaledSteps(guarded(run(candidate)), start, span);
          return {file, stepped: candidate.stepped};
        });
        candidate.stepped = written.stepped;
        bytes = answer(written.file); kept = !candidate.stepped;
        if (exactToo && candidate.stepped) {
          L = levels[i]; setStreamLevel(L);
          try {
            const exact = answer(yield* stage('exact', () => scaledSteps(guarded(run({...candidate, level: levels[i], maxError: 0})), start + span, span)));
            if (exact.length <= bytes.length) { bytes = exact; kept = true; }
          } finally { L = level; setStreamLevel(L); }
        }
      } finally { if (uiSmall) setSmallCoding(prevSmall); }
      sizes[i] = bytes.length;
      if (!best || bytes.length < best.length) { best = bytes; bestExact = kept; }
      if (coding.sizes && (levels[i] === L3 || levels[i] === L3_ANS || levels[i] === L3_ANS_E3)) coding.sizes.three = coding.pixels <= SMALL_FLOOR ? best.length : bytes.length;
      yield exactToo ? start + 2 * span : start + span;
      if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && coding.level.combine && i === levels.length - 1 && !levels[i].combined) {
        const combined = captureCombinedLevel(coding.level, levels, sizes, own);
        if (combined) levels.push(combined);
      }
    }
  } finally { L = L3; tools = CAPTURE_TOOLS_LEAN; setStreamLevel(L); stepping = false; stepCache = outer; if (!outer) { if (holds) owed = coding.tools; else letGo(coding.tools); } }
  if (bestExact) markCaptureExact(best);
  return best;
}
const exactFiles = new WeakSet();
export const markCaptureExact = bytes => { exactFiles.add(bytes); return bytes; };
export const captureExact = bytes => exactFiles.has(bytes);
const noPhotoExactFiles = new WeakSet();
export const markNoPhotoExact = bytes => { noPhotoExactFiles.add(bytes); return bytes; };
export const captureNoPhotoExact = bytes => noPhotoExactFiles.has(bytes);
function* guarded(steps) {
  let step, reply;
  try { while (!(step = guard(() => steps.next(reply))).done) reply = yield step.value; }
  finally { if (!step?.done) steps.return(); }
  return step.value;
}




import {captureLetGo} from './capture-kernels.mjs';
const KEEP = 1 << 16;
let holds = 0, owed = null;
export function holdCaptureMemory() {
  holds++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--holds === 0 && owed && !stepping) { const kit = owed; owed = null; letGo(kit); }
  };
}
function letGo(kit) {
  letGoStreamKeys(KEEP);
  baseBuffer = null; lastWalk = null; sized.pixels = null; sized.scans.clear();
  captureLetGo(); kit?.trees?.letGo?.(KEEP);
}
