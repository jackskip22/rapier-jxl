// SPDX-License-Identifier: MIT
import {BitWriter, ceilLog2} from './bits.mjs';
import {hybridToken, writeUintConfig} from './prefix.mjs';
import {SCREEN_INTEGER_CONFIGS} from './screen-codes.mjs';
import {learnedModel, learnedModelSteps, letGoTrees, warmLearnedPlanes} from './capture-trees.mjs';
import {colourTransform} from './rct-fill.mjs';
import {fault} from './fault.mjs';
import {reverseAlias, shapeHistogram, writeModularAnsHeader, SYMBOL_BITS} from './ans-core.mjs';
import './kernels.mjs';
import {captureAnsPrices, captureAnsTokens, captureAnsWrite} from './capture-kernels.mjs';
import {ANS_FIT, ANS_FIT_ROWS, mergeCounts as joined, sharedHistograms, valueCounts} from './capture-modular-stream.mjs';
import {writeSmallestContextMap} from './context-map.mjs';
import {floorLog2} from './bits.mjs';
import {populationBits} from './population-bits.mjs';

export {captureAnsTokens};

function sameCountsArr(a, b) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
export function writeCaptureAns(header, data, {lz77, contextMap, configs, headerAware = false, mapWriter, preShapes = null, reuse = null}, tokens) {
  const w = header;
  const {freqs} = tokens;
  let largest = 0;
  for (const f of freqs) for (let s = 255; s > largest; s--) if (f[s]) { largest = s; break; }
  const logAlphabet = Math.max(5, ceilLog2(largest + 1), ...configs.map(c => c.split));
  if (logAlphabet > 8) return false;
  let shapes, rawShapes, canReuseData;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    shapes = [];
    for (const f of freqs) {
    const shape = shapeHistogram(f, headerAware);
    if (!shape) return false;
    shapes.push({...shape, ...reverseAlias(shape.counts, logAlphabet)});
  }
  } else {
    rawShapes = new Array(freqs.length);
    canReuseData = Boolean(reuse && reuse.shapes && reuse.logAlphabet === logAlphabet && reuse.shapes.length === freqs.length);
    for (let i = 0; i < freqs.length; i++) {
    const shape = preShapes ? preShapes[i] : shapeHistogram(freqs[i], headerAware);
    if (!shape) return false;
    rawShapes[i] = shape;
    if (canReuseData && !sameCountsArr(shape.counts, reuse.shapes[i].counts)) canReuseData = false;
  }
    if (canReuseData) {
    writeModularAnsHeader(w, lz77, contextMap, logAlphabet, configs, rawShapes, mapWriter ?? (headerAware ? writeSmallestContextMap : undefined));
    return reuse.out ? (reuse.out.reused = true, reuse.out.shapes = reuse.shapes, reuse.out.logAlphabet = logAlphabet, reuse.shapes) : reuse.shapes;
  }
    shapes = new Array(freqs.length);
    for (let i = 0; i < freqs.length; i++) {
    const shape = rawShapes[i];
    shapes[i] = {...shape, ...reverseAlias(shape.counts, logAlphabet)};
  }
  }
  writeModularAnsHeader(w, lz77, contextMap, logAlphabet, configs, shapes, mapWriter ?? (headerAware ? writeSmallestContextMap : undefined));
  if (captureAnsWrite(data, tokens, shapes) === false) throw fault('JXL_INTERNAL', 'capture-ans:writer');
  if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    if (reuse?.out) { reuse.out.reused = false; reuse.out.shapes = shapes; reuse.out.logAlphabet = logAlphabet; }
  }
  return (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? shapes : true;
}

const PRE = 64, PRE_WIDE = 128, MAP_BITS = 3.2;
const PRE_CONFIG = /* @__PURE__ */ (() => ANS_FIT.find(c => c.split === 3 && c.msb === 1 && c.lsb === 1))();
const PRE_CONFIG_WIDE = /* @__PURE__ */ (() => ANS_FIT.find(c => c.split === 5 && c.msb === 2 && c.lsb === 0))();
const SPARE = [0, 0, 0];
const CM_FREQS = /* @__PURE__ */ new Uint32Array(256);
const TOP_IDX = /* @__PURE__ */ new Int32Array(16), TOP_EST = /* @__PURE__ */ new Float64Array(16);
const ANS_FIT_CFG_BITS = /* @__PURE__ */ Int32Array.from(ANS_FIT, config => {
  const w = new BitWriter(8); writeUintConfig(w, config, 8); return w.bitLength;
});
const varLen8 = v => v ? 4 + floorLog2(v) : 1;
const minDistLen = (used, last) => used <= 0 ? 2 : used === 1 ? 3 : used === 2 ? 19
  : 6 + varLen8(last - 3) + (used <= 5 ? 3 * (used - 1) : 10 + varLen8(used - 6));

function clusterModel(literals, trials = 3, cutoffBits = Infinity) {
  let ranked, prices, values, counts, len, topLen;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    ranked = [];
    prices = captureAnsPrices(ANS_FIT_ROWS, literals);
    for (let c = 0; c < ANS_FIT.length; c++) if (prices[c * 2 + 1] < 256) ranked.push({config: ANS_FIT[c], estimate: prices[c * 2]});
    ranked.sort((a, b) => a.estimate - b.estimate);
  } else {
    ({values, counts} = literals), len = values.length;
    if (cutoffBits < Infinity && len > 0) {
    let tot = 0, sub = 0;
    for (let i = 0; i < len; i++) { const c = counts[i]; tot += c; if (c > 1) sub += populationBits(c); }
    const valH = tot > 1 ? populationBits(tot) - sub : 0;
    if (valH * (1 - 1e-9) + 6 >= cutoffBits) return null;
  }
    prices = captureAnsPrices(ANS_FIT_ROWS, literals, false, 2);
    topLen = 0;
    for (let c = 0; c < ANS_FIT.length; c++) {
    if (prices[c * 2 + 1] >= 256) continue;
    const est = prices[c * 2];
    if (topLen === trials && !(est < TOP_EST[trials - 1])) continue;
    let at = topLen === trials ? trials - 1 : topLen++;
    while (at > 0 && est < TOP_EST[at - 1]) { TOP_EST[at] = TOP_EST[at - 1]; TOP_IDX[at] = TOP_IDX[at - 1]; at--; }
    TOP_EST[at] = est; TOP_IDX[at] = c;
  }
  }
  let best = null;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    for (const {config} of ranked.slice(0, trials)) {
    const freqs = new Uint32Array(256);
    let extra = 0;
    for (let i = 0; i < literals.values.length; i++) {
      hybridToken(config, literals.values[i], SPARE);
      freqs[SPARE[0]] += literals.counts[i]; extra += SPARE[1] * literals.counts[i];
    }
    const shape = shapeHistogram(freqs, true);
    if (!shape) continue;
    const w = new BitWriter(8);
    writeUintConfig(w, config, 8);
    const bits = w.bitLength + shape.bits + extra;
    if (!best || bits < best.bits) best = {config, shape, bits};
  }
    return best;
  } else {
    for (let t = 0; t < topLen; t++) {
    const c = TOP_IDX[t], config = ANS_FIT[c], cfgBits = ANS_FIT_CFG_BITS[c];
    CM_FREQS.fill(0);
    let extra = 0, last = 0;
    for (let i = 0; i < len; i++) {
      hybridToken(config, values[i], SPARE);
      const s = SPARE[0], cnt = counts[i];
      CM_FREQS[s] += cnt; extra += SPARE[1] * cnt;
      if (cnt && s + 1 > last) last = s + 1;
    }
    const limit = best ? Math.min(best.bits, cutoffBits) : cutoffBits;
    if (limit < Infinity) {
      let tot = 0, sub = 0, used = 0;
      for (let s = 0; s < last; s++) {
        const f = CM_FREQS[s];
        if (f) { used++; tot += f; if (f > 1) sub += populationBits(f); }
      }
      const h = tot > 1 ? populationBits(tot) - sub : 0;
      if (cfgBits + minDistLen(used, last) + extra + h * (1 - 1e-9) >= limit) continue;
    }
    const shape = shapeHistogram(CM_FREQS, true);
    if (!shape) continue;
    const bits = cfgBits + shape.bits + extra;
    if (!best || bits < best.bits) best = {config, shape, bits};
  }
    return best && best.bits < cutoffBits ? best : null;
  }
}
let LOG2_INT = null;
function log2IntTable() {
  if (!LOG2_INT) {
    LOG2_INT = new Float64Array(65536);
    for (let i = 1; i < 65536; i++) LOG2_INT[i] = Math.log2(i);
  }
  return LOG2_INT;
}
function preTokens(literals, pre = PRE, cfg = PRE_CONFIG) {
  const freqs = new Float64Array(pre);
  let raw, last;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    raw = 0;
    for (let i = 0; i < literals.values.length; i++) {
    hybridToken(cfg, literals.values[i], SPARE);
    freqs[Math.min(pre - 1, SPARE[0])] += literals.counts[i]; raw += SPARE[1] * literals.counts[i];
  }
    return {freqs, raw};
  } else {
    raw = 0, last = 0;
    for (let i = 0; i < literals.values.length; i++) {
    hybridToken(cfg, literals.values[i], SPARE);
    const s = SPARE[0] < pre - 1 ? SPARE[0] : pre - 1, c = literals.counts[i];
    freqs[s] += c; raw += SPARE[1] * c;
    if (c && s + 1 > last) last = s + 1;
  }
    return {freqs, raw, last};
  }
}
function preBits(freqs, raw, len = freqs.length) {
  let lg2;
  if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    lg2 = log2IntTable();
  }
  let total = 0, used = 0, bits = raw;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    for (let s = 0; s < freqs.length; s++) total += freqs[s];
  } else {
    for (let s = 0; s < len; s++) total += freqs[s];
  }
  if (!total) return 0;
  let log;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    log = Math.log2(total);
    for (let s = 0; s < freqs.length; s++) if (freqs[s]) { bits += freqs[s] * (log - Math.log2(freqs[s])); used++; }
  } else {
    log = total < 65536 ? lg2[total] : Math.log2(total);
    for (let s = 0; s < len; s++) {
    const f = freqs[s];
    if (f) { bits += f * (log - (f < 65536 ? lg2[f] : Math.log2(f))); used++; }
  }
  }
  return bits + 46 + 4.2 * used;
}
function valueBitsTable(model, len) {
  const table = new Float64Array(len), counts = model.shape.counts, cfg = model.config, cLen = counts.length;
  for (let v = 0; v < len; v++) {
    hybridToken(cfg, v, SPARE);
    const s = SPARE[0], c = s < cLen ? counts[s] : 0;
    table[v] = s > 255 ? Infinity : (c ? SYMBOL_BITS[c] : 13.5) + SPARE[1];
  }
  return table;
}
function mergedPreDelta(a, b, scratch) {
  if (a.constant !== b.constant) return Infinity;
  const len = a.last > b.last ? a.last : b.last, af = a.freqs, bf = b.freqs;
  for (let s = 0; s < len; s++) scratch[s] = af[s] + bf[s];
  return preBits(scratch, a.raw + b.raw, len) - a.pre - b.pre;
}
export function exactClusters(units, limit = 64, passes = 3, wide = false) {
  const n = units.length, pre = wide ? PRE_WIDE : PRE, preCfg = wide ? PRE_CONFIG_WIDE : PRE_CONFIG;
  const trials = wide ? 8 : 3, vCap = wide ? 4096 : 512;
  let groups = units.map((literals, i) => ({members: [i], literals, constant: Boolean(literals.constant), ...preTokens(literals, pre, preCfg)}));
  for (const g of groups) {
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      g.pre = preBits(g.freqs, g.raw);
    } else {
      g.pre = preBits(g.freqs, g.raw, g.last);
    }
  }
  const scratch = new Float64Array(pre);
  let merged, rises, risen;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    merged = (a, b) => {
    if (a.constant !== b.constant) return Infinity;
    for (let s = 0; s < pre; s++) scratch[s] = a.freqs[s] + b.freqs[s];
    return preBits(scratch, a.raw + b.raw) - a.pre - b.pre;
  };
    rises = new Map();
    risen = (a, b) => {
    const key = a.uid * 1048576 + b.uid;
    let rise = rises.get(key);
    if (rise === undefined) { rise = merged(a, b); rises.set(key, rise); }
    return rise;
  };
  }
  const EXACT_FROM = Math.max(limit + 6, 48);
  if (groups.length > EXACT_FROM) {
    const G = groups.length, alive = new Uint8Array(G).fill(1), near = new Int32Array(G).fill(-1), gain = new Float64Array(G);
    const nearest = (a) => {
      near[a] = -1; gain[a] = Infinity;
      for (let b = a + 1; b < G; b++) if (alive[b]) {
        const d = (typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? merged(groups[a], groups[b]) : mergedPreDelta(groups[a], groups[b], scratch);
        if (d < gain[a]) { gain[a] = d; near[a] = b; }
      }
    };
    for (let a = 0; a < G; a++) nearest(a);
    for (let left = G; left > EXACT_FROM; left--) {
      let a = -1;
      for (let i = 0; i < G; i++) if (alive[i] && near[i] >= 0 && (a < 0 || gain[i] < gain[a])) a = i;
      if (a < 0) break;
      let b, ga, gb, len;
      if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
        b = near[a], ga = groups[a], gb = groups[b];
        for (let s = 0; s < pre; s++) ga.freqs[s] += gb.freqs[s];
      } else {
        b = near[a], ga = groups[a], gb = groups[b], len = ga.last > gb.last ? ga.last : gb.last;
        for (let s = 0; s < len; s++) ga.freqs[s] += gb.freqs[s];
        ga.last = len;
      }
      ga.raw += gb.raw;
      if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
        ga.pre = preBits(ga.freqs, ga.raw);
      } else {
        ga.pre = preBits(ga.freqs, ga.raw, len);
      }
      ga.members.push(...gb.members);
      ga.literals = joined(ga.literals, gb.literals); alive[b] = 0;
      nearest(a);
      for (let i = 0; i < G; i++) if (alive[i] && i !== a && (near[i] === a || near[i] === b)) nearest(i); else if (alive[i] && i < a) {
        const d = (typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? merged(groups[i], ga) : mergedPreDelta(groups[i], ga, scratch);
        if (d < gain[i]) { gain[i] = d; near[i] = a; }
      }
    }
    groups = groups.filter((_, i) => alive[i]);
  }
  for (const g of groups) { g.model = clusterModel(g.literals, trials); if (!g.model) return null; }
  let G0, riseMat;
  if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    G0 = groups.length;
    riseMat = new Float64Array(G0 * G0).fill(NaN);
  }
  const priced = new Map();
  let uid = 0;
  let topRise, topA, topB;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    for (const g of groups) g.uid = uid++;
    while (groups.length > 1) {
    const pairs = [];
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) if (groups[a].constant === groups[b].constant) {
      const rise = risen(groups[a], groups[b]);
      if (pairs.length === 9 && !(rise < pairs[8][0])) continue;
      let at = pairs.length === 9 ? 8 : pairs.length;
      while (at > 0 && rise < pairs[at - 1][0]) { pairs[at] = pairs[at - 1]; at--; }
      pairs[at] = [rise, a, b];
    }
    let best = groups.length > limit ? Infinity : 0, take = null;
    for (const [, a, b] of pairs) {
      const key = groups[a].uid * 1048576 + groups[b].uid;
      let found = priced.get(key);
      if (!found) {
        const literals = joined(groups[a].literals, groups[b].literals), model = clusterModel(literals, trials);
        found = {literals, model, delta: model ? model.bits - groups[a].model.bits - groups[b].model.bits - MAP_BITS : Infinity};
        priced.set(key, found);
      }
      if (found.delta < best) { best = found.delta; take = [a, b, found]; }
    }
    if (!take) break;
    const [a, b, {literals, model}] = take, ga = groups[a], gb = groups[b];
    for (let s = 0; s < pre; s++) ga.freqs[s] += gb.freqs[s];
    ga.raw += gb.raw; ga.pre = preBits(ga.freqs, ga.raw); ga.members.push(...gb.members);
    ga.literals = literals; ga.model = model; ga.uid = uid++;
    groups.splice(b, 1);
  }
  } else {
    for (let i = 0; i < G0; i++) { groups[i].uid = uid++; groups[i].slot = i; }
    topRise = new Float64Array(9), topA = new Int32Array(9), topB = new Int32Array(9);
    while (groups.length > 1) {
    let pLen = 0;
    const gl = groups.length;
    for (let a = 0; a < gl; a++) {
      const ga = groups[a], rowOff = ga.slot * G0;
      for (let b = a + 1; b < gl; b++) {
        const gb = groups[b];
        if (ga.constant !== gb.constant) continue;
        const idx = rowOff + gb.slot;
        let rise = riseMat[idx];
        if (rise !== rise) rise = riseMat[idx] = mergedPreDelta(ga, gb, scratch);
        if (pLen === 9 && !(rise < topRise[8])) continue;
        let at = pLen === 9 ? 8 : pLen++;
        while (at > 0 && rise < topRise[at - 1]) {
          topRise[at] = topRise[at - 1]; topA[at] = topA[at - 1]; topB[at] = topB[at - 1]; at--;
        }
        topRise[at] = rise; topA[at] = a; topB[at] = b;
      }
    }
    let best = gl > limit ? Infinity : 0, takeA = -1, takeB = -1, takeFound = null;
    const pairCap = gl > limit ? Infinity : 0;
    for (let p = 0; p < pLen; p++) {
      const a = topA[p], b = topB[p], key = groups[a].uid * 1048576 + groups[b].uid;
      let found = priced.get(key);
      if (!found) {
        const literals = joined(groups[a].literals, groups[b].literals);
        const sumBits = groups[a].model.bits + groups[b].model.bits + MAP_BITS;
        const model = clusterModel(literals, trials, pairCap === 0 ? sumBits + 1e-9 : Infinity);
        found = {literals, model, delta: model ? model.bits - groups[a].model.bits - groups[b].model.bits - MAP_BITS : Infinity};
        priced.set(key, found);
      }
      if (found.delta < best) { best = found.delta; takeA = a; takeB = b; takeFound = found; }
    }
    if (takeA < 0) break;
    const ga = groups[takeA], gb = groups[takeB], len = ga.last > gb.last ? ga.last : gb.last;
    for (let s = 0; s < len; s++) ga.freqs[s] += gb.freqs[s];
    ga.last = len;
    ga.raw += gb.raw; ga.pre = preBits(ga.freqs, ga.raw, len); ga.members.push(...gb.members);
    ga.literals = takeFound.literals; ga.model = takeFound.model; ga.uid = uid++;
    const sA = ga.slot;
    for (let i = 0; i < G0; i++) { riseMat[sA * G0 + i] = NaN; riseMat[i * G0 + sA] = NaN; }
    groups.splice(takeB, 1);
  }
  }
  let of = new Int32Array(n);
  groups.forEach((g, c) => { for (const m of g.members) of[m] = c; });
  let models = groups.map(g => ({...g.model, constant: g.constant}));
  let maxVal, tabLen;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    for (let pass = 0; pass < passes && models.length > 1; pass++) {
    const costs = models.map(m => valueBits(m, vCap));
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const {values, counts, constant} = units[i], isConst = Boolean(constant);
      let to = of[i], least = Infinity;
      for (let c = 0; c < costs.length; c++) {
        if (models[c].constant !== isConst) continue;
        let bits = c === of[i] ? -0.25 : 0;
        for (let k = 0; k < values.length && bits < least; k++) bits += counts[k] * costs[c](values[k]);
        if (bits < least) { least = bits; to = c; }
      }
      if (to !== of[i]) { moved++; of[i] = to; }
    }
    if (!moved) break;
    const sums = models.map(() => null);
    for (let i = 0; i < n; i++) sums[of[i]] = sums[of[i]] ? joined(sums[of[i]], units[i]) : units[i];
    const remap = new Int32Array(models.length).fill(-1), next = [];
    for (let c = 0; c < sums.length; c++) if (sums[c]) {
      const model = clusterModel(sums[c], trials);
      if (!model) return null;
      remap[c] = next.length; next.push({...model, constant: models[c].constant});
    }
    of = of.map(c => remap[c]);
    models = next;
  }
    return {of, configs: models.map(m => m.config)};
  } else {
    maxVal = 0;
    for (let i = 0; i < n; i++) {
    const vals = units[i].values;
    if (vals.length && vals[vals.length - 1] > maxVal) maxVal = vals[vals.length - 1];
  }
    tabLen = Math.min(vCap, maxVal + 1);
    for (let pass = 0; pass < passes && models.length > 1; pass++) {
    const mLen = models.length;
    const tables = models.map(m => valueBitsTable(m, tabLen));
    const dirty = new Uint8Array(mLen);
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const {values, counts, constant} = units[i], isConst = Boolean(constant), vLen = values.length, cur = of[i];
      let to = cur, least = Infinity;
      for (let c = 0; c < mLen; c++) {
        if (models[c].constant !== isConst) continue;
        const tab = tables[c], cfg = models[c].config, sc = models[c].shape.counts, scLen = sc.length;
        let bits = c === cur ? -0.25 : 0;
        for (let k = 0; k < vLen && bits < least; k++) {
          const v = values[k];
          if (v < tabLen) bits += counts[k] * tab[v];
          else {
            hybridToken(cfg, v, SPARE);
            const s = SPARE[0], cc = s < scLen ? sc[s] : 0;
            bits += counts[k] * (s > 255 ? Infinity : (cc ? SYMBOL_BITS[cc] : 13.5) + SPARE[1]);
          }
        }
        if (bits < least) { least = bits; to = c; }
      }
      if (to !== cur) { moved++; dirty[cur] = 1; dirty[to] = 1; of[i] = to; }
    }
    if (!moved) break;
    const hasMember = new Uint8Array(mLen);
    const sums = new Array(mLen).fill(null);
    for (let i = 0; i < n; i++) {
      const c = of[i];
      hasMember[c] = 1;
      if (dirty[c]) sums[c] = sums[c] ? joined(sums[c], units[i]) : units[i];
    }
    const remap = new Int32Array(mLen).fill(-1), next = [];
    for (let c = 0; c < mLen; c++) if (hasMember[c]) {
      let model;
      if (dirty[c]) {
        model = clusterModel(sums[c], trials);
        if (!model) return null;
        model = {...model, constant: models[c].constant};
      } else {
        model = models[c];
      }
      remap[c] = next.length; next.push(model);
    }
    for (let i = 0; i < n; i++) of[i] = remap[of[i]];
    models = next;
  }
    return {of, configs: models.map(m => m.config), shapes: models.map(m => m.shape)};
  }
}
export function writeSharedAns(groups, contexts, leaves) {
  const live = sharedHistograms(groups.flatMap(g => g.models), contexts);
  const clusters = exactClusters(live.map(h => valueCounts(h.small, h.large)), 255);
  if (!clusters) return null;
  const write = ({of, configs: all}) => {
    const remap = new Int32Array(all.length).fill(-1), order = [];
    const map = Uint8Array.from(leaves, context => { const g = of[context]; if (remap[g] < 0) { remap[g] = order.length; order.push(g); } return remap[g]; });
    const mapped = Int32Array.from(of, g => Math.max(0, remap[g])), configs = order.map(g => all[g]);
    const tokensOf = some => captureAnsTokens(some, mapped, configs, null, configs.length, some.reduce((n, m) => n + m.count, 0));
    const freqs = configs.map(() => new Uint32Array(256));
    for (const g of groups) {
      const tokens = tokensOf(g.models);
      if (!tokens) return null;
      tokens.freqs.forEach((f, h) => { for (let s = 0; s < 256; s++) freqs[h][s] += f[s]; });
    }
    const header = new BitWriter(1024), sections = groups.map(g => g.writer());
    const shapes = writeCaptureAns(header, sections[0], {lz77: null, contextMap: map, configs, headerAware: true, mapWriter: writeSmallestContextMap}, {...tokensOf(groups[0].models), freqs});
    if (!shapes) return null;
    for (let g = 1; g < groups.length; g++) if (captureAnsWrite(sections[g], tokensOf(groups[g].models), shapes) === false) throw fault('JXL_INTERNAL', 'capture-ans:writer');
    return {header, sections};
  };
  return write(clusters);
}
export function writeCrossChannelAns(models, live, index, contextMap, pieces, wide = false, limit = 64) {
  if (live.length < 2) return null;
  const clusters = exactClusters(live.map(h => ({...valueCounts(h.small, h.large), constant: Boolean(h.constant)})), limit, 3, wide);
  if (!clusters) return null;
  const remap = new Int32Array(clusters.configs.length).fill(-1), order = [];
  const map = Uint8Array.from(contextMap, previous => {
    const g = clusters.of[previous];
    if (remap[g] < 0) { remap[g] = order.length; order.push(g); }
    return remap[g];
  });
  const mapped = Int32Array.from(index, previous => remap[clusters.of[previous]]);
  const configs = order.map(g => clusters.configs[g]);
  let preShapes;
  if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    preShapes = order.map(g => clusters.shapes[g]);
  }
  const tokens = captureAnsTokens(models, mapped, configs, null, configs.length, pieces);
  if (!tokens) return null;
  const header = new BitWriter(1024), data = new BitWriter(tokens.n + 64);
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    return writeCaptureAns(header, data, {lz77: null, contextMap: map, configs, headerAware: true, mapWriter: writeSmallestContextMap}, tokens)
    ? {header, data} : null;
  } else {
    return writeCaptureAns(header, data, {lz77: null, contextMap: map, configs, headerAware: true, mapWriter: writeSmallestContextMap, preShapes}, tokens)
    ? {header, data} : null;
  }
}

function distanceConfig({values, counts}) {
  let best = null, least = Infinity;
  const token = [0, 0, 0];
  for (const config of SCREEN_INTEGER_CONFIGS) {
    const tally = new Map();
    let bits = 0, total = 0, fits = true;
    for (let i = 0; i < values.length && fits; i++) {
      hybridToken(config, values[i], token);
      if (token[0] > 255) fits = false;
      tally.set(token[0], (tally.get(token[0]) || 0) + counts[i]); bits += token[1] * counts[i]; total += counts[i];
    }
    if (!fits) continue;
    for (const c of tally.values()) bits += c * Math.log2(total / c);
    if (bits < least) { least = bits; best = config; }
  }
  return best;
}
function lengthConfig(live, room) {
  let best = null, least = Infinity;
  const token = [0, 0, 0];
  for (const config of SCREEN_INTEGER_CONFIGS) {
    let bits = 0, fits = true;
    for (const h of live) {
      if (!h.copies) continue;
      const tally = new Map(), {values, counts} = h.lengths;
      for (let i = 0; i < values.length && fits; i++) {
        hybridToken(config, values[i], token);
        if (token[0] >= room) fits = false;
        tally.set(token[0], (tally.get(token[0]) || 0) + counts[i]); bits += token[1] * counts[i];
      }
      for (const c of tally.values()) bits += c * Math.log2(h.copies / c);
    }
    if (fits && bits < least) { least = bits; best = config; }
  }
  return best;
}

export const CAPTURE_ANS = /* @__PURE__ */ Object.freeze({tokens: captureAnsTokens, write: writeCaptureAns, distanceConfig, lengthConfig});
export const CAPTURE_TOOLS_COMPLETE = /* @__PURE__ */ Object.freeze({top: 9, next: null, ans: CAPTURE_ANS,
  signs: !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true), trees: /* @__PURE__ */ Object.freeze({model: learnedModel, steps: learnedModelSteps, letGo: letGoTrees, warm: warmLearnedPlanes}), transform: colourTransform, gpu: /* @__PURE__ */ Object.freeze({pixels: 1048576})});

export const writeCrossChannelAnsWide = (models, live, index, contextMap, pieces) => writeCrossChannelAns(models, live, index, contextMap, pieces, true, 96);
function valueBits(model, cap = 512) {
  const table = new Float64Array(cap), counts = model.shape.counts;
  for (let v = 0; v < cap; v++) {
    hybridToken(model.config, v, SPARE);
    const c = SPARE[0] < counts.length ? counts[SPARE[0]] : 0;
    table[v] = SPARE[0] > 255 ? Infinity : (c ? SYMBOL_BITS[c] : 13.5) + SPARE[1];
  }
  return v => {
    if (v < cap) return table[v];
    hybridToken(model.config, v, SPARE);
    const c = SPARE[0] < counts.length ? counts[SPARE[0]] : 0;
    return SPARE[0] > 255 ? Infinity : (c ? SYMBOL_BITS[c] : 13.5) + SPARE[1];
  };
}
