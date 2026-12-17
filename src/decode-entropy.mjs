// SPDX-License-Identifier: MIT
import {requireDecode} from './decode-bits.mjs';
import {journalTool} from './step-journal.mjs';
import {ceilLog2, canonicalCodes, LOG_LENGTHS, LOG_CODES, SCREEN_SPECIAL_DISTANCES} from './decode-tables.mjs';

const WINDOW = 1048576;
const LENGTH_ORDER = /* @__PURE__ */ Uint8Array.of(1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15);
const var8 = r => r.read(1) ? (n => (1 << n) + r.read(n))(r.read(3)) : 0;

const PREFIX_LENGTHS = /* @__PURE__ */ new Uint8Array(32768);
const CODE_LENGTHS = /* @__PURE__ */ new Uint8Array(18);
const SIMPLE_SYMS = /* @__PURE__ */ new Int32Array(4);
const DEPTHS_2 = /* @__PURE__ */ Uint8Array.of(1, 1), DEPTHS_3 = /* @__PURE__ */ Uint8Array.of(1, 2, 2), DEPTHS_4A = /* @__PURE__ */ Uint8Array.of(2, 2, 2, 2), DEPTHS_4B = /* @__PURE__ */ Uint8Array.of(1, 2, 3, 3);
let ansScratchCap = 256;
let ansLogs = /* @__PURE__ */ new Uint8Array(256);
let ansRepeats = /* @__PURE__ */ new Uint16Array(257);
let ansCutoffs = /* @__PURE__ */ new Int32Array(256);
let ansAliases = /* @__PURE__ */ new Uint16Array(256);
let ansOffsets = /* @__PURE__ */ new Int32Array(256);
let ansUnder = /* @__PURE__ */ new Int32Array(256);
let ansOver = /* @__PURE__ */ new Int32Array(256);
function ensureAnsScratch(size) {
  if (size <= ansScratchCap) return;
  ansScratchCap = size;
  ansLogs = new Uint8Array(size);
  ansRepeats = new Uint16Array(size + 1);
  ansCutoffs = new Int32Array(size);
  ansAliases = new Uint16Array(size);
  ansOffsets = new Int32Array(size);
  ansUnder = new Int32Array(size);
  ansOver = new Int32Array(size);
}

function prefixTable(lengths, explicit) {
  let max = 0, count = 0, only = 0, space = 0;
  for (let i = 0; i < lengths.length; i++) {
    const n = lengths[i];
    if (n) {
      requireDecode(n <= 15, 'Invalid JPEG XL prefix length.');
      if (n > max) max = n;
      count++; only = i; space += 32768 >>> n;
    }
  }
  requireDecode(count > 0 && (count === 1 || space === 32768), 'Invalid JPEG XL prefix tree.');
  if (count === 1) return {single: only, bits: 0, mask: 0, table: null};
  const codes = explicit || canonicalCodes(lengths);
  if (max <= 9) {
    const size = 1 << max, table = new Uint32Array(size);
    for (let i = 0; i < lengths.length; i++) {
      const n = lengths[i];
      if (n) { const entry = i * 32 + n, step = 1 << n; for (let at = codes[i]; at < size; at += step) table[at] = entry; }
    }
    return {single: -1, bits: max, mask: size - 1, table};
  }
  const subMax = new Uint8Array(512);
  for (let i = 0; i < lengths.length; i++) {
    const n = lengths[i];
    if (n > 9) {
      const p9 = codes[i] & 511, sn = n - 9;
      if (sn > subMax[p9]) subMax[p9] = sn;
    }
  }
  let totalSize = 512;
  const subStart = new Int32Array(512);
  for (let p9 = 0; p9 < 512; p9++) if (subMax[p9]) {
    subStart[p9] = totalSize;
    totalSize += 1 << subMax[p9];
  }
  const table = new Uint32Array(totalSize);
  for (let p9 = 0; p9 < 512; p9++) if (subMax[p9]) {
    table[p9] = (0x80000000 | (subStart[p9] << 6) | ((1 << subMax[p9]) - 1)) >>> 0;
  }
  for (let i = 0; i < lengths.length; i++) {
    const n = lengths[i];
    if (!n) continue;
    const entry = i * 32 + n, c = codes[i];
    if (n <= 9) {
      const step = 1 << n;
      for (let at = c; at < 512; at += step) table[at] = entry;
    } else {
      const p9 = c & 511, base = subStart[p9], subSize = 1 << subMax[p9], step = 1 << (n - 9);
      for (let at = c >>> 9; at < subSize; at += step) table[base + at] = entry;
    }
  }
  return {single: -1, bits: max, mask: 511, table};
}

function prefixToken(r, code) {
  if (code.single >= 0) return code.single;
  const bit = r.bit, at = bit < 4294967296 ? bit >>> 3 : Math.floor(bit / 8), shift = bit & 7, b = r.buf;
  const word = (b[at] >>> shift) | (b[at + 1] << (8 - shift)) | (b[at + 2] << (16 - shift));
  let entry = code.table[word & code.mask];
  if (entry >= 0x80000000) entry = code.table[((entry & 0x7fffffff) >>> 6) + ((word >>> 9) & (entry & 63))];
  const len = entry & 31;
  if (!len || bit + len > r.bytes.length * 8) {
    requireDecode(len !== 0, 'Invalid JPEG XL prefix symbol.', r);
    requireDecode(false, 'truncated', r, true);
  }
  r.bit = bit + len;
  return entry >>> 5;
}
export {prefixToken as readPrefixSymbol};

const LENGTH_CODE = /* @__PURE__ */ prefixTable([2, 4, 3, 2, 2, 4], [0, 7, 3, 2, 1, 15]);
const ANS_LOG_CODE = /* @__PURE__ */ prefixTable([...LOG_LENGTHS, 7], [...LOG_CODES, 65]);

export function readPrefixCode(r, size) {
  requireDecode(Number.isInteger(size) && size >= 1 && size <= 32768, 'Invalid JPEG XL alphabet.', r);
  if (size === 1) return {single: 0, bits: 0, mask: 0, table: null};
  const form = r.read(2), lengths = PREFIX_LENGTHS.subarray(0, size);
  lengths.fill(0);
  if (form === 1) {
    const count = r.read(2) + 1, bits = ceilLog2(size);
    for (let i = 0; i < count; i++) {
      const symbol = r.read(bits);
      let dup = false;
      for (let j = 0; j < i; j++) if (SIMPLE_SYMS[j] === symbol) dup = true;
      requireDecode(symbol < size && !dup, 'Invalid JPEG XL simple prefix tree.', r);
      SIMPLE_SYMS[i] = symbol;
    }
    if (count === 1) return {single: SIMPLE_SYMS[0], bits: 0, mask: 0, table: null};
    const depths = count === 2 ? DEPTHS_2 : count === 3 ? DEPTHS_3 : r.read(1) ? DEPTHS_4B : DEPTHS_4A;
    for (let i = 0; i < count; i++) lengths[SIMPLE_SYMS[i]] = depths[i];
  } else {
    CODE_LENGTHS.fill(0);
    let space = 32, used = 0;
    for (let i = form; i < LENGTH_ORDER.length && space > 0; i++) {
      const n = prefixToken(r, LENGTH_CODE);
      CODE_LENGTHS[LENGTH_ORDER[i]] = n;
      if (n) { used++; space -= 32 >>> n; }
    }
    requireDecode(used === 1 || space === 0, 'Invalid JPEG XL prefix-length tree.', r);
    const code = prefixTable(CODE_LENGTHS);
    let at = 0, previous = 8, run = 0, repeated = -1;
    space = 32768;
    while (at < size && space > 0) {
      const token = prefixToken(r, code);
      if (token < 16) {
        lengths[at++] = token;
        if (token) { previous = token; space -= 32768 >>> token; }
        run = 0; repeated = -1;
      } else {
        const value = token === 16 ? previous : 0, extra = token === 16 ? 2 : 3;
        if (repeated !== value) run = 0;
        const old = run;
        run = (run ? (run - 2) * (1 << extra) : 0) + r.read(extra) + 3;
        const count = run - old;
        requireDecode(count >= 0 && count <= size - at, 'JPEG XL prefix run exceeds the alphabet.', r);
        lengths.fill(value, at, at + count); at += count; repeated = value;
        if (value) space -= count * (32768 >>> value);
      }
      requireDecode(space >= 0, 'Oversubscribed JPEG XL prefix tree.', r);
    }
    requireDecode(space === 0, 'Incomplete JPEG XL prefix tree.', r);
  }
  return prefixTable(lengths);
}

export function readUintConfig(r, logAlphabet) {
  const split = r.read(ceilLog2(logAlphabet + 1));
  requireDecode(split <= logAlphabet, 'Invalid JPEG XL integer split.', r);
  const msb = split === logAlphabet ? 0 : r.read(ceilLog2(split + 1));
  requireDecode(msb <= split, 'Invalid JPEG XL integer high bits.', r);
  const lsb = split === logAlphabet ? 0 : r.read(ceilLog2(split - msb + 1));
  requireDecode(msb + lsb <= split, 'Invalid JPEG XL integer low bits.', r);
  const splitToken = 1 << split;
  return {split, msb, lsb, splitToken, fastLimit: splitToken};
}

function readHybridUint(r, token, {split, msb, lsb}) {
  const splitToken = 1 << split;
  if (token < splitToken) return token;
  token -= splitToken;
  const msbLsb = msb + lsb;
  const bits = (token >>> msbLsb) + split - msbLsb;
  if (!(bits >= 0 && bits + msbLsb <= 31)) requireDecode(false, 'JPEG XL integer exceeds 32 bits.', r);
  const high = (1 << msb) | ((token >>> lsb) & ((1 << msb) - 1));
  let extra = 0;
  if (bits > 0) {
    const bit = r.bit;
    if (bit + bits > r.bytes.length * 8) requireDecode(false, 'truncated', r, true);
    const at = bit < 4294967296 ? bit >>> 3 : Math.floor(bit / 8), shift = bit & 7, b = r.buf;
    let word = (b[at] >>> shift) | (b[at + 1] << (8 - shift)) | (b[at + 2] << (16 - shift)) | (b[at + 3] << (24 - shift));
    if (shift) word |= b[at + 4] << (32 - shift);
    r.bit = bit + bits;
    extra = word & ((1 << bits) - 1);
  }
  return ((((high << bits) | extra) << lsb) | (token & ((1 << lsb) - 1))) >>> 0;
}

function readDistribution(r, logAlphabet, aliasOut = null) {
  const limit = 1 << logAlphabet;
  ensureAnsScratch(limit);
  let counts;
  if (r.read(1)) {
    const two = r.read(1), a = var8(r), b = two ? var8(r) : a;
    requireDecode(a < limit && b < limit && (!two || a !== b), 'Invalid JPEG XL ANS symbols.', r);
    counts = new Uint16Array(Math.max(a, b) + 1);
    counts[a] = two ? r.read(12) : 4096;
    if (two) counts[b] = 4096 - counts[a];
  } else if (r.read(1)) {
    const size = var8(r) + 1;
    requireDecode(size <= limit, 'Invalid JPEG XL flat ANS alphabet.', r);
    const each = Math.floor(4096 / size), extra = 4096 % size;
    counts = new Uint16Array(size).fill(each); counts.fill(each + 1, 0, extra);
  } else {
    let log = 0;
    while (log < 3 && r.read(1)) log++;
    const precision = r.read(log) + (1 << log) - 1, size = var8(r) + 3;
    requireDecode(precision <= 13 && size <= limit, 'Invalid JPEG XL ANS histogram.', r);
    ansRepeats.fill(0, 0, size + 1);
    let omit = -1, highest = -1;
    for (let i = 0; i < size;) {
      const value = prefixToken(r, ANS_LOG_CODE);
      ansLogs[i] = value;
      if (value === 13) {
        const n = var8(r) + 4;
        requireDecode(n <= size - i, 'JPEG XL ANS run exceeds the alphabet.', r);
        ansRepeats[i] = n; i += n;
      } else {
        if (value > highest) { highest = value; omit = i; }
        i++;
      }
    }
    requireDecode(omit >= 0 && !ansRepeats[omit + 1], 'Invalid omitted JPEG XL ANS count.', r);
    counts = new Uint16Array(size);
    let total = 0;
    for (let i = 0; i < size;) {
      if (ansRepeats[i]) {
        const value = i ? counts[i - 1] : 0, n = ansRepeats[i];
        counts.fill(value, i, i + n); total += value * n; i += n;
      } else {
        const code = ansLogs[i] - 1;
        if (i !== omit && code >= 0) {
          const bits = Math.max(0, Math.min(code, precision - ((12 - code) >> 1)));
          counts[i] = (1 << code) + (r.read(bits) << (code - bits));
          total += counts[i];
        }
        i++;
      }
    }
    requireDecode(total < 4096, 'Invalid JPEG XL ANS population.', r);
    counts[omit] = 4096 - total;
  }
  const size = 1 << logAlphabet, entry = 4096 >> logAlphabet, alias = aliasOut ?? new Uint32Array(size * 2);
  const cLen = counts.length;
  for (let s = 0; s < cLen; s++) if (counts[s] === 4096) {
    const symWord = s << 8;
    for (let i = 0; i < size; i++) { alias[i * 2] = symWord; alias[i * 2 + 1] = 4096 | ((i * entry) << 16); }
    return {counts, alias, single: s};
  }
  const cutoffs = ansCutoffs, aliases = ansAliases, offsets = ansOffsets, under = ansUnder, over = ansOver;
  let uTop = 0, oTop = 0;
  for (let i = 0; i < size; i++) {
    const v = i < cLen ? counts[i] : 0;
    cutoffs[i] = v; aliases[i] = 0; offsets[i] = 0;
    if (v < entry) under[uTop++] = i;
    else if (v > entry) over[oTop++] = i;
  }
  while (oTop > 0) {
    const from = over[--oTop], to = under[--uTop], taken = entry - cutoffs[to];
    const nextFrom = cutoffs[from] - taken;
    cutoffs[from] = nextFrom;
    aliases[to] = from; offsets[to] = nextFrom - cutoffs[to];
    if (nextFrom < entry) under[uTop++] = from;
    else if (nextFrom > entry) over[oTop++] = from;
  }
  for (let i = 0; i < size; i++) {
    const al = aliases[i], ownFreq = i < cLen ? counts[i] : 0, alFreq = al < cLen ? counts[al] : 0;
    alias[i * 2] = (cutoffs[i] & 255) | ((al & 255) << 8) | ((ownFreq & 65535) << 16);
    alias[i * 2 + 1] = (alFreq & 65535) | ((offsets[i] & 65535) << 16);
  }
  return {counts, alias, single: -1};
}

export function readContextMap(r, contexts, maxContexts = 268435457) {
  requireDecode(Number.isInteger(contexts) && contexts >= 1 && contexts <= maxContexts,
    'Invalid JPEG XL context count.', r);
  const map = new Uint8Array(contexts);
  if (contexts === 1) return map;
  if (r.read(1)) {
    const n = r.read(2);
    if (!n) return map;
    for (let i = 0; i < contexts; i++) map[i] = r.read(n);
  } else {
    const mtf = r.read(1), code = readEntropy(r, 1, {values: contexts, noLZ77: contexts <= 2});
    code.begin();
    for (let i = 0; i < contexts; i++) {
      const value = code.read(0);
      requireDecode(value < 256, 'JPEG XL context exceeds 255.', r);
      map[i] = value;
    }
    code.finish();
    if (mtf) {
      const order = Uint8Array.from({length: 256}, (_, i) => i);
      for (let i = 0; i < contexts; i++) {
        const rank = map[i], value = order[rank];
        order.copyWithin(1, 0, rank); order[0] = value; map[i] = value;
      }
    }
  }
  const seen = new Uint8Array(256);
  let max = 0, count = 0;
  for (let i = 0; i < map.length; i++) { const value = map[i]; if (value > max) max = value; if (!seen[value]) { seen[value] = 1; count++; } }
  requireDecode(count === max + 1, 'JPEG XL context map has a hole.', r);
  return map;
}

function entropyHeader(r, contexts, options) {
  const maxContexts = options.maxContexts ?? 268435456;
  requireDecode(Number.isSafeInteger(maxContexts) && maxContexts >= 1 && Number.isInteger(contexts) && contexts >= 1 && contexts <= maxContexts,
    'Invalid JPEG XL entropy context count.', r);
  const lz = !!r.read(1);
  requireDecode(!lz || !options.noLZ77, 'LZ77 is forbidden in this JPEG XL stream.', r);
  const minimum = lz ? r.u32([[0, 224], [0, 512], [0, 4096], [15, 8]]) : 0;
  const minLength = lz ? r.u32([[0, 3], [0, 4], [2, 5], [8, 9]]) : 0;
  const lengthConfig = lz ? readUintConfig(r, 8) : null;
  const map = readContextMap(r, contexts + Number(lz), maxContexts + 1);
  let count = 0;
  for (let i = 0; i < map.length; i++) if (map[i] + 1 > count) count = map[i] + 1;
  const prefix = !!r.read(1), logAlphabet = prefix ? 15 : r.read(2) + 5;
  const configs = new Array(count);
  for (let i = 0; i < count; i++) {
    const cfg = readUintConfig(r, logAlphabet);
    if (lz && minimum < cfg.fastLimit) cfg.fastLimit = minimum;
    configs[i] = cfg;
  }
  const sizes = prefix ? configs.map(() => r.read(1) ? (n => 1 + (1 << n) + r.read(n))(r.read(4)) : 1) : null;
  const aliasStride = prefix ? 0 : 2 << logAlphabet;
  const aliasTable = prefix ? null : new Uint32Array(count * aliasStride);
  return {model: {lz, minimum, minLength, lengthConfig, map, contexts, configs, prefix, logAlphabet, aliasTable}, sizes, logAlphabet, aliasStride, bit: r.bit};
}
const entropyCode = (r, head, i) => head.model.prefix
  ? readPrefixCode(r, head.sizes[i])
  : readDistribution(r, head.logAlphabet, head.model.aliasTable.subarray(i * head.aliasStride, (i + 1) * head.aliasStride));
export function readEntropy(r, contexts, options = {}) {
  const head = entropyHeader(r, contexts, options), count = head.model.configs.length, codes = new Array(count);
  for (let i = 0; i < count; i++) codes[i] = entropyCode(r, head, i);
  return new EntropyStream(r, {...head.model, codes}, options);
}
export function* readEntropyModelSteps(r, contexts, options = {}) {
  return yield* journalTool('readEntropyModel')(r, contexts, options, {header: entropyHeader, code: entropyCode});
}

export const entropyStream = (reader, model, options) => new EntropyStream(reader, model, options);
class EntropyStream {
  constructor(reader, model, {values = Number.MAX_SAFE_INTEGER, distanceMultiplier = 0, byteHistory = false} = {}) {
    requireDecode(Number.isSafeInteger(values) && values >= 0, 'Invalid JPEG XL entropy length.', reader);
    this.reader = reader;
    this.model = model;
    this.map = model.map;
    this.remaining = values;
    this.maxValues = values;
    this.distanceMultiplier = distanceMultiplier;
    this.byteHistory = byteHistory;
    this.state = null;
    this.position = 0;
    this.left = 0;
    this.distance = 0;
    this.mask = 0;
    this.history = null;
    this.finished = false;
  }
  start(reader, options) { return new EntropyStream(reader, this.model, options); }
  ensureHistory() {
    if (!this.history) {
      const cap = this.maxValues < WINDOW ? 1 << Math.max(1, ceilLog2(this.maxValues + 1)) : WINDOW;
      this.mask = cap - 1;
      this.history = this.byteHistory ? new Uint8Array(cap) : new Uint32Array(cap);
    }
    return this.history;
  }
  begin() {
    requireDecode(!this.finished, 'JPEG XL entropy stream is finished.', this.reader);
    if (!this.model.prefix && this.state === null) this.state = this.reader.read(32);
    return this;
  }
  token(cluster) {
    const code = this.model.codes[cluster];
    if (this.model.prefix) return prefixToken(this.reader, code);
    if (this.state === null || this.finished) this.begin();
    const e = this.state & 4095, shift = 12 - this.model.logAlphabet, i = e >>> shift, j = e & ((1 << shift) - 1);
    const lo = code.alias[i * 2], hi = code.alias[i * 2 + 1], own = j < (lo & 255);
    const symbol = own ? i : (lo >>> 8) & 255;
    this.state = (own ? (lo >>> 16) : (hi & 65535)) * (this.state >>> 12) + j + (own ? 0 : (hi >> 16));
    if (this.state < 65536) this.state = ((this.state << 16) | this.reader.read(16)) >>> 0;
    return symbol;
  }
  lzRun(r, m, token, distanceMultiplier) {
    this.left = readHybridUint(r, token - m.minimum, m.lengthConfig) + m.minLength - 1;
    requireDecode(this.position > 0 && this.left <= this.remaining && this.left < 0xffffffff,
      'Invalid JPEG XL LZ77 run.', r);
    const dc = m.map[m.contexts], raw = readHybridUint(r, this.token(dc), m.configs[dc]);
    let distance = raw + 1;
    if (distanceMultiplier) {
      requireDecode(Number.isSafeInteger(distanceMultiplier) && distanceMultiplier > 0,
        'Invalid JPEG XL spatial distance.', r);
      distance = raw < 120 ? Math.max(1, SCREEN_SPECIAL_DISTANCES[2 * raw] +
        distanceMultiplier * SCREEN_SPECIAL_DISTANCES[2 * raw + 1]) : raw - 119;
    }
    this.distance = Math.min(distance, this.position, WINDOW);
    return this.history[(this.position - this.distance) & this.mask];
  }
  read(context, distanceMultiplier = this.distanceMultiplier) {
    const m = this.model, r = this.reader;
    if (!(!this.finished && (context | 0) === context && context >= 0 && context < m.contexts && this.remaining > 0))
      requireDecode(false, 'Invalid JPEG XL entropy read.', r);
    this.remaining--;
    if (!m.lz) {
      const cluster = m.map[context], token = this.token(cluster), cfg = m.configs[cluster];
      this.position++;
      return token < cfg.splitToken ? token : readHybridUint(r, token, cfg);
    }
    this.ensureHistory();
    let value;
    if (this.left) {
      this.left--;
      value = this.history[(this.position - this.distance) & this.mask];
    } else {
      const cluster = m.map[context], token = this.token(cluster), cfg = m.configs[cluster];
      if (token < cfg.fastLimit) value = token;
      else if (token >= m.minimum) value = this.lzRun(r, m, token, distanceMultiplier);
      else value = token < cfg.splitToken ? token : readHybridUint(r, token, cfg);
    }
    this.history[this.position & this.mask] = value;
    this.position++;
    return value;
  }
  finish() {
    this.begin();
    requireDecode(this.left === 0 && (this.model.prefix || this.state === 0x130000),
      'Invalid JPEG XL entropy final state.', this.reader);
    this.finished = true;
    this.history = null;
  }
}

const BLOCK_BYTES = 128, BYTE_WINDOW = 0x0fffffff, SPECIAL = SCREEN_SPECIAL_DISTANCES;
const maxStreamBytes = stream => stream.remaining < 0x00ffffff ? stream.remaining * 16 + 64 : BYTE_WINDOW;
export function modelSizes(m) {
  const clusters = m.codes.length;
  return [m.map.length, clusters * 16, m.prefix ? clusters * 16 : clusters * (8 << m.logAlphabet), m.prefix ? m.codes.reduce((n, c) => n + (c.table ? c.table.byteLength : 0), 0) : 0, SPECIAL.length];
}
export function writeModel(kernels, m, at) {
  const [map, configs, codes, prefixTables, special] = at, buffer = kernels.buffer;
  const u8 = kernels.u8 ?? new Uint8Array(buffer), i8 = kernels.i8 ?? new Int8Array(buffer);
  const u32 = kernels.u32 ?? new Uint32Array(buffer), i32 = kernels.i32 ?? new Int32Array(buffer);
  u8.set(m.map, map); i8.set(SPECIAL, special);
  const cfgs = m.configs, nCfg = cfgs.length;
  for (let k = 0, p = configs >> 2; k < nCfg; k++, p += 4) {
    const c = cfgs[k];
    i32[p] = c.split; i32[p + 1] = c.msb; i32[p + 2] = c.lsb; i32[p + 3] = c.fastLimit;
  }
  if (m.prefix) {
    let table = prefixTables;
    for (let k = 0, p = codes >> 2; k < m.codes.length; k++, p += 4) {
      const code = m.codes[k];
      i32[p] = code.single; i32[p + 1] = code.mask; i32[p + 2] = table; i32[p + 3] = 0;
      if (code.table) { u32.set(code.table, table >>> 2); table += code.table.byteLength; }
    }
  } else if (m.aliasTable) {
    u32.set(m.aliasTable, codes >>> 2);
  } else {
    const stride = 2 << m.logAlphabet;
    for (let k = 0; k < m.codes.length; k++) u32.set(m.codes[k].alias, (codes >>> 2) + k * stride);
  }
  return {map, configs, codes, special};
}
export const windowBytes = stream => Math.min(stream.reader.bytes.length - Math.floor(stream.reader.bit / 8), maxStreamBytes(stream)) + 16;
export function writeBlock(kernels, stream, block, bytes, model, history) {
  const m = stream.model, r = stream.reader, start = Math.floor(r.bit / 8), length = Math.min(r.bytes.length - start, maxStreamBytes(stream));
  const u8 = kernels.u8 ?? new Uint8Array(kernels.buffer), i32 = kernels.i32, f64 = kernels.f64, lengthCfg = m.lengthConfig;
  u8.set(r.bytes.subarray(start, start + length), bytes); u8.fill(0, bytes + length, bytes + length + 16);
  const b4 = block >> 2, b8 = block >> 3;
  i32[b4] = bytes; i32[b4 + 1] = length * 8; i32[b4 + 2] = r.bit - start * 8; i32[b4 + 3] = stream.state ?? 0;
  f64[b8 + 2] = stream.remaining; f64[b8 + 3] = stream.position; f64[b8 + 4] = stream.left;
  i32[b4 + 10] = stream.distance; i32[b4 + 11] = stream.distanceMultiplier;
  i32[b4 + 12] = model.map; i32[b4 + 13] = m.contexts;
  i32[b4 + 14] = m.prefix ? 0 : model.codes; i32[b4 + 15] = m.prefix ? model.codes : 0;
  i32[b4 + 16] = m.prefix ? 1 : 0; i32[b4 + 17] = m.lz ? 1 : 0;
  i32[b4 + 18] = m.minimum; i32[b4 + 19] = m.minLength;
  i32[b4 + 20] = lengthCfg ? lengthCfg.split : 0; i32[b4 + 21] = lengthCfg ? lengthCfg.msb : 0; i32[b4 + 22] = lengthCfg ? lengthCfg.lsb : 0;
  i32[b4 + 23] = history; i32[b4 + 24] = model.configs; i32[b4 + 25] = model.special; i32[b4 + 26] = m.logAlphabet ?? 8;
  stream.base = start;
  return block;
}
export function streamSizes(stream) {
  return [BLOCK_BYTES, windowBytes(stream), ...modelSizes(stream.model), stream.model.lz ? WINDOW * 4 : 0];
}
export const STREAM_BLOCK_BYTES = BLOCK_BYTES, HISTORY_BYTES = WINDOW * 4;
const STREAM_FAULTS = {1: 'Invalid JPEG XL entropy read.', 2: 'truncated', 3: 'JPEG XL integer exceeds 32 bits.', 6: 'Invalid JPEG XL prefix symbol.', 7: 'Invalid JPEG XL LZ77 run.'};
export function syncStream(kernels, stream, block, fault = 0) {
  const i32 = kernels.i32, f64 = kernels.f64, r = stream.reader, b4 = block >> 2, b8 = block >> 3;
  r.bit = stream.base * 8 + i32[b4 + 2];
  if (!stream.model.prefix) stream.state = i32[b4 + 3] >>> 0;
  stream.remaining = f64[b8 + 2]; stream.position = f64[b8 + 3]; stream.left = f64[b8 + 4]; stream.distance = i32[b4 + 10];
  if (STREAM_FAULTS[fault]) requireDecode(false, STREAM_FAULTS[fault], r, fault === 2);
}

export function readPermutation(code, size, skip = 0) {
  requireDecode(Number.isInteger(size) && size >= 0 && size <= 1 << 20 && Number.isInteger(skip) && skip >= 0 && skip <= size,
    'Invalid JPEG XL permutation size.');
  const context = value => Math.min(7, ceilLog2(value + 1));
  const end = code.read(context(size));
  requireDecode(end <= size - skip, 'Invalid JPEG XL permutation length.');
  const pool = size - skip, tree = new Uint32Array(pool + 1), out = new Uint32Array(size);
  for (let i = 1; i <= pool; i++) tree[i] = i & -i;
  for (let i = 0; i < skip; i++) out[i] = i;
  let previous = 0;
  const topBit = pool ? 1 << (31 - Math.clz32(pool)) : 0;
  for (let i = 0; i < pool; i++) {
    let rank = i < end ? code.read(context(previous)) : 0;
    requireDecode(rank < pool - i, 'Invalid JPEG XL permutation digit.');
    previous = rank;
    let at = 0;
    for (let bit = topBit; bit; bit >>= 1) {
      const next = at + bit;
      if (next <= pool && tree[next] <= rank) { rank -= tree[next]; at = next; }
    }
    out[skip + i] = skip + at;
    for (let next = at + 1; next <= pool; next += next & -next) tree[next]--;
  }
  return out;
}
