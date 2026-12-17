// SPDX-License-Identifier: MIT
import {BitWriter, floorLog2} from './bits.mjs';
import {priceCode, priceCodeStats, canonicalCodes, prefixCodeHeaderBits, uintConfig, hybridToken, writeHistograms, writeContextMap, priceContextMap, hasSmallMap, moveToFront as mapMoveToFront} from './prefix.mjs';

const MAP_LITERAL = uintConfig(8), MAP_LENGTH = uintConfig(4), MAP_DISTANCE = uintConfig(0), MAP_MIN_SYMBOL = 224;
const ONE_HIST_MAP = new Uint8Array(1), TWO_HIST_MAP = new Uint8Array([1, 0]);


const HEAD = new Int32Array(1 << 15).fill(-1);
let PREV = new Int32Array(0);
let RUNS = new Uint32Array(0);
let PIECE_VAL = new Uint8Array(4096);
let PIECE_LEN = new Uint32Array(4096);
let PIECE_DIST = new Uint32Array(4096);
let TOK_L0 = new Uint8Array(4096);
let TOK_L1 = new Uint8Array(4096);
let TOK_L2 = new Uint32Array(4096);
let TOK_D0 = new Uint8Array(4096);
let TOK_D1 = new Uint8Array(4096);
let TOK_D2 = new Uint32Array(4096);
const LITERALS_SCRATCH = new Uint32Array(MAP_MIN_SYMBOL + 40);
const DISTANCES_SCRATCH = new Uint32Array(40);
const mapSlots = [0, 0, 0];

let parseHadShort = false;
function mapParseFlat(values, minLength, chain = 64) {
  const n = values.length, head = HEAD;
  if (PREV.length < n) PREV = new Int32Array(n);
  if (RUNS.length < n) RUNS = new Uint32Array(n);
  if (PIECE_VAL.length < n) {
    PIECE_VAL = new Uint8Array(n);
    PIECE_LEN = new Uint32Array(n);
    PIECE_DIST = new Uint32Array(n);
    TOK_L0 = new Uint8Array(n);
    TOK_L1 = new Uint8Array(n);
    TOK_L2 = new Uint32Array(n);
    TOK_D0 = new Uint8Array(n);
    TOK_D1 = new Uint8Array(n);
    TOK_D2 = new Uint32Array(n);
  }
  const prev = PREV, runs = RUNS, pVal = PIECE_VAL, pLen = PIECE_LEN, pDist = PIECE_DIST;
  if (n > 0) {
    runs[n - 1] = 0;
    for (let i = n - 2; i >= 0; i--) runs[i] = values[i] === values[i + 1] ? runs[i + 1] + 1 : 0;
  }
  const key = i => ((values[i] * 31 + values[i + 1]) * 31 + values[i + 2]) & 32767;
  const insert = i => { if (i + 2 < n) { const k = key(i); prev[i] = head[k]; head[k] = i; } };
  let count = 0;
  parseHadShort = false;
  try {
    for (let i = 0; i < n;) {
      const run = runs[i];
      let bestLength = run >= minLength ? run : minLength - 1, bestDistance = 0;
      if (i + 2 < n) {
        for (let j = head[key(i)], tries = 0; j >= 0 && tries < chain; j = prev[j], tries++) {
          const rj = runs[j];
          if (rj !== run) {
            if (run === bestLength && rj > run) { bestLength = run + 1; bestDistance = i - j; }
            continue;
          }
          if (bestLength > run && (i + bestLength >= n || values[j + bestLength] !== values[i + bestLength])) continue;
          let length = run + 1;
          while (i + length < n && values[j + length] === values[i + length]) length++;
          if (length > bestLength) { bestLength = length; bestDistance = i - j; }
        }
      }
      if (run >= minLength && run + 1 > bestLength) {
        pVal[count] = values[i]; pLen[count] = 0; pDist[count++] = 0;
        insert(i); i++; bestLength = run; bestDistance = 1;
      }
      if (bestLength >= minLength) {
        if (bestLength < 5) parseHadShort = true;
        pVal[count] = 0; pLen[count] = bestLength; pDist[count++] = bestDistance;
        for (let k = 0; k < bestLength; k++) insert(i + k);
        i += bestLength;
      } else {
        pVal[count] = values[i]; pLen[count] = 0; pDist[count++] = 0;
        insert(i); i++;
      }
    }
    return count;
  } finally {
    for (let i = 0; i + 2 < n; i++) head[key(i)] = -1;
  }
}

function codedMap(map, mtf, minLength, moved, limitBits = Infinity, reusedCount = -1) {
  const values = mtf ? moved ?? mapMoveToFront(map) : map, w = new BitWriter(256);
  w.write(1, 0); w.write(1, mtf ? 1 : 0);
  if (!minLength) {
    let widest = 0;
    for (let i = 0; i < values.length; i++) if (values[i] > widest) widest = values[i];
    const freqs = LITERALS_SCRATCH.subarray(0, widest + 1);
    freqs.fill(0);
    for (let i = 0; i < values.length; i++) freqs[values[i]]++;
    const code = priceCode(freqs);
    let dataBits = 0;
    for (let s = 0; s <= widest; s++) if (freqs[s]) dataBits += freqs[s] * code.lengths[s];
    if (2 + 12 + dataBits >= limitBits) return null;
    code.codes = canonicalCodes(code.lengths);
    writeHistograms(w, {contextMap: ONE_HIST_MAP, histograms: [{config: MAP_LITERAL, code}]});
    if (w.bitLength + dataBits >= limitBits) return null;
    const lengths = code.lengths, codes = code.codes;
    for (let i = 0; i < values.length; i++) { const v = values[i]; w.write(lengths[v], codes[v]); }
    return w;
  }
  if (reusedCount < 0) for (let i = 0; i < values.length; i++) if (values[i] >= MAP_MIN_SYMBOL) return null;
  const count = reusedCount >= 0 ? reusedCount : mapParseFlat(values, minLength);
  const literals = LITERALS_SCRATCH, distances = DISTANCES_SCRATCH;
  literals.fill(0); distances.fill(0);
  const pVal = PIECE_VAL, pLen = PIECE_LEN, pDist = PIECE_DIST;
  const tl0 = TOK_L0, tl1 = TOK_L1, tl2 = TOK_L2, td0 = TOK_D0, td1 = TOK_D1, td2 = TOK_D2;
  let extraBits = 0;
  for (let i = 0; i < count; i++) {
    const length = pLen[i];
    if (!length) { literals[pVal[i]]++; continue; }
    hybridToken(MAP_LENGTH, length - minLength, mapSlots);
    const l0 = mapSlots[0], l1 = mapSlots[1], l2 = mapSlots[2];
    tl0[i] = l0; tl1[i] = l1; tl2[i] = l2;
    hybridToken(MAP_DISTANCE, pDist[i] - 1, mapSlots);
    const d0 = mapSlots[0], d1 = mapSlots[1], d2 = mapSlots[2];
    td0[i] = d0; td1[i] = d1; td2[i] = d2;
    literals[MAP_MIN_SYMBOL + l0]++; distances[d0]++;
    extraBits += l1 + d1;
  }
  const literal = priceCode(literals), distance = priceCode(distances);
  let payloadBits = extraBits;
  for (let s = 0; s < literal.alphabetSize; s++) if (literals[s]) payloadBits += literals[s] * literal.lengths[s];
  for (let s = 0; s < distance.alphabetSize; s++) if (distances[s]) payloadBits += distances[s] * distance.lengths[s];
  if (2 + 20 + payloadBits >= limitBits) return null;
  literal.codes = canonicalCodes(literal.lengths);
  distance.codes = canonicalCodes(distance.lengths);
  writeHistograms(w, {lz77: {minSymbol: MAP_MIN_SYMBOL, minLength, lengthConfig: MAP_LENGTH}, contextMap: TWO_HIST_MAP,
    histograms: [{config: MAP_DISTANCE, code: distance}, {config: MAP_LITERAL, code: literal}]});
  if (w.bitLength + payloadBits >= limitBits) return null;
  const litLengths = literal.lengths, litCodes = literal.codes, distLengths = distance.lengths, distCodes = distance.codes;
  for (let i = 0; i < count; i++) {
    if (!pLen[i]) { const v = pVal[i]; w.write(litLengths[v], litCodes[v]); continue; }
    const s = MAP_MIN_SYMBOL + tl0[i], l1 = tl1[i], d0 = td0[i], d1 = td1[i];
    w.write(litLengths[s], litCodes[s]); if (l1) w.write(l1, tl2[i]);
    w.write(distLengths[d0], distCodes[d0]); if (d1) w.write(d1, td2[i]);
  }
  return w;
}

function writeSmallestContextMapLean(w, map, lz, limitBits) {
  let cap = limitBits < Infinity ? Math.floor(limitBits) + 1 : Infinity;
  const plain = new BitWriter(256);
  writeContextMap(plain, map);
  let best = plain.bitLength < cap ? plain : null;
  if (best) cap = best.bitLength;
  const moved = map.length >= 16 ? mapMoveToFront(map) : null;
  if (map.length >= 16) for (const mtf of [false, true]) {
    const c0 = codedMap(map, mtf, 0, moved, cap);
    if (c0 && c0.bitLength < cap) { best = c0; cap = c0.bitLength; }
    if (!lz) continue;
    const values = mtf ? moved : map;
    let over = false;
    for (let i = 0; i < values.length; i++) if (values[i] >= MAP_MIN_SYMBOL) { over = true; break; }
    if (over) continue;
    const count3 = mapParseFlat(values, 3);
    const c3 = codedMap(map, mtf, 3, moved, cap, count3);
    if (c3 && c3.bitLength < cap) { best = c3; cap = c3.bitLength; }
    const c5 = codedMap(map, mtf, 5, moved, cap, parseHadShort ? -1 : count3);
    if (c5 && c5.bitLength < cap) { best = c5; cap = c5.bitLength; }
  }
  if (!best) return false;
  w.append(best);
  return true;
}

const CODE_STATS = /* @__PURE__ */ new Float64Array(3);
const CODE_STATS_D = /* @__PURE__ */ new Float64Array(3);
let MTF_SCRATCH = /* @__PURE__ */ new Uint8Array(4096);
function ensureTokCap(n) {
  if (TOK_L0.length < n) {
    TOK_L0 = new Uint8Array(n); TOK_L1 = new Uint8Array(n); TOK_L2 = new Uint32Array(n);
    TOK_D0 = new Uint8Array(n); TOK_D1 = new Uint8Array(n); TOK_D2 = new Uint32Array(n);
  }
}
function mapParseFlatFast(values, minLength, chain = 64) {
  const n = values.length, head = HEAD;
  if (PREV.length < n) PREV = new Int32Array(n);
  if (RUNS.length < n) RUNS = new Uint32Array(n);
  if (PIECE_VAL.length < n) {
    PIECE_VAL = new Uint8Array(n);
    PIECE_LEN = new Uint32Array(n);
    PIECE_DIST = new Uint32Array(n);
  }
  const prev = PREV, runs = RUNS, pVal = PIECE_VAL, pLen = PIECE_LEN, pDist = PIECE_DIST;
  if (n > 0) {
    runs[n - 1] = 0;
    for (let i = n - 2; i >= 0; i--) runs[i] = values[i] === values[i + 1] ? runs[i + 1] + 1 : 0;
  }
  const key = i => ((values[i] * 31 + values[i + 1]) * 31 + values[i + 2]) & 32767;
  const insert = i => { if (i + 2 < n) { const k = key(i); prev[i] = head[k]; head[k] = i; } };
  let count = 0, hadShort = false;
  try {
    for (let i = 0; i < n;) {
      const run = runs[i];
      let bestLength = run >= minLength ? run : minLength - 1, bestDistance = 0;
      if (i + 2 < n) {
        for (let j = head[key(i)], tries = 0; j >= 0 && tries < chain; j = prev[j], tries++) {
          const rj = runs[j];
          if (rj !== run) {
            if (run === bestLength && rj > run) { bestLength = run + 1; bestDistance = i - j; }
            continue;
          }
          if (bestLength > run && (i + bestLength >= n || values[j + bestLength] !== values[i + bestLength])) continue;
          let length = run + 1;
          while (i + length < n && values[j + length] === values[i + length]) length++;
          if (length > bestLength) { bestLength = length; bestDistance = i - j; }
        }
      }
      if (run >= minLength && run + 1 > bestLength) {
        pVal[count] = values[i]; pLen[count] = 0; pDist[count++] = 0;
        insert(i); i++; bestLength = run; bestDistance = 1;
      }
      if (bestLength >= minLength) {
        if (bestLength < 5) hadShort = true;
        pVal[count] = 0; pLen[count] = bestLength; pDist[count++] = bestDistance;
        for (let k = 0; k < bestLength; k++) insert(i + k);
        i += bestLength;
      } else {
        pVal[count] = values[i]; pLen[count] = 0; pDist[count++] = 0;
        insert(i); i++;
      }
    }
    return {count, hadShort, pVal, pLen, pDist};
  } finally {
    for (let i = 0; i + 2 < n; i++) head[key(i)] = -1;
  }
}
const PLAIN_OUT = {widest: 0, distinct: 0, total: Infinity};
function priceCodedPlain(values, mtf, cap, keepHdr, knownWidest = -1) {
  let widest = knownWidest, distinct = 0;
  if (widest < 0) {
    widest = 0;
    for (let i = 0; i < values.length; i++) if (values[i] > widest) widest = values[i];
  }
  const fLen = widest + 1, freqs = LITERALS_SCRATCH.subarray(0, fLen);
  freqs.fill(0);
  for (let i = 0; i < values.length; i++) { const v = values[i]; if (!freqs[v]) distinct++; freqs[v]++; }
  if (!keepHdr) {
    PLAIN_OUT.widest = widest; PLAIN_OUT.distinct = distinct; PLAIN_OUT.total = Infinity;
    if (!priceCodeStats(freqs, fLen, CODE_STATS, cap - 17)) return PLAIN_OUT;
    const sz = CODE_STATS[0] - 1;
    const total = 16 + (sz ? 5 + floorLog2(sz) : 1) + CODE_STATS[2] + CODE_STATS[1];
    if (total < cap) PLAIN_OUT.total = total;
    return PLAIN_OUT;
  }
  const code = priceCode(freqs);
  let dataBits = 0;
  for (let s = 0; s <= widest; s++) if (freqs[s]) dataBits += freqs[s] * code.lengths[s];
  if (17 + dataBits >= cap) return {widest, distinct, total: Infinity};
  const sz = code.alphabetSize - 1;
  const total = 16 + (sz ? 5 + floorLog2(sz) : 1) + prefixCodeHeaderBits(code) + dataBits;
  if (total >= cap) return {widest, distinct, total: Infinity};
  return {widest, distinct, total, mtf, code, values};
}
function priceLzFreqs(literals, distances, extraBits, minLength, cap) {
  const framing = minLength === 3 ? 39 : 41;
  if (framing + 2 + extraBits >= cap) return Infinity;
  if (!priceCodeStats(literals, MAP_MIN_SYMBOL + 40, CODE_STATS, cap - framing - 2 - extraBits)) return Infinity;
  const payloadSoFar = extraBits + CODE_STATS[1];
  if (!priceCodeStats(distances, 40, CODE_STATS_D, cap - framing - 2 - payloadSoFar)) return Infinity;
  const dSz = CODE_STATS_D[0] - 1, lSz = CODE_STATS[0] - 1;
  const total = framing + (dSz ? 5 + floorLog2(dSz) : 1) + (lSz ? 5 + floorLog2(lSz) : 1) +
    CODE_STATS_D[2] + CODE_STATS[2] + payloadSoFar + CODE_STATS_D[1];
  return total < cap ? total : Infinity;
}
function priceCodedLz(parsed, mtf, minLength, cap, keepHdr) {
  const {count, pVal, pLen, pDist} = parsed;
  const literals = LITERALS_SCRATCH, distances = DISTANCES_SCRATCH;
  literals.fill(0); distances.fill(0);
  let tl0, tl1, tl2, td0, td1, td2;
  if (keepHdr) {
    ensureTokCap(count);
    tl0 = TOK_L0; tl1 = TOK_L1; tl2 = TOK_L2; td0 = TOK_D0; td1 = TOK_D1; td2 = TOK_D2;
  }
  let extraBits = 0;
  for (let i = 0; i < count; i++) {
    const length = pLen[i];
    if (!length) { literals[pVal[i]]++; continue; }
    hybridToken(MAP_LENGTH, length - minLength, mapSlots);
    const l0 = mapSlots[0], l1 = mapSlots[1], l2 = mapSlots[2];
    hybridToken(MAP_DISTANCE, pDist[i] - 1, mapSlots);
    const d0 = mapSlots[0], d1 = mapSlots[1], d2 = mapSlots[2];
    if (keepHdr) { tl0[i] = l0; tl1[i] = l1; tl2[i] = l2; td0[i] = d0; td1[i] = d1; td2[i] = d2; }
    literals[MAP_MIN_SYMBOL + l0]++; distances[d0]++;
    extraBits += l1 + d1;
  }
  if (!keepHdr) {
    const total = priceLzFreqs(literals, distances, extraBits, minLength, cap);
    return total < cap ? total : Infinity;
  }
  const literal = priceCode(literals), distance = priceCode(distances);
  let payloadBits = extraBits;
  for (let s = 0; s < literal.alphabetSize; s++) if (literals[s]) payloadBits += literals[s] * literal.lengths[s];
  for (let s = 0; s < distance.alphabetSize; s++) if (distances[s]) payloadBits += distances[s] * distance.lengths[s];
  const framing = minLength === 3 ? 39 : 41;
  if (framing + 2 + payloadBits >= cap) return null;
  const dSz = distance.alphabetSize - 1, lSz = literal.alphabetSize - 1;
  const total = framing + (dSz ? 5 + floorLog2(dSz) : 1) + (lSz ? 5 + floorLog2(lSz) : 1) +
    prefixCodeHeaderBits(distance) + prefixCodeHeaderBits(literal) + payloadBits;
  if (total >= cap) return null;
  return {
    total, mtf, minLength, literal, distance, count,
    pVal: pVal.slice(0, count), pLen: pLen.slice(0, count),
    tl0: tl0.slice(0, count), tl1: tl1.slice(0, count), tl2: tl2.slice(0, count),
    td0: td0.slice(0, count), td1: td1.slice(0, count), td2: td2.slice(0, count),
  };
}
function chooseSmallestContextMap(map, lz, limitBits, kernels, writeTarget) {
  let cap = limitBits < Infinity ? Math.floor(limitBits) + 1 : Infinity;
  let widest = 0;
  for (let i = 0; i < map.length; i++) if (map[i] > widest) widest = map[i];
  let plain = null, plainBits = priceContextMap(map, widest);
  if (plainBits < 0) {
    plain = new BitWriter(256);
    writeContextMap(plain, map);
    plainBits = plain.bitLength;
  }
  let bestKind = plainBits < cap ? 1 : 0, bestWin = bestKind ? plain : null;
  if (bestKind) cap = plainBits;
  const keepHdr = !!writeTarget;
  let moved = null;
  if (map.length >= 16) {
    if (keepHdr) moved = mapMoveToFront(map, widest + 1);
    else {
      if (MTF_SCRATCH.length < map.length) MTF_SCRATCH = new Uint8Array(Math.max(map.length, MTF_SCRATCH.length * 2));
      moved = mapMoveToFront(map, widest + 1, MTF_SCRATCH.subarray(0, map.length));
    }
  }
  const hasWasm = !!kernels?.mapParse;
  if (map.length >= 16) for (let mtfIdx = 0; mtfIdx < 2; mtfIdx++) {
    const mtf = mtfIdx === 1, values = mtf ? moved : map;
    const c0 = priceCodedPlain(values, mtf, cap, keepHdr, mtf ? -1 : widest);
    if (c0.total < cap) { cap = c0.total; bestKind = 2; bestWin = keepHdr ? c0 : null; }
    if (!lz || c0.widest >= MAP_MIN_SYMBOL) continue;
    if (c0.distinct >= 5) {
      const d = floorLog2(c0.distinct);
      if (40 + c0.distinct * d + 2 * (c0.distinct - (1 << d)) >= cap) continue;
    }
    if (!keepHdr && hasWasm) {
      const p3 = kernels.mapParse(values, 3, 64, false, true);
      const t3 = priceLzFreqs(p3.literals, p3.distances, p3.extraBits, 3, cap);
      if (t3 < cap) { cap = t3; bestKind = 3; }
      if (p3.hadShort) {
        const p5 = kernels.mapParse(values, 5, 64, true, true);
        const t5 = priceLzFreqs(p5.literals, p5.distances, p5.extraBits, 5, cap);
        if (t5 < cap) { cap = t5; bestKind = 3; }
      } else {
        p3.literals.set(p3.len5, MAP_MIN_SYMBOL);
        const t5 = priceLzFreqs(p3.literals, p3.distances, p3.extraBits5, 5, cap);
        if (t5 < cap) { cap = t5; bestKind = 3; }
      }
    } else if (hasWasm) {
      const p3 = kernels.mapParse(values, 3, 64, false, false);
      const c3 = priceCodedLz(p3, mtf, 3, cap, true);
      if (c3 && c3.total < cap) { cap = c3.total; bestKind = 3; bestWin = c3; }
      const p5 = p3.hadShort ? kernels.mapParse(values, 5, 64, true, false) : p3;
      const c5 = priceCodedLz(p5, mtf, 5, cap, true);
      if (c5 && c5.total < cap) { cap = c5.total; bestKind = 3; bestWin = c5; }
    } else {
      const p3 = mapParseFlatFast(values, 3);
      if (!keepHdr) {
        const t3 = priceCodedLz(p3, mtf, 3, cap, false);
        if (t3 < cap) { cap = t3; bestKind = 3; }
        const p5 = p3.hadShort ? mapParseFlatFast(values, 5) : p3;
        const t5 = priceCodedLz(p5, mtf, 5, cap, false);
        if (t5 < cap) { cap = t5; bestKind = 3; }
      } else {
        const c3 = priceCodedLz(p3, mtf, 3, cap, true);
        if (c3 && c3.total < cap) { cap = c3.total; bestKind = 3; bestWin = c3; }
        const p5 = p3.hadShort ? mapParseFlatFast(values, 5) : p3;
        const c5 = priceCodedLz(p5, mtf, 5, cap, true);
        if (c5 && c5.total < cap) { cap = c5.total; bestKind = 3; bestWin = c5; }
      }
    }
  }
  if (!bestKind) return -1;
  if (writeTarget) {
    if (bestKind === 1) {
      if (bestWin) writeTarget.append(bestWin);
      else writeContextMap(writeTarget, map);
    } else if (bestKind === 2) {
      const {mtf, code, values} = bestWin, lengths = code.lengths, codes = canonicalCodes(lengths);
      writeTarget.write(1, 0); writeTarget.write(1, mtf ? 1 : 0);
      writeHistograms(writeTarget, {contextMap: ONE_HIST_MAP, histograms: [{config: MAP_LITERAL, code}]});
      for (let i = 0; i < values.length; i++) { const v = values[i]; writeTarget.write(lengths[v], codes[v]); }
    } else {
      const {mtf, minLength, literal, distance, count, pVal, pLen, tl0, tl1, tl2, td0, td1, td2} = bestWin;
      const litLengths = literal.lengths, litCodes = canonicalCodes(litLengths);
      const distLengths = distance.lengths, distCodes = canonicalCodes(distLengths);
      writeTarget.write(1, 0); writeTarget.write(1, mtf ? 1 : 0);
      writeHistograms(writeTarget, {lz77: {minSymbol: MAP_MIN_SYMBOL, minLength, lengthConfig: MAP_LENGTH}, contextMap: TWO_HIST_MAP,
        histograms: [{config: MAP_DISTANCE, code: distance}, {config: MAP_LITERAL, code: literal}]});
      for (let i = 0; i < count; i++) {
        if (!pLen[i]) { const v = pVal[i]; writeTarget.write(litLengths[v], litCodes[v]); continue; }
        const s = MAP_MIN_SYMBOL + tl0[i], l1 = tl1[i], d0 = td0[i], d1 = td1[i];
        writeTarget.write(litLengths[s], litCodes[s]); if (l1) writeTarget.write(l1, tl2[i]);
        writeTarget.write(distLengths[d0], distCodes[d0]); if (d1) writeTarget.write(d1, td2[i]);
      }
    }
  }
  return cap;
}
export function priceSmallestContextMap(map, lz = true, limitBits = Infinity, kernels = null) {
  if (kernels?.priceSmallestMap && !hasSmallMap() && map instanceof Uint8Array && map.length > 0 && map.length <= 65536) {
    return kernels.priceSmallestMap(map, null, map.length, lz, limitBits);
  }
  return chooseSmallestContextMap(map, lz, limitBits, kernels, null);
}

export function writeSmallestContextMap(w, map, lz = true, limitBits = Infinity, kernels = null) {
  return (typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? writeSmallestContextMapLean(w, map, lz, limitBits) : chooseSmallestContextMap(map, lz, limitBits, kernels, w) >= 0;
}
