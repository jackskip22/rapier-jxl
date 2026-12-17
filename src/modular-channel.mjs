// SPDX-License-Identifier: MIT
import {declined} from './kernel-hooks.mjs';
import {BitWriter} from './bits.mjs';
import {buildCode, writeHistograms, countToken, writeHybrid} from './prefix.mjs';
import {MIN_RUN_SYMBOL, MIN_RUN_LENGTH, RUN_CONFIG, RESIDUAL_CONFIG, ZERO_PREDICTOR, GRADIENT_PREDICTOR, ALPHABET, leaf, split, intervals, channelTree, writeTree, writeModularHeader, writeChannelHistograms} from './modular.mjs';
import {captureChannelCode} from './capture-kernels.mjs';

const CHANNEL_CONFIGS = {residual: RESIDUAL_CONFIG, run: RUN_CONFIG, minSymbol: MIN_RUN_SYMBOL, minLength: MIN_RUN_LENGTH};


export function codeChannel(w, target, plane, width, height, leaf, raw = false, residuals, beginY = 0) {
  if (!width || !height) return;

  if (!captureChannelCode(w, target, plane, width, height, leaf, raw, residuals, beginY, CHANNEL_CONFIGS)) throw declined('channel');
}

function codeUniformRows(w, target, width, height, rowValues, leafNode) {
  const predictor = leafNode.predictor, config = leafNode.config || RESIDUAL_CONFIG;
  let run = 0;
  const emit = (value, tokenConfig = config, base = 0) => {
    if (w) writeHybrid(w, target, tokenConfig, value, base);
    else countToken(tokenConfig, value, target, base);
  };
  const flush = () => {
    if (!run) return;
    if (run >= MIN_RUN_LENGTH + 1) { emit(0); emit(run - MIN_RUN_LENGTH - 1, RUN_CONFIG, MIN_RUN_SYMBOL); }
    else for (let i = 0; i < run; i++) emit(0);
    run = 0;
  };
  const gradient = predictor === GRADIENT_PREDICTOR;
  if (width > 0) for (let y = 0; y < height; y++) {
    const r = (rowValues[y] - (gradient && y ? rowValues[y - 1] : 0)) | 0;
    if (!r) { run += width; continue; }
    flush();
    for (let x = 0, packed = r >= 0 ? r + r : -r - r - 1; x < (gradient ? 1 : width); x++) emit(packed);
    if (gradient) run += width - 1;
  }
  flush();
}

export const codeMetadataPlane = (w, target, p, leafNode) => p.rowValues
  ? codeUniformRows(w, target, p.w, p.h, p.rowValues, leafNode)
  : codeChannel(w, target, p.data, p.w, p.h, leafNode);

export function writeModularStream(w, planes, predictor, multiplier = 1) {
  const leaves = planes.map(() => leaf(predictor, 0, multiplier)), coded = planes.map(() => leaf(predictor));
  const freqs = leaves.map(() => new Uint32Array(ALPHABET));
  planes.forEach((p, i) => codeMetadataPlane(null, freqs[i], p, coded[i]));
  writeModularHeader(w, {useGlobalTree: false, transforms: []});
  const ordered = writeTree(w, channelTree(leaves));
  const histograms = writeChannelHistograms(w, ordered, freqs, l => leaves.indexOf(l));
  planes.forEach((p, i) => codeMetadataPlane(w, histograms[i + 1].code, p, coded[i]));
}

const ONE_ZERO_FREQ = /* @__PURE__ */ Uint32Array.of(1);
function constantPlaneShape(p) {
  if (!p.w || !p.h) return 0;
  if (p.rowValues) {
    const first = p.rowValues[0] | 0;
    let same = true;
    for (let y = 1; y < p.h; y++) if ((p.rowValues[y] | 0) !== first) { same = false; break; }
    if (same) return first;
    return p.h === 2 ? [first, p.rowValues[1] | 0] : null;
  }
  const d = p.data, n = p.w * p.h, first = d[0] | 0;
  let same = true;
  for (let i = 1; i < n; i++) if ((d[i] | 0) !== first) { same = false; break; }
  if (same) return first;
  if (p.h !== 2) return null;
  for (let x = 1; x < p.w; x++) if ((d[x] | 0) !== first) return null;
  const second = d[p.w] | 0;
  for (let x = 1; x < p.w; x++) if ((d[p.w + x] | 0) !== second) return null;
  return [first, second];
}
function writeConstantModularStream(planes) {
  if (!planes.length || planes.reduce((s, p) => s + p.w * p.h, 0) > 4096) return null;
  const shapes = [];
  for (const p of planes) {
    const s = constantPlaneShape(p);
    if (s === null) return null;
    shapes.push(s);
  }
  const ends = [], groupShapes = [];
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i], last = groupShapes.length - 1;
    if (last >= 0 && typeof groupShapes[last] === 'number' && typeof s === 'number' && groupShapes[last] === s) ends[last] = i;
    else { ends.push(i); groupShapes.push(s); }
  }
  const nodeOf = s => typeof s === 'number' ? leaf(ZERO_PREDICTOR, s, 1) : split(2, 0, leaf(ZERO_PREDICTOR, s[1], 1), leaf(ZERO_PREDICTOR, s[0], 1));
  const root = intervals(0, ends.slice(0, -1), i => nodeOf(groupShapes[i]));
  const zero = new BitWriter(128);
  writeModularHeader(zero, {useGlobalTree: false, transforms: []});
  const ordered = writeTree(zero, root);
  writeHistograms(zero, {contextMap: new Uint8Array(ordered.length), histograms: [{config: RESIDUAL_CONFIG, code: buildCode(ONE_ZERO_FREQ)}]});
  return zero;
}

export function writeConstantAlphaTree(w, value = 255) {
  writeTree(w, leaf(ZERO_PREDICTOR, value, 1));
  writeHistograms(w, {contextMap: new Uint8Array(1), histograms: [{config: RESIDUAL_CONFIG, code: buildCode(ONE_ZERO_FREQ)}]});
}

export function writeConstantAlphaStream(w, plane, multiplier = 1, globalValue = null) {
  if (!plane?.w || !plane?.h) return false;
  const d = plane.data, n = plane.w * plane.h, first = d[0] | 0;
  for (let i = 1; i < n; i++) if ((d[i] | 0) !== first) return false;
  const value = first * multiplier;
  const useGlobalTree = globalValue !== null && value === globalValue;
  writeModularHeader(w, {useGlobalTree, transforms: []});
  if (!useGlobalTree) writeConstantAlphaTree(w, value);
  return true;
}

export function writeSmallerModularStream(w, planes, predictor) {
  const apart = new BitWriter(256), together = new BitWriter(256), one = leaf(predictor), freqs = [new Uint32Array(ALPHABET)];
  writeModularStream(apart, planes, predictor);
  for (const p of planes) codeMetadataPlane(null, freqs[0], p, one);
  writeModularHeader(together, {useGlobalTree: false, transforms: []});
  const ordered = writeTree(together, one), histograms = writeChannelHistograms(together, ordered, freqs, () => 0);
  for (const p of planes) codeMetadataPlane(together, histograms[1].code, p, one);
  let best = together.bitLength < apart.bitLength ? together : apart;
  if ((!((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_SMALL_PICTURES === false))) {
    const zero = writeConstantModularStream(planes);
    if (zero && zero.bitLength < best.bitLength) best = zero;
  }
  w.append(best);
}

