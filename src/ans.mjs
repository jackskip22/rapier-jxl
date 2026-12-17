// SPDX-License-Identifier: MIT
import {smallHostCounts} from './memory-device.mjs';
import {BitWriter, ceilLog2, complete} from './bits.mjs';
import {inCall, onCallEnd} from './call-scope.mjs';
import {stage, unit, journaling} from './step-journal.mjs';
import {writeContextMap} from './prefix.mjs';
import {TokenCounts, clusterTokenCountsSteps, isFrozenCounts} from './entropy.mjs';
import {LZ77, RESIDUAL_CONFIG} from './modular.mjs';
import {writeSmallestContextMap, priceSmallestContextMap} from './context-map.mjs';
import {GROUP_TOKENS} from './frame.mjs';
import {fault} from './fault.mjs';
import {captureModularAnsWrite} from './capture-kernels.mjs';
import {writeAnsTokens} from './kernels.mjs';
import {LOG_CODES, LOG_LENGTHS, SYMBOL_BITS, distributionLength, expectedDataBits, normalise, reverseAlias, shapeBits, shapeHistogram, writeDistribution, writeAnsHistograms, writeModularAnsHeader, writeAnsDistributionBundle} from './ans-core.mjs';
export {LOG_LENGTHS, LOG_CODES, shapeHistogram, reverseAlias};

const NORM_SCRATCH = /* @__PURE__ */ new Uint16Array(256);
const uintConfigBits = (config, logAlphabet) => ceilLog2(logAlphabet + 1) +
  (config.split === logAlphabet ? 0 : ceilLog2(config.split + 1) + ceilLog2(config.split - config.msb + 1));

function histogramCost(freqs, config) {
  const counts = normalise(freqs, NORM_SCRATCH);
  return uintConfigBits(config, Math.max(5, ceilLog2(counts.length))) + distributionLength(counts, true) + expectedDataBits(freqs, counts);
}

histogramCost.kernelTables = {symbolBits: SYMBOL_BITS, logLengths: Uint8Array.from(LOG_LENGTHS)};

export function ansGroupWriter(model) {
  const g = {model, values: new Uint32Array(GROUP_TOKENS), ids: new Uint8Array(GROUP_TOKENS), length: 0};
  return {write: (_w, ctx, value) => ansWrite(g, ctx, value),
    writeTokens: (_w, ctxs, tokens, n) => ansWriteTokens(g, ctxs, tokens, n),
    flush: w => ansFlush(g, w), reset: () => { g.length = 0; }};
}
function ansWrite(g, ctx, value) {
  g.values[g.length] = value; g.ids[g.length++] = g.model.contextMap[ctx];
}
function ansWriteTokens(g, ctxs, tokens, n) {
  const {values, ids, model} = g, {contextMap} = model;
  let length = g.length;
  for (let i = 0; i < n; i++) { values[length] = tokens[i]; ids[length++] = contextMap[ctxs[i]]; }
  g.length = length;
}
function ansFlush(g, w) {
  writeAnsTokens(w, g.model, g.values, g.ids, g.length);
  g.length = 0;
}

const NO_SEARCH_CACHE = typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true;
const COUNT_SETS = /* @__PURE__ */ new Map(), COUNT_SET_MAX = 512, ACTIVE_SETS = /* @__PURE__ */ new Map(), BUILT_WEAK = new WeakMap();
const RESTORED_PARTS = new WeakMap();
let builtScopes = 0, builtEpoch = 0, builtHooked = false;
function clearBuilt() { COUNT_SETS.clear(); ACTIVE_SETS.clear(); builtEpoch++; }
export function ansCodingsKept(open) {
  if (NO_SEARCH_CACHE) return;
  if (!builtHooked) { builtHooked = true; onCallEnd(() => {}, clearBuilt); }
  builtScopes += open ? 1 : -1;
  if (!builtScopes) {
    if (!inCall()) clearBuilt();
    else for (const entry of COUNT_SETS.values()) { entry.memo.prepared = null; if (smallHostCounts()) entry.memo.histCache = null; }
  }
}
const countsHash = counts => {
  let h = counts.contexts | 0;
  const {totals} = counts;
  for (let i = 0; i < totals.length; i++) h = Math.imul(h ^ totals[i], 0x01000193);
  if (typeof counts.forEachLarge === 'function') {
    counts.forEachLarge((map, c) => { for (const [v, n] of map) h = Math.imul(h ^ (c + Math.imul(v, 31) + Math.imul(n, 0x9e3779b1)), 0x01000193); });
  } else {
    const {large} = counts;
    for (let c = 0; c < large.length; c++) if (large[c]) for (const [v, n] of large[c]) h = Math.imul(h ^ (c + Math.imul(v, 31) + Math.imul(n, 0x9e3779b1)), 0x01000193);
  }
  return h >>> 0;
};
function countsCopy(counts) {
  const {contexts, totals} = counts, slots = counts._slots ?? null, hasRow = typeof counts.rowAt === 'function', slab = slots ? counts._slab : (hasRow ? counts.rowSlab() : counts.small);
  let ns = 0, nt = 0;
  for (let c = 0; c < totals.length; c++) {
    if (!totals[c]) continue;
    nt += 2;
    const s = slots ? slots[c] : c;
    if (s >= 0) for (let off = s << 6, v = 0; v < 64; v++) if (slab[off + v]) ns += 2;
  }
  const s = new Uint32Array(ns), t = new Float64Array(nt), l = [];
  for (let c = 0, ks = 0, kt = 0; c < totals.length; c++) {
    if (!totals[c]) continue;
    t[kt++] = c; t[kt++] = totals[c];
    const slot = slots ? slots[c] : c, base = c << 6;
    if (slot >= 0) for (let off = slot << 6, v = 0; v < 64; v++) if (slab[off + v]) { s[ks++] = base + v; s[ks++] = slab[off + v]; }
  }
  if (typeof counts.forEachLarge === 'function') {
    counts.forEachLarge((map, c) => { l.push(c, map.size); for (const [v, n] of map) l.push(v, n); });
  } else {
    const {large} = counts;
    for (let c = 0; c < large.length; c++) if (large[c]) { l.push(c, large[c].size); for (const [v, n] of large[c]) l.push(v, n); }
  }
  return {contexts, totalsLength: totals.length, smallLength: hasRow ? contexts * 64 : slab.length, small: s, totals: t, large: l};
}
function sameCounts(copy, counts) {
  const {contexts, totals} = counts, slots = counts._slots ?? null, hasRow = typeof counts.rowAt === 'function', slab = slots ? counts._slab : (hasRow ? counts.rowSlab() : counts.small);
  const smallLength = hasRow ? contexts * 64 : slab.length;
  if (copy.contexts !== contexts || copy.totalsLength !== totals.length || copy.smallLength !== smallLength) return false;
  let ks = 0, kt = 0;
  for (let c = 0; c < totals.length; c++) {
    const tot = totals[c];
    if (!tot) continue;
    if (copy.totals[kt] !== c || copy.totals[kt + 1] !== tot) return false;
    kt += 2;
    const slot = slots ? slots[c] : c, base = c << 6;
    if (slot >= 0) for (let off = slot << 6, v = 0; v < 64; v++) if (slab[off + v]) {
      if (copy.small[ks] !== base + v || copy.small[ks + 1] !== slab[off + v]) return false;
      ks += 2;
    }
  }
  if (kt !== copy.totals.length || ks !== copy.small.length) return false;
  let k = 0, ok = true;
  const l = copy.large;
  if (typeof counts.forEachLarge === 'function') {
    counts.forEachLarge((map, c) => {
      if (!ok) return;
      if (l[k] !== c || l[k + 1] !== map.size) { ok = false; return; }
      k += 2;
      for (const [v, n] of map) { if (l[k] !== v || l[k + 1] !== n) { ok = false; return; } k += 2; }
    });
    return ok && k === l.length;
  }
  const {large} = counts;
  for (let c = 0; c < large.length; c++) if (large[c]) {
    if (l[k] !== c || l[k + 1] !== large[c].size) return false;
    k += 2;
    for (const [v, n] of large[c]) { if (l[k] !== v || l[k + 1] !== n) return false; k += 2; }
  }
  return k === l.length;
}
const clusterKey = options => !options ? '' : [
  options.maxClusters ?? 48,
  options.newClusterCost ?? 320,
  options.seeds ?? 96,
  options.passes ?? 4,
  options.switchCost ?? 4,
  !!options.everyConfig,
  options.seeds === 128 || !!options.headerAware,
  !!options.shapedMerge,
  !!options.jpeg,
  options.postMerge ?? 0,
  !!options.warm,
].join();
const codingKey = options => !options ? '' : clusterKey(options) + ',' + (options.mapLz ?? true) + ',' + !!options.smallestMap;
function rowOffOf(counts, slots, hasRow, c) {
  return slots ? (slots[c] >= 0 ? slots[c] << 6 : -1) : hasRow ? counts.rowAt(c) : c << 6;
}
function largeMapOf(counts, hasLargeAt, c) {
  return counts._large ? counts._large.get(c) : hasLargeAt ? counts.largeAt(c) : counts.large?.[c];
}
function activeHash(counts) {
  const {totals} = counts, hasLargeAt = typeof counts.largeAt === 'function';
  let active = 0, h = 2166136261;
  for (let c = 0; c < totals.length; c++) {
    const tot = totals[c];
    if (!tot) continue;
    h = Math.imul(h ^ (tot >>> 0), 16777619);
    active++;
  }
  h = Math.imul(h ^ active, 16777619);
  if (typeof counts.forEachLarge === 'function') {
    let ord = 0;
    const rankOf = new Int32Array(totals.length).fill(-1);
    for (let c = 0; c < totals.length; c++) if (totals[c]) rankOf[c] = ord++;
    counts.forEachLarge((map, c) => {
      const r = rankOf[c];
      if (r >= 0) for (const [v, n] of map) h = Math.imul(h ^ (r + Math.imul(v, 31) + Math.imul(n, 0x9e3779b1)), 16777619);
    });
  } else {
    for (let c = 0, r = 0; c < totals.length; c++) {
      if (!totals[c]) continue;
      const lm = largeMapOf(counts, hasLargeAt, c);
      if (lm) for (const [v, n] of lm) h = Math.imul(h ^ (r + Math.imul(v, 31) + Math.imul(n, 0x9e3779b1)), 16777619);
      r++;
    }
  }
  return h >>> 0;
}
function activeCopy(counts) {
  const {totals} = counts, slots = counts._slots ?? null, hasRow = typeof counts.rowAt === 'function', hasLargeAt = typeof counts.largeAt === 'function';
  const slab = slots ? counts._slab : (hasRow ? counts.rowSlab() : counts.small);
  let active = 0, ns = 0;
  const ctxs = [];
  for (let c = 0; c < totals.length; c++) {
    if (!totals[c]) continue;
    ctxs.push(c);
    active++;
    const off = rowOffOf(counts, slots, hasRow, c);
    if (off >= 0) for (let v = 0; v < 64; v++) if (slab[off + v]) ns += 2;
  }
  const t = new Float64Array(active), s = new Uint32Array(ns), l = [];
  for (let r = 0, ks = 0; r < active; r++) {
    const c = ctxs[r];
    t[r] = totals[c];
    const off = rowOffOf(counts, slots, hasRow, c), base = r << 6;
    if (off >= 0) for (let v = 0; v < 64; v++) if (slab[off + v]) { s[ks++] = base + v; s[ks++] = slab[off + v]; }
    const lm = largeMapOf(counts, hasLargeAt, c);
    if (lm?.size) { l.push(r, lm.size); for (const [v, n] of lm) l.push(v, n); }
  }
  return {active, totals: t, small: s, large: l, ctxs};
}
function sameActiveCounts(copy, counts) {
  const {totals} = counts, slots = counts._slots ?? null, hasRow = typeof counts.rowAt === 'function', hasLargeAt = typeof counts.largeAt === 'function';
  const slab = slots ? counts._slab : (hasRow ? counts.rowSlab() : counts.small);
  let r = 0, ks = 0, k = 0;
  const l = copy.large;
  for (let c = 0; c < totals.length; c++) {
    const tot = totals[c];
    if (!tot) continue;
    if (r >= copy.active || copy.totals[r] !== tot) return null;
    const off = rowOffOf(counts, slots, hasRow, c), base = r << 6;
    if (off >= 0) for (let v = 0; v < 64; v++) if (slab[off + v]) {
      if (ks >= copy.small.length || copy.small[ks] !== base + v || copy.small[ks + 1] !== slab[off + v]) return null;
      ks += 2;
    }
    const lm = largeMapOf(counts, hasLargeAt, c);
    if (lm?.size) {
      if (l[k] !== r || l[k + 1] !== lm.size) return null;
      k += 2;
      for (const [v, n] of lm) { if (l[k] !== v || l[k + 1] !== n) return null; k += 2; }
    }
    r++;
  }
  if (r !== copy.active || ks !== copy.small.length || k !== l.length) return null;
  const activeCtxs = new Int32Array(r);
  for (let c = 0, idx = 0; c < totals.length; c++) if (totals[c]) activeCtxs[idx++] = c;
  return activeCtxs;
}
export function buildAnsCoding(counts, options) { return complete(buildAnsCodingSteps(counts, options)); }
const LAZY_HEADERS = /* @__PURE__ */ new WeakMap();
function ensureHeader(parts) {
  if (parts.header) return parts.header;
  const lazy = LAZY_HEADERS.get(parts);
  if (!lazy) return null;
  LAZY_HEADERS.delete(parts);
  return parts.header = lazy[1]();
}
function lazyAnsCoding(parts, kernels) {
  let result;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    const histogramHeader = Object.assign(new BitWriter(0), parts.header);
    result = {bits: parts.bits, payloadBits: parts.payloadBits, minAcBits: parts.minAcBits, histogramHeader, writeHistograms: w => w.append(histogramHeader)};
  } else {
    const lazyHdr = LAZY_HEADERS.get(parts);
    const headerBits = lazyHdr ? lazyHdr[0] : (parts.header.at * 8 + parts.header.pending);
    let histogramHeader = parts.header ? Object.assign(new BitWriter(0), parts.header) : null;
    const getHeader = () => histogramHeader ??= Object.assign(new BitWriter(0), ensureHeader(parts));
    result = {bits: parts.bits, payloadBits: parts.payloadBits, minAcBits: parts.minAcBits, headerBits, writeHistograms: w => w.append(getHeader())};
    Object.defineProperty(result, 'histogramHeader', {get: getHeader, enumerable: true});
  }
  RESTORED_PARTS.set(result, parts);
  let writer;
  const ready = () => {
    if (!writer) {
      const header = (typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? parts.header : ensureHeader(parts);
      const histograms = parts.model.histograms.map(h => h.starts ? h : {...h});
      const logAlphabet = Math.max(5, ceilLog2(Math.max(...histograms.map(h => h.counts.length))), ...histograms.map(h => h.config.split));
      for (const histogram of histograms) if (!histogram.starts) Object.assign(histogram, reverseAlias(histogram.counts, logAlphabet));
      writer = ansCodingFrom({...parts, header, model: {...parts.model, histograms}}, kernels);
    }
    return writer;
  };
  for (const key of ['model', 'write', 'writeTokens', 'writeFilled', 'flush', 'reset'])
    Object.defineProperty(result, key, {get: () => ready()[key]});
  return result;
}
function* buildAnsCodingSteps(input, options) {
  const made = yield* stage('coding', function* () {
    const counts = typeof input === 'function' ? input() : input;
    return yield* buildAnsCodingCached(counts, options);
  }, coding => {
    if (!coding) return null;
    const parts = ansCodingParts(coding);
    return {...parts, model: {...parts.model, histograms: parts.model.histograms.map(({config, counts}) => ({config, counts}))}};
  });
  if (!made || RESTORED_PARTS.has(made) || Object.prototype.hasOwnProperty.call(made, 'write')) return made;
  return lazyAnsCoding(made, options?.kernels);
}
const countsTotalSum = totals => { let s = 0; for (let i = 0; i < totals.length; i++) s += totals[i]; return s; };
const keptParts = parts => ({...parts, model: {...parts.model, histograms: parts.model.histograms.map(({config, counts}) => ({config, counts}))}});
function codingOf(parts, kernels, lazy = false) {
  if (lazy) return lazyAnsCoding(parts, kernels);
  const header = (typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? parts.header : ensureHeader(parts);
  const histograms = parts.model.histograms.map(({config, counts}) => ({config, counts}));
  const logAlphabet = Math.max(5, ceilLog2(Math.max(...histograms.map(h => h.counts.length))), ...histograms.map(h => h.config.split));
  for (const histogram of histograms) Object.assign(histogram, reverseAlias(histogram.counts, logAlphabet));
  return ansCodingFrom({...parts, header, model: {...parts.model, histograms}}, kernels);
}
function* buildAnsCodingCached(counts, options) {
  if (options?.uncached || NO_SEARCH_CACHE || (!builtScopes && !inCall()) || !(counts instanceof TokenCounts)) return yield* buildAnsCodingOnce(counts, options);
  if (!builtHooked) { builtHooked = true; onCallEnd(() => {}, clearBuilt); }
  const optKey = codingKey(options), tSum = countsTotalSum(counts.totals), lazy = !!options?.lazy;
  const cutoff = options?.cutoffBits < Infinity ? options.cutoffBits : Infinity;
  const isFrozen = isFrozenCounts(counts);
  let wEntry = BUILT_WEAK.get(counts), entry = null;
  if (wEntry && wEntry.epoch === builtEpoch && wEntry.tSum === tSum && (isFrozen || sameCounts(wEntry.entry.copy, counts))) {
    entry = wEntry.entry;
    const wParts = entry.byOpt.get(optKey);
    if (wParts) {
      if (wParts.abortedEntryLb !== undefined) {
        if (cutoff < Infinity && wParts.abortedEntryLb > cutoff) return null;
      } else return codingOf(wParts, options?.kernels, lazy);
    }
  }
  if (!entry) {
    const hash = countsHash(counts), hit = COUNT_SETS.get(hash);
    if (hit && sameCounts(hit.copy, counts)) {
      COUNT_SETS.delete(hash); COUNT_SETS.set(hash, hit);
      entry = hit;
      const parts = entry.byOpt.get(optKey);
      if (parts) {
        BUILT_WEAK.set(counts, {epoch: builtEpoch, tSum, entry});
        if (parts.abortedEntryLb !== undefined) {
          if (cutoff < Infinity && parts.abortedEntryLb > cutoff) return null;
        } else return codingOf(parts, options?.kernels, lazy);
      }
    } else {
      entry = {copy: countsCopy(counts), byOpt: new Map(), memo: {prepared: null, histCache: null}};
      COUNT_SETS.delete(hash); COUNT_SETS.set(hash, entry);
      if (COUNT_SETS.size > (smallHostCounts() ? 96 : COUNT_SET_MAX)) COUNT_SETS.delete(COUNT_SETS.keys().next().value);
    }
    BUILT_WEAK.set(counts, {epoch: builtEpoch, tSum, entry});
  }
  const saveEntryAbort = abortedEntryLb => {
    const prev = entry.byOpt.get(optKey);
    if (!prev || (prev.abortedEntryLb !== undefined && abortedEntryLb > prev.abortedEntryLb)) entry.byOpt.set(optKey, {abortedEntryLb});
  };
  const cKey = clusterKey(options), aHash = !journaling() ? activeHash(counts) : 0;
  let aEntry = !journaling() ? ACTIVE_SETS.get(aHash) : null, activeCtxs = null;
  if (aEntry) {
    activeCtxs = sameActiveCounts(aEntry.copy, counts);
    if (activeCtxs) {
      ACTIVE_SETS.delete(aHash); ACTIVE_SETS.set(aHash, aEntry);
      let sharedCluster = aEntry.byCluster.get(cKey);
      if (sharedCluster?.abortedLb !== undefined) {
        if (cutoff < Infinity && sharedCluster.abortedLb > cutoff) { saveEntryAbort(sharedCluster.abortedLb); return null; }
        sharedCluster = null;
      }
      if (sharedCluster) {
        if (typeof __RAPIER_JXL_PROBES__ === 'undefined' && globalThis.__JXL_TRACE) globalThis.__JXL_TRACE.counts.ansActiveSetHits = (globalThis.__JXL_TRACE.counts.ansActiveSetHits || 0) + 1;
        const {activeIds, histograms, payloadBits, minAcBits, bundle, distBits} = sharedCluster;
        const eps = cutoff < Infinity ? 1e-6 * Math.max(1, cutoff) : 0;
        const baseBits = payloadBits + 1 + distBits;
        if (cutoff < Infinity && baseBits > cutoff + eps) { saveEntryAbort(baseBits); return null; }
        const contextMap = new Uint8Array(counts.contexts);
        if (activeCtxs.length > 0) {
          contextMap.fill(activeIds[0], 0, activeCtxs[0] + 1);
          for (let j = 0; j < activeCtxs.length; j++) {
            const from = activeCtxs[j], to = j + 1 < activeCtxs.length ? activeCtxs[j + 1] : counts.contexts;
            contextMap.fill(activeIds[j], from, to);
          }
        }
        const kernels = options?.kernels ?? null, mapLz = options?.mapLz ?? true, smallest = !!options?.smallestMap;
        if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) && lazy && smallest && contextMap.length > 1) {
          const maxMapBits = cutoff < Infinity ? cutoff - baseBits + eps : Infinity;
          const mapBits = priceSmallestContextMap(contextMap, mapLz, maxMapBits, kernels);
          if (mapBits < 0) {
            saveEntryAbort(baseBits + Math.floor(maxMapBits) + 1);
            return null;
          }
          const headerBits = 1 + mapBits + distBits, totalBits = payloadBits + headerBits;
          if (cutoff < Infinity && totalBits > cutoff + eps) { saveEntryAbort(totalBits); return null; }
          const parts = {
            bits: totalBits,
            payloadBits,
            minAcBits,
            model: {kind: 'ans', contextMap, histograms},
            header: null,
          };
          LAZY_HEADERS.set(parts, [headerBits, () => {
            const h = new BitWriter();
            h.write(1, 0);
            writeSmallestContextMap(h, contextMap, mapLz, Infinity, kernels);
            h.append(Object.assign(new BitWriter(0), bundle));
            return {bytes: h.bytes.slice(0, h.at + 1), at: h.at, pending: h.pending, acc: h.acc};
          }]);
          entry.byOpt.set(optKey, parts);
          return lazyAnsCoding(parts, kernels);
        }
        const header = new BitWriter();
        header.write(1, 0);
        if (contextMap.length > 1) {
          const maxMapBits = cutoff < Infinity ? cutoff - baseBits + eps : Infinity;
          if (smallest) {
            if (!writeSmallestContextMap(header, contextMap, mapLz, maxMapBits, kernels)) {
              saveEntryAbort(baseBits + Math.floor(maxMapBits) + 1);
              return null;
            }
          } else {
            writeContextMap(header, contextMap);
            if (cutoff < Infinity && header.bitLength - 1 > maxMapBits) {
              saveEntryAbort(payloadBits + header.bitLength + distBits);
              return null;
            }
          }
        }
        header.append(Object.assign(new BitWriter(0), bundle));
        const totalBits = payloadBits + header.bitLength;
        if (cutoff < Infinity && totalBits > cutoff + eps) { saveEntryAbort(totalBits); return null; }
        const parts = {
          bits: totalBits,
          payloadBits,
          minAcBits,
          model: {kind: 'ans', contextMap, histograms},
          header: {bytes: header.bytes.slice(0, header.at + 1), at: header.at, pending: header.pending, acc: header.acc},
        };
        entry.byOpt.set(optKey, parts);
        return codingOf(parts, kernels, lazy);
      }
    } else aEntry = null;
  }
  const coding = yield* buildAnsCodingOnce(counts, options, entry.memo, true);
  if (!coding) return null;
  if (coding.abortedLb !== undefined) {
    saveEntryAbort(coding.abortedLb);
    if (!journaling()) {
      if (!aEntry) {
        const copy = activeCopy(counts);
        activeCtxs = copy.ctxs;
        aEntry = {copy, byCluster: new Map()};
        ACTIVE_SETS.delete(aHash); ACTIVE_SETS.set(aHash, aEntry);
        if (ACTIVE_SETS.size > (smallHostCounts() ? 96 : COUNT_SET_MAX)) ACTIVE_SETS.delete(ACTIVE_SETS.keys().next().value);
      }
      const prev = aEntry.byCluster.get(cKey);
      if (!prev || (prev.abortedLb !== undefined && coding.abortedLb > prev.abortedLb)) aEntry.byCluster.set(cKey, {abortedLb: coding.abortedLb});
    }
    return null;
  }
  if (coding.abortedEntryLb !== undefined) { saveEntryAbort(coding.abortedEntryLb); return null; }
  const saved = keptParts(ansCodingParts(coding));
  entry.byOpt.set(optKey, saved);
  if (!journaling()) {
    if (!aEntry) {
      const copy = activeCopy(counts);
      activeCtxs = copy.ctxs;
      aEntry = {copy, byCluster: new Map()};
      ACTIVE_SETS.delete(aHash); ACTIVE_SETS.set(aHash, aEntry);
      if (ACTIVE_SETS.size > (smallHostCounts() ? 96 : COUNT_SET_MAX)) ACTIVE_SETS.delete(ACTIVE_SETS.keys().next().value);
    }
    const activeIds = new Uint8Array(activeCtxs.length);
    for (let j = 0; j < activeCtxs.length; j++) activeIds[j] = saved.model.contextMap[activeCtxs[j]];
    if (coding._bundle) aEntry.byCluster.set(cKey, {
      activeIds,
      histograms: saved.model.histograms,
      payloadBits: saved.payloadBits,
      minAcBits: saved.minAcBits,
      bundle: coding._bundle,
      distBits: coding._distBits,
    });
  }
  return coding;
}
buildAnsCoding.steps = buildAnsCodingSteps;
buildAnsCoding.designCache = {key: codingKey, parts: ansCodingParts, from: (parts, kernels, lazy = false) => lazy ? lazyAnsCoding(parts, kernels) : ansCodingFrom(parts, kernels)};
export const ANS_STEP_SLACK = Math.log2(17 / 16);
const SB_OUT = [0, 0];
const SB_FREQS = /* @__PURE__ */ new Array(8), SB_BITS = /* @__PURE__ */ new Float64Array(8), SB_LEN = /* @__PURE__ */ new Int32Array(8);
function* buildAnsCodingOnce(counts, options, memo = null, reportAbort = false) {
  const shaped = new WeakMap();
  const headerAware = options?.seeds === 128 || !!options?.headerAware;
  let sbPos = 0, sbCount = 0;
  const shapedCost = (freqs, config) => {
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      const shape = shapeHistogram(freqs, headerAware);
      shaped.set(freqs, shape);
      return uintConfigBits(config, Math.max(5, ceilLog2(shape.counts.length))) + shape.bits;
    } else {
      let bits, len;
      if (shapeBits(freqs, headerAware, SB_OUT)) { bits = SB_OUT[0]; len = SB_OUT[1]; }
      else { const shape = shapeHistogram(freqs, headerAware); shaped.set(freqs, shape); bits = shape.bits; len = shape.counts.length; }
      SB_FREQS[sbPos] = freqs; SB_BITS[sbPos] = bits; SB_LEN[sbPos] = len;
      sbPos = (sbPos + 1) & 7; if (sbCount < 8) sbCount++;
      return uintConfigBits(config, Math.max(5, ceilLog2(len))) + bits;
    }
  };
  const cutoff = options?.cutoffBits < Infinity ? options.cutoffBits : Infinity;
  const eps = cutoff < Infinity ? 1e-6 * Math.max(1, cutoff) : 0;
  const minClusterCost = cutoff < Infinity && !journaling() ? entry => {
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      let shape = entry.shape ?? shaped.get(entry.freqs);
      if (!shape) { shape = shapeHistogram(entry.freqs, headerAware); shaped.set(entry.freqs, shape); }
      entry.shape = shape;
      return entry.extra + uintConfigBits(entry.config, Math.max(5, ceilLog2(shape.counts.length), entry.config.split)) + shape.bits;
    } else {
      if (entry.sBits !== undefined && entry.sAware === headerAware) return entry.sBits;
      const f = entry.freqs;
      for (let k = 0; k < sbCount; k++) if (SB_FREQS[k] === f) {
        entry.sAware = headerAware;
        return entry.sBits = entry.extra + uintConfigBits(entry.config, Math.max(5, ceilLog2(SB_LEN[k]), entry.config.split)) + SB_BITS[k];
      }
      if (shapeBits(f, headerAware, SB_OUT)) {
        entry.sAware = headerAware;
        return entry.sBits = entry.extra + uintConfigBits(entry.config, Math.max(5, ceilLog2(SB_OUT[1]), entry.config.split)) + SB_OUT[0];
      }
      let shape = entry.shape ?? shaped.get(f);
      if (!shape) { shape = shapeHistogram(f, headerAware); shaped.set(f, shape); }
      entry.shape = shape; entry.sAware = headerAware;
      return entry.sBits = entry.extra + uintConfigBits(entry.config, Math.max(5, ceilLog2(shape.counts.length), entry.config.split)) + shape.bits;
    }
  } : null;
  const mapPricer = cutoff < Infinity && !journaling() ? (contextMap, lbSoFar) => {
    if (contextMap.length <= 1) return {mapBits: 0, mapWriter: null};
    const maxMapBits = cutoff - lbSoFar + eps;
    if (maxMapBits < 1) return {abortedEntryLb: lbSoFar + 1};
    const mapWriter = new BitWriter(256);
    if (options?.smallestMap) {
      if (!writeSmallestContextMap(mapWriter, contextMap, options?.mapLz ?? true, maxMapBits, options?.kernels ?? null))
        return {abortedEntryLb: lbSoFar + Math.floor(maxMapBits) + 1};
    } else {
      writeContextMap(mapWriter, contextMap);
      if (mapWriter.bitLength > maxMapBits) return {abortedEntryLb: lbSoFar + mapWriter.bitLength};
    }
    return {mapBits: mapWriter.bitLength, mapWriter};
  } : null;
  let clustered;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) clustered = yield* clusterTokenCountsSteps(counts, headerAware ? {...options, headerAware: true} : options, histogramCost, SYMBOL_BITS, shapedCost, memo, minClusterCost, mapPricer);
  else try {
    clustered = yield* clusterTokenCountsSteps(counts, headerAware ? {...options, headerAware: true} : options, histogramCost, SYMBOL_BITS, shapedCost, memo, minClusterCost, mapPricer);
  } finally {
    SB_FREQS.fill(null);
  }
  if (!clustered) return null;
  if (clustered.abortedLb !== undefined || clustered.abortedEntryLb !== undefined) return reportAbort ? clustered : null;
  const shapes = yield* unit('shapes', () => {
    let bits = 32, minAcBits = 0;
    const histograms = clustered.histograms.map(entry => {
      const {config, freqs, extra} = entry;
      const {counts, shift, omit} = entry.shape ?? shaped.get(freqs) ?? shapeHistogram(freqs, headerAware);
      const dataBits = expectedDataBits(freqs, counts);
      bits += extra + dataBits;
      let nonTrivial = 0;
      for (let s = 0; s < freqs.length; s++) if (freqs[s] && counts[s] < 4096) nonTrivial += freqs[s];
      minAcBits += extra + dataBits - nonTrivial * ANS_STEP_SLACK;
      return {config, counts, shift, omit};
    });
    return {bits, minAcBits, histograms};
  });
  const {bits, minAcBits, histograms} = shapes;
  const logAlphabet = Math.max(5, ceilLog2(Math.max(...histograms.map(h => h.counts.length))), ...histograms.map(h => h.config.split));
  const header = new BitWriter();
  header.write(1, 0);
  let _bundle = null, _distBits = 0;
  if (!journaling()) {
    const bw = new BitWriter();
    writeAnsDistributionBundle(bw, histograms, logAlphabet);
    _distBits = bw.bitLength;
    _bundle = {bytes: bw.bytes.slice(0, bw.at + 1), at: bw.at, pending: bw.pending, acc: bw.acc};
    const baseBits = bits + 1 + _distBits;
    if (cutoff < Infinity && baseBits > cutoff + eps) return reportAbort ? {abortedLb: baseBits} : null;
    if (clustered.contextMap.length > 1) {
      if (clustered.prebuiltMap?.mapWriter) {
        header.append(clustered.prebuiltMap.mapWriter);
        if (cutoff < Infinity && bits + header.bitLength + _distBits > cutoff + eps) return reportAbort ? {abortedEntryLb: bits + header.bitLength + _distBits} : null;
      } else {
        const maxMapBits = cutoff < Infinity ? cutoff - baseBits + eps : Infinity;
        if (options?.smallestMap) {
          if (!writeSmallestContextMap(header, clustered.contextMap, options?.mapLz ?? true, maxMapBits))
            return reportAbort ? {abortedEntryLb: baseBits + Math.floor(maxMapBits) + 1} : null;
        } else {
          writeContextMap(header, clustered.contextMap);
          if (cutoff < Infinity && bits + header.bitLength + _distBits > cutoff + eps) return reportAbort ? {abortedEntryLb: bits + header.bitLength + _distBits} : null;
        }
      }
    }
    header.append(bw);
  } else {
    if (clustered.contextMap.length > 1) {
      const map = yield* unit('map', () => {
        const w = new BitWriter();
        (options?.smallestMap ? writeSmallestContextMap : writeContextMap)(w, clustered.contextMap, options?.mapLz ?? true);
        return {bytes: w.bytes, at: w.at, pending: w.pending, acc: w.acc};
      }, w => ({...w, bytes: w.bytes.slice(0, w.at + 1)}));
      header.append(Object.assign(new BitWriter(0), map));
    }
    writeAnsDistributionBundle(header, histograms, logAlphabet);
  }
  if (options?.lazy) {
    const parts = {
      bits: bits + header.bitLength, payloadBits: bits, minAcBits,
      model: {kind: 'ans', contextMap: clustered.contextMap, histograms: histograms.map(({config, counts}) => ({config, counts}))},
      header: {bytes: header.bytes.slice(0, header.at + 1), at: header.at, pending: header.pending, acc: header.acc},
    };
    const res = lazyAnsCoding(parts, options?.kernels);
    res._bundle = _bundle;
    res._distBits = _distBits;
    return res;
  }
  for (const histogram of histograms) Object.assign(histogram, reverseAlias(histogram.counts, logAlphabet));
  const model = {kind: 'ans', contextMap: clustered.contextMap,
    histograms: histograms.map(({config, counts, starts, reverse}) => ({config, counts, starts, reverse}))};
  const {write, writeTokens, writeFilled, flush, reset} = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? {write: true, flush: true} : (options?.kernels?.ansWriter?.(model) ?? ansGroupWriter(model));
  return {bits: bits + header.bitLength, payloadBits: bits, minAcBits, model, histogramHeader: header, _bundle, _distBits, write, writeTokens, writeFilled, flush, reset, writeHistograms: w => w.append(header)};
}
export function ansCodingParts(coding) {
  const saved = RESTORED_PARTS.get(coding);
  if (saved) { if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) ensureHeader(saved); return saved; }
  const {bits, payloadBits, minAcBits, model, histogramHeader: {bytes, at, pending, acc}} = coding;
  return {bits, payloadBits, minAcBits, model, header: {bytes: bytes.slice(0, at + 1), at, pending, acc}};
}
export function ansCodingFrom({bits, payloadBits, minAcBits, model, header}, kernels) {
  let readyModel = model;
  if (model.histograms.some(h => !h.starts)) {
    const histograms = model.histograms.map(h => h.starts ? h : {...h});
    const logAlphabet = Math.max(5, ceilLog2(Math.max(...histograms.map(h => h.counts.length))), ...histograms.map(h => h.config.split));
    for (const h of histograms) if (!h.starts) Object.assign(h, reverseAlias(h.counts, logAlphabet));
    readyModel = {...model, histograms};
  }
  const histogramHeader = Object.assign(new BitWriter(0), header);
  const {write, writeTokens, writeFilled, flush, reset} = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? {write: true, flush: true} : (kernels?.ansWriter(readyModel) ?? ansGroupWriter(readyModel));
  return {bits, payloadBits, minAcBits, model: readyModel, histogramHeader, write, writeTokens, writeFilled, flush, reset, writeHistograms: w => w.append(histogramHeader)};
}

const SHAPES = new WeakMap();
function shapeOnce(freq) {
  const kept = SHAPES.get(freq);
  if (kept && kept.copy.length === freq.length && kept.copy.every((v, i) => v === freq[i])) return kept;
  const entry = {copy: freq.slice(), shape: shapeHistogram(freq), aliases: new Map()};
  SHAPES.set(freq, entry);
  return entry;
}

export function writeModularAnsHistograms(w, orderedLeaves, freqs, histogramOf = leaf => leaf.context, configOf = () => RESIDUAL_CONFIG, kernels = null) {
  const contextMap = new Uint8Array(orderedLeaves.length + 1);
  for (const leaf of orderedLeaves) {
    const h = histogramOf(leaf) + 1;
    if (h > 255) throw fault('JXL_INTERNAL', 'ans:histograms');
    contextMap[leaf.context] = h;
  }
  const distance = new Uint32Array(2); distance[1] = 1;
  const shapes = [distance, ...freqs.slice(0, Math.max(...contextMap))].map(shapeOnce);
  const logAlphabet = Math.max(5, ceilLog2(Math.max(...shapes.map(h => h.shape.counts.length))));
  if (logAlphabet > 8) throw fault('JXL_SIZE', 'ANS alphabet: max 256');
  const histograms = shapes.map(({shape, aliases}) => {
    if (!aliases.has(logAlphabet)) aliases.set(logAlphabet, reverseAlias(shape.counts, logAlphabet));
    return {...shape, ...aliases.get(logAlphabet)};
  });
  writeModularAnsHeader(w, LZ77, contextMap, logAlphabet, histograms.map((_, i) => i ? configOf(i - 1) : RESIDUAL_CONFIG), histograms, writeSmallestContextMap);
  const pack = plans => {
    if (plans.length === 1 && !plans[0].histogramMap) {
      const plan = plans[0];
      return {tags: plan.tags, extras: plan.extra, n: plan.used, offset: histograms.length - plan.freqs.length};
    }
    const n = plans.reduce((sum, plan) => sum + plan.used, 0),
      tags = new Uint32Array(n), extras = new Uint32Array(n);
    let at = 0, offset = histograms.length - plans.reduce((sum, plan) => sum + plan.freqs.length, 0);
    for (const plan of plans) {
      const {histogramMap: map, used, tags: pTags} = plan;
      extras.set(plan.extra.subarray(0, used), at);
      if (!map) {
        const shift = offset << 16;
        if (!shift) tags.set(pTags.subarray(0, used), at);
        else for (let i = 0; i < used; i++) tags[at + i] = pTags[i] + shift;
        at += used;
      } else {
        for (let i = 0; i < used; i++, at++) {
          const tag = pTags[i];
          tags[at] = (offset + map[tag >>> 16]) << 16 | tag & 0xffff;
        }
      }
      offset += plan.freqs.length;
    }
    return {tags, extras, n, offset: 0};
  };
  let measured = null;
  const prepare = plans => {
    const packed = pack(plans),
      bits = captureModularAnsWrite(null, packed.tags, packed.extras, packed.n, histograms, packed.offset);
    if (bits === false) throw fault('JXL_INTERNAL', 'ans:layout');
    return {plans, packed, bits};
  };
  const write = (plans, maxBits = Infinity) => {
    const packed = measured?.plans === plans ? measured.packed : pack(plans);
    measured = null;
    const bits = captureModularAnsWrite(w, packed.tags, packed.extras, packed.n, histograms, packed.offset, maxBits);
    if (bits === false) throw fault('JXL_INTERNAL', 'ans:writer');
    return bits;
  };
  write.measure = plans => (measured = prepare(plans)).bits;
  return write;
}
