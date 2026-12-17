// SPDX-License-Identifier: MIT
import {BitWriter, floorLog2} from './bits.mjs';
import {fault} from './admit.mjs';
import {uintConfig, countToken, buildCode, writeHistograms, writeHybrid, priceCodeStats} from './prefix.mjs';
import {TRANSFORMS} from './vardct-transforms.mjs';
import {naturalOrder, ORDER_STRATEGY_BUCKETS} from './coefficient-layout.mjs';
export {ORDER_STRATEGY_BUCKETS} from './coefficient-layout.mjs';

const ORDER_BUCKET_NAMES = ['dct8', 'small', 'dct16', 'dct32', 'dct16x8', 'dct32x8', 'dct32x16',
  'dct64', 'dct64x32', 'dct128', 'dct128x64', 'dct256', 'dct256x128'];
export const COEFFICIENT_ORDER_BUCKETS = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ ORDER_BUCKET_NAMES.map((name, id) => {
  const strategies = TRANSFORMS.filter(strategy => ORDER_STRATEGY_BUCKETS[strategy.id] === id), first = strategies[0];
  const width = Math.max(first.width, first.height), height = Math.min(first.width, first.height);
  return Object.freeze({name, id, width, height, lowFrequencyCount: width * height / 64,
    strategies: Object.freeze(strategies.map(strategy => strategy.name))});
}));

function admitOrderPermutation(value, size, skip) {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || value.length !== size)
    throw fault('JXL_INPUT', 'coefficient order: permutation or null');
  const permutation = new Uint32Array(size), seen = new Uint8Array(size);
  let changed = false;
  for (let i = 0; i < size; i++) {
    const rank = value[i];
    if (!Number.isInteger(rank) || rank < 0 || rank >= size || seen[rank])
      throw fault('JXL_INPUT', 'coefficient order: duplicate or missing rank');
    if (i < skip && rank !== i)
      throw fault('JXL_INPUT', 'coefficient order: fixed LF ranks');
    permutation[i] = rank; seen[rank] = 1; changed ||= rank !== i;
  }
  return changed ? permutation : null;
}

function orderPermutationTokens(permutation, skip, size) {
  if (!permutation) return new Uint32Array(1);
  const available = new Uint32Array(size + 1), lehmer = new Uint32Array(size);
  for (let i = 1; i <= size; i++) available[i] = i & -i;
  for (let i = 0; i < size; i++) {
    const rank = permutation[i];
    for (let at = rank; at; at -= at & -at) lehmer[i] += available[at];
    for (let at = rank + 1; at <= size; at += at & -at) available[at]--;
  }
  let end = size;
  while (end > skip && !lehmer[end - 1]) end--;
  const tokens = new Uint32Array(end - skip + 1);
  tokens[0] = end - skip; tokens.set(lehmer.subarray(skip, end), 1);
  return tokens;
}

function prepareOrderPass(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ArrayBuffer.isView(value))
    throw fault('JXL_INPUT', 'coefficientOrders: bucket map');
  const entries = new Map();
  for (const [name, channels] of Object.entries(value)) {
    const id = ORDER_BUCKET_NAMES.indexOf(name);
    if (id < 0) throw fault('JXL_INPUT', 'coefficientOrders: unknown bucket');
    if (!Array.isArray(channels) || channels.length !== 3)
      throw fault('JXL_INPUT', 'coefficientOrders bucket: 3 permutations');
    const bucket = COEFFICIENT_ORDER_BUCKETS[id], size = bucket.width * bucket.height;
    const permutations = Array.from({length: 3}, (_, channel) => admitOrderPermutation(channels[channel], size, bucket.lowFrequencyCount));
    if (permutations.some(Boolean)) entries.set(id, permutations);
  }
  const header = new BitWriter(64), byStrategy = [], tokenLists = [];
  let mask = 0, ordinary = null;
  for (let id = 0; id < COEFFICIENT_ORDER_BUCKETS.length; id++) {
    const permutations = entries.get(id);
    if (!permutations) continue;
    mask |= 1 << id;
    const bucket = COEFFICIENT_ORDER_BUCKETS[id], size = bucket.width * bucket.height;
    const natural = naturalOrder(bucket.width / 8, bucket.height / 8);
    const scans = permutations.map(permutation => permutation && Uint32Array.from(permutation, rank => natural[rank]));
    for (const strategy of TRANSFORMS) if (ORDER_STRATEGY_BUCKETS[strategy.id] === id) byStrategy[strategy.id] = scans;
    if (id === 0) ordinary = scans.map(scan => scan && Uint8Array.from(scan, position => ((position & 7) << 3) | (position >> 3)));
    for (const permutation of permutations) tokenLists.push(orderPermutationTokens(permutation, bucket.lowFrequencyCount, size));
  }
  header.writeU32([[0, 95], [0, 19], [0, 0], [13, 0]], mask);
  if (mask) {
    const config = uintConfig(0), freqs = new Uint32Array(32);
    for (const tokens of tokenLists) for (const token of tokens) countToken(config, token, freqs);
    const code = buildCode(freqs);
    writeHistograms(header, {contextMap: new Uint8Array(8), histograms: [{config, code}]});
    for (const tokens of tokenLists) for (const token of tokens) writeHybrid(header, code, config, token);
  }
  header.bytes = header.bytes.slice(0, header.at);
  return {header, byStrategy, ordinary};
}

export function prepareCoefficientOrders(value, numPasses) {
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) || ArrayBuffer.isView(value))
    throw fault('JXL_INPUT', 'coefficientOrders: bucket map or {passes}');
  const fields = new Map(Object.entries(value));
  if (fields.has('passes')) {
    const passes = fields.get('passes');
    if (fields.size !== 1 || !Array.isArray(passes) || passes.length !== numPasses)
      throw fault('JXL_INPUT', 'coefficientOrders.passes: 1 map per pass');
    return Array.from(passes, prepareOrderPass);
  }
  return Array(numPasses).fill(prepareOrderPass(value));
}

let ORD_AVAIL = /* @__PURE__ */ new Uint32Array(1025);
let ORD_LEHMER = /* @__PURE__ */ new Uint32Array(1024);
const ORD_FREQS = /* @__PURE__ */ new Uint32Array(32);
const ORD_STATS = /* @__PURE__ */ new Float64Array(3);

export function priceOrderHeaderBits(perms, skip, size) {
  const m = size - skip;
  if (ORD_AVAIL.length <= m) { ORD_AVAIL = new Uint32Array(m + 1); ORD_LEHMER = new Uint32Array(m); }
  const avail = ORD_AVAIL, lehmer = ORD_LEHMER, freqs = ORD_FREQS;
  freqs.fill(0);
  let extraBits = 0;
  for (let c = 0; c < 3; c++) {
    const perm = perms[c];
    if (!perm) { freqs[0]++; continue; }
    for (let i = 1; i <= m; i++) avail[i] = i & -i;
    for (let j = 0; j < m; j++) {
      const r = perm[skip + j] - skip;
      let sum = 0;
      for (let at = r; at; at -= at & -at) sum += avail[at];
      lehmer[j] = sum;
      for (let at = r + 1; at <= m; at += at & -at) avail[at]--;
    }
    let end = m;
    while (end > 0 && !lehmer[end - 1]) end--;
    if (!end) freqs[0]++;
    else { const lg = 31 - Math.clz32(end); freqs[1 + lg]++; extraBits += lg; }
    for (let j = 0; j < end; j++) {
      const v = lehmer[j];
      if (!v) freqs[0]++;
      else { const lg = 31 - Math.clz32(v); freqs[1 + lg]++; extraBits += lg; }
    }
  }
  priceCodeStats(freqs, 32, ORD_STATS, Infinity);
  const sz = ORD_STATS[0] - 1;
  return 20 + (sz ? 5 + floorLog2(sz) : 1) + ORD_STATS[2] + ORD_STATS[1] + extraBits;
}
