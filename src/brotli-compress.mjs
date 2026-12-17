// SPDX-License-Identifier: MIT
import {jpegKernels} from './jpeg-kernels.mjs';
import {readAll, journaling, journalJoin, journalTool} from './step-journal.mjs';
import {BitWriter, floorLog2, ceilLog2, complete} from './bits.mjs';
import {buildCode, canonicalCodes, writePrefixCode, moveToFront} from './prefix.mjs';
import {fault} from './fault.mjs';
import {populationBits} from './population-bits.mjs';
import {INSERT_BITS, COPY_BITS, INSERT_BASE, COPY_BASE, literalContext} from './brotli-read.mjs';

const invalid = message => fault('JXL_INPUT', 'Brotli: ' + message);
const need = (value, message = 'corrupt stream') => { if (!value) throw invalid(message); };
const tooLarge = () => fault('JXL_SIZE', 'Brotli: over maxOutputLength');
const COMMAND_GROUP = [128,192,384,256,320,512,448,576,640];
const COUNT_BITS = [2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,6,6,7,8,9,10,11,12,13,24];
const COUNT_BASE = /* @__PURE__ */ (() => { let s = 1; return COUNT_BITS.map(n => { const v = s; s += 1 << n; return v; }); })();
const jpegRecompressBrotli = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_JPEG_RECOMPRESS === false);

function admission(bytes, options) {
  if (!(bytes instanceof Uint8Array)) throw invalid('bytes: Uint8Array');
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw invalid('options: object');
  const maximum = options.maxOutputLength ?? Number.MAX_SAFE_INTEGER;
  if (!Number.isSafeInteger(maximum) || maximum < 0) throw invalid('maxOutputLength: nonnegative integer');
  return maximum;
}
function lengthCode(length, base) {
  let low = 0, high = base.length;
  while (low + 1 < high) { const middle = (low + high) >> 1; if (length < base[middle]) high = middle; else low = middle; }
  return low;
}
function tree(frequencies, alphabetSize) {
  if (!frequencies.some(value => value)) frequencies[0] = 1;
  return {...buildCode(frequencies), alphabetSize};
}
const symbol = (writer, code, value) => writer.write(code.lengths[value], code.codes[value]);

function shortCode(history, distance) {
  for (let k = 0; k < 4; k++) if (history[k] === distance) return k;
  for (let c = 4; c < 16; c++) {
    const delta = c < 10 ? c - 4 : c - 10;
    if (history[c < 10 ? 0 : 1] + ((delta & 1) ? 1 : -1) * ((delta >> 1) + 1) === distance) return c;
  }
  return -1;
}
function matchScore(length, distance, history) {
  const sc = shortCode(history, distance);
  return length * 6 - (sc === 0 ? 5 : sc > 0 ? 10 : 10 + floorLog2(distance + 3));
}

function matcher(data, windowBits, cache = false, thorough = false) {
  const span = 1 << Math.min(windowBits, Math.max(16, ceilLog2(data.length))), mask = span - 1, reach = (1 << windowBits) - 16;
  const heads = new Int32Array(65536).fill(-1), previous = new Int32Array(span).fill(-1);
  const heads3 = (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) ? null : thorough ? new Int32Array(32768).fill(-1) : null;
  const hash = at => Math.imul((data[at] | data[at + 1] << 8 | data[at + 2] << 16 | data[at + 3] << 24), 0x1e35a7bd) >>> 16;
  const hash3 = at => Math.imul((data[at] | data[at + 1] << 8 | data[at + 2] << 16), 0x1e35a7bd) >>> 17;
  return {
    history: [4, 11, 15, 16],
    insert(at, deep = thorough) {
      if (at + 3 < data.length) { const key = hash(at); previous[at & mask] = heads[key]; heads[key] = at; }
      if (deep && heads3 && at + 2 < data.length) heads3[hash3(at)] = at;
    },
    fill(from, to, deep = thorough) {
      const end = Math.min(to, data.length - 3);
      for (let at = from; at < end; at++) {
        const key = Math.imul(data[at] | data[at + 1] << 8 | data[at + 2] << 16 | data[at + 3] << 24, 0x1e35a7bd) >>> 16;
        previous[at & mask] = heads[key]; heads[key] = at;
      }
      if (deep && heads3) for (let at = from, last = Math.min(to, data.length - 2); at < last; at++) heads3[Math.imul(data[at] | data[at + 1] << 8 | data[at + 2] << 16, 0x1e35a7bd) >>> 17] = at;
    },
    find(at, end, useCache, deep = thorough) {
      const available = end - at;
      if (available < (useCache ? 3 : 4)) return {length: 0, distance: 0, score: 0};
      const oldest = Math.max(0, at - reach);
      if ((typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) || !useCache) {
        let probe = heads[hash(at)], length = 3, distance = 0, attempts = 32;
        while (probe >= oldest && attempts--) {
          if (data[probe] === data[at] && data[probe + 1] === data[at + 1] && data[probe + 2] === data[at + 2] && data[probe + length] === data[at + length]) {
            let count = 3; while (count < available && data[probe + count] === data[at + count]) count++;
            if (count > length) { length = count; distance = at - probe; if (length === available) break; }
          }
          const next = previous[probe & mask]; if (next >= probe) break; probe = next;
        }
        return {length: distance ? length : 0, distance, score: length * 6};
      }
      let bestLen = 0, bestDist = 0, bestScore = 3;
      for (let k = 0; k < 4; k++) {
        const d = this.history[k];
        if (d > at - oldest) continue;
        let count = 0; while (count < available && data[at - d + count] === data[at + count]) count++;
        if (count >= 3) {
          const sc = count * 6 - (k === 0 ? 5 : 9);
          if (sc > bestScore) { bestScore = sc; bestLen = count; bestDist = d; if (bestLen === available) return {length: bestLen, distance: bestDist, score: bestScore}; }
        }
      }
      if (bestLen < 4 && deep && heads3) {
        const p3 = heads3[hash3(at)];
        if (p3 >= oldest && at - p3 <= 256 && data[p3] === data[at] && data[p3 + 1] === data[at + 1] && data[p3 + 2] === data[at + 2]) {
          const d = at - p3, sc = matchScore(3, d, this.history);
          if (sc > bestScore) { bestLen = 3; bestDist = d; bestScore = sc; }
        }
      }
      if (available >= 4 && bestLen < available) {
        let probe = heads[hash(at)], minLen = deep ? Math.max(3, bestLen - 2) : Math.max(3, bestLen), attempts = deep ? 128 : 32;
        while (probe >= oldest && attempts--) {
          if (data[probe + minLen] === data[at + minLen] && data[probe] === data[at] && data[probe + 1] === data[at + 1] && data[probe + 2] === data[at + 2]) {
            let count = 3; while (count < available && data[probe + count] === data[at + count]) count++;
            if (count >= 4) {
              const d = at - probe, sc = matchScore(count, d, this.history);
              if (sc > bestScore) { bestScore = sc; bestLen = count; bestDist = d; minLen = deep ? Math.max(3, bestLen - 2) : bestLen; if (bestLen === available) break; }
            }
          }
          const next = previous[probe & mask]; if (next >= probe) break; probe = next;
        }
      }
      return {length: bestDist ? bestLen : 0, distance: bestDist, score: bestScore};
    },
  };
}

function matchesFor(data, at, to, end, matches, cache, thorough, found) {
  while (at < to) {
    const match = matches.find(at, end, cache, thorough); matches.insert(at, thorough);
    if (!match.length) { at++; continue; }
    if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && thorough && at + 1 < end && match.length < 32) {
      const next = matches.find(at + 1, end, true, true);
      if (next.length && next.score > match.score + 5) { at++; continue; }
    }
    found.push(at, match.length, match.distance);
    if (!(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && (!cache || shortCode(matches.history, match.distance))) { matches.history.pop(); matches.history.unshift(match.distance); }
    matches.fill(at + 1, at + match.length, thorough);
    at += match.length;
  }
  return at;
}
function encodeDistance(distance, postfix, direct) {
  if (distance <= direct) return {code: 15 + distance, bits: 0, extra: 0};
  const u = distance - direct - 1, low = u & ((1 << postfix) - 1), v = (u >>> postfix) + 4;
  const bits = floorLog2(v) - 1, high = (v >>> bits) & 1;
  return {code: 16 + direct + ((((bits - 1) << 1 | high) << postfix) | low), bits, extra: v - ((2 + high) << bits)};
}
function commandsFor(data, start, end, found, history, cache, postfix = 0, direct = 0) {
  const commands = [], literalFrequencies = new Uint32Array(256), commandFrequencies = new Uint32Array(704);
  const distAlpha = 16 + direct + (48 << postfix), distanceFrequencies = new Uint32Array(distAlpha);
  let literals = start, copied = 0;
  const push = (position, count, distance) => {
    const insert = position - literals, insertCode = lengthCode(insert, INSERT_BASE), copyCode = lengthCode(count || 2, COPY_BASE);
    const code = COMMAND_GROUP[(insertCode >> 3) * 3 + (copyCode >> 3)] + ((insertCode & 7) << 3) + (copyCode & 7);
    const command = {start: literals, insert, count, insertCode, copyCode, code};
    for (let i = literals; i < position; i++) literalFrequencies[data[i]]++;
    const short = !(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && count && cache ? shortCode(history, distance) : -1;
    if (short === 0 && insertCode < 8 && copyCode < 16) {
      command.code = (copyCode >= 8 ? 64 : 0) + (insertCode << 3) + (copyCode & 7); command.implicit = true;
    } else if (short >= 0) {
      command.distanceCode = short; command.distanceBits = 0; command.distanceExtra = 0; distanceFrequencies[short]++;
    } else if (count) {
      const enc = encodeDistance(distance, postfix, direct);
      command.distanceCode = enc.code; command.distanceBits = enc.bits; command.distanceExtra = enc.extra;
      distanceFrequencies[enc.code]++;
    }
    if (!(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && count && short !== 0) { history.pop(); history.unshift(distance); }
    if (count) copied += count;
    commands.push(command); commandFrequencies[command.code]++;
  };
  for (let k = 0; k < found.length; k += 3) { push(found[k], found[k + 1], found[k + 2]); literals = found[k] + found[k + 1]; }
  if (literals < end) push(end, 0, 0);
  return {commands, copied, postfix, direct, literalFrequencies, literal: tree(literalFrequencies, 256), command: tree(commandFrequencies, 704), distance: tree(distanceFrequencies, distAlpha)};
}
function bestCommands(data, start, end, found, ring, cache) {
  if ((typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) || !cache || found.length < 24) return commandsFor(data, start, end, found, ring.slice(), cache, 0, 0);
  let best = null, bestBits = Infinity;
  for (const [postfix, dcode] of [[0, 0], [0, 4], [1, 4], [2, 3]]) {
    const plan = commandsFor(data, start, end, found, ring.slice(), cache, postfix, dcode << postfix);
    let bits = 0, used = 0;
    for (const c of plan.commands) {
      bits += plan.command.lengths[c.code] + INSERT_BITS[c.insertCode] + COPY_BITS[c.copyCode];
      if (c.count && !c.implicit) bits += plan.distance.lengths[c.distanceCode] + c.distanceBits;
    }
    for (let i = 0; i < plan.distance.lengths.length; i++) if (plan.distance.lengths[i]) used++;
    bits += used * 4;
    if (bits < bestBits) { bestBits = bits; best = plan; }
  }
  return best;
}

function parsePrices(plan) {
  const prices = new Uint8Array(1284).fill(15);
  for (const [at, code] of [[0, plan.literal], [256, plan.command], [960, plan.distance]]) {
    for (let i = 0; i < code.lengths.length; i++) if (code.lengths[i]) prices[at + i] = code.lengths[i];
    if (code.simple?.length === 1) prices[at + code.simple[0]] = 0;
  }
  new Uint32Array(prices.buffer, 1024, 24).set(INSERT_BASE);
  new Uint32Array(prices.buffer, 1120, 24).set(COPY_BASE);
  prices.set(INSERT_BITS, 1216); prices.set(COPY_BITS, 1240);
  new Uint16Array(prices.buffer, 1264, 9).set(COMMAND_GROUP);
  return prices;
}

function blockHeader(writer, length, uncompressed) {
  writer.write(1, 0); writer.write(2, 0); writer.write(16, length - 1); writer.write(1, uncompressed);
}
function histogramBits(a, b) {
  let total = 0, bits = 0, used = 0;
  for (let s = 0; s < 256; s++) { const f = b ? a[s] + b[s] : a[s]; if (f) { total += f; bits -= populationBits(f); used++; } }
  return bits + populationBits(total) + (used > 1 ? 16 + 5 * used : 8);
}
const modeModel = (typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) ? null : function modeModel(data, commands, kernels, mode) {
  const histograms = Array.from({length: 64}, () => new Uint32Array(256));
  for (const command of commands) for (let at = command.start; at < command.start + command.insert; at++)
    histograms[literalContext(mode, at ? data[at - 1] : 0, at > 1 ? data[at - 2] : 0)][data[at]]++;
  const clusters = histograms.map((freqs, i) => ({freqs, contexts: [i], bits: histogramBits(freqs)})).filter(c => c.freqs.some(Boolean));
  if (clusters.length < 2) return null;
  const kept = (kernels ?? ((typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) ? null : jpegKernels())).literalClusters(clusters);
  const map = new Uint8Array(64);
  kept.forEach((cluster, k) => { for (const c of cluster.contexts) map[c] = k; });
  return {mode, map, bits: kept.reduce((total, c) => total + c.bits, 0) + (kept.length > 1 ? 64 * Math.max(1, ceilLog2(kept.length)) : 0), trees: kept.length};
};
function literalModel(data, commands, kernels, modes, models = null) {
  const single = new Uint32Array(256);
  for (const command of commands) for (let at = command.start; at < command.start + command.insert; at++) single[data[at]]++;
  let best = {mode: 0, map: new Uint8Array(64), bits: histogramBits(single), trees: 1};
  for (const mode of modes) { const model = models ? models[mode] : modeModel(data, commands, kernels, mode); if (model && model.bits < best.bits) best = model; }
  if (best.trees === 1) return {...best, histograms: [single]};
  const {mode, map, trees} = best, histograms = Array.from({length: trees}, () => new Uint32Array(256));
  for (const command of commands) for (let at = command.start; at < command.start + command.insert; at++)
    histograms[map[literalContext(mode, at ? data[at - 1] : 0, at > 1 ? data[at - 2] : 0)]][data[at]]++;
  return {...best, histograms};
}
function literalSpans(found, start, end) {
  const spans = [];
  let at = start;
  for (let k = 0; k < found.length; k += 3) { spans.push({start: at, insert: found[k] - at}); at = found[k] + found[k + 1]; }
  if (at < end) spans.push({start: at, insert: end - at});
  return spans;
}
function writeVarLenUint8(writer, value) {
  if (!value) { writer.write(1, 0); return; }
  const n = floorLog2(value); writer.write(1, 1); writer.write(3, n); writer.write(n, value - (1 << n));
}
function writeContextMap(writer, map, trees) {
  writeVarLenUint8(writer, trees - 1);
  if ((typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) || trees <= 1) return;
  const raw = new BitWriter(64), rawCounts = new Uint32Array(trees);
  for (const k of map) rawCounts[k]++;
  const rawCode = tree(rawCounts, trees);
  raw.write(1, 0); writePrefixCode(raw, rawCode);
  for (const k of map) symbol(raw, rawCode, k);
  raw.write(1, 0);
  const mtf = moveToFront(map, trees);
  let maxCode = 0;
  const seq = [];
  for (let i = 0; i < mtf.length;) {
    if (mtf[i] !== 0) { seq.push({sym: mtf[i], extraBits: 0, extra: 0, nonZero: true}); i++; continue; }
    let run = 0; while (i + run < mtf.length && mtf[i + run] === 0) run++;
    i += run;
    while (run >= 2) {
      const c = Math.min(16, floorLog2(run)), rem = run - (1 << c);
      if (rem < (1 << c)) { if (c > maxCode) maxCode = c; seq.push({sym: c, extraBits: c, extra: rem, nonZero: false}); run = 0; }
      else { maxCode = 16; seq.push({sym: 16, extraBits: 16, extra: 65535, nonZero: false}); run -= 131071; }
    }
    if (run === 1) seq.push({sym: 0, extraBits: 0, extra: 0, nonZero: false});
  }
  const rle = new BitWriter(64), alpha = trees + maxCode, rleCounts = new Uint32Array(alpha);
  for (const item of seq) rleCounts[item.nonZero ? item.sym + maxCode : item.sym]++;
  const rleCode = tree(rleCounts, alpha);
  if (maxCode > 0) { rle.write(1, 1); rle.write(4, maxCode - 1); } else rle.write(1, 0);
  writePrefixCode(rle, rleCode);
  for (const item of seq) { symbol(rle, rleCode, item.nonZero ? item.sym + maxCode : item.sym); if (item.extraBits) rle.write(item.extraBits, item.extra); }
  rle.write(1, 1);
  writer.append(rle.bitLength < raw.bitLength ? rle : raw);
}
function sparseSignedModel(data, spans) {
  const h0 = new Uint32Array(256), h1 = new Uint32Array(256);
  for (const command of spans) for (let at = command.start; at < command.start + command.insert; at++)
    ((at && data[at - 1] === 0xff) ? h1 : h0)[data[at]]++;
  if (!h1.some(Boolean) || !h0.some(Boolean)) return null;
  const map = new Uint8Array(64);
  for (let cx = 56; cx < 64; cx++) map[cx] = 1;
  return {mode: 3, map, bits: histogramBits(h0) + histogramBits(h1) + 64, trees: 2};
}
function compressedBlock(data, start, end, plan, contexts, kernels, thorough = true, models = null, modeList = null) {
  const len = end - start, sparse = !(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && len >= 8192 && plan.copied < (len >> 5) && histogramBits(plan.literalFrequencies) > len * 7.9;
  if (sparse && !thorough && !models?.[3]) return {bytes: new Uint8Array(0), at: len + 8, pending: 0, acc: 0};
  if ((typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true)) return writeBlock(data, start, end, plan, {mode: 0, map: null, trees: 1, histograms: [plan.literal]});
  const single = sparse && contexts ? null : writeBlock(data, start, end, plan, {mode: 0, map: new Uint8Array(64), trees: 1, histograms: [plan.literal]});
  if (!contexts) return single;
  const model = literalModel(data, plan.commands, kernels, sparse ? [3] : (modeList ?? [0, 1, 2, 3]), models);
  if (model.trees === 1) return single || writeBlock(data, start, end, plan, {mode: 0, map: new Uint8Array(64), trees: 1, histograms: [plan.literal]});
  const modelled = writeBlock(data, start, end, plan, model);
  return single && single.bitLength <= modelled.bitLength ? single : modelled;
}
function multiLiteralBlock(data, start, end, plan, kernels) {
  const ker = kernels ?? ((typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) ? null : jpegKernels());
  if (!ker?.literalClusters) return null;
  const lits = [];
  for (const c of plan.commands) for (let at = c.start; at < c.start + c.insert; at++) lits.push(at);
  if (lits.length < 512) return null;
  let bestWriter = null;
  for (const B of [4]) {
    if (lits.length < B * 128) continue;
    const segLens = [], segModes = [], segMaps = [], allHists = [];
    for (let b = 0; b < B; b++) {
      const i0 = Math.floor(b * lits.length / B), i1 = Math.floor((b + 1) * lits.length / B), sub = lits.slice(i0, i1);
      segLens.push(sub.length);
      const single = new Uint32Array(256);
      for (const at of sub) single[data[at]]++;
      let best = {mode: 0, map: new Uint8Array(64), bits: histogramBits(single), histograms: [single]};
      for (const mode of [0, 1, 2, 3]) {
        const hists = Array.from({length: 64}, () => new Uint32Array(256));
        for (const at of sub) hists[literalContext(mode, at ? data[at - 1] : 0, at > 1 ? data[at - 2] : 0)][data[at]]++;
        const cls = hists.map((freqs, i) => ({freqs, contexts: [i], bits: histogramBits(freqs)})).filter(c => c.freqs.some(Boolean));
        if (cls.length < 2) continue;
        const kept = ker.literalClusters(cls);
        const bits = kept.reduce((t, c) => t + c.bits, 0) + (kept.length > 1 ? 32 * Math.max(1, ceilLog2(kept.length)) : 0);
        if (bits < best.bits) {
          const map = new Uint8Array(64);
          kept.forEach((cl, k) => { for (const cx of cl.contexts) map[cx] = k; });
          const merged = Array.from({length: kept.length}, () => new Uint32Array(256));
          for (const at of sub) merged[map[literalContext(mode, at ? data[at - 1] : 0, at > 1 ? data[at - 2] : 0)]][data[at]]++;
          best = {mode, map, bits, histograms: merged};
        }
      }
      const off = allHists.length;
      segModes.push(best.mode);
      segMaps.push(Uint8Array.from(best.map, v => v + off));
      allHists.push(...best.histograms);
    }
    if (allHists.length > 256) continue;
    const writer = new BitWriter();
    blockHeader(writer, end - start, 0);
    writeVarLenUint8(writer, B - 1);
    const typeFreqs = new Uint32Array(B + 2), lenFreqs = new Uint32Array(26), switches = [];
    const lc0 = lengthCode(segLens[0], COUNT_BASE); lenFreqs[lc0]++;
    for (let s = 1, cur = 0, prev = 1; s < B; s++) {
      const tc = s === prev ? 0 : s === (cur + 1) % B ? 1 : s + 2, lc = lengthCode(segLens[s], COUNT_BASE);
      typeFreqs[tc]++; lenFreqs[lc]++; switches.push({tc, lc, len: segLens[s]}); prev = cur; cur = s;
    }
    const typeCode = tree(typeFreqs, B + 2), lenCode = tree(lenFreqs, 26);
    writePrefixCode(writer, typeCode); writePrefixCode(writer, lenCode);
    symbol(writer, lenCode, lc0); writer.write(COUNT_BITS[lc0], segLens[0] - COUNT_BASE[lc0]);
    writer.write(2, 0);
    writer.write(2, plan.postfix); writer.write(4, plan.direct >> plan.postfix);
    for (let b = 0; b < B; b++) writer.write(2, segModes[b]);
    const fullMap = new Uint8Array(B * 64);
    for (let b = 0; b < B; b++) fullMap.set(segMaps[b], b * 64);
    writeContextMap(writer, fullMap, allHists.length);
    writer.write(1, 0);
    const litCodes = allHists.map(f => tree(Uint32Array.from(f), 256));
    for (const code of [...litCodes, plan.command, plan.distance]) writePrefixCode(writer, code);
    let seg = 0, rem = segLens[0];
    for (const cmd of plan.commands) {
      symbol(writer, plan.command, cmd.code);
      writer.write(INSERT_BITS[cmd.insertCode], cmd.insert - INSERT_BASE[cmd.insertCode]);
      writer.write(COPY_BITS[cmd.copyCode], (cmd.count || 2) - COPY_BASE[cmd.copyCode]);
      for (let at = cmd.start; at < cmd.start + cmd.insert; at++) {
        if (rem === 0) {
          const sw = switches[seg++];
          symbol(writer, typeCode, sw.tc); symbol(writer, lenCode, sw.lc);
          writer.write(COUNT_BITS[sw.lc], sw.len - COUNT_BASE[sw.lc]); rem = sw.len;
        }
        rem--;
        symbol(writer, litCodes[fullMap[seg * 64 + literalContext(segModes[seg], at ? data[at - 1] : 0, at > 1 ? data[at - 2] : 0)]], data[at]);
      }
      if (cmd.count && !cmd.implicit) { symbol(writer, plan.distance, cmd.distanceCode); writer.write(cmd.distanceBits, cmd.distanceExtra); }
    }
    if (!bestWriter || writer.bitLength < bestWriter.bitLength) bestWriter = writer;
  }
  return bestWriter;
}
function writeBlock(data, start, end, plan, model) {
  const writer = new BitWriter();
  const literals = model.histograms.map(freqs => freqs.lengths ? freqs : tree(Uint32Array.from(freqs), 256));
  blockHeader(writer, end - start, 0);
  writer.write(3, 0);
  writer.write(2, plan.postfix); writer.write(4, plan.direct >> plan.postfix);
  writer.write(2, model.mode);
  if ((typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true)) writer.write(1, 0); else writeContextMap(writer, model.map, model.trees);
  writer.write(1, 0);
  for (const code of [...literals, plan.command, plan.distance]) writePrefixCode(writer, code);
  for (const command of plan.commands) {
    symbol(writer, plan.command, command.code);
    writer.write(INSERT_BITS[command.insertCode], command.insert - INSERT_BASE[command.insertCode]);
    writer.write(COPY_BITS[command.copyCode], (command.count || 2) - COPY_BASE[command.copyCode]);
    for (let at = command.start; at < command.start + command.insert; at++)
      symbol(writer, literals[!(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && model.trees > 1 ? model.map[literalContext(model.mode, at ? data[at - 1] : 0, at > 1 ? data[at - 2] : 0)] : 0], data[at]);
    if (command.count && !command.implicit) { symbol(writer, plan.distance, command.distanceCode); writer.write(command.distanceBits, command.distanceExtra); }
  }
  return writer;
}

const decodedBytes = parts => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0; for (const part of parts) { out.set(part, at); at += part.length; } return out;
};
const joinDecoded = parts => journaling() ? journalJoin(parts) : decodedBytes(parts);

export const compressBrotli = (bytes, options = {}) => complete(compressBrotliSteps(bytes, options));
const placed = (bytes, from, to) => {
  if (ArrayBuffer.isView(bytes)) return bytes;
  const out = new Uint8Array(bytes.length); out.set(bytes.subarray(from, Math.min(bytes.length, to + 8)), from); return out;
};
const ran = function* (name, run) { return run(); };
const MATCH_BYTES = 16384;
export function* compressBrotliSteps(bytes, options = {}, unit = ran) {
  const maximum = admission(bytes, options), cache = !(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && !!options.literalContexts, thorough = !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && cache && options.thorough !== false;
  const reachBytes = !(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && options.contextLimit ? Math.min(bytes.length, options.contextLimit) : bytes.length;
  const windowBits = cache ? Math.min(24, Math.max(16, ceilLog2(reachBytes + 16))) : 16;
  const span = 1 << Math.min(windowBits, Math.max(16, ceilLog2(bytes.length)));
  let matches = bytes.length ? matcher(bytes, windowBits, cache, thorough) : null, matched = 0;
  const header = writer => {
    if (windowBits === 16) writer.write(1, 0);
    else if (windowBits === 17) { writer.write(1, 1); writer.write(3, 0); writer.write(3, 0); }
    else { writer.write(1, 1); writer.write(3, windowBits - 17); }
  };
  const ranges = [];
  if (!(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && options.cuts?.length) {
    const cuts = [0, ...options.cuts, bytes.length];
    for (let i = 0; i + 1 < cuts.length; i++) for (let s = cuts[i]; s < cuts[i + 1]; s += 65536) ranges.push([s, Math.min(cuts[i + 1], s + 65536)]);
  } else for (let s = 0; s < bytes.length; s += 65536) ranges.push([s, Math.min(bytes.length, s + 65536)]);
  const blocks = [];
  let bitLength = windowBits === 16 ? 1 : windowBits === 17 ? 7 : 4;
  for (const [start, end] of ranges) {
    const ring = matches.history.slice(), parts = [], blockCache = !(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && cache && (!options.contextLimit || start < options.contextLimit);
    const matchThorough = thorough && blockCache && !(options.jpegRecompress && jpegRecompressBrotli() && !options.optimal && end - start > 16384);
    let at = start, history = ring, part;
    for (let to = start + MATCH_BYTES; at < end; to += MATCH_BYTES) {
      ({at, found: part, history} = yield* unit('brotli-matches', () => {
        const data = placed(bytes, Math.max(0, at - span), end);
        if (matched !== at || data !== bytes) {
          matches = matcher(data, windowBits, cache, thorough);
          matches.fill(Math.max(0, at - span), at);
        }
        matches.history = history.slice();
        const list = [], next = matchesFor(data, at, Math.min(end, to), end, matches, blockCache, matchThorough, list);
        matched = next;
        return {at: next, found: Int32Array.from(list), history: matches.history.slice()};
      }));
      parts.push(part);
    }
    const foundOf = () => { const found = []; for (const part of ((typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) ? parts : readAll(parts))) for (const value of part) found.push(value); return found; };
    let models = null;
    const modeList = options.jpegRecompress && jpegRecompressBrotli() && options.fastModes ? options.fastModes : null;
    if (!(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && blockCache) {
      let blockSparse = false;
      if (options.jpegRecompress && jpegRecompressBrotli() && end - start >= 8192) {
        blockSparse = yield* unit('brotli-sparse', () => {
          const found = foundOf(), data = placed(bytes, start, end);
          let copied = 0;
          for (let k = 1; k < found.length; k += 3) copied += found[k];
          if (copied >= ((end - start) >> 5)) return false;
          const freqs = new Uint32Array(256);
          for (const span of literalSpans(found, start, end)) for (let i = span.start; i < span.start + span.insert; i++) freqs[data[i]]++;
          return histogramBits(freqs) > (end - start) * 7.9;
        });
      }
      if (blockSparse) {
        models = [null, null, null, yield* unit('brotli-modes', () => { const spans = literalSpans(foundOf(), start, end), data = placed(bytes, Math.max(0, start - span), end); return options.optimal ? modeModel(data, spans, options.kernels, 3) : sparseSignedModel(data, spans); })];
      } else if (modeList) {
        models = [null, null, null, null];
        const got = yield* unit('brotli-modes', () => { const spans = literalSpans(foundOf(), start, end), data = placed(bytes, Math.max(0, start - span), end); return modeList.map(mode => modeModel(data, spans, options.kernels, mode)); });
        for (let i = 0; i < modeList.length; i++) models[modeList[i]] = got[i];
      } else {
        models = [];
        for (const pair of [[0, 1], [2, 3]]) models.push(...yield* unit('brotli-modes', () => { const spans = literalSpans(foundOf(), start, end), data = placed(bytes, Math.max(0, start - span), end); return pair.map(mode => modeModel(data, spans, options.kernels, mode)); }));
      }
    }
    const compressed = yield* unit('brotli-block', () => {
      const data = placed(bytes, Math.max(0, start - span), end);
      const found = foundOf(), commands = !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && thorough && blockCache ? bestCommands(data, start, end, found, ring, true) : commandsFor(data, start, end, found, ring.slice(), blockCache, 0, 0);
      let block = compressedBlock(data, start, end, commands, blockCache, options.kernels, thorough && blockCache, models, modeList), keptHistory = history.slice();
      if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
          !(typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) && options.optimal) {
        if (!options.kernels?.brotliParse) throw fault('JXL_WASM', 'Brotli parser unavailable');
        let seed = commandsFor(data, start, end, found, ring.slice(), false);
        for (let pass = 0; pass < 2; pass++) {
          const parsed = options.kernels.brotliParse(data, start, end, windowBits, parsePrices(seed));
          for (const useCache of blockCache ? [false, true] : [false]) {
            const nextHistory = ring.slice();
            const plan = useCache && options.jpegRecompress && jpegRecompressBrotli() && end - start <= 4096 ? bestCommands(data, start, end, parsed, nextHistory, true) : commandsFor(data, start, end, parsed, nextHistory, useCache);
            if (!useCache) seed = plan;
            const candidate = compressedBlock(data, start, end, plan, blockCache, options.kernels, true);
            if (candidate.at * 8 + candidate.pending < block.at * 8 + block.pending) { block = candidate; keptHistory = nextHistory.slice(); }
            if (useCache && options.jpegRecompress && jpegRecompressBrotli() && end - start <= 8192) {
              const multi = multiLiteralBlock(data, start, end, plan, options.kernels);
              if (multi && multi.at * 8 + multi.pending < block.at * 8 + block.pending) { block = multi; keptHistory = nextHistory.slice(); }
            }
          }
        }
      }
      return {bytes: block.bytes.subarray(0, block.at), at: block.at, pending: block.pending, acc: block.acc, history: keptHistory};
    });
    const rawBits = 20 + ((8 - (bitLength + 20) % 8) % 8) + (end - start) * 8;
    const bits = compressed.at * 8 + compressed.pending, chosenBits = Math.min(rawBits, bits);
    if (Math.ceil((bitLength + chosenBits + 2) / 8) > maximum) throw tooLarge();
    if (bits < rawBits) { blocks.push(compressed); matches.history = compressed.history.slice(); }
    else { matches.history = ring; blocks.push({start, end}); }
    bitLength += chosenBits;
  }
  if (Math.ceil((bitLength + 2) / 8) > maximum) throw tooLarge();
  const first = new BitWriter(); header(first);
  let pending = first.pending, acc = first.acc;
  const pieces = [];
  for (const block of blocks) {
    const part = yield* unit('brotli-join', () => {
      const writer = new BitWriter(65552); writer.pending = pending; writer.acc = acc;
      if (block.bytes) writer.append(block);
      else {
        blockHeader(writer, block.end - block.start, 1); writer.zeroPadToByte();
        writer.append({bytes: bytes.subarray(block.start, block.end), at: block.end - block.start, pending: 0, acc: 0});
      }
      return {bytes: writer.bytes.subarray(0, writer.at), pending: writer.pending, acc: writer.acc};
    });
    pieces.push(part.bytes); pending = part.pending; acc = part.acc;
  }
  pieces.push(yield* unit('brotli-final', () => {
    const writer = new BitWriter(8); writer.pending = pending; writer.acc = acc; writer.write(2, 3); return writer.finish();
  }));
  const output = joinDecoded(pieces); if (output.length > maximum) throw tooLarge(); return output;
}
