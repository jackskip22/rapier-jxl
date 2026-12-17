const screens860 = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_SCREENS_860__ === false);
// SPDX-License-Identifier: MIT
import {BitWriter} from './bits.mjs';
import {fault} from './fault.mjs';
import {SCREEN_INTEGER_CONFIGS, screenDistanceMap} from './screen-codes.mjs';
import {writeCaptureModularHeader} from './capture-headers.mjs';
import {LZ77, intervals, writeTree, writeModularHeader as generalModular} from './modular.mjs';
export {intervals};
import {LOG_MANTISSA, captureAnsPrices, captureCopies, captureKeyCounts, capturePieceCounts, capturePrices, capturePricesView, captureTokens} from './capture-kernels.mjs';
import {canonicalCodes, compactCode, hybridToken, prefixCodeBits, uintConfig, writeHistograms, writeUintConfig, smallCoding} from './prefix.mjs';
const smallOn = () => !(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) && smallCoding();

const writeModularHeader = typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true ? writeCaptureModularHeader : generalModular;
let L = {prices: 4};
export const setStreamLevel = level => { L = level; };
let probe = null;
export const setStreamProbe = p => { probe = p; };
const timed = (stage, work) => typeof __RAPIER_JXL_PROBES__ !== 'undefined' || !probe ? work() : probe.timed(stage, work);

export const upTo = n => Array.from({length: n}, (_, k) => k);


const SPATIAL = /* @__PURE__ */ new Map();
export function spatialLookup(width) {
  let entry = SPATIAL.get(width);
  if (!entry) {
    const map = screenDistanceMap(width), max = Math.max(...map.keys()) + 1;
    const flags = new Uint8Array(max), codes = new Int16Array(max).fill(-1);
    for (const [d, code] of map) { flags[d] = code < 2 ? 1 : code < 12 ? 3 : code < 32 ? 5 : 7; codes[d] = code; }
    if (SPATIAL.size > 64) SPATIAL.clear();
    SPATIAL.set(width, entry = [flags, codes]);
  }
  return entry;
}

export const LITERAL_CONFIGS = [...SCREEN_INTEGER_CONFIGS, ...[[4, 2, 1], [5, 1, 1], [5, 2, 1], [6, 1, 1], [6, 2, 1], [7, 2, 1], [5], [6], [7], [8], [9], [10], [11], [12], [13]].map(a => uintConfig(...a))];
export const ANS_FIT = [];
for (let split = 0; split <= 8; split++) for (let msb = 0; msb <= split; msb++) for (let lsb = 0; msb + lsb <= split; lsb++) ANS_FIT.push(uintConfig(split, msb, lsb));
export const ANS_FIT_ROWS = /* @__PURE__ */ (() => {
  const rows = new Int32Array(ANS_FIT.length * 4);
  for (let i = 0; i < ANS_FIT.length; i++) { const c = ANS_FIT[i]; rows[i * 4] = c.split; rows[i * 4 + 1] = c.msb; rows[i * 4 + 2] = c.lsb; rows[i * 4 + 3] = c.splitToken; }
  return rows;
})();
const EXACT_SMALL_CONFIGS = /* @__PURE__ */ (ANS_FIT ? [...ANS_FIT.filter(c => c.split <= 4 || (c.split <= 6 && c.msb <= 1 && c.lsb <= 1)), uintConfig(15)] : null);
function maxPresentToken(cfg, vals, token) {
  if (!vals.length) return 0;
  const largest = vals[vals.length - 1];
  if (largest < cfg.splitToken || !cfg.lsb) { hybridToken(cfg, largest, token); return token[0]; }
  const octFloor = 1 << (31 - Math.clz32(largest));
  let top = 0;
  for (let i = vals.length - 1; i >= 0; i--) {
    const v = vals[i];
    if (v < octFloor) break;
    hybridToken(cfg, v, token);
    if (token[0] > top) top = token[0];
  }
  return top;
}
const ANS_FAST = /* @__PURE__ */ LITERAL_CONFIGS.filter(c => c.split <= 8);
const ANS_FAST_ROWS = /* @__PURE__ */ (() => {
  const rows = new Int32Array(ANS_FAST.length * 4);
  for (let i = 0; i < ANS_FAST.length; i++) { const c = ANS_FAST[i]; rows[i * 4] = c.split; rows[i * 4 + 1] = c.msb; rows[i * 4 + 2] = c.lsb; rows[i * 4 + 3] = c.splitToken; }
  return rows;
})();
export const SMALL = 512;
export const log2x32 = x => {
  const e = 31 - Math.clz32(x);
  return 32 * e + LOG_MANTISSA[(e >= 5 ? x >>> e - 5 : x << 5 - e) & 31];
};
const DISTANCE_TOKENS = 1 << 15;
const FREQS = new Uint32Array(DISTANCE_TOKENS), USED = new Uint16Array(DISTANCE_TOKENS);
let usedLen = 0;

function clearFreqs() {
  for (let i = 0; i < usedLen; i++) FREQS[USED[i]] = 0;
  usedLen = 0;
}

export function valueCounts(small, large) {
  let size = large.values.length;
  for (let v = 0; v < SMALL; v++) if (small[v]) size++;
  const values = new Int32Array(size), counts = new Uint32Array(size);
  let i = 0;
  for (let v = 0; v < SMALL; v++) if (small[v]) { values[i] = v; counts[i++] = small[v]; }
  values.set(large.values, i); counts.set(large.counts, i);
  return {values, counts};
}
const NO_COUNTS = {values: new Int32Array(0), counts: new Uint32Array(0)};
function countKeys(keys, histograms, field) {
  if (!keys.length) return;
  const {values, counts, starts} = captureKeyCounts(keys, histograms.length);
  for (let h = 0; h < histograms.length; h++) if (starts[h + 1] > starts[h])
    histograms[h][field] = {values: values.subarray(starts[h], starts[h + 1]), counts: counts.subarray(starts[h], starts[h + 1])};
}
export function sharedHistograms(models, contexts) {
  const histograms = Array.from({length: contexts}, () => ({small: new Uint32Array(SMALL), large: NO_COUNTS, lengths: NO_COUNTS, literals: 0, copies: 0, constant: false, vc: null}));
  const keys = [];
  for (const model of models) {
    const counted = capturePieceCounts(model, SMALL, model.base);
    for (let c = 0; c < model.classes; c++) {
      const h = histograms[model.base + c], small = counted.counts.subarray(c * SMALL, (c + 1) * SMALL);
      for (let v = 0; v < SMALL; v++) h.small[v] += small[v];
      h.literals += counted.literals[c];
    }
    if (counted.larges.length) keys.push(Uint32Array.from(counted.larges));
  }
  const all = new Uint32Array(keys.reduce((n, k) => n + k.length, 0));
  keys.reduce((at, k) => { all.set(k, at); return at + k.length; }, 0);
  countKeys(all, histograms, 'large');
  return histograms;
}
export function mergeCounts(a, b) {
  if (!b.values.length) return a;
  if (!a.values.length) return b;
  const values = [], counts = [];
  for (let i = 0, j = 0; i < a.values.length || j < b.values.length;) {
    const va = i < a.values.length ? a.values[i] : Infinity, vb = j < b.values.length ? b.values[j] : Infinity;
    if (va === vb) { values.push(va); counts.push(a.counts[i++] + b.counts[j++]); }
    else if (va < vb) { values.push(va); counts.push(a.counts[i++]); }
    else { values.push(vb); counts.push(b.counts[j++]); }
  }
  return {values: Int32Array.from(values), counts: Uint32Array.from(counts)};
}
export function sortedCode(freqs) {
  const used = [];
  for (let i = 0; i < freqs.length; i++) if (freqs[i]) used.push(i);
  const code = compactCode(freqs, used);
  code.codes = canonicalCodes(code.lengths);
  return code;
}
let bundleFreqs = new Uint32Array(2048);
function bundleCode(h, cfg, lenCfg, at, size) {
  if (bundleFreqs.length < size) bundleFreqs = new Uint32Array(Math.max(size, bundleFreqs.length * 2));
  const freqs = bundleFreqs.subarray(0, size);
  freqs.fill(0);
  countTokens(freqs, h, cfg, lenCfg, at, Infinity);
  const used = [];
  for (let i = 0; i < size; i++) if (freqs[i]) used.push(i);
  return compactCode(freqs, used);
}
const valueCountsOf = h => h.vc || (h.vc = valueCounts(h.small, h.large));
const packCfgRows = cfgs => {
  const rows = new Int32Array(cfgs.length * 4);
  for (let i = 0; i < cfgs.length; i++) { const c = cfgs[i]; rows[i * 4] = c.split; rows[i * 4 + 1] = c.msb; rows[i * 4 + 2] = c.lsb; rows[i * 4 + 3] = c.splitToken; }
  return rows;
};
function pickTop4Indices(prices, n, out4) {
  let i0 = -1, i1 = -1, i2 = -1, i3 = -1;
  let b0 = Infinity, b1 = Infinity, b2 = Infinity, b3 = Infinity;
  for (let c = 0; c < n; c++) {
    const v = prices[c * 2];
    if (v < b0) { b3 = b2; i3 = i2; b2 = b1; i2 = i1; b1 = b0; i1 = i0; b0 = v; i0 = c; }
    else if (v < b1) { b3 = b2; i3 = i2; b2 = b1; i2 = i1; b1 = v; i1 = c; }
    else if (v < b2) { b3 = b2; i3 = i2; b2 = v; i2 = c; }
    else if (v < b3) { b3 = v; i3 = c; }
  }
  let k = 0;
  if (i0 >= 0) out4[k++] = i0;
  if (i1 >= 0) out4[k++] = i1;
  if (i2 >= 0) out4[k++] = i2;
  if (i3 >= 0) out4[k++] = i3;
  return k;
}
const LITERAL_NO_COPY_SETS = /* @__PURE__ */ (() => {
  const map = new Map();
  for (let exp = -1; exp <= 20; exp++) {
    const largest = exp < 0 ? 0 : (1 << exp), cands = [];
    let wide = false;
    for (const config of LITERAL_CONFIGS) {
      if (config.splitToken > largest) { if (wide) continue; wide = true; }
      cands.push(config);
    }
    map.set(exp, {cands, rows: packCfgRows(cands)});
  }
  return map;
})();
const WIDE_DISTANCES = [[8, 4, 4], [10, 4, 3], [10, 5, 4], [10, 5, 5], [12, 5, 5], [12, 6, 5], [12, 6, 6], [13, 6, 6], [14, 6, 6], [14, 7, 7]].map(a => uintConfig(...a));
export const DISTANCE_CONFIGS = [...SCREEN_INTEGER_CONFIGS, ...WIDE_DISTANCES];
const DISTANCE_CONFIG_ROWS = /* @__PURE__ */ packCfgRows(DISTANCE_CONFIGS);
const SCREEN_CONFIG_ROWS = /* @__PURE__ */ packCfgRows(SCREEN_INTEGER_CONFIGS);
function distanceTokens(config, values) {
  clearFreqs();
  const token = [0, 0, 0];
  let raw = 0, uLen = 0;
  for (let i = 0; i < values.values.length; i++) {
    const v = values.values[i], n = values.counts[i];
    hybridToken(config, v, token);
    const s = token[0];
    if (s >= DISTANCE_TOKENS) { usedLen = uLen; return null; }
    if (!FREQS[s]) USED[uLen++] = s;
    FREQS[s] += n; raw += token[1] * n;
  }
  usedLen = uLen;
  return [raw, USED.subarray(0, uLen).sort()];
}
export function distancePrice(config, values) {
  const tokens = distanceTokens(config, values);
  if (!tokens) return Infinity;
  const header = new BitWriter(16);
  writeUintConfig(header, config, 15);
  return tokens[0] + header.bitLength + prefixCodeBits(FREQS, tokens[1]);
}
export function distanceCode(config, values) {
  return compactCode(FREQS, distanceTokens(config, values)[1]);
}

const CLUSTER_CONFIG = uintConfig(4, 1, 1), CLUSTER_TOKENS = 128, CLUSTER_HEADER = 48;
export function countTokens(freqs, h, config, lengthConfig, at, top) {
  const token = [0, 0, 0], small = h.small, direct = Math.min(SMALL, config.splitToken);
  if (top === Infinity) {
    for (let v = 0; v < direct; v++) if (small[v]) freqs[v] += small[v];
    for (let v = direct; v < SMALL; v++) if (small[v]) { hybridToken(config, v, token); freqs[token[0]] += small[v]; }
    for (let i = 0; i < h.large.values.length; i++) {
      const v = h.large.values[i];
      if (v < config.splitToken) freqs[v] += h.large.counts[i];
      else { hybridToken(config, v, token); freqs[token[0]] += h.large.counts[i]; }
    }
    for (let i = 0; i < h.lengths.values.length; i++) {
      const v = h.lengths.values[i];
      if (v < lengthConfig.splitToken) freqs[at + v] += h.lengths.counts[i];
      else { hybridToken(lengthConfig, v, token); freqs[at + token[0]] += h.lengths.counts[i]; }
    }
    return freqs;
  }
  const add = (c, v, n, from) => {
    if (v < c.splitToken) freqs[from + (v < top ? v : top)] += n;
    else { hybridToken(c, v, token); freqs[from + (token[0] < top ? token[0] : top)] += n; }
  };
  for (let v = 0; v < SMALL; v++) if (small[v]) add(config, v, small[v], 0);
  for (let i = 0; i < h.large.values.length; i++) add(config, h.large.values[i], h.large.counts[i], 0);
  for (let i = 0; i < h.lengths.values.length; i++) add(lengthConfig, h.lengths.values[i], h.lengths.counts[i], at);
  return freqs;
}
const popcount32 = x => {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};
function singleSymbolOf(h) {
  if (h.literals && h.copies) return -1;
  if (h.copies) return h.lengths.values.length === 1 ? 0x200000 + h.lengths.values[0] : -1;
  let sym = -1, seen = 0;
  for (let v = 0; v < SMALL && seen <= 1; v++) if (h.small[v]) { sym = v; seen++; }
  if (seen + h.large.values.length !== 1) return -1;
  return seen ? sym : h.large.values[0];
}
function clusterHistograms(live, limit = Infinity, prefix = false) {
  const n = live.length, freqs = live.map(h => countTokens(new Uint32Array(CLUSTER_TOKENS), h, CLUSTER_CONFIG, CLUSTER_CONFIG, 64, 63));
  const totals = new Float64Array(n), entBits = new Float64Array(n), sumFLog = new Float64Array(n), usedArr = new Int32Array(n), flogs = new Array(n);
  const single = prefix ? Int32Array.from(live, singleSymbolOf) : null;
  const cost = new Float64Array(n), alive = new Uint8Array(n).fill(1), parent = Int32Array.from({length: n}, (_, i) => i);
  const took = new Int32Array(n).fill(-1), near = new Int32Array(n).fill(-1), nearGain = new Float64Array(n), masks = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = freqs[i], mask = new Uint32Array(CLUSTER_TOKENS >> 5), fl = new Float64Array(CLUSTER_TOKENS);
    let tot = 0, sfl = 0, used = 0;
    for (let t = 0; t < CLUSTER_TOKENS; t++) {
      const v = f[t];
      if (!v) continue;
      mask[t >> 5] |= 1 << (t & 31);
      const fv = v * log2x32(v);
      fl[t] = fv; tot += v; sfl += fv; used++;
    }
    masks[i] = mask; flogs[i] = fl; totals[i] = tot; sumFLog[i] = sfl; usedArr[i] = used;
    entBits[i] = tot ? (tot * log2x32(tot) - sfl) / 32 : 0;
    cost[i] = tot ? entBits[i] + 5 * used + CLUSTER_HEADER : 0;
  }
  const gain = (a, b) => {
    if (live[a].constant !== live[b].constant) return Infinity;
    const total = totals[a] + totals[b];
    if (!total) return -cost[a] - cost[b];
    const ma = masks[a], mb = masks[b], fa = freqs[a], fb = freqs[b], fla = flogs[a], flb = flogs[b];
    const u0 = ma[0] | mb[0], u1 = ma[1] | mb[1], u2 = ma[2] | mb[2], u3 = ma[3] | mb[3];
    const used = popcount32(u0) + popcount32(u1) + popcount32(u2) + popcount32(u3);
    let sfl = sumFLog[a] + sumFLog[b];
    for (let w = 0; w < 4; w++) {
      for (let m = ma[w] & mb[w]; m; m &= m - 1) {
        const t = (w << 5) | (31 - Math.clz32(m & -m)), f = fa[t] + fb[t];
        sfl += f * log2x32(f) - fla[t] - flb[t];
      }
    }
    let deltaPayload = (total * log2x32(total) - sfl) / 32 - entBits[a] - entBits[b];
    if (prefix && !(single[a] >= 0 && single[a] === single[b])) {
      const singlePenalty = (single[a] >= 0 ? totals[a] : 0) + (single[b] >= 0 ? totals[b] : 0);
      if (singlePenalty > deltaPayload) deltaPayload = singlePenalty;
    }
    return deltaPayload + 5 * (used - usedArr[a] - usedArr[b]) - CLUSTER_HEADER;
  };
  const pair = (a, b) => took[a] < 0 && took[b] < 0 ? gain(a, b) : took[a] > took[b] ? gain(b, a) : gain(a, b);
  const nearest = a => {
    near[a] = -1;
    for (let b = a + 1; b < n; b++) if (alive[b]) { const g = pair(a, b); if (near[a] < 0 || g < nearGain[a]) { near[a] = b; nearGain[a] = g; } }
  };
  for (let a = 0; a < n; a++) nearest(a);
  for (let count = n, merges = 0; ; count--, merges++) {
    let best = count > limit ? Infinity : 0, ba = -1, bb = -1;
    for (let a = 0; a < n; a++) if (alive[a] && near[a] >= 0 && nearGain[a] < best) { best = nearGain[a]; ba = a; bb = near[a]; }
    if (ba < 0) break;
    const fa = freqs[ba], fb = freqs[bb], fla = flogs[ba], flb = flogs[bb];
    let sfl = sumFLog[ba];
    for (let w = 0; w < 4; w++) {
      for (let m = masks[bb][w]; m; m &= m - 1) {
        const t = (w << 5) | (31 - Math.clz32(m & -m));
        if (fa[t]) { const f = fa[t] + fb[t], fv = f * log2x32(f); sfl += fv - fla[t]; fa[t] = f; fla[t] = fv; }
        else { fa[t] = fb[t]; fla[t] = flb[t]; sfl += flb[t]; }
      }
      masks[ba][w] |= masks[bb][w];
    }
    if (prefix && single[ba] !== single[bb]) single[ba] = -1;
    totals[ba] += totals[bb]; sumFLog[ba] = sfl;
    const tot = totals[ba], used = popcount32(masks[ba][0]) + popcount32(masks[ba][1]) + popcount32(masks[ba][2]) + popcount32(masks[ba][3]);
    usedArr[ba] = used; entBits[ba] = tot ? (tot * log2x32(tot) - sfl) / 32 : 0;
    cost[ba] = tot ? entBits[ba] + 5 * used + CLUSTER_HEADER : 0;
    alive[bb] = 0; parent[bb] = ba; took[ba] = merges;
    const into = live[ba], from = live[bb];
    for (let v = 0; v < SMALL; v++) into.small[v] += from.small[v];
    into.large = mergeCounts(into.large, from.large); into.lengths = mergeCounts(into.lengths, from.lengths);
    into.literals += from.literals; into.copies += from.copies; into.vc = null;
    nearest(ba);
    for (let a = 0; a < ba; a++) if (alive[a]) {
      if (near[a] === ba || near[a] === bb) { nearest(a); continue; }
      const g = gain(a, ba);
      if (near[a] < 0 || g < nearGain[a] || g === nearGain[a] && ba < near[a]) { near[a] = ba; nearGain[a] = g; }
    }
    for (let a = ba + 1; a < bb; a++) if (alive[a] && near[a] === bb) nearest(a);
  }
  const of = new Int32Array(n), groups = [], slot = new Int32Array(n);
  for (let i = 0; i < n; i++) if (alive[i]) { slot[i] = groups.length; groups.push(live[i]); }
  for (let i = 0; i < n; i++) { let r = i; while (!alive[r]) r = parent[r]; of[i] = slot[r]; }
  return {groups, of};
}

const pieceKeys = [new Uint32Array(0), new Uint32Array(0), new Uint32Array(0)];
export function letGoStreamKeys(keep) { for (let k = 0; k < 3; k++) if (pieceKeys[k].length > keep) pieceKeys[k] = new Uint32Array(0); }
const keySpace = (k, used, more) => {
  if (pieceKeys[k].length < used + more) { const grown = new Uint32Array(Math.max(used + more, pieceKeys[k].length * 2)); grown.set(pieceKeys[k].subarray(0, used)); pieceKeys[k] = grown; }
  return pieceKeys[k];
};
export function writeChannels(writer, models, trace, ansTools = null, own = false) {
  const start = typeof __RAPIER_JXL_PROBES__ === 'undefined' ? writer.bitLength : 0;
  const ordered = writeTree(writer, intervals(0, upTo(models.length - 1), m => models[m].tree), L.treeContexts);
  let pieces = 0;
  const histograms = [];
  let larges = 0, copies = 0, copyMinimum = 0, largeKeys, lengthKeys, copyDistances;
  for (const model of models) {
    model.base = histograms.length;
    pieces += model.count;
    const copiesBefore = copies;
    const counted = capturePieceCounts(model, SMALL, model.base);
    largeKeys = keySpace(0, larges, counted.larges.length); lengthKeys = keySpace(1, copies, counted.lengths.length); copyDistances = keySpace(2, copies, counted.lengths.length);
    largeKeys.set(counted.larges, larges); lengthKeys.set(counted.lengths, copies); copyDistances.set(counted.distances, copies);
    larges += counted.larges.length; copies += counted.lengths.length;
    for (let c = 0; c < model.classes; c++) histograms.push({small: counted.counts.subarray(c * SMALL, (c + 1) * SMALL), large: NO_COUNTS, lengths: NO_COUNTS, literals: counted.literals[c], copies: counted.copies[c], constant: model.constant, vc: null});
    if (copies > copiesBefore) {
      if (copyMinimum && copyMinimum !== model.minimum) throw fault('JXL_INTERNAL', 'capture-modular-stream:minimum');
      copyMinimum = model.minimum;
    }
  }
  countKeys(largeKeys.subarray(0, larges), histograms, 'large'); countKeys(lengthKeys.subarray(0, copies), histograms, 'lengths');
  const stream = {distances: NO_COUNTS};
  countKeys(copyDistances.subarray(0, copies), [stream], 'distances');
  const {values: distanceValues, counts: distanceCounts} = stream.distances;
  let live = histograms.filter(h => h.literals + h.copies);
  const index = new Int32Array(histograms.length);
  for (let i = 0, next = 0; i < histograms.length; i++) index[i] = histograms[i].literals + histograms[i].copies ? next++ : 0;
  const isStripProbe = own && !ansTools && models.length === 1 && models[0].height === 8;
  const mustCluster = !(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) && live.length > 1 && (live.length > 255 || models.some(model => model.kind === 'index' && !model.group));
  let prefixClustered = null;
  if (mustCluster) {
    const lim = 255 - (distanceValues.length ? 1 : 0);
    const cloneLive = src => src.map(h => ({...h, small: h.small.slice(), vc: null}));
    const saved = (!ansTools || !own) && live.some(h => singleSymbolOf(h) >= 0) ? cloneLive(live) : null;
    const {groups, of} = clusterHistograms(live, lim, false);
    if (saved) {
      const alt = clusterHistograms(saved, lim, true);
      if (alt.of.some((v, k) => v !== of[k])) prefixClustered = {groups: alt.groups, index: Int32Array.from(index, k => alt.of[k])};
    }
    for (let i = 0; i < histograms.length; i++) index[i] = of[index[i]];
    live = groups;
  }
  const token = [0, 0, 0], minSymbol = (models.some(model => model.kind === 'index') && models[0].width <= 2048) || ansTools ? 224 : 512;
  if (typeof __RAPIER_JXL_PROBES__ === 'undefined' && probe?.timing()) probe.timing().pieces = (probe.timing().pieces || 0) + pieces;
  let distance, sCodes = null;
  if (distanceValues.length) timed('distance', () => {
    sCodes = spatialLookup(Math.max(...models.map(model => model.width)))[1];
    const sLen = sCodes.length, spatial = new Int32Array(distanceValues.length), generic = new Int32Array(distanceValues.length);
    for (let i = 0; i < distanceValues.length; i++) {
      const d = distanceValues[i];
      spatial[i] = d < sLen && sCodes[d] >= 0 ? sCodes[d] : d + 119; generic[i] = d === 1 ? 1 : d + 119;
    }
    const ranked = [];
    for (const [kind, values] of [[true, {values: spatial, counts: distanceCounts}], [false, {values: generic, counts: distanceCounts}]]) {
      const prices = captureAnsPrices(DISTANCE_CONFIG_ROWS, values, true);
      for (let c = 0; c < DISTANCE_CONFIGS.length; c++) ranked.push({config: DISTANCE_CONFIGS[c], kind, values, estimate: prices[c * 2]});
    }
    ranked.sort((a, b) => a.estimate - b.estimate);
    const small = smallOn(), distLimit = !small ? L.prices : isStripProbe ? L.prices : Math.max(L.prices, pieces <= 65536 ? 8 : 0);
    for (let r = 0; r < Math.min(ranked.length, distLimit); r++) {
      const {config, kind, values} = ranked[r];
      let bits = distancePrice(config, values);
      if (!Number.isFinite(bits)) continue;
      if (small && !isStripProbe) {
        const dc = distanceCode(config, values), sz = dc.alphabetSize - 1;
        bits += sz ? 5 + (31 - Math.clz32(sz)) : 1;
      }
      if (!distance || bits < distance.bits) distance = {bits, config, spatial: kind, values};
    }
    if (screens860() && small && Boolean(L.ui860) && !isStripProbe && pieces <= 2048) {
      const cfg15 = uintConfig(15);
      for (const [kind, values] of [[true, {values: spatial, counts: distanceCounts}], [false, {values: generic, counts: distanceCounts}]]) {
        let bits = distancePrice(cfg15, values);
        if (!Number.isFinite(bits)) continue;
        const dc = distanceCode(cfg15, values), sz = dc.alphabetSize - 1;
        bits += sz ? 5 + (31 - Math.clz32(sz)) : 1;
        if (!distance || bits < distance.bits) distance = {bits, config: cfg15, spatial: kind, values};
      }
    }
    distance.code = distanceCode(distance.config, distance.values);
  });
  const offset = distance ? 1 : 0;
  const streamPayloadBits = (curLive, curCodes, curConfigs, lenCfg, curMinSym = minSymbol) => {
    let bits = 0;
    for (let m = 0; m < curLive.length; m++) {
      const h = curLive[m], lengths = curCodes[m].lengths, config = curConfigs[m].config, small = h.small, direct = Math.min(SMALL, config.splitToken);
      for (let v = 0; v < direct; v++) if (small[v]) bits += small[v] * lengths[v];
      for (let v = direct; v < SMALL; v++) if (small[v]) { hybridToken(config, v, token); bits += small[v] * (lengths[token[0]] + token[1]); }
      for (let i = 0; i < h.large.values.length; i++) {
        const v = h.large.values[i];
        if (v < config.splitToken) bits += h.large.counts[i] * lengths[v];
        else { hybridToken(config, v, token); bits += h.large.counts[i] * (lengths[token[0]] + token[1]); }
      }
      for (let i = 0; i < h.lengths.values.length; i++) {
        const v = h.lengths.values[i];
        if (v < lenCfg.splitToken) bits += h.lengths.counts[i] * lengths[curMinSym + v];
        else { hybridToken(lenCfg, v, token); bits += h.lengths.counts[i] * (lengths[curMinSym + token[0]] + token[1]); }
      }
    }
    if (distance) {
      const dCfg = distance.config, dLen = distance.code.lengths, {values, counts} = distance.values;
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (v < dCfg.splitToken) bits += counts[i] * dLen[v];
        else { hybridToken(dCfg, v, token); bits += counts[i] * (dLen[token[0]] + token[1]); }
      }
    }
    return bits;
  };
  const exactHistPrice = (h, cfg, lenCfg, top, curMinSym = minSymbol) => {
    const fSize = h.copies ? curMinSym + 1024 : top + 1;
    if (bundleFreqs.length < fSize) bundleFreqs = new Uint32Array(Math.max(fSize, bundleFreqs.length * 2));
    const freqs = bundleFreqs.subarray(0, fSize);
    freqs.fill(0);
    countTokens(freqs, h, cfg, lenCfg, curMinSym, Infinity);
    const used = [];
    for (let i = 0; i < fSize; i++) if (freqs[i]) used.push(i);
    const cfgBits = (cfg.split === 15 ? 4 : 4 + (32 - Math.clz32(cfg.split)) + (32 - Math.clz32(cfg.split - cfg.msb)));
    const size = used.length ? used[used.length - 1] : 0;
    const hdrBits = cfgBits + (size ? 5 + (31 - Math.clz32(size)) : 1);
    let raw = 0;
    for (let v = Math.min(SMALL, cfg.splitToken); v < SMALL; v++) if (h.small[v]) { hybridToken(cfg, v, token); raw += h.small[v] * token[1]; }
    for (let i = 0; i < h.large.values.length; i++) if (h.large.values[i] >= cfg.splitToken) { hybridToken(cfg, h.large.values[i], token); raw += h.large.counts[i] * token[1]; }
    for (let i = 0; i < h.lengths.values.length; i++) if (h.lengths.values[i] >= lenCfg.splitToken) { hybridToken(lenCfg, h.lengths.values[i], token); raw += h.lengths.counts[i] * token[1]; }
    return hdrBits + raw + prefixCodeBits(freqs, used);
  };
  const tryCluster = smallOn() && !isStripProbe && !mustCluster && live.length > 1 && live.length <= 64 && pieces <= 131072;
  const needExact = smallOn() && !isStripProbe && pieces <= 65536;
  const trySmall = needExact || tryCluster;
  const top4Idx = new Int32Array(4);
  const buildBundle = (curLive, curIndex, useExact, reuseBase = null) => {
    let curLength = reuseBase ? reuseBase.length : {config: LZ77.lengthConfig, bits: 0};
    if (!reuseBase && distanceValues.length) {
      curLength = null;
      const costs = new Float64Array(SCREEN_INTEGER_CONFIGS.length);
      for (const h of curLive) if (h.copies) {
        const prices = captureAnsPrices(SCREEN_CONFIG_ROWS, h.lengths);
        for (let c = 0; c < costs.length; c++) costs[c] += prices[c * 2];
      }
      for (let c = 0; c < costs.length; c++) if (!curLength || costs[c] < curLength.bits)
        curLength = {config: SCREEN_INTEGER_CONFIGS[c], bits: costs[c]};
    }
    const estMeta = !useExact && needExact ? new Array(curLive.length) : null;
    const canReuse = Boolean(reuseBase) && (!screens860() || !L.ui860 || pieces > 2048 || curLive.length > 6);
    let sameConfigs = canReuse;
    const curConfigs = curLive.map((h, m) => {
      if (!h.literals) return {config: LITERAL_CONFIGS[0], top: 0};
      if (canReuse) {
        const meta = reuseBase.estMeta[m];
        if (!meta) return reuseBase.configs[m];
        let best;
        for (let k = 0; k < meta.length; k += 2) {
          const candCfg = meta[k], candTop = meta[k + 1], exact = exactHistPrice(h, candCfg, curLength.config, candTop);
          if (!best || exact < best.bits) best = {config: candCfg, bits: exact, top: candTop};
        }
        if (best.config !== reuseBase.configs[m].config) sameConfigs = false;
        return best;
      }
      const literals = valueCountsOf(h);
      const largest = literals.values.length ? literals.values[literals.values.length - 1] : 0;
      if (screens860() && Boolean(L.ui860) && EXACT_SMALL_CONFIGS && useExact && pieces <= 2048 && curLive.length <= 6) {
        const capSym = distanceValues.length ? minSymbol : DISTANCE_TOKENS;
        let best;
        for (let ci = 0; ci < EXACT_SMALL_CONFIGS.length; ci++) {
          const candCfg = EXACT_SMALL_CONFIGS[ci];
          const candTop = maxPresentToken(candCfg, literals.values, token);
          if (candTop >= capSym) continue;
          const exact = exactHistPrice(h, candCfg, curLength.config, candTop, minSymbol);
          if (!best || exact < best.bits) best = {config: candCfg, bits: exact, top: candTop};
        }
        if (best) return best;
      }
      let candidates, prices;
      if (!distanceValues.length) {
        const exp = largest ? 31 - Math.clz32(largest) : -1, pre = LITERAL_NO_COPY_SETS.get(exp);
        if (pre) { candidates = pre.cands; prices = captureAnsPrices(pre.rows, literals); }
      }
      if (!prices) {
        let wide = false;
        candidates = [];
        for (const config of LITERAL_CONFIGS) {
          if (distanceValues.length) { hybridToken(config, largest, token); if (token[0] >= minSymbol) continue; }
          if (config.splitToken > largest) { if (wide) continue; wide = true; }
          candidates.push(config);
        }
        prices = capturePricesView(candidates, literals);
      }
      if (useExact && pieces <= 65536 && candidates.length > 1) {
        const kCnt = pickTop4Indices(prices, candidates.length, top4Idx);
        let best;
        for (let k = 0; k < kCnt; k++) {
          const ci = top4Idx[k], exact = exactHistPrice(h, candidates[ci], curLength.config, prices[ci * 2 + 1]);
          if (!best || exact < best.bits) best = {config: candidates[ci], bits: exact, top: prices[ci * 2 + 1]};
        }
        return best;
      }
      let best;
      for (let c = 0; c < candidates.length; c++) {
        const config = candidates[c], option = {config, bits: prices[c * 2], top: prices[c * 2 + 1]};
        if (!best || option.bits < best.bits) best = option;
      }
      if (estMeta && candidates.length > 1) {
        const kCnt = pickTop4Indices(prices, candidates.length, top4Idx), meta = new Array(kCnt * 2);
        for (let k = 0; k < kCnt; k++) { const ci = top4Idx[k]; meta[k * 2] = candidates[ci]; meta[k * 2 + 1] = prices[ci * 2 + 1]; }
        estMeta[m] = meta;
      }
      return best;
    });
    if (sameConfigs) return reuseBase;
    let curMinSym = minSymbol;
    let curCodes = curLive.map((h, m) => canReuse && curConfigs[m].config === reuseBase.configs[m].config
      ? reuseBase.codes[m]
      : bundleCode(h, curConfigs[m].config, curLength.config, curMinSym, h.copies ? curMinSym + 1024 : curConfigs[m].top + 1));
    const curMap = reuseBase ? reuseBase.contextMap : new Uint8Array(ordered.length + offset);
    if (curLive.length + offset > 256) throw fault('JXL_INTERNAL', 'capture-modular-stream:histograms');
    if (!reuseBase) for (const model of models) for (const node of model.leaves) curMap[node.context] = curIndex[model.base + node.local] + offset;
    let curLz77 = distance ? {minSymbol: curMinSym, minLength: copyMinimum, lengthConfig: curLength.config} : null;
    let curHeader = new BitWriter(1024);
    writeHistograms(curHeader, {lz77: curLz77, contextMap: curMap,
      histograms: [...(distance ? [{config: distance.config, code: distance.code}] : []),
        ...curCodes.map((code, m) => ({config: curConfigs[m].config, code}))]
    });
    let payload = trySmall ? streamPayloadBits(curLive, curCodes, curConfigs, curLength.config, curMinSym) : null;
    if (screens860() && Boolean(L.ui860) && useExact && pieces <= 2048 && curLive.length <= 6 && distance && payload !== null) {
      let maxLitTok = 7;
      for (let m = 0; m < curLive.length; m++) if (curLive[m].literals && curConfigs[m].top > maxLitTok) maxLitTok = curConfigs[m].top;
      const tightSym = maxLitTok + 1;
      const symCands = tightSym < curMinSym ? [curMinSym, tightSym] : [curMinSym];
      const lenCands = [curLength.config, uintConfig(0), uintConfig(1), uintConfig(2), uintConfig(3), uintConfig(4), uintConfig(8)];
      const seenLen = new Set();
      for (const lc of lenCands) {
        const lk = `${lc.split}:${lc.msb}:${lc.lsb}`;
        if (seenLen.has(lk)) continue;
        seenLen.add(lk);
        for (const sym of symCands) {
          if (sym === curMinSym && lc === curLength.config) continue;
          const tCodes = curLive.map((h, m) => bundleCode(h, curConfigs[m].config, lc, sym, h.copies ? sym + 1024 : curConfigs[m].top + 1));
          const tLz77 = {minSymbol: sym, minLength: copyMinimum, lengthConfig: lc};
          const tHeader = new BitWriter(1024);
          writeHistograms(tHeader, {lz77: tLz77, contextMap: curMap,
            histograms: [{config: distance.config, code: distance.code}, ...tCodes.map((code, m) => ({config: curConfigs[m].config, code}))]
          });
          const tPayload = streamPayloadBits(curLive, tCodes, curConfigs, lc, sym);
          if (tHeader.bitLength + tPayload < curHeader.bitLength + payload) {
            curMinSym = sym; curLength = {config: lc, bits: 0}; curCodes = tCodes; curLz77 = tLz77; curHeader = tHeader; payload = tPayload;
          }
        }
      }
    }
    return {live: curLive, index: curIndex.slice(), length: curLength, configs: curConfigs, codes: curCodes, contextMap: curMap, lz77: curLz77, prefixHeader: curHeader, payloadBits: payload, totalBits: payload === null ? 0 : curHeader.bitLength + payload, estMeta};
  };
  const bundleTotalBits = bnd => bnd.payloadBits !== null ? bnd.totalBits
    : bnd.prefixHeader.bitLength + (bnd.payloadBits = streamPayloadBits(bnd.live, bnd.codes, bnd.configs, bnd.length.config, bnd.lz77 ? bnd.lz77.minSymbol : minSymbol));
  const baseBundle = buildBundle(live, index, false);
  let chosen = baseBundle;
  if (needExact) {
    const exactChosen = buildBundle(live, index, true, baseBundle);
    if (exactChosen.totalBits < chosen.totalBits) chosen = exactChosen;
  }
  if (prefixClustered) {
    const alt = buildBundle(prefixClustered.groups, prefixClustered.index, needExact);
    if (bundleTotalBits(alt) < bundleTotalBits(chosen)) chosen = alt;
  }
  if (tryCluster) {
    const cloned = live.map(h => ({...h, small: h.small.slice(), vc: null}));
    const {groups, of} = clusterHistograms(cloned, 255 - offset, true);
    if (groups.length < live.length) {
      const mappedIdx = Int32Array.from(index, k => of[k]);
      const alt = buildBundle(groups, mappedIdx, true);
      if (alt.totalBits < chosen.totalBits) chosen = alt;
    }
  }
  if (screens860() && Boolean(L.ui860) && smallOn() && !isStripProbe && pieces <= 2048 && live.length > 1 && live.length <= 6) {
    const hasConst = live.some(h => h.constant), nonConstCnt = live.reduce((s, h) => s + (h.constant ? 0 : 1), 0);
    if (nonConstCnt >= 1 && live.length > (hasConst ? 2 : 1)) {
      const merged = {small: new Uint32Array(SMALL), large: NO_COUNTS, lengths: NO_COUNTS, literals: 0, copies: 0, constant: false, vc: null};
      let constHist = null;
      for (const h of live) {
        if (h.constant) { constHist ??= {...h, small: h.small.slice(), vc: null}; continue; }
        for (let v = 0; v < SMALL; v++) merged.small[v] += h.small[v];
        merged.large = mergeCounts(merged.large, h.large);
        merged.lengths = mergeCounts(merged.lengths, h.lengths);
        merged.literals += h.literals; merged.copies += h.copies;
      }
      const groups1 = constHist ? [merged, constHist] : [merged];
      const mapped1 = new Int32Array(histograms.length);
      for (let i = 0; i < histograms.length; i++) mapped1[i] = histograms[i].constant ? 1 : 0;
      const oneBnd = buildBundle(groups1, mapped1, true);
      if (oneBnd.totalBits < chosen.totalBits) chosen = oneBnd;
      const hasNoCopy = live.some(h => !h.constant && !h.copies), hasCopy = live.some(h => !h.constant && h.copies > 0);
      if (hasNoCopy && hasCopy && live.length > (hasConst ? 3 : 2)) {
        const litM = {small: new Uint32Array(SMALL), large: NO_COUNTS, lengths: NO_COUNTS, literals: 0, copies: 0, constant: false, vc: null};
        const cpyM = {small: new Uint32Array(SMALL), large: NO_COUNTS, lengths: NO_COUNTS, literals: 0, copies: 0, constant: false, vc: null};
        for (const h of live) {
          if (h.constant) continue;
          const dst = h.copies ? cpyM : litM;
          for (let v = 0; v < SMALL; v++) dst.small[v] += h.small[v];
          dst.large = mergeCounts(dst.large, h.large);
          dst.lengths = mergeCounts(dst.lengths, h.lengths);
          dst.literals += h.literals; dst.copies += h.copies;
        }
        const groups2 = constHist ? [litM, cpyM, constHist] : [litM, cpyM];
        const mapped2 = new Int32Array(histograms.length);
        for (let i = 0; i < histograms.length; i++) mapped2[i] = histograms[i].constant ? 2 : histograms[i].copies ? 1 : 0;
        const twoBnd = buildBundle(groups2, mapped2, true);
        if (twoBnd.totalBits < chosen.totalBits) chosen = twoBnd;
      }
    }
  }
  live = chosen.live;
  for (let i = 0; i < histograms.length; i++) index[i] = chosen.index[i];
  const {length, configs, codes, contextMap, lz77, prefixHeader} = chosen;
  const chosenMinSym = lz77 ? lz77.minSymbol : minSymbol;
  const copy = distance ? {lengthConfig: length.config, distanceConfig: distance.config, code: distance.code, minSymbol: chosenMinSym, spatial: distance.spatial, sCodes} : null;
  let ans = null;
  if ((typeof __RAPIER_JXL_CAPTURE_LEAN__ === 'undefined' || !__RAPIER_JXL_CAPTURE_LEAN__) && ansTools) timed('ans', () => {
    const retry = !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !own;
    const useCache = !(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true);
    const ansCache = useCache ? new Map() : null;
    let baseMemo = null;
    const tryAns = (bnd, hdrAware, prev = null) => {
      const bndMinSym = bnd.lz77 ? bnd.lz77.minSymbol : minSymbol;
      const aCopy = copy && {...copy, minSymbol: bndMinSym, distanceConfig: ansTools.distanceConfig(distance.values), lengthConfig: ansTools.lengthConfig(bnd.live, 256 - bndMinSym)};
      if (copy && !(aCopy.distanceConfig && aCopy.lengthConfig)) return null;
      const fitted = () => bnd.live.map((h, m) => {
        if (!h.literals) return bnd.configs[m].config.split <= 8 ? bnd.configs[m].config : LITERAL_CONFIGS[0];
        if (useCache && bndMinSym === minSymbol && ansCache.has(h)) return ansCache.get(h);
        const literals = valueCountsOf(h);
        let best = null, bits = Infinity;
        const room = Math.min(copy ? bndMinSym : Infinity, retry ? 256 : Infinity);
        const fastAns = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && L.fastAns && !copy;
        if (fastAns && bnd.configs[m].config.split <= 8 && !(room < Infinity && bnd.configs[m].top >= room)) {
          best = bnd.configs[m].config;
        } else {
          const fitList = fastAns ? ANS_FAST : ANS_FIT;
          const roomCap = !(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) && room >= 4 && room < 32768 ? (room === 256 ? 2 : room) : 0;
          const prices = captureAnsPrices(fastAns ? ANS_FAST_ROWS : ANS_FIT_ROWS, literals, false, roomCap);
          for (let c = 0; c < fitList.length; c++) {
            if (prices[c * 2] >= bits) continue;
            if (!roomCap && room < Infinity && maxPresentToken(fitList[c], literals.values, token) >= room) continue;
            bits = prices[c * 2]; best = fitList[c];
          }
        }
        if (useCache && bndMinSym === minSymbol) ansCache.set(h, best);
        return best;
      });
      const aConfigs = own || retry || bnd.configs.some(c => c.config.split > 8) ? fitted() : bnd.configs.map(c => c.config);
      let sameToks = false;
      if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) && prev && bnd.codes.length === prev.histLen && bnd.index.length === prev.index.length && aConfigs.length === prev.aConfigs.length &&
          ((!copy && !prev.aCopy) || (copy && prev.aCopy && aCopy.minSymbol === prev.aCopy.minSymbol && aCopy.distanceConfig === prev.aCopy.distanceConfig && aCopy.lengthConfig === prev.aCopy.lengthConfig))) {
        sameToks = true;
        if (bnd.index !== prev.index) for (let i = 0; i < bnd.index.length; i++) if (bnd.index[i] !== prev.index[i]) { sameToks = false; break; }
        if (sameToks) for (let i = 0; i < aConfigs.length; i++) if (aConfigs[i] !== prev.aConfigs[i]) { sameToks = false; break; }
      }
      const tokens = sameToks ? prev.tokens : ansTools.tokens(models, bnd.index, aConfigs, aCopy, bnd.codes.length, pieces + copies);
      if (!tokens) return null;
      const header = new BitWriter(1024);
      const all = [...(distance ? [aCopy.distanceConfig] : []), ...aConfigs];
      if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
        const data = new BitWriter(tokens.n + 64);
        return ansTools.write(header, data, {lz77: bnd.lz77 && {...bnd.lz77, lengthConfig: aCopy.lengthConfig}, contextMap: bnd.contextMap, configs: all, headerAware: hdrAware}, tokens)
          ? {header, data} : null;
      } else {
        const outMeta = {reused: false, shapes: null, logAlphabet: 0};
        const reuseArg = sameToks && prev.shapes ? {shapes: prev.shapes, logAlphabet: prev.logAlphabet, out: outMeta} : {shapes: null, logAlphabet: 0, out: outMeta};
        const targetData = new BitWriter(sameToks ? 64 : tokens.n + 64);
        const ok = ansTools.write(header, targetData, {lz77: bnd.lz77 && {...bnd.lz77, lengthConfig: aCopy.lengthConfig}, contextMap: bnd.contextMap, configs: all, headerAware: hdrAware, reuse: reuseArg}, tokens);
        if (!ok) return null;
        const finalData = outMeta.reused ? prev.data : targetData;
        if (!hdrAware) baseMemo = {index: bnd.index, histLen: bnd.codes.length, aConfigs, aCopy, tokens, shapes: outMeta.shapes, logAlphabet: outMeta.logAlphabet, data: finalData};
        return {header, data: finalData};
      }
    };
    ans = tryAns(baseBundle, false);
    if (smallOn() && pieces <= 65536) {
      const altAns = tryAns(chosen, true, baseMemo);
      if (altAns && (!ans || altAns.header.bitLength + altAns.data.bitLength < ans.header.bitLength + ans.data.bitLength)) ans = altAns;
    }
  });
  let fastLen = null, fastBits = null;
  const prefixWrite = target => {
    if (!fastLen) {
      if (copy) copy.code.codes ||= canonicalCodes(copy.code.lengths);
      fastLen = new Uint8Array(codes.length << 9); fastBits = new Uint32Array(codes.length << 9);
      for (let h = 0; h < codes.length; h++) {
        const code = codes[h], cfg = configs[h].config, base = h << 9, small = live[h].small;
        const codesArr = (code.codes ||= canonicalCodes(code.lengths)), lengths = code.lengths, direct = Math.min(512, cfg.splitToken, lengths.length);
        for (let v = 0; v < direct; v++) {
          if (!small[v]) continue;
          fastLen[base | v] = lengths[v]; fastBits[base | v] = codesArr[v];
        }
        for (let v = direct; v < 512; v++) {
          if (!small[v]) continue;
          hybridToken(cfg, v, token);
          const s = token[0], l = lengths[s];
          if (s < lengths.length) { fastLen[base | v] = l + token[1]; fastBits[base | v] = codesArr[s] | (token[2] << l); }
        }
      }
    }
    return captureTokens(target, models, index, codes, configs.map(c => c.config), fastBits, fastLen, copy);
  };
  let prefixSize = chosen.payloadBits;
  const prefixBits = () => prefixSize !== null ? prefixSize : (prefixSize = streamPayloadBits(live, codes, configs, length.config, chosenMinSym));
  const extraAns = ansTools?.extra ?? ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? L.ansExtra : null);
  if ((typeof __RAPIER_JXL_CAPTURE_LEAN__ === 'undefined' || !__RAPIER_JXL_CAPTURE_LEAN__) && ansTools && extraAns && !copies) {
    const extra = extraAns(models, live, index, contextMap, pieces);
    if (extra && extra.header.bitLength + extra.data.bitLength < Math.min(prefixHeader.bitLength + prefixBits(),
      ans ? ans.header.bitLength + ans.data.bitLength : Infinity)) ans = extra;
  }
  if ((typeof __RAPIER_JXL_CAPTURE_LEAN__ === 'undefined' || !__RAPIER_JXL_CAPTURE_LEAN__) && ans) {
    if (ans.header.bitLength + ans.data.bitLength - (smallOn() ? 0 : 1e-9) >= (own || !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) ? 1 : 0.99) * (prefixHeader.bitLength + prefixBits())) ans = null;
  }
  writer.append(ans ? ans.header : prefixHeader);
  if (typeof __RAPIER_JXL_PROBES__ === 'undefined' && trace) {
    let literalBits = 0, lengthBits = 0, literals = 0, copies = 0;
    for (let m = 0; m < live.length; m++) {
      const h = live[m], code = codes[m], config = configs[m].config;
      const bits = (c, v, n, at) => { hybridToken(c, v, token); return n * (code.lengths[at + token[0]] + token[1]); };
      for (let v = 0; v < SMALL; v++) if (h.small[v]) literalBits += bits(config, v, h.small[v], 0);
      for (let i = 0; i < h.large.values.length; i++) literalBits += bits(config, h.large.values[i], h.large.counts[i], 0);
      for (let i = 0; i < h.lengths.values.length; i++) lengthBits += bits(length.config, h.lengths.values[i], h.lengths.counts[i], chosenMinSym);
      literals += h.literals; copies += h.copies;
    }
    trace.push({kinds: models.map(m => m.kind + (m.group ? '/group' : '')).join('+'), pieces, literals, copies, classes: histograms.length,
      codes: live.length, headerBits: writer.bitLength - start, literalBits, lengthBits, distanceBits: distance ? distance.bits : 0, ans: Boolean(ans)});
  }
  const write = ans ? () => writer.append(ans.data) : () => prefixWrite(writer);
  write.bits = () => ans ? ans.data.bitLength : prefixBits();
  return write;
}

export const runModels = (typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? models => models.some(model => model.pieceValue.some(v => v > 65535)) ? null
  : models.map(model => model.count > 1 && model.width <= 16384 && model.count <= 1 << 20 ? learnedRuns(model, model.width, model.height) : model) : models => {
  if (models.some(model => model.pieceValue.some(v => v > 65535))) return null;
  let anyCopies = false;
  const out = models.map(model => {
    if (!(model.count > 1 && model.width <= 16384 && model.count <= 1 << 20)) return model;
    const r = learnedRuns(model, model.width, model.height);
    if (r.count !== model.count) anyCopies = true;
    return r;
  });
  return anyCopies ? out : null;
};
export const writeCaptureStreamExtra = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? function writeCaptureStreamExtra(ansExtra, writer, models, ans) {
  const prev = L;
  L = {...L, ansExtra};
  try { writeCaptureStream(writer, models, ans); } finally { L = prev; }
} : null;
export function writeCaptureStream(writer, models, ans = null, {transforms = [], global = false, runs = false, weighted = null} = {}) {
  const write = (target, chosen) => {
    if (typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true || !global) writeModularHeader(target, {useGlobalTree: false, transforms, weighted});
    const data = writeChannels(target, chosen, null, ans, true);
    if (!(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) && global) writeModularHeader(target, {transforms, weighted});
    data();
  };
  const withRuns = !(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && runs && runModels(models);
  if (!withRuns) { write(writer, models); return; }
  const plain = new BitWriter(256), copied = new BitWriter(256);
  write(plain, models);
  write(copied, withRuns);
  writer.append(copied.bitLength < plain.bitLength ? copied : plain);
}

export function learnedRuns(learned, w, h) {
  return timed('copies', () => {
    const c = captureCopies(Uint16Array.from(learned.pieceValue), w, 0, w, h, learned.pieceContext, 0, 4, 1, spatialLookup(w)[0]);
    return {...learned, count: c.count, pieceValue: c.value, pieceDistance: c.distance, pieceContext: c.context};
  });
}
