// SPDX-License-Identifier: MIT
import {offloading as _e8Offloading, offloadWorkers as _e8OffloadWorkers} from './offload.mjs';
import {serializePackedPicture as _serializePacked} from './packed-payload.mjs';
import {complete} from './bits.mjs';
import {TRANSFORMS, naturalOrder} from './vardct-strategies.mjs';
import {zeroDensityContext} from './vardct.mjs';
import {strategyAnsSteps} from './coefficient-ans.mjs';
import {prepareCoefficientOrders, COEFFICIENT_ORDER_BUCKETS} from './coefficient-orders.mjs';
import {populationBits} from './population-bits.mjs';
import {VB_ZD, VB_TOKENS, token, vbPackSigned} from './varblock-core.mjs';
import {journaling, unit} from './step-journal.mjs';
import {COEFF_NUM_NONZERO_CONTEXT, COEFF_FREQ_CONTEXT} from './dct8-contexts.mjs';
import {priceOrderHeaderBits} from './coefficient-orders.mjs';

const ORDER_BUCKET = /* @__PURE__ */ TRANSFORMS.map(t => COEFFICIENT_ORDER_BUCKETS.find(b => b.strategies.includes(t.name)));
const LEARNED_COUNTS = new WeakMap(), LEARNED_ORDERS = new WeakMap(), OPTIMAL_ORDERS = new WeakMap();
export const seedLearnedOrderCounts = (image, byBucket) => { LEARNED_COUNTS.set(image.strategyData, byBucket); LEARNED_ORDERS.delete(image.strategyData); };
export function learnedOrders(image) {
  const key = image.strategyData;
  if (key && LEARNED_ORDERS.has(key)) return LEARNED_ORDERS.get(key);
  let out, counts;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    out = ordersFromCounts(LEARNED_COUNTS.get(key) ?? learnedOrderCounts(allBlocks(image.strategyData)));
  } else {
    counts = key ? LEARNED_COUNTS.get(key) : null;
    if (!counts) {
    counts = learnedOrderCounts(allBlocks(image.strategyData));
    if (key) LEARNED_COUNTS.set(key, counts);
  }
    out = ordersFromCounts(counts);
  }
  if (key) LEARNED_ORDERS.set(key, out);
  return out;
}
export function learnedOrderCounts(blocks, byBucket = new Array(COEFFICIENT_ORDER_BUCKETS.length)) {
  for (const block of blocks) {
    const bucket = ORDER_BUCKET[block.id];
    if (!bucket || bucket.id === 1) continue;
    let c3 = byBucket[bucket.id];
    if (!c3) byBucket[bucket.id] = c3 = [new Uint32Array(block.size), new Uint32Array(block.size), new Uint32Array(block.size)];
    const {area, size, order, coeffs} = block;
    for (let c = 0; c < 3; c++) {
      const plane = coeffs[c], n = c3[c];
      for (let k = area; k < size; k++) if (plane[order[k]]) n[k]++;
    }
  }
  return byBucket;
}
let SORT_KEYS = /* @__PURE__ */ new Float64Array(4096);
function rankRest(n, skip, size, sh) {
  const len = size - skip;
  if (SORT_KEYS.length < len) SORT_KEYS = new Float64Array(Math.max(len, SORT_KEYS.length * 2));
  const keys = SORT_KEYS.subarray(0, len);
  for (let i = 0; i < len; i++) keys[i] = (0x7fffffff - (n[i + skip] >>> sh)) * size + (i + skip);
  keys.sort();
  const rest = new Int32Array(len);
  for (let i = 0; i < len; i++) rest[i] = keys[i] % size;
  return rest;
}
function ordersFromCounts(byBucket) {
  const value = {};
  for (let id = 0; id < byBucket.length; id++) {
    const c3 = byBucket[id];
    if (!c3) continue;
    const bucket = COEFFICIENT_ORDER_BUCKETS[id], skip = bucket.lowFrequencyCount, size = c3[0].length;
    value[bucket.name] = c3.map((n) => {
      let rest, out;
      if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
        rest = Array.from({length: size - skip}, (_, i) => i + skip).sort((a, b) => (n[b] >>> 2) - (n[a] >>> 2) || a - b);
        return [...Array.from({length: skip}, (_, i) => i), ...rest];
      } else {
        rest = rankRest(n, skip, size, 2), out = new Array(size);
        for (let i = 0; i < skip; i++) out[i] = i;
        for (let i = 0; i < rest.length; i++) out[skip + i] = rest[i];
        return out;
      }
    });
  }
  return prepareCoefficientOrders(value, 1);
}

export function encodeStrategyImage(image, orders = true, effort = 7) {
  return complete(encodeStrategyImageSteps(image, orders, effort));
}
export function optimalLearnedOrders(image) {
  const sdKey = image.strategyData;
  if (sdKey && OPTIMAL_ORDERS.has(sdKey)) return OPTIMAL_ORDERS.get(sdKey);
  const out = preparedOrders(optimalOrderValue(image));
  if (sdKey) OPTIMAL_ORDERS.set(sdKey, out);
  return out;
}
const preparedOrders = value => value && Object.keys(value).length
  ? prepareCoefficientOrders(Object.fromEntries(Object.entries(value).map(([name, perms]) => [name, perms.map(p => p && Array.from(p))])), 1) : null;
function* allBlocks(strategyData) {
  if (!strategyData.packed) { yield* strategyData.blocks; return; }
  for (let g = 0; g < strategyData.groups.length; g++) yield* strategyData.groups[g];
}
const NZ_CTX_128 = /* @__PURE__ */ Int32Array.from(COEFF_NUM_NONZERO_CONTEXT, v => v * 128);
const FREQ_CTX_128 = /* @__PURE__ */ Int32Array.from(COEFF_FREQ_CONTEXT, v => v * 128);
let TOK_SCRATCH = /* @__PURE__ */ new Uint8Array(4096);
const OPT_FREQ_POOL = /* @__PURE__ */ [];

const OPT_MASK_WORDS = (VB_ZD + 31) >>> 5;
function acquireOptFreq(pool, idx) {
  if (!pool) return {freq: new Uint32Array(VB_ZD * VB_TOKENS), mask: new Uint32Array(OPT_MASK_WORDS)};
  let slot = pool[idx];
  if (!slot) pool[idx] = slot = {freq: new Uint32Array(VB_ZD * VB_TOKENS), mask: new Uint32Array(OPT_MASK_WORDS)};
  else {
    const {freq, mask} = slot;
    for (let w = 0; w < OPT_MASK_WORDS; w++) {
      let m = mask[w];
      if (!m) continue;
      mask[w] = 0;
      const base = w << 5;
      while (m) {
        const bit = 31 - Math.clz32(m & -m);
        m &= m - 1;
        const off = (base + bit) << 6;
        freq.fill(0, off, off + VB_TOKENS);
      }
    }
  }
  return slot;
}

function optimalOrderValue(image) {
  let byBucket, seeded, fromSeed, need;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    byBucket = new Map(), seeded = LEARNED_COUNTS.get(image.strategyData), fromSeed = !!(seeded && image.strategyData?.blocks);
    for (const block of allBlocks(image.strategyData)) {
    const bucket = ORDER_BUCKET[block.id];
    if (!bucket || bucket.name === 'small' || (fromSeed && byBucket.has(bucket.name))) continue;
    const c3 = fromSeed ? seeded[bucket.id] : null;
    if (fromSeed && !c3) continue;
    let entry = byBucket.get(bucket.name);
    if (!entry) byBucket.set(bucket.name, entry = {bucket, nat: block.order ?? naturalOrder(block.bw, block.bh), counts: c3 ?? [0, 1, 2].map(() => new Float64Array(block.size)), candidates: [[], [], []]});
    if (fromSeed) continue;
    const {area, size, order} = block;
    for (let c = 0; c < 3; c++) { const plane = block.coeffs[c], n = entry.counts[c]; for (let k = area; k < size; k++) if (plane[order[k]]) n[k]++; }
  }
    if (!addOrderCandidates(byBucket)) return {};
  } else {
    byBucket = new Map(), seeded = LEARNED_COUNTS.get(image.strategyData), fromSeed = !!seeded;
    need = 0;
    if (fromSeed) {
    for (let id = 0; id < seeded.length; id++) {
      const b = COEFFICIENT_ORDER_BUCKETS[id];
      if (seeded[id] && b && b.name !== 'small') need++;
    }
  }
    for (const block of allBlocks(image.strategyData)) {
    const bucket = ORDER_BUCKET[block.id];
    if (!bucket || bucket.name === 'small' || (fromSeed && byBucket.has(bucket.name))) continue;
    const c3 = fromSeed ? seeded[bucket.id] : null;
    if (fromSeed && !c3) continue;
    let entry = byBucket.get(bucket.name);
    if (!entry) byBucket.set(bucket.name, entry = {bucket, nat: block.order ?? naturalOrder(block.bw, block.bh), counts: c3 ?? [0, 1, 2].map(() => new Float64Array(block.size)), candidates: [[], [], []]});
    if (fromSeed) { if (byBucket.size === need) break; continue; }
    const {area, size, order} = block;
    for (let c = 0; c < 3; c++) { const plane = block.coeffs[c], n = entry.counts[c]; for (let k = area; k < size; k++) if (plane[order[k]]) n[k]++; }
  }
    if (!addOrderCandidates(byBucket, OPT_FREQ_POOL)) return {};
  }
  for (const block of allBlocks(image.strategyData)) {
    const bucket = ORDER_BUCKET[block.id];
    if (bucket && bucket.name !== 'small') priceOrderCandidates(block, byBucket.get(bucket.name).candidates);
  }
  return finishOptimalOrders(byBucket);
}
function addOrderCandidates(byBucket, pool = null) {
  let poolIdx, singlePerms;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    for (const [name, entry] of byBucket) {
    const {bucket, counts, candidates, nat} = entry, skip = bucket.lowFrequencyCount, size = bucket.width * bucket.height;
    for (let c = 0; c < 3; c++) {
      candidates[c].push({perm: null, scan: nat, freq: new Uint32Array(VB_ZD * VB_TOKENS), extra: 0});
      const n = counts[c];
      let prevRest = null;
      for (const div of [1, 2, 4, 8, 16]) {
        const rest = Array.from({length: size - skip}, (_, i) => i + skip).sort((a, b) => Math.floor(n[b] / div) - Math.floor(n[a] / div) || a - b);
        if (!rest.some((r, i) => r !== i + skip)) continue;
        if (prevRest && rest.every((r, i) => r === prevRest[i])) continue;
        prevRest = rest;
        const perm = [...Array.from({length: skip}, (_, i) => i), ...rest];
        const testObj = {[name]: [c === 0 ? perm : null, c === 1 ? perm : null, c === 2 ? perm : null]};
        candidates[c].push({perm, scan: Uint32Array.from(perm, r => nat[r]), freq: new Uint32Array(VB_ZD * VB_TOKENS), extra: 0,
          hBits: prepareCoefficientOrders(testObj, 1)[0].header.bitLength - 4});
      }
    }
  }
  } else {
    poolIdx = 0;
    singlePerms = [null, null, null];
    for (const [, entry] of byBucket) {
    const {bucket, counts, candidates, nat} = entry, skip = bucket.lowFrequencyCount, size = bucket.width * bucket.height;
    for (let c = 0; c < 3; c++) {
      const s0 = acquireOptFreq(pool, poolIdx++);
      candidates[c].push({perm: null, scan: nat, freq: s0.freq, mask: s0.mask, extra: 0});
      const n = counts[c];
      let prevRest = null;
      for (let sh = 0; sh < 5; sh++) {
        const rest = rankRest(n, skip, size, sh);
        let nonNat = false;
        for (let i = 0; i < rest.length; i++) if (rest[i] !== i + skip) { nonNat = true; break; }
        if (!nonNat) continue;
        if (prevRest) {
          let same = true;
          for (let i = 0; i < rest.length; i++) if (rest[i] !== prevRest[i]) { same = false; break; }
          if (same) continue;
        }
        prevRest = rest;
        const perm = new Int32Array(size);
        for (let i = 0; i < skip; i++) perm[i] = i;
        for (let i = 0; i < rest.length; i++) perm[skip + i] = rest[i];
        const scan = new Uint32Array(size);
        for (let i = 0; i < size; i++) scan[i] = nat[perm[i]];
        singlePerms[0] = singlePerms[1] = singlePerms[2] = null;
        singlePerms[c] = perm;
        const sl = acquireOptFreq(pool, poolIdx++);
        candidates[c].push({perm, scan, freq: sl.freq, mask: sl.mask, extra: 0,
          hBits: priceOrderHeaderBits(singlePerms, skip, size)});
      }
    }
  }
  }
  for (const {candidates} of byBucket.values()) if (candidates[0].length > 1 || candidates[1].length > 1 || candidates[2].length > 1) return true;
  return false;
}
function priceOrderCandidates(block, candidates) {
  if (candidates[0].length <= 1 && candidates[1].length <= 1 && candidates[2].length <= 1) return;
  const {area, size, order} = block;
  let tokBuf;
  if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    if (TOK_SCRATCH.length < size) TOK_SCRATCH = new Uint8Array(size);
    tokBuf = TOK_SCRATCH;
  }
  const pow2 = (area & (area - 1)) === 0, sh = pow2 ? 31 - Math.clz32(area) : 0, areaMask = area - 1;
  for (let c = 0; c < 3; c++) {
    const cands = candidates[c];
    if (cands.length <= 1) continue;
    const coeffs = block.coeffs[c];
    let count, blockExtra;
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      count = 0;
      for (let k = area; k < size; k++) if (coeffs[order[k]]) count++;
    } else {
      count = 0, blockExtra = 0;
      for (let k = area; k < size; k++) {
      const pos = order[k], q = coeffs[pos];
      if (q === 0) { tokBuf[pos] = 0; continue; }
      count++;
      const u = q < 0 ? -2 * q - 1 : 2 * q;
      if (u < 16) tokBuf[pos] = u;
      else {
        const n = 31 - Math.clz32(u), eb = n - 1, t = 16 + ((n - 4) << 1) + ((u >>> eb) & 1);
        tokBuf[pos] = t < 63 ? t : 63;
        blockExtra += eb;
      }
    }
    }
    if (!count) continue;
    let initPrev;
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      initPrev = count > (size >> 4) ? 0 : 1;
      for (let ci = 0; ci < cands.length; ci++) {
      const candidate = cands[ci], {scan, freq} = candidate;
      let prev = initPrev, left = count, extra = 0;
      for (let k = area; k < size && left; k++) {
        const q = coeffs[scan[k]];
        const lDiv = pow2 ? (left + areaMask) >>> sh : Math.ceil(left / area);
        const kDiv = pow2 ? k >>> sh : Math.floor(k / area);
        const ctxBase = zeroDensityContext(lDiv, kDiv, prev) * VB_TOKENS;
        if (q === 0) {
          freq[ctxBase]++;
          prev = 0;
        } else {
          const u = q < 0 ? -2 * q - 1 : 2 * q;
          if (u < 16) freq[ctxBase + u]++;
          else {
            const n = 31 - Math.clz32(u), eb = n - 1, t = 16 + ((n - 4) << 1) + ((u >>> eb) & 1);
            freq[ctxBase + (t < 63 ? t : 63)]++;
            extra += eb;
          }
          prev = 1; left--;
        }
      }
      candidate.extra += extra;
    }
    } else {
      initPrev = count > (size >> 4) ? 0 : 64;
      if (area === 1) {
      for (let ci = 0; ci < cands.length; ci++) {
        const candidate = cands[ci], {scan, freq, mask} = candidate;
        candidate.extra += blockExtra;
        let prev = initPrev, left = count, nzBase = NZ_CTX_128[left];
        if (mask) {
          for (let k = 1; k < 64 && left; k++) {
            const tok = tokBuf[scan[k]], off = nzBase + FREQ_CTX_128[k] + prev;
            const ctx = off >>> 6;
            mask[ctx >>> 5] |= 1 << (ctx & 31);
            if (tok === 0) { freq[off]++; prev = 0; }
            else { freq[off + tok]++; prev = 64; nzBase = NZ_CTX_128[--left]; }
          }
        } else {
          for (let k = 1; k < 64 && left; k++) {
            const tok = tokBuf[scan[k]], off = nzBase + FREQ_CTX_128[k] + prev;
            if (tok === 0) { freq[off]++; prev = 0; }
            else { freq[off + tok]++; prev = 64; nzBase = NZ_CTX_128[--left]; }
          }
        }
      }
    } else if (pow2) {
      for (let ci = 0; ci < cands.length; ci++) {
        const candidate = cands[ci], {scan, freq, mask} = candidate;
        candidate.extra += blockExtra;
        let prev = initPrev, left = count, nzBase = NZ_CTX_128[(left + areaMask) >>> sh];
        if (mask) {
          for (let k = area; k < size && left; k++) {
            const tok = tokBuf[scan[k]], off = nzBase + FREQ_CTX_128[k >>> sh] + prev;
            const ctx = off >>> 6;
            mask[ctx >>> 5] |= 1 << (ctx & 31);
            if (tok === 0) { freq[off]++; prev = 0; }
            else { freq[off + tok]++; prev = 64; nzBase = NZ_CTX_128[(--left + areaMask) >>> sh]; }
          }
        } else {
          for (let k = area; k < size && left; k++) {
            const tok = tokBuf[scan[k]], off = nzBase + FREQ_CTX_128[k >>> sh] + prev;
            if (tok === 0) { freq[off]++; prev = 0; }
            else { freq[off + tok]++; prev = 64; nzBase = NZ_CTX_128[(--left + areaMask) >>> sh]; }
          }
        }
      }
    } else {
      for (let ci = 0; ci < cands.length; ci++) {
        const candidate = cands[ci], {scan, freq, mask} = candidate;
        candidate.extra += blockExtra;
        let prev = initPrev, left = count, nzBase = NZ_CTX_128[Math.ceil(left / area)];
        for (let k = area; k < size && left; k++) {
          const tok = tokBuf[scan[k]], off = nzBase + FREQ_CTX_128[Math.floor(k / area)] + prev;
          if (mask) { const ctx = off >>> 6; mask[ctx >>> 5] |= 1 << (ctx & 31); }
          freq[off + tok]++;
          if (tok === 0) prev = 0;
          else { prev = 64; nzBase = NZ_CTX_128[Math.ceil(--left / area)]; }
        }
      }
    }
    }
  }
}
function finishOptimalOrders(byBucket) {
  let bitsOf, ctxBits;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    bitsOf = ({freq, extra}) => {
    let bits = extra;
    for (let ctx = 0; ctx < VB_ZD; ctx++) {
      const base = ctx * VB_TOKENS;
      let tot = 0, b = 0;
      for (let t = 0; t < VB_TOKENS; t++) { const f = freq[base + t]; if (f) { tot += f; b -= populationBits(f); } }
      if (tot > 1) bits += b + populationBits(tot);
    }
    return bits;
  };
  } else {
    ctxBits = (freq, base) => {
    let tot = 0, b = 0;
    for (let t = 0; t < VB_TOKENS; t += 8) {
      const f0 = freq[base + t], f1 = freq[base + t + 1], f2 = freq[base + t + 2], f3 = freq[base + t + 3];
      const f4 = freq[base + t + 4], f5 = freq[base + t + 5], f6 = freq[base + t + 6], f7 = freq[base + t + 7];
      if ((f0 | f1 | f2 | f3 | f4 | f5 | f6 | f7) === 0) continue;
      if (f0) { tot += f0; b -= populationBits(f0); }
      if (f1) { tot += f1; b -= populationBits(f1); }
      if (f2) { tot += f2; b -= populationBits(f2); }
      if (f3) { tot += f3; b -= populationBits(f3); }
      if (f4) { tot += f4; b -= populationBits(f4); }
      if (f5) { tot += f5; b -= populationBits(f5); }
      if (f6) { tot += f6; b -= populationBits(f6); }
      if (f7) { tot += f7; b -= populationBits(f7); }
    }
    return tot > 1 ? b + populationBits(tot) : 0;
  };
    bitsOf = ({freq, extra, mask}) => {
    let bits = extra;
    if (mask) {
      for (let w = 0; w < OPT_MASK_WORDS; w++) {
        let m = mask[w];
        if (!m) continue;
        const wBase = w << 5;
        while (m) {
          const bit = 31 - Math.clz32(m & -m);
          m &= m - 1;
          bits += ctxBits(freq, (wBase + bit) << 6);
        }
      }
      return bits;
    }
    for (let ctx = 0; ctx < VB_ZD; ctx++) bits += ctxBits(freq, ctx << 6);
    return bits;
  };
  }
  const value = {};
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    for (const [name, {candidates}] of byBucket) {
    const baseBits = candidates.map(list => bitsOf(list[0]));
    const bestPerms = [null, null, null], bestGain = [0, 0, 0], bestTBits = [0, 0, 0];
    for (let c = 0; c < 3; c++) for (const candidate of candidates[c].slice(1)) {
      const tBits = bitsOf(candidate), gain = baseBits[c] - (tBits + candidate.hBits * 0.85);
      if (gain > bestGain[c]) { bestGain[c] = gain; bestPerms[c] = candidate.perm; bestTBits[c] = tBits; }
    }
    if (bestPerms.some(Boolean)) {
      const combined = {[name]: bestPerms};
      const totalH = prepareCoefficientOrders(combined, 1)[0].header.bitLength - 4;
      const rawGain = [0, 1, 2].reduce((s, c) => s + (bestPerms[c] ? baseBits[c] - bestTBits[c] : 0), 0);
      if (rawGain > totalH) value[name] = bestPerms.map(p => p && Int32Array.from(p));
    }
  }
  } else {
    for (const [name, {bucket, candidates}] of byBucket) {
    const baseBits = candidates.map(list => bitsOf(list[0]));
    const bestPerms = [null, null, null], bestGain = [0, 0, 0], bestTBits = [0, 0, 0];
    for (let c = 0; c < 3; c++) for (let ci = 1; ci < candidates[c].length; ci++) {
      const candidate = candidates[c][ci];
      const tBits = bitsOf(candidate), gain = baseBits[c] - (tBits + candidate.hBits * 0.85);
      if (gain > bestGain[c]) { bestGain[c] = gain; bestPerms[c] = candidate.perm; bestTBits[c] = tBits; }
    }
    if (bestPerms[0] || bestPerms[1] || bestPerms[2]) {
      const totalH = priceOrderHeaderBits(bestPerms, bucket.lowFrequencyCount, bucket.width * bucket.height);
      const rawGain = (bestPerms[0] ? baseBits[0] - bestTBits[0] : 0) + (bestPerms[1] ? baseBits[1] - bestTBits[1] : 0) + (bestPerms[2] ? baseBits[2] - bestTBits[2] : 0);
      if (rawGain > totalH) value[name] = bestPerms.map(p => p && Int32Array.from(p));
    }
  }
  }
  return value;
}

export function optimalOrderCandidates(image) {
  const byBucket = new Map(), seeded = LEARNED_COUNTS.get(image.strategyData);
  if (!seeded || !image.strategyData?.packed) return null;
  for (let id = 0; id < seeded.length; id++) {
    const c3 = seeded[id];
    if (!c3) continue;
    const bucket = COEFFICIENT_ORDER_BUCKETS[id];
    if (!bucket || bucket.name === 'small') continue;
    const nat = naturalOrder(bucket.width >> 3, bucket.height >> 3);
    byBucket.set(bucket.name, {bucket, nat, counts: c3, candidates: [[], [], []]});
  }
  const hasNonTrivial = addOrderCandidates(byBucket), spec = {};
  for (const [name, {candidates}] of byBucket) spec[name] = candidates.map(list => list.map(cd => cd.scan));
  return {byBucket, spec, hasNonTrivial};
}

export function optimalOrderPart(image, spec, fromGroup, toGroup) {
  const accum = {};
  for (const [name, cScans] of Object.entries(spec)) {
    accum[name] = cScans.map(scans => scans.length <= 1 ? [] : scans.map(scan => ({scan, freq: new Uint32Array(VB_ZD * VB_TOKENS), extra: 0})));
  }
  const groups = image.strategyData.groups;
  for (let g = fromGroup; g < toGroup; g++) {
    for (const block of groups[g]) {
      const bucket = ORDER_BUCKET[block.id];
      if (bucket && bucket.name !== 'small' && accum[bucket.name]) priceOrderCandidates(block, accum[bucket.name]);
    }
  }
  const out = {};
  for (const [name, candsByC] of Object.entries(accum)) {
    out[name] = candsByC.map(list => list.map(({freq, extra}) => ({freq, extra})));
  }
  return out;
}

function* optimalLearnedOrdersSteps(image) {
  const sdKey = image.strategyData;
  if (sdKey && OPTIMAL_ORDERS.has(sdKey)) return OPTIMAL_ORDERS.get(sdKey);
  const numGroups = sdKey?.groups?.length ?? 0;
  const payload = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !journaling() && _e8Offloading('score-band') && _e8OffloadWorkers() >= 1 && numGroups >= 2 ? _serializePacked(image) : null;
  if (payload) {
    const prep = optimalOrderCandidates(image);
    if (prep) {
      if (!prep.hasNonTrivial) { OPTIMAL_ORDERS.set(sdKey, null); return null; }
      const nParts = Math.min(numGroups, _e8OffloadWorkers() + 1);
      const ranges = Array.from({length: nParts}, (_, k) => [Math.floor(k * numGroups / nParts), Math.floor((k + 1) * numGroups / nParts)]);
      const helperTasks = ranges.slice(0, -1).map(([from, to]) => ({kind: 'packed-opt-orders', packedPayload: payload, spec: prep.spec, from, to}));
      if (helperTasks.length) yield {offload: 'prefetch', tasks: helperTasks};
      const callerPart = optimalOrderPart(image, prep.spec, ranges[nParts - 1][0], ranges[nParts - 1][1]);
      const parts = [];
      let ok = true;
      for (const task of helperTasks) {
        const r = yield {offload: 'run', task};
        if (!r) { ok = false; break; }
        parts.push(r);
      }
      if (ok) {
        parts.push(callerPart);
        for (const part of parts) {
          for (const [name, entry] of prep.byBucket) {
            const pC = part[name];
            if (!pC) continue;
            for (let c = 0; c < 3; c++) for (let ci = 0; ci < pC[c].length; ci++) {
              const dst = entry.candidates[c][ci], src = pC[c][ci];
              dst.extra += src.extra;
              const df = dst.freq, sf = src.freq, dm = dst.mask;
              for (let k = 0; k < df.length; k++) if (sf[k]) { df[k] += sf[k]; if (dm) dm[k >>> 11] |= 1 << ((k >>> 6) & 31); }
            }
          }
        }
        const out = preparedOrders(finishOptimalOrders(prep.byBucket));
        OPTIMAL_ORDERS.set(sdKey, out);
        return out;
      }
    }
  }
  return optimalLearnedOrders(image);
}

export function* encodeStrategyImageSteps(image, orders = true, effort = 7, pooled = false, primed = null, both = true) {
  if (orders && (effort === 6 || effort === 7)
    && !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)
    && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)
    && (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)
    && globalThis.__RAPIER_JXL_HEADER_GATED_ORDERS === true) {
    const opt = journaling() ? preparedOrders(yield* unit('optimal-orders', () => optimalOrderValue(image))) : optimalLearnedOrders(image);
    return yield* strategyAnsSteps(image, effort, opt, pooled, primed, false);
  }
  if (!orders || effort <= 6) return yield* strategyAnsSteps(image, effort, null, pooled, primed, both);
  const std = learnedOrders(image);
  if (effort < 8) return yield* strategyAnsSteps(image, effort, std, pooled, primed, both);
  const opt = journaling() ? preparedOrders(yield* unit('optimal-orders', () => optimalOrderValue(image))) : yield* optimalLearnedOrdersSteps(image);
  return yield* strategyAnsSteps(image, effort, [std, sameOrderPasses(std, opt) ? null : opt].filter(Boolean), pooled, primed, both);
}
export function sameOrderPasses(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]?.header, y = b[i]?.header;
    if (!x || !y || x.bitLength !== y.bitLength || x.at !== y.at || x.acc !== y.acc || x.pending !== y.pending) return false;
    for (let k = 0; k < x.at; k++) if (x.bytes[k] !== y.bytes[k]) return false;
  }
  return true;
}
