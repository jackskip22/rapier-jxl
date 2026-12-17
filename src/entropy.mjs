import {jpegKernels} from './jpeg-kernels.mjs';
import {buildCode, uintConfig, hybridToken, writeHybrid, writeHistograms} from './prefix.mjs';
import {BitWriter, floorLog2, complete} from './bits.mjs';
import {unit, carried, stage, PASSED, journaling} from './step-journal.mjs';
import {populationBits} from './population-bits.mjs';
export {populationBits};

const CONFIGS = [uintConfig(0), uintConfig(1), uintConfig(2), uintConfig(3), uintConfig(4), uintConfig(4, 1, 1), uintConfig(4, 2, 0), uintConfig(4, 1, 2), uintConfig(5, 1, 1), uintConfig(2, 0, 1), uintConfig(3, 0, 1)];
export const ANS_CONFIGS = [...CONFIGS, uintConfig(3, 1, 0), uintConfig(4, 0, 1), uintConfig(4, 1, 0), uintConfig(4, 2, 1), uintConfig(5, 1, 0), uintConfig(5, 2, 0), uintConfig(5, 2, 1)];
const PHOTO_ANS_CONFIGS = [...ANS_CONFIGS, uintConfig(1, 1, 0), uintConfig(1, 0, 1), uintConfig(2, 1, 1), uintConfig(2, 2, 0),
  uintConfig(2, 0, 2), uintConfig(3, 1, 2), uintConfig(3, 2, 1), uintConfig(3, 3, 0), uintConfig(3, 0, 3), uintConfig(4, 0, 2), uintConfig(5), uintConfig(5, 0, 1)];
const CLUSTER_CONFIG = /* @__PURE__ */ uintConfig(4, 1, 1);
const MORE_TOKENS = /* @__PURE__ */ new Uint32Array(2048);
const MORE_CONFIGS = /* @__PURE__ */ (() => {
  const out = [];
  for (let split = 0; split <= 7; split++) for (let msb = 0; msb <= split; msb++) for (let lsb = 0; msb + lsb <= split; lsb++)
    if (!ANS_CONFIGS.some(c => c.split === split && c.msb === msb && c.lsb === lsb)) out.push(uintConfig(split, msb, lsb));
  return out;
})();

function histogramKey(tokens, length, raw) {
  let a = raw >>> 0, b = length;
  for (let i = 0; i < length; i++) { a = Math.imul(a ^ tokens[i], 0x9e3779b1); b = Math.imul(b + tokens[i], 0x85ebca77) ^ (a >>> 15); }
  return (a >>> 0) * 4294967296 + (b >>> 0);
}

export class TokenCounts {
  constructor(contexts, initialRows = 32) {
    this.contexts = contexts;
    this.totals = new Float64Array(contexts);
    this._used = 0;
    this._large = null;
    if (!((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_SMALL_HOST_COUNTS === false)) {
      this._slots = new Int32Array(contexts).fill(-1);
      this._slab = new Uint32Array(Math.min(contexts, Math.max(32, initialRows)) * 64);
      this._denseSmall = null;
      this._denseLarge = null;
    } else {
      this._slots = this._slab = null;
      this._denseSmall = new Uint32Array(contexts * 64);
      this._denseLarge = new Array(contexts).fill(null);
    }
  }
  get small() {
    if (!this._denseSmall) {
      const dense = new Uint32Array(this.contexts * 64);
      if (this._slots) {
        const slots = this._slots, slab = this._slab;
        for (let c = 0; c < this.contexts; c++) {
          const s = slots[c];
          if (s >= 0) dense.set(slab.subarray(s * 64, s * 64 + 64), c * 64);
        }
        this._slots = this._slab = null;
      }
      this._denseSmall = dense;
    }
    return this._denseSmall;
  }
  set small(value) { this._denseSmall = value; this._slots = this._slab = null; }
  get large() {
    if (!this._denseLarge) {
      const dense = new Array(this.contexts).fill(null);
      if (this._large) {
        for (const [c, map] of this._large) dense[c] = map;
        this._large = null;
      }
      this._denseLarge = dense;
    }
    return this._denseLarge;
  }
  set large(value) { this._denseLarge = value; this._large = null; }
  rowSlab() { return this._slots ? this._slab : (this._denseSmall ?? this.small); }
  rowAt(ctx) {
    if (!this._slots) return ctx * 64;
    const s = this._slots[ctx];
    return s >= 0 ? s * 64 : -1;
  }
  ensureRow(ctx) {
    if (!this._slots) return ctx * 64;
    let s = this._slots[ctx];
    if (s < 0) {
      s = this._used++;
      this._slots[ctx] = s;
      if ((s + 1) * 64 > this._slab.length) {
        const next = new Uint32Array(Math.max((s + 1) * 64, Math.min(this.contexts, Math.max(64, s * 2)) * 64));
        next.set(this._slab);
        this._slab = next;
      }
    }
    return s * 64;
  }
  largeAt(ctx) {
    if (this._denseLarge) return this._denseLarge[ctx];
    if (!this._slots && Object.prototype.hasOwnProperty.call(this, 'large')) return this.large[ctx];
    return this._large ? this._large.get(ctx) ?? null : null;
  }
  ensureLarge(ctx) {
    if (this._denseLarge) return this._denseLarge[ctx] || (this._denseLarge[ctx] = new Map());
    if (!this._slots && Object.prototype.hasOwnProperty.call(this, 'large')) return this.large[ctx] || (this.large[ctx] = new Map());
    if (!this._large) this._large = new Map();
    let map = this._large.get(ctx);
    if (!map) this._large.set(ctx, map = new Map());
    return map;
  }
  forEachLarge(fn) {
    const dense = this._denseLarge ?? (!this._slots && Object.prototype.hasOwnProperty.call(this, 'large') ? this.large : null);
    if (dense) {
      for (let c = 0; c < dense.length; c++) if (dense[c]) fn(dense[c], c);
      return;
    }
    if (!this._large || !this._large.size) return;
    const keys = Int32Array.from(this._large.keys()).sort();
    for (let i = 0; i < keys.length; i++) { const c = keys[i]; fn(this._large.get(c), c); }
  }
  addSmallCount(ctx, value, n) {
    if (!n) return;
    this.totals[ctx] += n;
    const slots = this._slots;
    if (!slots) { (this._denseSmall ?? this.small)[ctx * 64 + value] += n; return; }
    let s = slots[ctx];
    if (s < 0) s = this.ensureRow(ctx) >> 6;
    this._slab[(s << 6) + value] += n;
  }
  add(ctx, value) {
    this.totals[ctx]++;
    if (value < 64) {
      const slots = this._slots;
      if (!slots) { (this._denseSmall ?? this.small)[ctx * 64 + value]++; return; }
      let s = slots[ctx];
      if (s < 0) s = this.ensureRow(ctx) >> 6;
      this._slab[(s << 6) + value]++;
      return;
    }
    const map = this.ensureLarge(ctx);
    map.set(value, (map.get(value) || 0) + 1);
  }
  addTokens(ctxs, values, n) {
    const totals = this.totals;
    if (!this._slots) {
      const small = this.rowSlab();
      for (let i = 0; i < n; i++) {
        const ctx = ctxs[i], value = values[i];
        if (value < 64) { totals[ctx]++; small[ctx * 64 + value]++; } else this.add(ctx, value);
      }
      return;
    }
    const slots = this._slots;
    let slab = this._slab;
    for (let i = 0; i < n; i++) {
      const ctx = ctxs[i], value = values[i];
      if (value < 64) {
        totals[ctx]++;
        let s = slots[ctx];
        if (s < 0) { s = this.ensureRow(ctx) >> 6; slab = this._slab; }
        slab[(s << 6) + value]++;
      } else this.add(ctx, value);
    }
  }
  merge(other) {
    const hasOtherRow = typeof other.rowAt === 'function', oSlab = hasOtherRow ? other.rowSlab() : other.small;
    for (let ctx = 0; ctx < this.contexts; ctx++) {
      const tot = other.totals[ctx];
      if (!tot) continue;
      this.totals[ctx] += tot;
      const oOff = hasOtherRow ? other.rowAt(ctx) : ctx * 64;
      if (oOff >= 0) {
        let any = false;
        for (let v = 0; v < 64; v++) if (oSlab[oOff + v]) { any = true; break; }
        if (any) {
          const base = this.ensureRow(ctx), slab = this.rowSlab();
          for (let v = 0; v < 64; v++) slab[base + v] += oSlab[oOff + v];
        }
      }
      const oLarge = typeof other.largeAt === 'function' ? other.largeAt(ctx) : other.large[ctx];
      if (oLarge) {
        const map = this.ensureLarge(ctx);
        for (const [v, n] of oLarge) map.set(v, (map.get(v) || 0) + n);
      }
    }
  }
  tokens(contexts, config, size = 128) {
    const freqs = new Uint32Array(size), slab = this.rowSlab();
    for (const ctx of contexts) {
      const base = this.rowAt(ctx);
      if (base >= 0) for (let v = 0; v < 64; v++) if (slab[base + v]) freqs[hybridTokenOf(config, v)] += slab[base + v];
      const map = this.largeAt(ctx);
      if (map) for (const [v, n] of map) freqs[hybridTokenOf(config, v)] += n;
    }
    return freqs;
  }
  aggregate(contexts) {
    const result = new TokenCounts(1);
    const rBase = result.ensureRow(0), rSlab = result.rowSlab(), slab = this.rowSlab(), totals = this.totals;
    let sum = 0;
    for (let i = 0; i < contexts.length; i++) {
      const ctx = contexts[i], base = this.rowAt(ctx);
      sum += totals[ctx];
      if (base >= 0) for (let v = 0; v < 64; v++) rSlab[rBase + v] += slab[base + v];
      const lm = this.largeAt(ctx);
      if (lm) {
        const target = result.ensureLarge(0);
        for (const [v, n] of lm) target.set(v, (target.get(v) || 0) + n);
      }
    }
    result.totals[0] = sum;
    return result;
  }
  cost(contexts, config = CLUSTER_CONFIG) {
    return entropyBits(this.tokens(contexts, config)) + this.rawBits(contexts, config);
  }
  rawBits(contexts, config) {
    const slab = this.rowSlab();
    let bits = 0;
    for (const ctx of contexts) {
      const base = this.rowAt(ctx);
      if (base >= 0) for (let v = config.splitToken; v < 64; v++) if (slab[base + v]) bits += slab[base + v] * (floorLog2(v) - config.msb - config.lsb);
      const map = this.largeAt(ctx);
      if (map) for (const [v, n] of map) if (v >= config.splitToken) bits += n * (floorLog2(v) - config.msb - config.lsb);
    }
    return bits;
  }
}

const slots = [0, 0, 0];
function hybridTokenOf(config, value) { hybridToken(config, value, slots); return slots[0]; }
const CLUSTER_TOKEN_BELOW_64 = /* @__PURE__ */ Uint8Array.from({length: 64}, (_, v) => hybridTokenOf(CLUSTER_CONFIG, v));
const clusterTokenOf = v => v < 64 ? CLUSTER_TOKEN_BELOW_64[v] : hybridTokenOf(CLUSTER_CONFIG, v);

function entropyBits(freqs) {
  let total = 0, bits = 0;
  for (const f of freqs) if (f) { total += f; bits -= populationBits(f); }
  return bits + populationBits(total);
}

function mergedBits(a, b, last) {
  let total = 0, bits = 0;
  for (let s = 0; s < last; s++) { const n = a[s] + b[s]; if (n) { total += n; bits -= populationBits(n); } }
  return bits + populationBits(total);
}

const MERGED_SCRATCH = /* @__PURE__ */ new Uint32Array(64);
const LOADED = Symbol('loaded rows');

export function tokenCountsData(counts) {
  const {contexts, totals} = counts, list = [];
  if (typeof counts.forEachLarge === 'function') {
    counts.forEachLarge((map, ctx) => { list.push(ctx, map.size); for (const [v, n] of map) list.push(v, n); });
  } else {
    counts.large.forEach((map, ctx) => { if (map) { list.push(ctx, map.size); for (const [v, n] of map) list.push(v, n); } });
  }
  if (typeof counts.rowAt === 'function') {
    const slab = counts.rowSlab();
    let n = 0, gap = 0, most = 0;
    for (let c = 0, last = 0; c < contexts; c++) {
      const off = counts.rowAt(c);
      if (off < 0) continue;
      for (let v = 0; v < 64; v++) {
        const val = slab[off + v];
        if (val) { const i = c * 64 + v; n++; gap = Math.max(gap, i - last); last = i; if (val > most) most = val; }
      }
    }
    const gaps = gap < 65536, at = gaps ? new Uint16Array(n) : new Uint32Array(n), values = most < 65536 ? new Uint16Array(n) : new Uint32Array(n);
    for (let c = 0, j = 0, last = 0; c < contexts; c++) {
      const off = counts.rowAt(c);
      if (off < 0) continue;
      for (let v = 0; v < 64; v++) {
        const val = slab[off + v];
        if (val) { const i = c * 64 + v; at[j] = gaps ? i - last : i; values[j++] = val; last = i; }
      }
    }
    const whole = totals.every(t => t <= 0xffffffff);
    return {contexts, at, values, totals: whole ? Uint32Array.from(totals) : totals, large: Float64Array.from(list), ...(gaps && {gaps: true})};
  }
  const small = counts.small;
  let n = 0, gap = 0, most = 0;
  for (let i = 0, last = 0; i < small.length; i++) if (small[i]) { n++; gap = Math.max(gap, i - last); last = i; most = Math.max(most, small[i]); }
  const gaps = gap < 65536, at = gaps ? new Uint16Array(n) : new Uint32Array(n), values = most < 65536 ? new Uint16Array(n) : new Uint32Array(n);
  for (let i = 0, j = 0, last = 0; i < small.length; i++) if (small[i]) { at[j] = gaps ? i - last : i; values[j++] = small[i]; last = i; }
  const whole = totals.every(t => t <= 0xffffffff);
  return {contexts, at, values, totals: whole ? Uint32Array.from(totals) : totals, large: Float64Array.from(list), ...(gaps && {gaps: true})};
}
export function tokenCountsFrom({contexts, at, values, totals, large: list, gaps = false}) {
  const out = new TokenCounts(contexts);
  out.totals = totals instanceof Float64Array ? totals : Float64Array.from(totals);
  for (let j = 0, i = 0; j < at.length; j++) {
    i = gaps ? i + at[j] : at[j];
    const base = out.ensureRow(i >> 6);
    out.rowSlab()[base + (i & 63)] = values[j];
  }
  for (let i = 0; i < list.length;) {
    const map = out.ensureLarge(list[i]);
    for (let n = list[i + 1], j = i + 2; n > 0; n--, j += 2) map.set(list[j], list[j + 1]);
    i += 2 + 2 * list[i + 1];
  }
  return out;
}

function packClusters(clusters) {
  const n = clusters.length, ends = new Int32Array(n), fends = new Int32Array(n), bits = new Float64Array(n), last = new Int32Array(n), cost = new Float64Array(n);
  let members = 0, size = 0;
  clusters.forEach((c, i) => { members += c.contexts.length; size += c.freqs.length; ends[i] = members; fends[i] = size; bits[i] = c.bits; last[i] = c.last; cost[i] = c.cost; });
  const contexts = new Int32Array(members), freqs = new Uint32Array(size);
  clusters.forEach((c, i) => { contexts.set(c.contexts, i ? ends[i - 1] : 0); freqs.set(c.freqs, i ? fends[i - 1] : 0); });
  return {contexts, ends, freqs, fends, bits, last, cost};
}
const unpackClusters = ({contexts, ends, freqs, fends, bits, last, cost}) => Array.from(ends, (end, i) => ({
  contexts: Array.from(contexts.subarray(i ? ends[i - 1] : 0, end)), freqs: freqs.slice(i ? fends[i - 1] : 0, fends[i]), bits: bits[i], last: last[i], cost: cost[i]}));
function packContexts(contexts) {
  const ctx = new Int32Array(contexts.length), ends = new Int32Array(contexts.length);
  let size = 0;
  contexts.forEach((c, i) => { ctx[i] = c.ctx; size += c.sparse.length; ends[i] = size; });
  const runs = new Uint32Array(size);
  contexts.forEach((c, i) => runs.set(c.sparse, i ? ends[i - 1] : 0));
  return {ctx, ends, runs};
}
const unpackContexts = ({ctx, ends, runs}) => Array.from(ctx, (c, i) => ({ctx: c, sparse: Array.from(runs.subarray(i ? ends[i - 1] : 0, ends[i]))}));

function* refineClusters(clusters, contexts, maxClusters, symbolCosts, modelCost, passes = 2, switchCost = 0, kernel = null, numContexts = 8192, ready = () => {}, postMerge = 0, prepared = null) {
  const merges = yield* unit('merge', () => {
  ready(clusters);
  const length = clusters.length, merged = MERGED_SCRATCH;
  let remaining = length;
  if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) && kernel.mergeToStop && modelCost?.kernelTables) {
    const done = kernel.mergeToStop(length, maxClusters, CLUSTER_CONFIG.split, CLUSTER_CONFIG.msb, modelCost.kernelTables);
    const {count, pairs, rows, rowsBase, bits, bitsBase} = done;
    for (let m = 0; m < count; m++) {
      const left = pairs[2 * m], right = pairs[2 * m + 1], a = clusters[left], b = clusters[right];
      a.contexts.push(...b.contexts); a.last = Math.max(a.last, b.last);
      clusters[right] = null;
    }
    for (let i = 0; i < length; i++) if (clusters[i]) {
      const base = rowsBase + i * 64;
      clusters[i].freqs.set(rows.subarray(base, base + 64));
      clusters[i].bits = bits[bitsBase + i];
      clusters[i].cost = -1;
    }
    remaining -= count;
  } else {
    kernel.pairsInit(length);
    if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) && length > maxClusters && kernel.mergeDown) {
      const done = kernel.mergeDown(length, maxClusters);
      const {count, pairs, rows, rowsBase, bits, bitsBase} = done;
      for (let m = 0; m < count; m++) {
        const left = pairs[2 * m], right = pairs[2 * m + 1], a = clusters[left], b = clusters[right];
        a.contexts.push(...b.contexts); a.last = Math.max(a.last, b.last);
        clusters[right] = null;
      }
      for (let i = 0; i < length; i++) if (clusters[i]) {
        const base = rowsBase + i * 64;
        clusters[i].freqs.set(rows.subarray(base, base + 64));
        clusters[i].bits = bits[bitsBase + i];
        clusters[i].cost = -1;
      }
      remaining -= count;
    }
    for (; remaining > 1; remaining--) {
      const [left, right, entDelta] = kernel.pairMin(length);
      const a = clusters[left], b = clusters[right];
      let mCost = -1;
      if (remaining <= maxClusters) {
        let usedM = 0;
        for (let s = 0; s < 64; s++) { const v = a.freqs[s] + b.freqs[s]; merged[s] = v; if (v) usedM++; }
        if (a.cost < 0) a.cost = modelCost(a.freqs, CLUSTER_CONFIG);
        if (b.cost < 0) b.cost = modelCost(b.freqs, CLUSTER_CONFIG);
        if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) && (a.bits + b.bits + entDelta) * (1 - 1e-9) + minTokenHdr(usedM) + 5 >= a.cost + b.cost) break;
        mCost = modelCost(merged, CLUSTER_CONFIG);
        if (mCost >= a.cost + b.cost) break;
      }
      a.contexts.push(...b.contexts); a.last = Math.max(a.last, b.last);
      for (let s = 0; s < a.freqs.length; s++) a.freqs[s] += b.freqs[s];
      a.bits = entropyBits(a.freqs); a.cost = mCost; clusters[right] = null;
      kernel.row(left, a.freqs, a.bits); kernel.alive(right, false); kernel.pairsUpdate(length, left, right);
    }
  }
  clusters = clusters.filter(Boolean);
  return null;
  }, (typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) ? undefined : () => packClusters(clusters));
  if (!(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) && merges !== null) clusters = unpackClusters(merges);
  const assignments = new Int32Array(numContexts).fill(-1);
  clusters.forEach((cluster, i) => { for (const ctx of cluster.contexts) assignments[ctx] = i; });
  let flat = prepared?.flat ?? null;
  if (!flat) {
    const at = new Array(numContexts);
    for (const context of contexts) at[context.ctx] = context;
    const ordered = [];
    for (let ctx = 0; ctx < numContexts; ctx++) if (at[ctx]) ordered.push(at[ctx]);
    flat = kernel.flatten(ordered);
    if (prepared) prepared.flat = flat;
  }
  if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) && !journaling() && passes > 0 && kernel.assignMulti) {
    const {k: finalK, chosen, freqs} = kernel.assignMulti(flat, clusters, symbolCosts, switchCost, assignments, passes);
    const ctxs = flat.ctxs, n = ctxs.length, next = new Array(finalK);
    for (let i = 0; i < finalK; i++) next[i] = {contexts: [], freqs: postMerge > 0 ? freqs.slice(i << 6, (i + 1) << 6) : null, bits: 0, last: 0, cost: -1};
    for (let t = 0; t < n; t++) {
      const ctx = ctxs[t], ni = chosen[t];
      next[ni].contexts.push(ctx);
      assignments[ctx] = ni;
    }
    clusters = next;
  } else {
    const remapScratch = new Int32Array(256);
    for (let pass = 0; pass < passes; pass++) {
      let changed = false;
      const saved = yield* carried('pass', () => {
      const n = flat.ctxs.length, k = clusters.length;
      const res = kernel.assign(flat, clusters, symbolCosts, switchCost, assignments);
      changed = res.changed;
      const {chosen, freqs} = res, ctxs = flat.ctxs;
      const next = [];
      remapScratch.fill(-1, 0, k);
      for (let i = 0; i < k; i++) {
        let has = false;
        for (let s = 0, b = i << 6; s < 64; s++) if (freqs[b + s]) { has = true; break; }
        if (has) {
          remapScratch[i] = next.length;
          next.push({contexts: [], freqs: freqs.slice(i << 6, (i + 1) << 6), bits: 0, last: 0, cost: -1});
        }
      }
      for (let t = n - 1; t >= 0; t--) {
        const ctx = ctxs[t], ni = remapScratch[chosen[t]];
        next[ni].contexts.push(ctx);
        assignments[ctx] = ni;
      }
      clusters = next;
      return null;
      }, (typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) ? undefined : () => ({clusters: packClusters(clusters), assignments: assignments.slice(), changed}));
      if (saved === PASSED) continue;
      if (!(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) && saved !== null) { clusters = unpackClusters(saved.clusters); assignments.set(saved.assignments); changed = saved.changed; }
      if (!changed) break;
    }
  }
  if ((typeof __RAPIER_JXL_RECOMPRESS__ === 'undefined' || __RAPIER_JXL_RECOMPRESS__ === true) && postMerge > 0 && clusters.length > 1) {
    const post = yield* unit('post-merge', () => {
      const merged = MERGED_SCRATCH;
      for (const c of clusters) {
        c.last = c.freqs.findLastIndex(Boolean) + 1;
        c.bits = entropyBits(c.freqs);
        c.cost = modelCost(c.freqs, CLUSTER_CONFIG);
      }
      while (clusters.length > 1) {
        const candidates = [];
        for (let a = 0; a < clusters.length; a++) for (let b = a + 1; b < clusters.length; b++) {
          const ca = clusters[a], cb = clusters[b];
          const est = mergedBits(ca.freqs, cb.freqs, Math.max(ca.last, cb.last)) - ca.bits - cb.bits;
          if (est < 48) candidates.push([est, a, b]);
        }
        if (!candidates.length) break;
        candidates.sort((x, y) => x[0] - y[0]);
        let bestDelta = 0, bestA = -1, bestB = -1, bestCost = 0;
        for (const [, a, b] of candidates.slice(0, 8)) {
          const ca = clusters[a], cb = clusters[b];
          for (let s = 0; s < 64; s++) merged[s] = ca.freqs[s] + cb.freqs[s];
          const mCost = modelCost(merged, CLUSTER_CONFIG);
          const delta = mCost - ca.cost - cb.cost - postMerge;
          if (delta < bestDelta) { bestDelta = delta; bestA = a; bestB = b; bestCost = mCost; }
        }
        if (bestA < 0) break;
        const ca = clusters[bestA], cb = clusters[bestB];
        ca.contexts.push(...cb.contexts);
        ca.last = Math.max(ca.last, cb.last);
        for (let s = 0; s < 64; s++) ca.freqs[s] += cb.freqs[s];
        ca.bits = entropyBits(ca.freqs);
        ca.cost = bestCost;
        clusters.splice(bestB, 1);
      }
      return null;
    }, (typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) ? undefined : () => packClusters(clusters));
    if (!(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) && post !== null) clusters = unpackClusters(post);
  }
  return clusters;
}

const AGG_SMALL = /* @__PURE__ */ new Uint32Array(64);
let aggVals = /* @__PURE__ */ new Uint32Array(256), aggWts = /* @__PURE__ */ new Uint32Array(256), ctxScratch = /* @__PURE__ */ new Int32Array(256), rowOffScratch = /* @__PURE__ */ new Uint32Array(256);
let flatVals = /* @__PURE__ */ new Uint32Array(4096), flatWts = /* @__PURE__ */ new Uint32Array(4096);

const FROZEN_COUNTS = /* @__PURE__ */ new WeakSet();
export function freezeCounts(counts) { if (counts) FROZEN_COUNTS.add(counts); return counts; }
export const isFrozenCounts = counts => FROZEN_COUNTS.has(counts);
export const clusterTokenCounts = (counts, options, modelCost, symbolCosts, shapedCost) => complete(clusterTokenCountsSteps(counts, options, modelCost, symbolCosts, shapedCost));
export const clusterTokenCountsSteps = (counts, options, modelCost, symbolCosts, shapedCost, memo = null, minClusterCost = null, mapPricer = null) => stage('cluster', () => clusterSteps(counts, options, modelCost, symbolCosts, shapedCost, memo, minClusterCost, mapPricer));
const KERNEL_SEED_CHUNK = 768, HISTOGRAM_CHUNK = 16;
const popcnt32 = x => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
const minClusterHdr = u => u <= 0 ? 5 : u === 1 ? 6 : u <= 3 ? 16 : u === 4 ? 22 : u <= 6 ? 25 : 27 + floorLog2(u - 3) + floorLog2(u - 6);
const minTokenHdr = u => u <= 0 ? 5 : u === 1 ? 6 : u === 2 ? 22 : u === 3 ? 16 : u === 4 ? 22 : u === 5 ? 26 : u === 6 ? 25 : 27 + floorLog2(u - 3) + floorLog2(u - 6);
export const warmClustersOn = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_WARM_CLUSTERS === false);
function buildWarmClusters(seedMap, used, counts, prepared, maxClusters, newClusterCost) {
  const byId = new Map();
  const prepCtxs = prepared?.contexts?.length === used.length ? prepared.contexts : null;
  let sparseByCtx = null;
  const cSlots = prepCtxs ? null : (counts._slots ?? null);
  const hasRow = !prepCtxs && typeof counts.rowAt === 'function';
  const slab = prepCtxs ? null : (cSlots ? counts._slab : (hasRow ? counts.rowSlab() : counts.small));
  const cLargeMap = prepCtxs ? null : (counts._large ?? null);
  const cDenseLarge = prepCtxs ? null : (counts._denseLarge ?? (typeof counts.largeAt === 'function' ? null : counts.large));
  const addCtxTo = (freqs, ctx) => {
    if (sparseByCtx) {
      const sp = sparseByCtx[ctx];
      if (sp) for (let k = 0; k < sp.length; k += 2) freqs[sp[k]] += sp[k + 1];
      return;
    }
    const base = cSlots ? (cSlots[ctx] >= 0 ? cSlots[ctx] << 6 : -1) : ctx << 6;
    if (base >= 0) for (let v = 0; v < 64; v++) if (slab[base + v]) freqs[CLUSTER_TOKEN_BELOW_64[v]] += slab[base + v];
    const lm = cLargeMap ? cLargeMap.get(ctx) : cDenseLarge ? cDenseLarge[ctx] : null;
    if (lm) for (const [v, n] of lm) freqs[clusterTokenOf(v)] += n;
  };
  if (prepCtxs) sparseByCtx = new Array(counts.contexts);
  for (let i = 0; i < used.length; i++) {
    const ctx = used[i], cid = seedMap[ctx];
    let cl = byId.get(cid);
    if (!cl) byId.set(cid, cl = {contexts: [], freqs: new Uint32Array(64), bits: 0, last: 0, cost: -1});
    cl.contexts.push(ctx);
    if (prepCtxs) {
      const sp = prepCtxs[i].sparse;
      sparseByCtx[ctx] = sp;
      for (let k = 0; k < sp.length; k += 2) cl.freqs[sp[k]] += sp[k + 1];
    } else addCtxTo(cl.freqs, ctx);
  }
  const out = [...byId.values()];
  for (const cl of out) {
    cl.last = cl.freqs.findLastIndex(Boolean) + 1;
    cl.bits = entropyBits(cl.freqs);
  }
  if (prepared && out.length < maxClusters) {
    const ownByCtx = new Float64Array(counts.contexts);
    for (const ch of prepared.chunks) {
      for (let i = 0; i < ch.part.length; i++) ownByCtx[ch.part[i]] = ch.ownBits[i];
    }
    const splits = [];
    const singleFreq = sparseByCtx ? null : new Uint32Array(64), clPop = new Float64Array(64);
    for (let ci = 0; ci < out.length; ci++) {
      const cl = out[ci];
      if (cl.contexts.length <= 1) continue;
      const last = cl.last;
      let clTotal = 0, clNegPop = 0;
      for (let s = 0; s < last; s++) {
        const f = cl.freqs[s];
        if (f) { const p = populationBits(f); clPop[s] = p; clTotal += f; clNegPop -= p; }
        else clPop[s] = 0;
      }
      for (let m = 0; m < cl.contexts.length; m++) {
        const ctx = cl.contexts[m];
        if (counts.totals[ctx] < 32) continue;
        let remBits;
        if (sparseByCtx) {
          const sp = sparseByCtx[ctx];
          let remTotal = clTotal, delta = 0;
          for (let k = 0; k < sp.length; k += 2) {
            const s = sp[k], d = sp[k + 1], r = cl.freqs[s] - d;
            remTotal -= d;
            delta += clPop[s] - (r > 0 ? populationBits(r) : 0);
          }
          remBits = clNegPop + delta + populationBits(remTotal);
        } else {
          singleFreq.fill(0, 0, last);
          addCtxTo(singleFreq, ctx);
          let remTotal = 0;
          remBits = 0;
          for (let s = 0; s < last; s++) {
            const f = cl.freqs[s], d = singleFreq[s];
            if (d) { const r = f - d; if (r > 0) { remTotal += r; remBits -= populationBits(r); } }
            else if (f > 0) { remTotal += f; remBits -= clPop[s]; }
          }
          remBits += populationBits(remTotal);
        }
        const gain = cl.bits - (remBits + ownByCtx[ctx]);
        if (gain > newClusterCost * 0.5) splits.push({gain, ci, ctx});
      }
    }
    splits.sort((a, b) => b.gain - a.gain || a.ctx - b.ctx);
    const maxSplits = Math.min(16, maxClusters - out.length, splits.length);
    if (maxSplits > 0) {
      const moved = new Set();
      for (let si = 0; si < splits.length && moved.size < maxSplits; si++) {
        const {ci, ctx} = splits[si];
        const cl = out[ci];
        if (cl.contexts.length <= 1 || moved.has(ctx)) continue;
        moved.add(ctx);
        cl.contexts.splice(cl.contexts.indexOf(ctx), 1);
        const freqs = new Uint32Array(64);
        addCtxTo(freqs, ctx);
        for (let s = 0; s < 64; s++) cl.freqs[s] -= freqs[s];
        cl.last = cl.freqs.findLastIndex(Boolean) + 1;
        cl.bits = entropyBits(cl.freqs);
        cl.cost = -1;
        out.push({contexts: [ctx], freqs, bits: ownByCtx[ctx], last: freqs.findLastIndex(Boolean) + 1, cost: -1});
      }
    }
  }
  return out;
}
function* clusterSteps(counts, {maxClusters = 48, newClusterCost = 320, seeds: seedCap = 96, passes, switchCost, postMerge = 0, everyConfig = false, shapedMerge = false, headerAware = false, jpeg = null, kernels = null, warm = false, anchorRun = false, cutoffBits = Infinity} = {}, modelCost, symbolCosts, shapedCost, memo = null, minClusterCost = null, mapPricer = null) {
  passes ??= symbolCosts ? 4 : 2; switchCost ??= symbolCosts ? 4 : 0;
  const kernel = kernels ?? ((typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) ? null : jpegKernels());
  const useMemo = !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !!(memo && !journaling() && symbolCosts && kernel);
  const totals = counts.totals, size = counts.contexts, contexts = [];
  let used = useMemo && memo.prepared ? memo.prepared.used : null;
  if (!used) {
    let n = 0;
    for (let ctx = 0; ctx < size; ctx++) if (totals[ctx] > 0) n++;
    const keys = new Float64Array(n);
    for (let ctx = 0, i = 0; ctx < size; ctx++) if (totals[ctx] > 0) keys[i++] = ctx - totals[ctx] * size;
    keys.sort();
    used = new Array(n);
    for (let i = 0; i < n; i++) { const r = keys[i] % size; used[i] = r ? r + size : 0; }
  }
  let clusters = [];
  const seeds = symbolCosts ? Math.min(seedCap, maxClusters * 2) : maxClusters;
  const ready = list => { if (kernel && kernel[LOADED] !== list) { list.forEach((c, i) => kernel.row(i, c.freqs, c.bits)); kernel[LOADED] = list; } };
  const state = (typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) ? undefined : () => ({clusters: packClusters(clusters), contexts: packContexts(contexts)});
  const restore = (typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) ? () => {} : saved => {
    if (saved === null || saved === PASSED) return;
    clusters = unpackClusters(saved.clusters); contexts.length = 0; contexts.push(...unpackContexts(saved.contexts));
  };
  const warmActive = warm && !!(symbolCosts && kernel) && seedCap === 128 && warmClustersOn();
  if (warmActive && !memo) memo = {prepared: null, histCache: null};
  const isAnchorBudget = maxClusters === 64 && newClusterCost === 80 && switchCost === 5 && passes === 4 && !everyConfig && !shapedMerge && postMerge === 0;
  const anchorStage = (options, mc = null, mp = null) => stage('cluster-anchor', () => memo.anchorResult ? (function* () { return memo.anchorResult; })() : clusterSteps(counts, options, modelCost, symbolCosts, shapedCost, memo, mc, mp));
  const anchorOf = run => { if (run?.contextMap?.length === size && run?.histograms) { memo.anchorMap = run.contextMap; memo.anchorResult = run; } return run; };
  if (warmActive && isAnchorBudget && !anchorRun)
    return anchorOf(yield* anchorStage({maxClusters: maxClusters, newClusterCost: newClusterCost, seeds: seedCap, passes: passes, switchCost: switchCost, postMerge: postMerge, everyConfig: everyConfig, shapedMerge: shapedMerge, headerAware: headerAware, jpeg: jpeg, kernels: kernels, warm: warm, anchorRun: true, ...(cutoffBits < Infinity && !journaling() && {cutoffBits})}, !journaling() ? minClusterCost : null, !journaling() ? mapPricer : null));
  if (warmActive && !isAnchorBudget && used.length > 1 && (journaling() || memo.anchorMap?.length !== size))
    anchorOf(yield* anchorStage({maxClusters: 64, newClusterCost: 80, seeds: 128, switchCost: 5, headerAware: true, jpeg, kernels: kernel, warm: true, anchorRun: true}));
  let prepared = useMemo ? memo.prepared : null;
  let didWarmStart = false;
  if (warmActive && !isAnchorBudget && used.length > 1 && memo.anchorMap?.length === size) {
    if (!prepared) {
      const chunks = [];
      for (let from = 0; from < used.length; from += KERNEL_SEED_CHUNK) {
        const part = used.slice(from, from + KERNEL_SEED_CHUNK);
        const seeded = kernel.seedAll(part, counts, clusterTokenOf, 1, 1e18, []);
        const {runs, offsets, ownBits} = seeded;
        chunks.push({part, runs, offsets, ownBits});
        for (let t = 0; t < part.length; t++) contexts.push({ctx: part[t], sparse: runs.subarray(2 * offsets[t], 2 * offsets[t + 1])});
      }
      prepared = memo.prepared = {used, chunks, contexts, flat: null};
    }
    clusters = buildWarmClusters(memo.anchorMap, used, counts, prepared, maxClusters, newClusterCost);
    didWarmStart = true;
    if (typeof __RAPIER_JXL_PROBES__ === 'undefined' && globalThis.__JXL_TRACE) globalThis.__JXL_TRACE.counts.clusterWarmRuns = (globalThis.__JXL_TRACE.counts.clusterWarmRuns || 0) + 1;
  }
  if (!didWarmStart && prepared && used.length) {
    for (const c of prepared.chunks) { ready(clusters); clusters = kernel[LOADED] = kernel.seedSparse(c.part, c.runs, c.offsets, c.ownBits, seeds, newClusterCost / 2, clusters); }
  } else if (!didWarmStart && used.length) {
    const chunks = useMemo ? [] : null;
    for (let from = 0; from < used.length; from += KERNEL_SEED_CHUNK) restore(yield* carried('seeds', () => {
      ready(clusters);
      const part = used.slice(from, from + KERNEL_SEED_CHUNK), seeded = kernel.seedAll(part, counts, clusterTokenOf, seeds, newClusterCost / (symbolCosts ? 2 : 1), clusters);
      clusters = kernel[LOADED] = seeded.clusters;
      if (symbolCosts) {
        const {runs, offsets, ownBits} = seeded;
        if (chunks) chunks.push({part, runs, offsets, ownBits});
        for (let t = 0; t < part.length; t++) contexts.push({ctx: part[t], sparse: runs.subarray(2 * offsets[t], 2 * offsets[t + 1])});
      }
      return null;
    }, state));
    if (chunks) prepared = memo.prepared = {used, chunks, contexts, flat: null};
  }
  const effPasses = didWarmStart ? Math.min(passes, 3) : passes;
  if (symbolCosts && clusters.length > 1) clusters = yield* refineClusters(clusters, prepared ? prepared.contexts : contexts, maxClusters, symbolCosts, shapedMerge && shapedCost ? shapedCost : modelCost, effPasses, switchCost, kernel, counts.contexts, ready, postMerge, prepared);
  if (!clusters.length) clusters.push({contexts: [], freqs: new Uint32Array(64), bits: 0, last: 0, cost: -1});
  const histCache = useMemo && modelCost?.kernelTables ? (memo.histCache ||= new Map()) : null;
  const mTag = (everyConfig ? 1 : 0) | (seedCap === 128 ? 2 : 0) | (shapedCost ? 4 : 0) | (jpeg ? 8 : 0) | (headerAware ? 16 : 0) | (jpeg && shapedMerge ? 32 : 0);
  const cSlots = counts._slots ?? null, hasRow = typeof counts.rowAt === 'function', slab = cSlots ? counts._slab : (hasRow ? counts.rowSlab() : counts.small);
  const cLargeMap = counts._large ?? null, cDenseLarge = counts._denseLarge ?? (typeof counts.largeAt === 'function' ? null : counts.large);
  const slabLen = cSlots ? counts._used << 6 : slab.length;
  let totalRows = 0;
  for (let i = 0; i < clusters.length; i++) totalRows += clusters[i].contexts.length;
  const useKernelSum = !!(kernel?.sumRows64 && totalRows >= 32 && (kernel.hasSlab?.(slab, slabLen) || totalRows * 128 >= slabLen));
  const lookupHist = cList => {
    if (!histCache || !cList.length) return {hit: null, hKey: 0, hSorted: null};
    const n = cList.length;
    let sorted = !(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true);
    if (sorted) for (let i = 1; i < n; i++) if (cList[i] < cList[i - 1]) { sorted = false; break; }
    let hSorted = cList;
    if (!sorted) {
      if (ctxScratch.length < n) ctxScratch = new Int32Array(Math.max(n, ctxScratch.length * 2));
      hSorted = ctxScratch.subarray(0, n);
      for (let i = 0; i < n; i++) hSorted[i] = cList[i];
      hSorted.sort();
    }
    const hKey = histogramKey(hSorted, n, mTag), hit = histCache.get(hKey);
    if (hit && hit.mTag === mTag && hit.ctxs.length === n) {
      let eq = true;
      for (let i = 0; i < n; i++) if (hit.ctxs[i] !== hSorted[i]) { eq = false; break; }
      if (eq) return {hit: hit.result, hKey, hSorted: null};
    }
    return {hit: null, hKey, hSorted: sorted ? Int32Array.from(cList) : hSorted};
  };
  const aggregateRows = cList => {
    let smallRow = AGG_SMALL, largeMap = null;
    if (cList.length === 1) {
      const ctx = cList[0], base = cSlots ? (cSlots[ctx] >= 0 ? cSlots[ctx] << 6 : -1) : ctx << 6;
      smallRow = base >= 0 ? slab.subarray(base, base + 64) : (AGG_SMALL.fill(0), AGG_SMALL);
      largeMap = (cLargeMap ? cLargeMap.get(ctx) : cDenseLarge ? cDenseLarge[ctx] : null) || null;
    } else {
      let rCount = 0;
      if (rowOffScratch.length < cList.length) rowOffScratch = new Uint32Array(Math.max(cList.length, rowOffScratch.length * 2));
      for (let i = 0; i < cList.length; i++) {
        const ctx = cList[i], base = cSlots ? (cSlots[ctx] >= 0 ? cSlots[ctx] << 6 : -1) : ctx << 6;
        if (base >= 0) rowOffScratch[rCount++] = base;
        const lm = cLargeMap ? cLargeMap.get(ctx) : cDenseLarge ? cDenseLarge[ctx] : null;
        if (lm) { largeMap ||= new Map(); for (const [v, n] of lm) largeMap.set(v, (largeMap.get(v) || 0) + n); }
      }
      if (useKernelSum && rCount >= 4) kernel.sumRows64(slab, slabLen, rowOffScratch, rCount, AGG_SMALL);
      else {
        AGG_SMALL.fill(0);
        for (let i = 0; i < rCount; i++) { const base = rowOffScratch[i]; for (let v = 0; v < 64; v++) AGG_SMALL[v] += slab[base + v]; }
      }
    }
    return {smallRow, largeMap};
  };
  const priceValues = (values, weights, top, hKey, hSorted) => {
    let config = CONFIGS[0], bestCost = Infinity, freqs, extra;
    const priced = [];
    const saveHit = r => (histCache && hSorted && histCache.size < 2048 && histCache.set(hKey, {mTag, ctxs: hSorted instanceof Int32Array ? hSorted.slice() : hSorted, result: r}), r);
    const ansList = jpeg ? (top < (1 << 14) ? jpeg.configs : PHOTO_ANS_CONFIGS) : seedCap === 128 ? PHOTO_ANS_CONFIGS : ANS_CONFIGS;
    const priced0 = kernel?.priceConfigs && modelCost?.kernelTables && !everyConfig && top < (1 << 17) ? kernel.priceConfigs(values, weights, ansList, modelCost.kernelTables) : null;
    if (priced0 && !(jpeg && top >= 128)) return saveHit({config: ansList[priced0.index], freqs: priced0.tokens, extra: priced0.raw});
    if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && everyConfig && kernel?.priceEvery && modelCost?.kernelTables && top < (1 << 17)) {
      for (const p of kernel.priceEvery(values, weights, ansList, MORE_CONFIGS, top, modelCost.kernelTables)) {
        if (bestCost < Infinity) {
          const toks = p.tokens;
          let tot = 0, ent = 0, usedTok = 0;
          for (let s = 0; s < toks.length; s++) { const f = toks[s]; if (f) { tot += f; ent -= populationBits(f); usedTok++; } }
          if (tot > 1) ent += populationBits(tot);
          if (p.raw + ent * (1 - 1e-9) + minTokenHdr(usedTok) >= bestCost) continue;
        }
        const cost = p.raw + shapedCost(p.tokens, p.candidate);
        if (cost < bestCost) { bestCost = cost; config = p.candidate; freqs = p.tokens; extra = p.raw; }
      }
      return saveHit({config, freqs, extra});
    }
    const length = values.length, exponents = new Int32Array(length), mantissas = new Int32Array(length);
    for (let i = 0; i < length; i++) { const v = values[i]; if (v) { exponents[i] = floorLog2(v); mantissas[i] = v - (1 << exponents[i]); } }
    const split = (candidate, tokens) => {
      const {split, msb, lsb, splitToken} = candidate, both = msb + lsb, low = (1 << lsb) - 1;
      let raw = 0, last = 0;
      for (let i = 0; i < length; i++) {
        const v = values[i], w = weights[i];
        let token = v;
        if (v >= splitToken) {
          const n = exponents[i], m = mantissas[i];
          token = splitToken + (((n - split) << both) | ((m >> (n - msb)) << lsb) | (m & low));
          raw += w * (n - both);
        }
        tokens[token] += w;
        if (token > last) last = token;
      }
      return [raw, last];
    };
    if (priced0) return saveHit(jpeg.high({config: ansList[priced0.index], freqs: priced0.tokens, extra: priced0.raw, cost: priced0.cost}, top, split, modelCost, shapedMerge && shapedCost));
    for (const candidate of modelCost ? ansList : CONFIGS) {
      const widest = top >= candidate.splitToken ? candidate.splitToken + (((floorLog2(top) - candidate.split) << (candidate.msb + candidate.lsb)) | ((1 << (candidate.msb + candidate.lsb)) - 1)) + 1 : 0;
      const tokens = new Uint32Array(Math.max(128, widest)), [raw] = split(candidate, tokens);
      const cost = raw + (modelCost ? modelCost(tokens, candidate) : entropyBits(tokens) + candidate.split * 18 + (candidate.msb + candidate.lsb) * 28);
      if (everyConfig) priced.push({candidate, tokens, raw, cost});
      if (cost < bestCost) { bestCost = cost; config = candidate; freqs = tokens; extra = raw; }
    }
    if (everyConfig) {
      const usual = priced.find(p => p.candidate === config);
      const more = [], seen = new Set(priced.map(p => histogramKey(p.tokens, p.tokens.findLastIndex(Boolean) + 1, p.raw)));
      let largest = 0, direct = false;
      for (const v of values) if (v > largest) largest = v;
      for (const candidate of MORE_CONFIGS) {
        if (candidate.splitToken > largest) { if (direct) continue; direct = true; }
        const tokens = MORE_TOKENS, [raw, last] = split(candidate, tokens);
        const key = last > 255 ? 0 : histogramKey(tokens, last + 1, raw);
        if (last > 255 || seen.has(key)) { tokens.fill(0, 0, last + 1); continue; }
        seen.add(key);
        const used = tokens.slice(0, last + 1);
        tokens.fill(0, 0, last + 1);
        more.push({candidate, tokens: used, raw, rough: raw + entropyBits(used)});
      }
      more.sort((a, b) => a.rough - b.rough);
      for (const p of more.slice(0, 6)) { p.cost = p.raw + modelCost(p.tokens, p.candidate); priced.push(p); }
      const finalists = priced.sort((a, b) => a.cost - b.cost).slice(0, 4);
      if (!finalists.includes(usual)) finalists.push(usual);
      bestCost = Infinity;
      for (const p of finalists) {
        const cost = p.raw + shapedCost(p.tokens, p.candidate);
        if (cost < bestCost) { bestCost = cost; config = p.candidate; freqs = p.tokens; extra = p.raw; }
      }
    }
    return saveHit({config, freqs, extra});
  };
  const chosen = [];
  if (!journaling() && cutoffBits < Infinity && symbolCosts && minClusterCost) {
    const kLen = clusters.length;
    const contextMap = new Uint8Array(counts.contexts);
    for (let index = 0; index < kLen; index++) {
      const cList = clusters[index].contexts;
      for (let j = 0; j < cList.length; j++) contextMap[cList[j]] = index;
    }
    let first = 0;
    while (first < counts.contexts && !counts.totals[first]) first++;
    for (let ctx = 0; ctx < counts.contexts; ctx++) if (!counts.totals[ctx]) contextMap[ctx] = ctx < first ? contextMap[first] : contextMap[ctx - 1];
    const order = new Int16Array(kLen).fill(-1);
    let nextId = 0;
    for (let ctx = 0; ctx < contextMap.length; ctx++) { const id = contextMap[ctx]; if (order[id] < 0) order[id] = nextId++; }
    for (let id = 0; id < kLen; id++) if (order[id] < 0) order[id] = nextId++;
    const orderedClusters = new Array(kLen);
    for (let id = 0; id < kLen; id++) orderedClusters[order[id]] = clusters[id];
    for (let ctx = 0; ctx < contextMap.length; ctx++) contextMap[ctx] = order[contextMap[ctx]];
    clusters = orderedClusters;
    if (warmActive && isAnchorBudget && anchorRun && memo && contextMap.length === size) memo.anchorMap = contextMap;
    const cached = new Array(kLen), offs = new Int32Array(kLen + 1), tops = new Uint32Array(kLen), clusterLb = new Float64Array(kLen);
    const keys = histCache ? new Float64Array(kLen) : null, savedCtxs = histCache ? new Array(kLen) : null;
    let lb = 36, fAt = 0;
    for (let i = 0; i < kLen; i++) {
      offs[i] = fAt;
      const cList = clusters[i].contexts, {hit, hKey, hSorted} = lookupHist(cList);
      if (hit) {
        cached[i] = hit;
        const cMin = minClusterCost(hit) * (1 - 1e-9);
        clusterLb[i] = cMin; lb += cMin;
        if (lb > cutoffBits) return {abortedLb: lb};
        continue;
      }
      if (histCache && hSorted) { keys[i] = hKey; savedCtxs[i] = hSorted.slice(); }
      const {smallRow, largeMap} = aggregateRows(cList);
      const need = fAt + 64 + (largeMap ? largeMap.size : 0);
      if (flatVals.length < need) {
        const nextCap = Math.max(need, flatVals.length * 2);
        const nv = new Uint32Array(nextCap), nw = new Uint32Array(nextCap);
        nv.set(flatVals.subarray(0, fAt)); nw.set(flatWts.subarray(0, fAt));
        flatVals = nv; flatWts = nw;
      }
      let top = 0, tot = 0, sub = 0, clsMask = 0;
      for (let v = 0; v < 64; v++) {
        const w = smallRow[v];
        if (w) { flatVals[fAt] = v; flatWts[fAt++] = w; top = v; tot += w; sub += populationBits(w); clsMask |= v ? (1 << (32 - Math.clz32(v))) : 1; }
      }
      if (largeMap) for (const [v, w] of largeMap) {
        flatVals[fAt] = v; flatWts[fAt++] = w; if (v > top) top = v; tot += w; sub += populationBits(w); clsMask |= 1 << Math.min(30, 32 - Math.clz32(v));
      }
      tops[i] = top;
      const minHdr = minClusterHdr(popcnt32(clsMask));
      const hMin = (tot > 1 ? populationBits(tot) - sub : 0) * (1 - 1e-9) + minHdr;
      clusterLb[i] = hMin; lb += hMin;
      if (lb > cutoffBits) return {abortedLb: lb};
    }
    offs[kLen] = fAt;
    let mapRes = null, mapBits = 0;
    if (mapPricer) {
      mapRes = mapPricer(contextMap, lb);
      if (mapRes?.abortedEntryLb !== undefined) return {abortedEntryLb: mapRes.abortedEntryLb};
      mapBits = mapRes?.mapBits ?? 0;
    }
    const uncached = [];
    chosen.length = kLen;
    for (let i = 0; i < kLen; i++) {
      if (cached[i]) chosen[i] = cached[i];
      else uncached.push(i);
    }
    if (uncached.length > 1) uncached.sort((a, b) => (offs[b + 1] - offs[b]) - (offs[a + 1] - offs[a]) || a - b);
    for (let u = 0; u < uncached.length; u++) {
      const i = uncached[u];
      const res = priceValues(flatVals.subarray(offs[i], offs[i + 1]), flatWts.subarray(offs[i], offs[i + 1]), tops[i], keys ? keys[i] : 0, savedCtxs ? savedCtxs[i] : null);
      chosen[i] = res;
      const actualMin = minClusterCost(res) * (1 - 1e-9);
      const delta = actualMin - clusterLb[i];
      if (delta > 0) {
        lb += delta;
        if (lb > cutoffBits) return {abortedLb: lb};
        if (mapBits > 0 && lb + mapBits > cutoffBits) return {abortedEntryLb: lb + mapBits};
      }
    }
    return {contextMap, histograms: chosen, prebuiltMap: mapRes};
  } else for (let from = 0; from < clusters.length; from += HISTOGRAM_CHUNK)
    chosen.push(...yield* unit('histogram-prices', () => clusters.slice(from, from + HISTOGRAM_CHUNK).map(cluster => {
    const cList = cluster.contexts, {hit, hKey, hSorted} = lookupHist(cList);
    if (hit) return hit;
    const {smallRow, largeMap} = aggregateRows(cList);
    let vLen = 0, top = 0;
    const need = 64 + (largeMap ? largeMap.size : 0);
    if (aggVals.length < need) { aggVals = new Uint32Array(need * 2); aggWts = new Uint32Array(need * 2); }
    for (let v = 0; v < 64; v++) if (smallRow[v]) { aggVals[vLen] = v; aggWts[vLen++] = smallRow[v]; top = v; }
    if (largeMap) for (const [v, n] of largeMap) { aggVals[vLen] = v; aggWts[vLen++] = n; if (v > top) top = v; }
    return priceValues(aggVals.subarray(0, vLen), aggWts.subarray(0, vLen), top, hKey, hSorted);
  })));
  return yield* unit('histograms', () => {
  const contextMap = new Uint8Array(counts.contexts), histograms = chosen;
  clusters.forEach((cluster, index) => { for (const ctx of cluster.contexts) contextMap[ctx] = index; });
  if (symbolCosts) {
    let first = 0;
    while (first < counts.contexts && !counts.totals[first]) first++;
    for (let ctx = 0; ctx < counts.contexts; ctx++) if (!counts.totals[ctx]) contextMap[ctx] = ctx < first ? contextMap[first] : contextMap[ctx - 1];
    const order = new Int16Array(histograms.length).fill(-1);
    let next = 0;
    for (const id of contextMap) if (order[id] < 0) order[id] = next++;
    for (let id = 0; id < order.length; id++) if (order[id] < 0) order[id] = next++;
    const renumbered = new Array(histograms.length);
    histograms.forEach((h, id) => { renumbered[order[id]] = h; });
    for (let ctx = 0; ctx < contextMap.length; ctx++) contextMap[ctx] = order[contextMap[ctx]];
    return {contextMap, histograms: renumbered};
  }
  for (let left = 0; left + 1 < counts.contexts;) {
    if (!counts.totals[left]) { left++; continue; }
    let right = left + 1;
    while (right < counts.contexts && !counts.totals[right]) right++;
    if (right < counts.contexts && contextMap[left] === contextMap[right]) contextMap.fill(contextMap[left], left + 1, right);
    left = right;
  }
  return {contextMap, histograms};
  });
}

export function prefixGroupWriter({contextMap, histograms}) {
  const token = [0, 0, 0], lengths = new Int8Array(histograms.length * 64), bits = new Int32Array(histograms.length * 64);
  histograms.forEach(({code, config}, h) => {
    for (let v = 0; v < 64; v++) {
      hybridToken(config, v, token);
      const n = code.lengths[token[0]], total = n + token[1], at = h * 64 + v;
      if (n === undefined || total > 24) { lengths[at] = -1; continue; }
      lengths[at] = total; bits[at] = code.codes[token[0]] | token[2] << n;
    }
  });
  const write = (w, ctx, value) => {
    const h = contextMap[ctx];
    if (value >= 0 && value < 64) { const at = h * 64 + value, n = lengths[at]; if (n >= 0) { w.write(n, bits[at]); return; } }
    const histogram = histograms[h];
    writeHybrid(w, histogram.code, histogram.config, value);
  };
  return {write, writeTokens(w, ctxs, values, n) {
    for (let i = 0; i < n; i++) {
      const h = contextMap[ctxs[i]], value = values[i];
      if (value >= 0 && value < 64) {
        const at = h * 64 + value, length = lengths[at];
        if (length >= 0) { w.write(length, bits[at]); continue; }
      }
      const histogram = histograms[h];
      writeHybrid(w, histogram.code, histogram.config, value);
    }
  }};
}

function tokenCoding(counts, options) {
  const {contextMap, histograms} = clusterTokenCounts(counts, options);
  let bits = 0;
  for (const histogram of histograms) {
    const {freqs, extra} = histogram, code = histogram.code = buildCode(freqs);
    bits += extra;
    for (let s = 0; s < freqs.length; s++) if (freqs[s]) bits += freqs[s] * code.lengths[s];
  }
  const header = new BitWriter();
  writeHistograms(header, {contextMap, histograms});
  bits += header.bitLength;
  const model = {kind: 'prefix', contextMap, histograms: histograms.map(({config, code}) => ({config, code}))};
  const bare = typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true;
  const {write, writeTokens} = bare ? {} : prefixGroupWriter(model), writeFilled = bare ? undefined : (options?.kernels?.prefixFilled?.(model) || undefined);
  return {contextMap, histograms, model, write, writeTokens, writeFilled, bits, header, writeHistograms: w => w.append(header)};
}
export const buildTokenCoding = /* @__PURE__ */ Object.assign(tokenCoding, {steps: function* (input, options) {
  const made = yield* unit('prefix-coding', () => tokenCoding(typeof input === 'function' ? input() : input, options),
    ({model, bits, header}) => ({contextMap: model.contextMap, histograms: model.histograms, bits, header: {...header, bytes: header.bytes.slice(0, header.at + 1)}}));
  if (made.writeHistograms) return made;
  const {contextMap, histograms, bits} = made, model = {kind: 'prefix', contextMap, histograms}, header = Object.assign(new BitWriter(0), made.header);
  const bare = typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true;
  const {write, writeTokens} = bare ? {} : prefixGroupWriter(model), writeFilled = bare ? undefined : (options?.kernels?.prefixFilled?.(model) || undefined);
  return {contextMap, histograms, model, write, writeTokens, writeFilled, bits, header, writeHistograms: w => w.append(header)};
}});
