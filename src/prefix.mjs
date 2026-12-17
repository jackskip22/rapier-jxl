import {BitWriter, floorLog2, ceilLog2} from './bits.mjs';

const CODE_LENGTH_ORDER = [1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const CLCL_BITS = [2, 4, 3, 2, 2, 4], CLCL_CODE = [0, 7, 3, 2, 1, 15];
const REV8 = /* @__PURE__ */ Uint8Array.from({length: 256}, (_, b) => {
  let out = 0, v = b;
  for (let i = 0; i < 8; i++) { out = (out << 1) | (v & 1); v >>= 1; }
  return out;
});
const reverseBits = (value, count) => ((REV8[value & 255] << 8) | REV8[(value >>> 8) & 255]) >>> (16 - count);

const HUFF_WEIGHTS = /* @__PURE__ */ new Float64Array(1024);
const HUFF_PARENTS = /* @__PURE__ */ new Int32Array(1024);
const HUFF_KEYS = (typeof __RAPIER_JXL_METADATA__ === 'undefined' || __RAPIER_JXL_METADATA__ !== true) ? /* @__PURE__ */ new Float64Array(1024) : null;
const CANON_COUNTS = /* @__PURE__ */ new Uint32Array(17);
const CANON_NEXT = /* @__PURE__ */ new Uint32Array(17);

function treeDepths(weights, parents, count, lengths, symbols, limit) {
  const nodes = count * 2 - 1;
  let li = 0, ii = count, deepest = 0;
  for (let next = count; next < nodes; next++) {
    const a = li < count && (ii >= next || weights[li] <= weights[ii]) ? li++ : ii++;
    const b = li < count && (ii >= next || weights[li] <= weights[ii]) ? li++ : ii++;
    weights[next] = weights[a] + weights[b]; parents[a] = next; parents[b] = next;
  }
  parents[nodes - 1] = 0;
  for (let i = nodes - 2; i >= count; i--) parents[i] = parents[parents[i]] + 1;
  for (let i = 0; i < count; i++) deepest = Math.max(deepest, lengths[symbols[i]] = parents[parents[i]] + 1);
  return deepest <= limit;
}

export function codeLengths(freqs, limit, used, size = freqs.length) {
  const lengths = new Uint8Array(size);
  if (!used) {
    used = [];
    for (let i = 0; i < size; i++) if (freqs[i] > 0) used.push(i);
  }
  const count = used.length;
  if (!count) return lengths;
  if (count === 1) { lengths[used[0]] = 1; return lengths; }
  const nodes = count * 2 - 1;
  const weights = nodes <= 1024 ? HUFF_WEIGHTS : new Float64Array(nodes);
  const parents = nodes <= 1024 ? HUFF_PARENTS : new Int32Array(nodes);
  let packed = (typeof __RAPIER_JXL_METADATA__ === 'undefined' || __RAPIER_JXL_METADATA__ !== true) && size <= 4096 && count <= 1024;
  if ((typeof __RAPIER_JXL_METADATA__ === 'undefined' || __RAPIER_JXL_METADATA__ !== true)) for (let i = 0; packed && i < count; i++) { const f = freqs[used[i]]; packed = f === Math.floor(f) && f < 2 ** 40; }
  const keys = (typeof __RAPIER_JXL_METADATA__ === 'undefined' || __RAPIER_JXL_METADATA__ !== true) && packed ? HUFF_KEYS.subarray(0, count) : null;
  for (let floor = 1; ; floor *= 2) {
    if ((typeof __RAPIER_JXL_METADATA__ === 'undefined' || __RAPIER_JXL_METADATA__ !== true) && packed) {
      for (let i = 0; i < count; i++) { const u = used[i]; keys[i] = Math.max(freqs[u], floor) * 4096 + u; }
      keys.sort();
      for (let i = 0; i < count; i++) { const k = keys[i], u = k % 4096; used[i] = u; weights[i] = (k - u) / 4096; }
    } else {
      used.sort((a, b) => Math.max(freqs[a], floor) - Math.max(freqs[b], floor) || a - b);
      for (let i = 0; i < count; i++) weights[i] = Math.max(freqs[used[i]], floor);
    }
    if (treeDepths(weights, parents, count, lengths, used, limit)) return lengths;
  }
}

function pushRun(tokens, extras, symbol, count, mask, shift) {
  const digits = [];
  for (;;) { digits.push(count & mask); count >>= shift; if (!count) break; count--; }
  for (let i = digits.length - 1; i >= 0; i--) { tokens.push(symbol); extras.push(digits[i]); }
}

export function canonicalCodes(lengths) {
  const counts = CANON_COUNTS, next = CANON_NEXT, codes = new Uint16Array(lengths.length);
  counts.fill(0);
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]]++;
  counts[0] = 0;
  for (let length = 1, code = 0; length <= 16; length++) { code = (code + counts[length - 1]) << 1; next[length] = code; }
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i];
    if (l) codes[i] = reverseBits(next[l]++, l);
  }
  return codes;
}

export function buildCode(freqs) {
  const code = priceCode(freqs);
  code.codes = canonicalCodes(code.lengths);
  return code;
}
export function priceCode(freqs, used) {
  if (!used) { used = []; for (let i = 0; i < freqs.length; i++) if (freqs[i] > 0) used.push(i); } else used = [...used];
  const count = used.length, alphabetSize = used[count - 1] + 1 || 1;
  const lengths = count <= 4 ? new Uint8Array(alphabetSize)
    : (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true)
      ? (used.sort((a, b) => a - b), usedLengths(freqs, used, alphabetSize, 15)) : codeLengths(freqs, 15, used, alphabetSize);
  let treeSelect = 0;
  if (count <= 4) {
    used.sort((a, b) => freqs[b] - freqs[a] || a - b);
    treeSelect = count === 4 && freqs[used[0]] > freqs[used[2]] + freqs[used[3]] ? 1 : 0;
    const depths = count < 2 ? [0] : count === 2 ? [1, 1] : count === 3 ? [1, 2, 2] : treeSelect ? [1, 2, 3, 3] : [2, 2, 2, 2];
    for (let index = 0; index < count; index++) lengths[used[index]] = depths[index];
    used.sort((a, b) => lengths[a] - lengths[b] || a - b);
  }
  return {alphabetSize, lengths, codes: null, simple: count && count <= 4 ? used : null, treeSelect};
}

let compactFreqs = /* @__PURE__ */ new Uint32Array(1024), sortScratch = /* @__PURE__ */ new Uint32Array(0), huffWeights = /* @__PURE__ */ new Float64Array(0), huffParents = /* @__PURE__ */ new Int32Array(0);
const sortBins = /* @__PURE__ */ new Int32Array(256);
function compactLengths(freqs, count, limit = 15) {
  const lengths = new Uint8Array(count);
  if (!count) return lengths;
  if (count === 1) { lengths[0] = 1; return lengths; }
  if (sortScratch.length < 4 * count) { sortScratch = new Uint32Array(4 * count); huffWeights = new Float64Array(2 * count); huffParents = new Int32Array(2 * count); }
  let w = sortScratch.subarray(0, count), s = sortScratch.subarray(count, 2 * count), w2 = sortScratch.subarray(2 * count, 3 * count), s2 = sortScratch.subarray(3 * count, 4 * count);
  const weights = huffWeights, parents = huffParents;
  for (let floor = 1; ; floor *= 2) {
    for (let i = 0; i < count; i++) { w[i] = Math.max(freqs[i], floor); s[i] = i; }
    for (let shift = 0; shift < 32; shift += 8) {
      sortBins.fill(0);
      for (let i = 0; i < count; i++) sortBins[w[i] >>> shift & 255]++;
      if (sortBins[w[0] >>> shift & 255] === count) continue;
      for (let d = 0, sum = 0; d < 256; d++) { const c = sortBins[d]; sortBins[d] = sum; sum += c; }
      for (let i = 0; i < count; i++) { const at = sortBins[w[i] >>> shift & 255]++; w2[at] = w[i]; s2[at] = s[i]; }
      let t = w; w = w2; w2 = t; t = s; s = s2; s2 = t;
    }
    for (let i = 0; i < count; i++) weights[i] = w[i];
    if (treeDepths(weights, parents, count, lengths, s, limit)) return lengths;
  }
}

function usedLengths(freqs, used, size, limit) {
  const count = used.length, lengths = new Uint8Array(size);
  if (!count) return lengths;
  if (count === 1) { lengths[used[0]] = 1; return lengths; }
  if (compactFreqs.length < count) compactFreqs = new Uint32Array(Math.max(count, 2 * compactFreqs.length));
  for (let i = 0; i < count; i++) compactFreqs[i] = freqs[used[i]];
  const compact = compactLengths(compactFreqs, count, limit);
  for (let i = 0; i < count; i++) lengths[used[i]] = compact[i];
  return lengths;
}

export function compactCode(freqs, used) {
  const count = used.length;
  if (count <= 4) return priceCode(freqs, used);
  return {alphabetSize: used[count - 1] + 1, lengths: usedLengths(freqs, used, used[count - 1] + 1, 15), codes: null, simple: null, treeSelect: 0};
}

function clclLengths(freqs, first) {
  const used = [];
  for (let i = 0; i < freqs.length; i++) if (freqs[i]) used.push(i);
  if (used.length === 1) { const fill = first ? 0 : 1; freqs[fill] = freqs[first]; if (fill < first) used.unshift(fill); else used.push(fill); }
  const clcl = (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) ? usedLengths(freqs, used, freqs.length, 5) : codeLengths(freqs, 5, used, freqs.length);
  let count = 18;
  while (count > 0 && !clcl[CODE_LENGTH_ORDER[count - 1]]) count--;
  return [clcl, count];
}

let headerUsedScratch = new Uint16Array(256);
const headerTokensScratch = new Uint32Array(18), headerClclScratch = new Uint32Array(18);
function clclLengthsInto(freqs, first) {
  const used = [];
  for (let i = 0; i < 18; i++) if (freqs[i]) used.push(i);
  if (used.length === 1) { const fill = first ? 0 : 1; freqs[fill] = freqs[first]; if (fill < first) used.unshift(fill); else used.push(fill); }
  const clcl = (typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) ? usedLengths(freqs, used, 18, 5) : codeLengths(freqs, 5, used, 18);
  let count = 18;
  while (count > 0 && !clcl[CODE_LENGTH_ORDER[count - 1]]) count--;
  return [clcl, count];
}
const CLCL_USED_SCRATCH = /* @__PURE__ */ new Uint8Array(18), CLCL_LEN_SCRATCH = /* @__PURE__ */ new Uint8Array(18);
const CLCL_KEYS_SCRATCH = /* @__PURE__ */ new Float64Array(18), CLCL_W_SCRATCH = /* @__PURE__ */ new Float64Array(36);
const CLCL_P_SCRATCH = /* @__PURE__ */ new Int32Array(36), CLCL_SYM_SCRATCH = /* @__PURE__ */ new Uint8Array(18);

function clclLengthsFast(freqs, first) {
  const used = CLCL_USED_SCRATCH;
  let count = 0;
  for (let i = 0; i < 18; i++) if (freqs[i]) used[count++] = i;
  if (count === 1) {
    const fill = first ? 0 : 1;
    freqs[fill] = freqs[first];
    if (fill < first) { used[1] = used[0]; used[0] = fill; } else used[1] = fill;
    count = 2;
  }
  const lengths = CLCL_LEN_SCRATCH;
  lengths.fill(0);
  const keys = CLCL_KEYS_SCRATCH, weights = CLCL_W_SCRATCH, parents = CLCL_P_SCRATCH, syms = CLCL_SYM_SCRATCH;
  for (let floor = 1; ; floor *= 2) {
    for (let i = 0; i < count; i++) {
      const u = used[i], f = freqs[u], k = (f > floor ? f : floor) * 32 + u;
      let j = i - 1;
      while (j >= 0 && keys[j] > k) { keys[j + 1] = keys[j]; j--; }
      keys[j + 1] = k;
    }
    for (let i = 0; i < count; i++) {
      const k = keys[i], w = Math.floor(k / 32);
      syms[i] = k - w * 32;
      weights[i] = w;
    }
    if (treeDepths(weights, parents, count, lengths, syms, 5)) break;
  }
  let n = 18;
  while (n > 0 && !lengths[CODE_LENGTH_ORDER[n - 1]]) n--;
  return n;
}

const PRICE_USED = /* @__PURE__ */ new Uint16Array(512);
const PRICE_KEYS = /* @__PURE__ */ new Float64Array(512);
const PRICE_SYMS = /* @__PURE__ */ new Uint16Array(512);
const PRICE_CLEN = /* @__PURE__ */ new Uint8Array(512);
const PRICE_WEIGHTS = /* @__PURE__ */ new Float64Array(1024);
const PRICE_PARENTS = /* @__PURE__ */ new Int32Array(1024);
const SHELL_GAPS = /* @__PURE__ */ new Uint8Array([57, 23, 10, 4, 1]);

export function priceCodeStats(freqs, len, out, dataCap = Infinity) {
  const used = PRICE_USED;
  let count = 0;
  for (let i = 0; i < len; i++) if (freqs[i]) used[count++] = i;
  if (!count) { out[0] = 1; out[1] = 0; out[2] = 0; return 0 < dataCap; }
  const last = used[count - 1], alphabetSize = last + 1;
  if (count <= 4) {
    let dataBits = 0;
    if (count === 2) {
      dataBits = freqs[used[0]] + freqs[used[1]];
    } else if (count === 3) {
      const f0 = freqs[used[0]], f1 = freqs[used[1]], f2 = freqs[used[2]];
      const hi = f0 >= f1 ? (f0 >= f2 ? f0 : f2) : (f1 >= f2 ? f1 : f2);
      dataBits = 2 * (f0 + f1 + f2) - hi;
    } else if (count === 4) {
      let a = freqs[used[0]], b = freqs[used[1]], c = freqs[used[2]], d = freqs[used[3]], t;
      if (a < b) { t = a; a = b; b = t; }
      if (c < d) { t = c; c = d; d = t; }
      if (a < c) { t = a; a = c; c = t; }
      if (b < d) { t = b; b = d; d = t; }
      if (b < c) { t = b; b = c; c = t; }
      dataBits = a > c + d ? a + 2 * b + 3 * (c + d) : 2 * (a + b + c + d);
    }
    out[0] = alphabetSize; out[1] = dataBits;
    if (dataBits >= dataCap) { out[2] = 0; return false; }
    out[2] = last === 0 ? 0 : 4 + count * (floorLog2(last) + 1) + (count === 4 ? 1 : 0);
    return true;
  }
  const keys = PRICE_KEYS, weights = PRICE_WEIGHTS, parents = PRICE_PARENTS, syms = PRICE_SYMS, clen = PRICE_CLEN;
  for (let floor = 1; ; floor *= 2) {
    if (count <= 20) {
      for (let i = 0; i < count; i++) {
        const f = freqs[used[i]], k = (f > floor ? f : floor) * 4096 + i;
        let j = i - 1;
        while (j >= 0 && keys[j] > k) { keys[j + 1] = keys[j]; j--; }
        keys[j + 1] = k;
      }
    } else {
      for (let i = 0; i < count; i++) {
        const f = freqs[used[i]];
        keys[i] = (f > floor ? f : floor) * 4096 + i;
      }
      for (let g = 0; g < 5; g++) {
        const gap = SHELL_GAPS[g];
        if (gap >= count) continue;
        for (let i = gap; i < count; i++) {
          const k = keys[i];
          let j = i - gap;
          while (j >= 0 && keys[j] > k) { keys[j + gap] = keys[j]; j -= gap; }
          keys[j + gap] = k;
        }
      }
    }
    for (let i = 0; i < count; i++) {
      const k = keys[i], w = Math.floor(k / 4096);
      syms[i] = k - w * 4096;
      weights[i] = w;
    }
    if (treeDepths(weights, parents, count, clen, syms, 15)) break;
  }
  let dataBits = 0;
  for (let i = 0; i < count; i++) dataBits += freqs[used[i]] * clen[i];
  out[0] = alphabetSize; out[1] = dataBits;
  if (dataBits >= dataCap) { out[2] = 0; return false; }
  const tokens = headerTokensScratch;
  tokens.fill(0);
  let previous = 8, extra = 0, first = -1;
  for (let i = 0, symbol = 0; i < count;) {
    const ui = used[i];
    let value, run;
    if (symbol < ui) {
      value = 0; run = ui - symbol; symbol = ui;
    } else {
      let j = i + 1;
      value = clen[i];
      while (j < count && used[j] === used[j - 1] + 1 && clen[j] === value) j++;
      run = j - i; symbol = used[j - 1] + 1; i = j;
    }
    let repeats = run;
    if (value && value !== previous) { if (first < 0) first = value; tokens[value]++; repeats--; previous = value; }
    if (repeats < 3) {
      if (repeats) { if (first < 0) first = value; tokens[value] += repeats; }
    } else {
      const sym = value ? 16 : 17, shift = value ? 2 : 3;
      if (first < 0) first = sym;
      let digits = 0;
      for (let c = repeats - 3; ; c--) { digits++; c >>= shift; if (!c) break; }
      tokens[sym] += digits; extra += digits * (value ? 2 : 3);
    }
  }
  headerClclScratch.set(tokens);
  const n = clclLengthsFast(headerClclScratch, first), clcl = CLCL_LEN_SCRATCH;
  let bits = 2 + extra;
  for (let i = 0; i < n; i++) bits += CLCL_BITS[clcl[CODE_LENGTH_ORDER[i]]];
  for (let t = 0; t < 18; t++) bits += tokens[t] * clcl[t];
  out[2] = bits;
  return true;
}

const HDR_INFO_STATS = /* @__PURE__ */ new Float64Array(3);
export function prefixHeaderInfo(freqs, out) {
  const len = freqs.length;
  if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) && len <= 512) {
    priceCodeStats(freqs, len, HDR_INFO_STATS);
    out[0] = HDR_INFO_STATS[0] - 1;
    out[1] = HDR_INFO_STATS[2];
    return;
  }
  if (headerUsedScratch.length < len) headerUsedScratch = new Uint16Array(Math.max(len, headerUsedScratch.length * 2));
  const used = headerUsedScratch;
  let count = 0;
  for (let i = 0; i < len; i++) if (freqs[i]) used[count++] = i;
  if (!count) { out[0] = 0; out[1] = 0; return; }
  const last = used[count - 1];
  if (count <= 4) {
    out[0] = last;
    out[1] = last === 0 ? 0 : 4 + count * (floorLog2(last) + 1) + (count === 4 ? 1 : 0);
    return;
  }
  if (compactFreqs.length < count) compactFreqs = new Uint32Array(Math.max(count, 2 * compactFreqs.length));
  const compact = compactFreqs;
  for (let i = 0; i < count; i++) compact[i] = freqs[used[i]];
  const lengths = compactLengths(compact, count);
  const tokens = headerTokensScratch;
  tokens.fill(0);
  let previous = 8, extra = 0, first = -1;
  const addRun = (value, length) => {
    let repeats = length;
    if (value && value !== previous) { if (first < 0) first = value; tokens[value]++; repeats--; previous = value; }
    if (repeats < 3) { if (repeats && first < 0) first = value; tokens[value] += repeats; return; }
    const symbol = value ? 16 : 17, shift = value ? 2 : 3;
    if (first < 0) first = symbol;
    let digits = 0;
    for (let c = repeats - 3; ; c--) { digits++; c >>= shift; if (!c) break; }
    tokens[symbol] += digits; extra += digits * (value ? 2 : 3);
  };
  for (let i = 0, symbol = 0; i < count;) {
    const ui = used[i];
    if (symbol < ui) { addRun(0, ui - symbol); symbol = ui; continue; }
    let j = i + 1;
    const li = lengths[i];
    while (j < count && used[j] === used[j - 1] + 1 && lengths[j] === li) j++;
    addRun(li, j - i);
    symbol = used[j - 1] + 1; i = j;
  }
  headerClclScratch.set(tokens);
  let clcl, n;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) [clcl, n] = clclLengthsInto(headerClclScratch, first);
  else { n = clclLengthsFast(headerClclScratch, first); clcl = CLCL_LEN_SCRATCH; }
  let bits = 2 + extra;
  for (let i = 0; i < n; i++) bits += CLCL_BITS[clcl[CODE_LENGTH_ORDER[i]]];
  for (let t = 0; t < 18; t++) bits += tokens[t] * clcl[t];
  out[0] = last;
  out[1] = bits;
}

export function prefixCodeBits(freqs, used) {
  const count = used.length;
  if (!count) return 0;
  const alphabetSize = used[count - 1] + 1;
  if (count <= 4) {
    const header = alphabetSize <= 1 ? 0 : 4 + count * (floorLog2(alphabetSize - 1) + 1) + (count === 4 ? 1 : 0);
    if (count < 2) return header;
    const order = [...used].sort((a, b) => freqs[b] - freqs[a] || a - b);
    const tree = count === 4 && freqs[order[0]] > freqs[order[2]] + freqs[order[3]];
    const depths = count === 2 ? [1, 1] : count === 3 ? [1, 2, 2] : tree ? [1, 2, 3, 3] : [2, 2, 2, 2];
    let bits = header;
    for (let i = 0; i < count; i++) bits += freqs[order[i]] * depths[i];
    return bits;
  }
  if (compactFreqs.length < count) compactFreqs = new Uint32Array(Math.max(count, 2 * compactFreqs.length));
  const compact = compactFreqs;
  for (let i = 0; i < count; i++) compact[i] = freqs[used[i]];
  const lengths = compactLengths(compact, count);
  let bits = 0;
  for (let i = 0; i < count; i++) bits += compact[i] * lengths[i];
  const tokens = new Uint32Array(18);
  let previous = 8, extra = 0, first = -1;
  const run = (value, length) => {
    let repeats = length;
    if (value && value !== previous) { if (first < 0) first = value; tokens[value]++; repeats--; previous = value; }
    if (repeats < 3) { if (repeats && first < 0) first = value; tokens[value] += repeats; return; }
    const symbol = value ? 16 : 17, shift = value ? 2 : 3;
    if (first < 0) first = symbol;
    let digits = 0;
    for (let c = repeats - 3; ; c--) { digits++; c >>= shift; if (!c) break; }
    tokens[symbol] += digits; extra += digits * (value ? 2 : 3);
  };
  for (let i = 0, symbol = 0; i < count;) {
    if (symbol < used[i]) { run(0, used[i] - symbol); symbol = used[i]; continue; }
    let j = i + 1;
    while (j < count && used[j] === used[j - 1] + 1 && lengths[j] === lengths[i]) j++;
    run(lengths[i], j - i);
    symbol = used[j - 1] + 1; i = j;
  }
  const [clcl, n] = clclLengths(tokens.slice(), first);
  bits += 2 + extra;
  for (let i = 0; i < n; i++) bits += CLCL_BITS[clcl[CODE_LENGTH_ORDER[i]]];
  for (let t = 0; t < 18; t++) bits += tokens[t] * clcl[t];
  return bits;
}

function runEnd(lengths, i, last, value) { while (i <= last && lengths[i] === value) i++; return i; }
let wpcTokens = /* @__PURE__ */ new Uint8Array(1024), wpcExtras = /* @__PURE__ */ new Uint8Array(1024);
const wpcFreqs = /* @__PURE__ */ new Uint32Array(18);

export function writePrefixCode(w, code) {
  if (code.alphabetSize <= 1) return;
  if (code.simple) {
    const bits = floorLog2(code.alphabetSize - 1) + 1;
    w.write(2, 1); w.write(2, code.simple.length - 1);
    for (const sym of code.simple) w.write(bits, sym);
    if (code.simple.length === 4) w.write(1, code.treeSelect);
    return;
  }
  const lengths = code.lengths;
  let last = lengths.length - 1;
  while (last > 0 && !lengths[last]) last--;
  if (wpcTokens.length <= last + 16) {
    const cap = Math.max(last + 17, wpcTokens.length * 2);
    wpcTokens = new Uint8Array(cap); wpcExtras = new Uint8Array(cap);
  }
  wpcFreqs.fill(0);
  let previous = 8, tLen = 0;
  for (let i = 0; i <= last;) {
    const value = lengths[i], run = runEnd(lengths, i + 1, last, value) - i;
    let repeats = run;
    if (value && value !== previous) { wpcTokens[tLen] = value; wpcExtras[tLen++] = 0; wpcFreqs[value]++; repeats--; previous = value; }
    if (repeats < 3) {
      for (let k = 0; k < repeats; k++) { wpcTokens[tLen] = value; wpcExtras[tLen++] = 0; }
      wpcFreqs[value] += repeats;
    } else {
      const sym = value ? 16 : 17, mask = value ? 3 : 7, shift = value ? 2 : 3, start = tLen;
      for (let c = repeats - 3; ; c--) {
        wpcTokens[tLen] = sym; wpcExtras[tLen++] = c & mask;
        c >>= shift;
        if (!c) break;
      }
      for (let a = start, b = tLen - 1; a < b; a++, b--) {
        const tmp = wpcExtras[a]; wpcExtras[a] = wpcExtras[b]; wpcExtras[b] = tmp;
      }
      wpcFreqs[sym] += tLen - start;
    }
    i += run;
  }
  const [clcl, count] = clclLengths(wpcFreqs, wpcTokens[0]), clCodes = canonicalCodes(clcl);
  w.write(2, 0);
  for (let i = 0; i < count; i++) { const length = clcl[CODE_LENGTH_ORDER[i]]; w.write(CLCL_BITS[length], CLCL_CODE[length]); }
  for (let i = 0; i < tLen; i++) {
    const token = wpcTokens[i];
    w.write(clcl[token], clCodes[token]);
    if (token === 16) w.write(2, wpcExtras[i]); else if (token === 17) w.write(3, wpcExtras[i]);
  }
}

export function prefixCodeHeaderBits(code) {
  if (code.alphabetSize <= 1) return 0;
  if (code.simple) {
    const bits = floorLog2(code.alphabetSize - 1) + 1;
    return 4 + code.simple.length * bits + (code.simple.length === 4 ? 1 : 0);
  }
  const lengths = code.lengths;
  let last = lengths.length - 1;
  while (last > 0 && !lengths[last]) last--;
  wpcFreqs.fill(0);
  let previous = 8, extra = 0, first = -1;
  for (let i = 0; i <= last;) {
    const value = lengths[i], run = runEnd(lengths, i + 1, last, value) - i;
    let repeats = run;
    if (value && value !== previous) { if (first < 0) first = value; wpcFreqs[value]++; repeats--; previous = value; }
    if (repeats < 3) {
      if (repeats && first < 0) first = value;
      wpcFreqs[value] += repeats;
    } else {
      const sym = value ? 16 : 17, shift = value ? 2 : 3;
      if (first < 0) first = sym;
      let digits = 0;
      for (let c = repeats - 3; ; c--) { digits++; c >>= shift; if (!c) break; }
      wpcFreqs[sym] += digits; extra += digits * (value ? 2 : 3);
    }
    i += run;
  }
  headerClclScratch.set(wpcFreqs);
  const count = clclLengthsFast(headerClclScratch, first), clcl = CLCL_LEN_SCRATCH;
  let bits = 2 + extra;
  for (let i = 0; i < count; i++) bits += CLCL_BITS[clcl[CODE_LENGTH_ORDER[i]]];
  for (let t = 0; t < 18; t++) bits += wpcFreqs[t] * clcl[t];
  return bits;
}

export function uintConfig(split, msb = 0, lsb = 0) { return {split, msb, lsb, splitToken: 1 << split}; }

export function writeUintConfig(w, config, logAlphabetSize = 15) {
  w.write(ceilLog2(logAlphabetSize + 1), config.split);
  if (config.split === logAlphabetSize) return;
  w.write(ceilLog2(config.split + 1), config.msb);
  w.write(ceilLog2(config.split - config.msb + 1), config.lsb);
}

export function hybridToken(config, value, out) {
  if (value < config.splitToken) { out[0] = value; out[1] = 0; out[2] = 0; return; }
  const n = floorLog2(value), below = value - (1 << n), nbits = n - config.msb - config.lsb;
  out[0] = config.splitToken + (((n - config.split) << (config.msb + config.lsb)) | ((below >> (n - config.msb)) << config.lsb) | (below & ((1 << config.lsb) - 1)));
  out[1] = nbits; out[2] = (value >> config.lsb) & ((1 << nbits) - 1);
}

export function countToken(config, value, freqs, base = 0) {
  hybridToken(config, value, scratch);
  freqs[base + scratch[0]]++;
}

const scratch = [0, 0, 0];
export function writeHybrid(w, code, config, value, base = 0) {
  hybridToken(config, value, scratch);
  const symbol = base + scratch[0];
  w.write(code.lengths[symbol], code.codes[symbol]);
  if (scratch[1]) w.write(scratch[1], scratch[2]);
}

const CODED_MAP_LITERAL = /* @__PURE__ */ uintConfig(8), CODED_MAP_LENGTH = /* @__PURE__ */ uintConfig(4), CODED_MAP_DISTANCE = /* @__PURE__ */ uintConfig(0);
const ONE_DISTANCE_CODE = /* @__PURE__ */ buildCode(/* @__PURE__ */ Uint32Array.of(1));
const CODED_MAP_FREQ = /* @__PURE__ */ new Uint32Array(257);
let CODED_PIECE_IDX = /* @__PURE__ */ new Uint16Array(4096);
let CODED_PIECE_COPY = /* @__PURE__ */ new Uint32Array(4096);

let SMALL_CODING = false;
export const smallCoding = () => SMALL_CODING;
export const setSmallCoding = on => { SMALL_CODING = on; };
let SMALL_MAP = null;
export const setSmallMap = fn => { SMALL_MAP = fn; };
export const hasSmallMap = () => Boolean(SMALL_CODING && SMALL_MAP);
let JOB_SMALL = false;
export const jobSmall = () => JOB_SMALL;
export const setJobSmall = on => { JOB_SMALL = on; };

const PRICE_CTX_OUT = /* @__PURE__ */ new Float64Array(3);
const PRICE_CTX_FREQ = /* @__PURE__ */ new Uint32Array(257);

function priceCodedContextMap(contextMap, widest) {
  const n = contextMap.length, runs = n >= 64 && widest < 224, fLen = runs ? 257 : widest + 1;
  const freqs = PRICE_CTX_FREQ;
  freqs.fill(0, 0, fLen);
  let extraBits = 0;
  if (!runs) {
    for (let i = 0; i < n; i++) freqs[contextMap[i]]++;
  } else {
    for (let i = 0; i < n;) {
      const v = contextMap[i];
      let run = 1;
      while (i + run < n && contextMap[i + run] === v) run++;
      if (run >= 8) {
        freqs[v]++;
        const val = run - 8;
        if (val < 16) freqs[224 + val]++;
        else { const lg = 31 - Math.clz32(val); freqs[236 + lg]++; extraBits += lg; }
      } else {
        freqs[v] += run;
      }
      i += run;
    }
  }
  priceCodeStats(freqs, fLen, PRICE_CTX_OUT, Infinity);
  const sz = PRICE_CTX_OUT[0] - 1;
  return (runs ? 42 : 16) + (sz ? 5 + floorLog2(sz) : 1) + PRICE_CTX_OUT[2] + PRICE_CTX_OUT[1] + extraBits;
}

export function priceContextMap(contextMap, widest = -1) {
  if (SMALL_CODING && SMALL_MAP) return -1;
  if (widest < 0) {
    widest = 0;
    for (let i = 0; i < contextMap.length; i++) if (contextMap[i] > widest) widest = contextMap[i];
  }
  if (widest >= 256) return -1;
  const bits = widest ? ceilLog2(widest + 1) : 0;
  if (bits <= 3) {
    const simpleBits = 3 + bits * contextMap.length;
    if (bits && contextMap.length >= 64) {
      const codedBits = priceCodedContextMap(contextMap, widest);
      if (codedBits < simpleBits) return codedBits;
    }
    return simpleBits;
  }
  return priceCodedContextMap(contextMap, widest);
}

export function writeContextMap(w, contextMap) {
  let widest = 0;
  for (let i = 0; i < contextMap.length; i++) if (contextMap[i] > widest) widest = contextMap[i];
  if (SMALL_CODING && SMALL_MAP) return SMALL_MAP(w, contextMap, widest);
  const bits = widest ? ceilLog2(widest + 1) : 0;
  if (bits <= 3) {
    if (bits && contextMap.length >= 64) {
      if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
        const coded = new BitWriter(64);
        writeCodedContextMap(coded, contextMap, widest);
        if (coded.bitLength < 3 + bits * contextMap.length) { w.append(coded); return; }
      } else if (priceCodedContextMap(contextMap, widest) < 3 + bits * contextMap.length) {
        writeCodedContextMap(w, contextMap, widest);
        return;
      }
    }
    w.write(1, 1); w.write(2, bits);
    if (bits) for (let i = 0; i < contextMap.length; i++) w.write(bits, contextMap[i]);
    return;
  }
  writeCodedContextMap(w, contextMap, widest);
}

export function writeCodedContextMap(w, contextMap, widest, mtf = false, allowRuns = contextMap.length >= 64, minLength = 7) {
  w.write(1, 0); w.write(1, mtf ? 1 : 0);
  const config = CODED_MAP_LITERAL, length = CODED_MAP_LENGTH, minSymbol = 224;
  const runs = allowRuns && widest < minSymbol, fLen = runs ? minSymbol + 33 : widest + 1;
  const freqs = fLen <= 257 ? CODED_MAP_FREQ.subarray(0, fLen) : new Uint32Array(fLen);
  freqs.fill(0);
  if (CODED_PIECE_IDX.length < contextMap.length) {
    CODED_PIECE_IDX = new Uint16Array(contextMap.length);
    CODED_PIECE_COPY = new Uint32Array(contextMap.length);
  }
  const pieceIdx = CODED_PIECE_IDX, pieceCopy = CODED_PIECE_COPY;
  let pCount = 0;
  for (let i = 0; i < contextMap.length;) {
    const v = contextMap[i];
    let run = 1;
    while (runs && i + run < contextMap.length && contextMap[i + run] === v) run++;
    if (run >= minLength + 1) {
      pieceIdx[pCount] = v; pieceCopy[pCount++] = run - 1;
      freqs[v]++; countToken(length, run - 1 - minLength, freqs, minSymbol);
      i += run;
    } else {
      for (let k = 0; k < run; k++) { pieceIdx[pCount] = v; pieceCopy[pCount++] = 0; freqs[v]++; }
      i += run;
    }
  }
  const code = buildCode(freqs);
  if (!runs) {
    writeHistograms(w, {contextMap: new Uint8Array(1), histograms: [{config, code}]});
    for (let i = 0; i < pCount; i++) writeHybrid(w, code, config, pieceIdx[i]);
    return;
  }
  writeHistograms(w, {lz77: {minSymbol, minLength, lengthConfig: length}, contextMap: new Uint8Array([1, 0]), histograms: [{config: CODED_MAP_DISTANCE, code: ONE_DISTANCE_CODE}, {config, code}]});
  for (let i = 0; i < pCount; i++) {
    const index = pieceIdx[i], copy = pieceCopy[i];
    w.write(code.lengths[index], code.codes[index]);
    if (copy) writeHybrid(w, code, length, copy - minLength, minSymbol);
  }
}

export function writeHistograms(w, {lz77 = null, contextMap, histograms}) {
  w.write(1, lz77 ? 1 : 0);
  if (lz77) {
    w.writeU32([[0, 224], [0, 512], [0, 4096], [15, 8]], lz77.minSymbol);
    w.writeU32([[0, 3], [0, 4], [2, 5], [8, 9]], lz77.minLength);
    writeUintConfig(w, lz77.lengthConfig, 8);
  }
  if (contextMap.length > 1) writeContextMap(w, contextMap);
  w.write(1, 1);
  for (const histogram of histograms) writeUintConfig(w, histogram.config, 15);
  for (const histogram of histograms) {
    const size = histogram.code.alphabetSize - 1;
    if (!size) w.write(1, 0);
    else { const n = floorLog2(size); w.write(1, 1); w.write(4, n); w.write(n, size - (1 << n)); }
  }
  for (const histogram of histograms) writePrefixCode(w, histogram.code);
}

const MTF_BUF = /* @__PURE__ */ new Uint8Array(256);
export function moveToFront(map, size = 256, out = new Uint8Array(map.length)) {
  const list = MTF_BUF, n = map.length;
  for (let i = 0; i < size; i++) list[i] = i;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    for (let i = 0; i < n; i++) {
      const v = map[i]; let at = 0;
      while (list[at] !== v) at++;
      out[i] = at;
      if (at) { list.copyWithin(1, 0, at); list[0] = v; }
    }
    return out;
  } else {
    let front = 0;
    for (let i = 0; i < n; i++) {
      const v = map[i];
      if (v === front) { out[i] = 0; continue; }
      let at = 1;
      while (list[at] !== v) at++;
      out[i] = at;
      for (let j = at; j > 0; j--) list[j] = list[j - 1];
      list[0] = front = v;
    }
    return out;
  }
}
