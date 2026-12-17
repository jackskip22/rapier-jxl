// SPDX-License-Identifier: MIT
import {screenFlatShortCircuit} from './screen-samples.mjs';
import {leaf, split, intervals, writeTree, RESIDUAL_CONFIG} from './modular.mjs';
import {hybridToken, prefixCodeBits, prefixHeaderInfo} from './prefix.mjs';
import {captureCutHistogram, capturePlaneHash, capturePlanesEqual, captureQuantize, captureResiduals, captureResidualsLanes, captureTreeSample, captureTreeWalk, captureRctPrices, captureZeroDistances, releaseZeroDistances} from './capture-kernels.mjs';
import {kernelHooks, ensured, missing, declined} from './kernel-hooks.mjs';
import {BitWriter, packSigned, floorLog2} from './bits.mjs';
import {transformKeys} from './rct-fill.mjs';
import {positionsOf, letGoPositions} from './sample-positions.mjs';
import {unit, carried, journaling, journalFact, FACTS, PASSED} from './step-journal.mjs';
import {inCall, onCallEnd, onTransientDrop} from './call-scope.mjs';

const PROPERTIES = [15, 9, 10, 11, 12, 13, 14, 4, 5, 6, 7, 8, 2, 3];
const PREDICTORS = [5, 6, 1, 2, 3, 4, 0, 11, 7, 10, 12];
const BINS = 32, SAMPLES = 65536;


function weighted(plane, w, h, wp = null) {
  if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && wp) return wp.weighted(plane, w, h);
  const residuals = new Uint32Array(w * h), properties = new Int32Array(w * h);
  captureResiduals(plane, w, h, residuals, properties);
  return {residuals, properties};
}

const Q = 4096, RETAIN = 256;
let entropyTable = new Float64Array(1);
export function nlogQ12(count) {
  if (entropyTable.length > count) return entropyTable;
  const table = new Float64Array(count + 1); table.set(entropyTable);
  for (let n = Math.max(1, entropyTable.length); n <= count; n++) {
    const exponent = 31 - Math.clz32(n);
    let value = n * (1048576 / (1 << exponent)), fraction = 0;
    for (let bit = 2048; bit; bit >>= 1) {
      value = Math.floor(value * value / 1048576);
      if (value >= 2097152) { value = Math.floor(value / 2); fraction += bit; }
    }
    table[n] = n * (exponent * Q + fraction);
  }
  return entropyTable = table;
}
const entropyQ = (hist, table) => { let sum = 0, cost = 0; for (let s = 0; s < hist.length; s++) { const v = hist[s]; if (v) { sum += v; cost += table[v]; } } return table[sum] - cost; };
const trainRaw = s => s < 16 ? 0 : ((s - 16) >> 3) + 1;
const TRAIN_RAW_Q12 = /* @__PURE__ */ Float64Array.from({length: 256}, (_, s) => trainRaw(s) * Q);
const colHashes = /* @__PURE__ */ new WeakMap();
function sameBytesFast(a, b, n) {
  if (a === b) return true;
  let i = 0;
  if (((a.byteOffset | b.byteOffset) & 3) === 0 && n >= 16) {
    const words = n >>> 2;
    const uA = new Uint32Array(a.buffer, a.byteOffset, words), uB = new Uint32Array(b.buffer, b.byteOffset, words);
    for (let w = 0; w < words; w++) if (uA[w] !== uB[w]) return false;
    i = words << 2;
  }
  for (; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}
function distinctColumns(columns) {
  const seen = new Map(), unique = [];
  for (let ci = 0; ci < columns.length; ci++) {
    const column = columns[ci];
    if (!column.cuts.length) continue;
    const values = column.indices, n = values.length;
    let hash = colHashes.get(values);
    if (hash === undefined) {
      const stride = Math.max(1, n >>> 6);
      hash = column.cuts.length;
      for (let i = 0; i < n; i += stride) hash = Math.imul(hash ^ values[i], 0x9e3779b1);
      hash = Math.imul(hash ^ values[n - 1], 0x9e3779b1);
      colHashes.set(values, hash);
    }
    const bucket = seen.get(hash);
    if (bucket) {
      let dup = false;
      for (let bi = 0; bi < bucket.length; bi++) {
        const previous = bucket[bi];
        if (previous.cuts.length === column.cuts.length && sameBytesFast(values, previous.indices, n)) { dup = true; break; }
      }
      if (dup) continue;
      bucket.push(column);
    } else seen.set(hash, [column]);
    unique.push(column);
  }
  return unique;
}
const ONE_TREE_BITS = /* @__PURE__ */ Int32Array.from({length: 16}, (_, predictor) => {
  const writer = new BitWriter(64);
  writeTree(writer, leaf(predictor));
  return writer.bitLength;
});
const alphabetBits = last => last ? 5 + floorLog2(last) : 1;
const hdrInfo = [0, 0];

export function histHeaderBits(freqs) {
  prefixHeaderInfo(freqs, hdrInfo);
  return alphabetBits(hdrInfo[0]) + hdrInfo[1];
}

const branchFreqs = /* @__PURE__ */ new Uint32Array(33);
const branchToken = [0, 0, 0];
const branchUsed = [];
export function branchTreeBits(property, cut, high, low) {
  const threshold = (property === 9 || property === 15) && (cut === -8193 || cut === 8191) ? (cut === -8193 ? -8192 : 8190) : cut;
  branchFreqs.fill(0);
  branchFreqs[0] = 8;
  let extra = 0;
  hybridToken(RESIDUAL_CONFIG, property + 1, branchToken); branchFreqs[branchToken[0]]++; extra += branchToken[1];
  hybridToken(RESIDUAL_CONFIG, packSigned(threshold), branchToken); branchFreqs[branchToken[0]]++; extra += branchToken[1];
  hybridToken(RESIDUAL_CONFIG, high, branchToken); branchFreqs[branchToken[0]]++; extra += branchToken[1];
  hybridToken(RESIDUAL_CONFIG, low, branchToken); branchFreqs[branchToken[0]]++; extra += branchToken[1];
  branchUsed.length = 0;
  for (let i = 0; i < 33; i++) if (branchFreqs[i]) branchUsed.push(i);
  return 9 + alphabetBits(branchUsed[branchUsed.length - 1]) + prefixCodeBits(branchFreqs, branchUsed) + extra;
}
const LEAF_BITS = 24, HIST_BASE = 44, HIST_SYM = 5.5, SAMPLE_BIAS = 14;
function histStats(hist, table, rawPrice) {
  let total = 0, sumT = 0, raw = 0, used = 0;
  for (let s = 0; s < hist.length; s++) if (hist[s]) used++;
  const nzSym = new Uint8Array(used), nzVal = new Uint32Array(used);
  for (let s = 0, k = 0; s < hist.length; s++) {
    const v = hist[s];
    if (!v) continue;
    total += v; sumT += table[v]; raw += v * rawPrice[s];
    nzSym[k] = s; nzVal[k++] = v;
  }
  return {total, sumT, ent: table[total] - sumT, raw, bits: table[total] - sumT + raw, used, nzSym, nzVal};
}
const makeCluster = (hist, stats) => ({freq: Uint32Array.from(hist), total: stats.total, sumT: stats.sumT, ent: stats.ent, used: stats.used, members: 1});
function addToCluster(cluster, hist, table) {
  const freq = cluster.freq;
  for (let s = 0; s < hist.length; s++) {
    const v = hist[s];
    if (!v) continue;
    const cur = freq[s];
    if (!cur) cluster.used++;
    cluster.sumT += table[cur + v] - table[cur];
    freq[s] = cur + v; cluster.total += v;
  }
  cluster.ent = table[cluster.total] - cluster.sumT; cluster.members++;
}
function removeFromCluster(cluster, hist, table) {
  const freq = cluster.freq;
  for (let s = 0; s < hist.length; s++) {
    const v = hist[s];
    if (!v) continue;
    const cur = freq[s];
    cluster.sumT += table[cur - v] - table[cur];
    freq[s] = cur - v;
    if (cur === v) cluster.used--;
    cluster.total -= v;
  }
  cluster.ent = table[cluster.total] - cluster.sumT; cluster.members--;
}
function scoreClusterProposal(st, item, prop) {
  return st.store.scoreCluster(st, item, prop, (hiPred, loPred) => {
    const key = hiPred * st.kinds + loPred;
    let bothStats = prop.pairStats?.get(key);
    if (!bothStats) {
      const hBoth = st.scratchHist, alphabet = st.alphabet;
      const hh = (!(typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) || st.arenaMode) ? st.store.histSlotSubarray(prop.hiSlot, hiPred) : prop.high[hiPred];
      const hl = (!(typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) || st.arenaMode) ? st.store.histSlotSubarray(prop.loSlot, loPred) : prop.low[loPred];
      for (let s = 0; s < alphabet; s++) hBoth[s] = hh[s] + hl[s];
      bothStats = histStats(hBoth, st.table, st.rawPrice);
      (prop.pairStats ||= new Map()).set(key, bothStats);
    }
    return bothStats;
  });
}
function maybeMergeClusters(st, active) {
  const {clusters, table, scale, alphabet, histBase, histSym} = st, n = clusters.length;
  if (n < 2) return;
  const alive = new Uint8Array(n).fill(1), parent = Int32Array.from({length: n}, (_, i) => i);
  const near = new Int32Array(n).fill(-1), nearDelta = new Float64Array(n);
  const pairDelta = (a, b) => {
    const ca = clusters[a], fa = ca.freq, cb = clusters[b], fb = cb.freq;
    let sumT = 0, used = 0;
    for (let s = 0; s < alphabet; s++) { const v = fa[s] + fb[s]; if (v) { sumT += table[v]; used++; } }
    return (table[ca.total + cb.total] - sumT - ca.ent - cb.ent) * scale + (histSym * (used - ca.used - cb.used) - histBase) * Q;
  };
  const nearest = a => {
    near[a] = -1; nearDelta[a] = Infinity;
    for (let b = a + 1; b < n; b++) if (alive[b]) { const d = pairDelta(a, b); if (d < nearDelta[a]) { nearDelta[a] = d; near[a] = b; } }
  };
  for (let a = 0; a < n; a++) nearest(a);
  let merged = false;
  for (;;) {
    let bestDelta = 0, ba = -1, bb = -1;
    for (let a = 0; a < n; a++) if (alive[a] && near[a] >= 0 && nearDelta[a] < bestDelta) { bestDelta = nearDelta[a]; ba = a; bb = near[a]; }
    if (ba < 0) break;
    const ca = clusters[ba], cb = clusters[bb];
    for (let s = 0; s < alphabet; s++) ca.freq[s] += cb.freq[s];
    ca.total += cb.total; ca.members += cb.members; ca.used = 0; ca.sumT = 0;
    for (let s = 0; s < alphabet; s++) if (ca.freq[s]) { ca.used++; ca.sumT += table[ca.freq[s]]; }
    ca.ent = table[ca.total] - ca.sumT;
    alive[bb] = 0; parent[bb] = ba; merged = true;
    st.epoch++;
    nearest(ba);
    for (let a = 0; a < ba; a++) if (alive[a]) {
      if (near[a] === ba || near[a] === bb) { nearest(a); continue; }
      const d = pairDelta(a, ba);
      if (d < nearDelta[a] || d === nearDelta[a] && ba < near[a]) { near[a] = ba; nearDelta[a] = d; }
    }
    for (let a = ba + 1; a < bb; a++) if (alive[a] && near[a] === bb) nearest(a);
  }
  if (!merged) return;
  const slot = new Int32Array(n);
  let kept = 0;
  for (let i = 0; i < n; i++) if (alive[i]) { slot[i] = kept; clusters[kept++] = clusters[i]; }
  clusters.length = kept;
  for (const it of active) { let r = it.cluster; while (!alive[r]) r = parent[r]; it.cluster = slot[r]; }
}
function guardReferences(tree, predictor, nextLocal) {
  const nodes = [tree]; let references = false;
  for (const node of nodes) if (node.left) { references ||= node.property >= 16; nodes.push(node.left, node.right); }
  if (!references) return tree;
  const prune = (node, xlo = 1, xhi = Infinity, ylo = 1, yhi = Infinity) => {
    if (!node.left) return node;
    const cut = node.splitval, axis = node.property;
    if (axis === 2 && cut < ylo || axis === 3 && cut < xlo) return prune(node.left, xlo, xhi, ylo, yhi);
    if (axis === 2 && cut >= yhi || axis === 3 && cut >= xhi) return prune(node.right, xlo, xhi, ylo, yhi);
    const left = prune(node.left, axis === 3 ? cut + 1 : xlo, xhi, axis === 2 ? cut + 1 : ylo, yhi);
    const right = prune(node.right, xlo, axis === 3 ? cut : xhi, ylo, axis === 2 ? cut : yhi);
    return left === node.left && right === node.right ? node : {...node, left, right};
  };
  const edgeX = Object.assign(leaf(predictor), {local: nextLocal}), edgeY = Object.assign(leaf(predictor), {local: nextLocal + 1});
  return split(2, 0, split(3, 0, prune(tree), edgeX), edgeY);
}
const sameRecord = (best, r, columns) => best ? r !== null && columns.indexOf(best.column) === r.column && best.bin === r.bin && best.lo.selected === r.loSelected &&
  best.hi.selected === r.hiSelected && best.lo.bits === r.loBits && best.hi.bits === r.hiBits : r === null;
const releaseProposalSlots = (store, prop) => {
  if (prop && prop.loSlot !== undefined) { store.freeHistSlot(prop.loSlot); store.freeHistSlot(prop.hiSlot); prop.loSlot = prop.hiSlot = undefined; }
};
function childConstMasks(item, splitK, bin, cutsLen, high, low) {
  const baseMask = item.constMask | 0;
  let hiMask = baseMask, loMask = baseMask;
  if (splitK < 32) {
    if (bin === 0) loMask |= 1 << splitK;
    if (bin + 1 === cutsLen) hiMask |= 1 << splitK;
  }
  high.constMask = hiMask; low.constMask = loMask;
  return baseMask;
}
function proposeSplit(st, item, active = null) {
  const {options, candidates, count, population, store} = st, arenaMode = !(typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) || st.arenaMode;
  const total = item.length;
  if (!st.columns.length || item.depth >= options.depth || total < 64 || item.ownBits === 0) return null;
  const retainMin = Math.max(RETAIN, count > 65535 ? 4096 : Math.min(256, count >>> 4));
  const ownKeep = count >= RETAIN && total >= retainMin;
  const wantU16 = item.parent ? !!item.parent.u16 : (item.forSibling && item.parentU16 !== undefined ? item.parentU16 : (count > 65535 ? total <= 65535 : undefined));
  if (ownKeep && !item.reuseParent && active && !(count > 65535 && wantU16 === false && total <= 65535)) {
    const probe = store.allocate(false, wantU16);
    if (probe) store.release(probe);
    else {
      let victim = null, victimLen = total;
      for (let i = 0; i < active.length; i++) {
        const it = active[i], len = it.length;
        if (it !== item && it.handle && !it.handle.transient && (wantU16 === undefined || !!it.handle.u16 === wantU16) && len < victimLen) { victim = it; victimLen = len; }
      }
      if (victim) { store.release(victim.handle); victim.handle = null; }
    }
  }
  const keep = {save: ownKeep || (count >= RETAIN && !!item.forSibling), transient: !ownKeep && !!item.forSibling, forSibling: !!item.forSibling,
    ...(item.parentU16 !== undefined && {parentU16: item.parentU16}),
    parent: item.parent || null, sibling: item.sibling || null, reuseParent: !!item.reuseParent, constMask: (item.evalMask ?? item.constMask) | 0, foundConst: 0, handle: null};
  let best;
  if (arenaMode) {
    const clusteredActive = (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && st.clustered;
    const maxPrice = clusteredActive ? item.ownBits : item.ownBits - Math.max(0, Math.floor((options.charge || 0) * Q * count / population) - 1);
    best = store.proposeArena(item.offset, total, item.histSlot, item.ownBits, keep, maxPrice);
  } else {
    const members = item.ids, answer = item.device;
    best = answer === undefined || item.audit ? store.propose(members, item.hist, item.ownBits, keep)
      : answer instanceof Uint32Array ? store.finish(members, item.hist, item.ownBits, answer) : item.taken ?? store.split(members, item.hist, item.ownBits, answer);
    if (item.audit && !sameRecord(best, answer, st.columns)) st.auditFailed = true;
    else if (item.audit && item.taken) best = item.taken;
  }
  item.parent = item.sibling = null; item.forSibling = item.reuseParent = false; item.parentU16 = undefined; item.device = item.audit = item.taken = undefined; item.evalMask = undefined;
  item.handle = keep.handle;
  if (keep.foundConst) item.constMask = (item.constMask | keep.foundConst) | 0;
  if (!best || best.gain <= 0) { releaseProposalSlots(store, best); return null; }
  let pMax;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    if (best.hi.selected > st.maxPredIdx) st.maxPredIdx = best.hi.selected;
    if (best.lo.selected > st.maxPredIdx) st.maxPredIdx = best.lo.selected;
  } else {
    pMax = best.hi.selected > best.lo.selected ? best.hi.selected : best.lo.selected;
    if (pMax > st.maxPredIdx) st.maxPredIdx = pMax;
  }
  if ((!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && st.clustered) {
    best.pairStats = null;
    scoreClusterProposal(st, item, best);
    return best;
  }
  const hiHist = arenaMode ? store.histSlotSubarray(best.hiSlot, best.hi.selected) : best.high[best.hi.selected];
  const loHist = arenaMode ? store.histSlotSubarray(best.loSlot, best.lo.selected) : best.low[best.lo.selected];
  let ownHdr = item.ownHdr;
  if (ownHdr === undefined) {
    const ownHist = arenaMode ? store.histSlotSubarray(item.histSlot, item.choice.selected) : item.hist[item.choice.selected];
    ownHdr = item.ownHdr = histHeaderBits(ownHist);
  }
  const hiHdr = histHeaderBits(hiHist), loHdr = histHeaderBits(loHist);
  const treeDiff = branchTreeBits(best.column.property, best.column.cuts[best.bin],
    candidates[best.hi.selected], candidates[best.lo.selected]) - ONE_TREE_BITS[candidates[item.choice.selected]];
  const signal = Math.max(0, treeDiff + 8 + hiHdr + loHdr - ownHdr);
  const score = best.gain * population - (signal + options.charge) * Q * count;
  let ub8;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    if (score <= 0) { releaseProposalSlots(store, best); return null; }
  } else {
    ub8 = pMax >= 8 ? best.gain * population - options.charge * Q * count : -1;
    if (score <= 0) {
    if (ub8 > 0) item.ub8 = ub8;
    releaseProposalSlots(store, best);
    return null;
  }
    if (pMax >= 8) { item.predHi = true; item.ub8 = ub8; }
  }
  best.hiHdr = hiHdr; best.loHdr = loHdr;
  best.score = score;
  return best;
}
function learnSampleSync(quantized, symbolSets, candidates, population, options) {
  const grown = sampleTree(quantized, symbolSets, candidates, population, options);
  growTree(grown);
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    if (options.predTrack) options.predTrack.max = grown.st.maxPredIdx;
  } else {
    if (options.predTrack) options.predTrack.max = grown.st.pred8Safe ? Math.min(7, grown.st.maxPredIdx) : grown.st.maxPredIdx;
    if (options.metaTrack) {
    let maxDepth = 0;
    for (let i = 0; i < grown.active.length; i++) if (grown.active[i].depth > maxDepth) maxDepth = grown.active[i].depth;
    options.metaTrack.maxPredIdx = grown.st.maxPredIdx;
    options.metaTrack.pred8Safe = grown.st.pred8Safe;
    options.metaTrack.finalLeaves = grown.leaves;
    options.metaTrack.maxDepth = maxDepth;
    options.metaTrack.hitLeaves = grown.leaves >= options.leaves - grown.reserve;
    options.metaTrack.hitDepth = maxDepth >= options.depth;
    options.metaTrack.reserve = grown.reserve;
  }
  }
  return treeOf(grown);
}
function* learnSampleSteps(quantized, symbolSets, candidates, population, options) {
  if (!options?.device) return learnSampleSync(quantized, symbolSets, candidates, population, options);
  const grown = yield* sampleSteps(quantized, symbolSets, candidates, population, options);
  let stands = true;
  try { yield* growSteps(grown); }
  finally { if (((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && grown.st.samples) stands = yield* options.device(grown.st, null); }
  if (((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && !stands) { const again = sampleTree(quantized, symbolSets, candidates, population, {...options, device: null}); growTree(again); return treeOf(again); }
  return treeOf(grown);
}
function drive(steps) { let step; while (!(step = steps.next(null)).done); return step.value; }
function sampleSetup(quantized, symbolSets, candidates, population, options, saved = null) {
  const columns = distinctColumns(quantized), count = symbolSets[0].length, table = nlogQ12(count), clustered = (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && !!options.clustered;
  const kinds = candidates.length;
  const reserve = quantized.some(c => c.property >= 16) ? 2 : 0, scale = population / count;
  const initAlphabet = options.alphabet || 0;
  const store = (kernelHooks.sampled ?? ensured().sampled ?? missing())(count, kinds, initAlphabet, columns, symbolSets, table, initAlphabet ? TRAIN_RAW_Q12.subarray(0, initAlphabet) : TRAIN_RAW_Q12);
  if (!store) throw declined('sampled');
  const alphabet = store.alphabet, rawPrice = TRAIN_RAW_Q12.subarray(0, alphabet);
  const device = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && (typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) && typeof options.device === 'function' && typeof store.split === 'function' ? options.device : null;
  const arenaMode = !(typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) || !device;
  const bias = options.sampleBias ?? SAMPLE_BIAS;
  const st = {options, clustered, device, arenaMode, samples: device ? {count, kinds, alphabet, columns, symbolSets, table, rawPrice, cells: store.cells} : null, kinds, alphabet, table, rawPrice, columns, symbolSets, candidates, count, population, scale, store,
    clusters: null, maxClusters: Math.min(options.clusters ?? 192, 255 - reserve), epoch: 0,
    histBase: options.histBase ?? HIST_BASE, histSym: options.histSym ?? HIST_SYM,
    splitCost: ((options.leafBits ?? LEAF_BITS) + options.charge + bias * (1 - count / population) * scale) * Q,
    scratchHist: clustered ? new Uint32Array(alphabet) : null,
    remCluster: clustered ? {freq: new Uint32Array(alphabet), total: 0, sumT: 0, ent: 0, used: 0} : null};
  if (!(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) && saved && store.initArena) {
    st.clusters = saved.clusters; st.epoch = saved.epoch;
    const restored = saved.active.map(item => ({...item, proposal: item.proposal && {...item.proposal, column: columns[item.proposal.column], k: item.proposal.column}}));
    store.initArena(options.leaves);
    store.loadArenaState(restored);
    return {...saved, st, reserve, active: restored};
  }
  const cost = hist => { let bits = entropyQ(hist, table); for (let s = 0; s < hist.length; s++) bits += hist[s] * rawPrice[s]; return bits; };
  const rootSlot = store.initArena ? store.initArena(options.leaves) : -1;
  const terminalHist = rootSlot < 0 ? store.rootHistograms() : null;
  const histogram = c => terminalHist ? terminalHist[c] : store.histSlotSubarray(rootSlot, c);
  let selected = 0, bits = cost(histogram(0));
  for (let c = 1; c < kinds; c++) {
    const next = cost(histogram(c));
    if (next < bits) { selected = c; bits = next; }
  }
  st.maxPredIdx = selected;
  if (!(typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    st.pred8Safe = !clustered && selected < 8;
  }
  const predictor = candidates[selected], root = leaf(predictor);
  if (terminalHist) {
    root.local = 0;
    if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && options.prefix) options.prefix.tree = null;
    return {st, reserve, active: [], root, predictor, leaves: 1, done: true};
  }
  const rootStats = clustered ? histStats(histogram(selected), table, rawPrice) : null;
  st.clusters = clustered ? [makeCluster(histogram(selected), rootStats)] : null;
  const first = {node: root, length: count, choice: {selected, bits}, ownBits: bits, curStats: rootStats, cluster: 0, depth: 0};
  if (arenaMode) { first.offset = 0; first.histSlot = rootSlot; }
  else {
    first.ids = store.readArenaMembers(0, count);
    first.hist = store.readArenaHistograms(rootSlot);
  }
  const active = [first];
  return {st, reserve, active, root, predictor, leaves: 1, done: false, needFirst: true};
}
function sampleTree(quantized, symbolSets, candidates, population, options, saved = null) {
  const g = sampleSetup(quantized, symbolSets, candidates, population, options, saved);
  if (g.needFirst) { delete g.needFirst; g.active[0].proposal = proposeSplit(g.st, g.active[0], g.active); }
  return g;
}
function* sampleSteps(quantized, symbolSets, candidates, population, options, saved = null) {
  const g = sampleSetup(quantized, symbolSets, candidates, population, options, saved);
  if (g.needFirst) {
    delete g.needFirst;
    if ((typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) && g.st.device) {
      yield* g.st.device(g.st, g.active);
      if (!g.st.device && !g.st.arenaMode && g.st.store.proposeArena && g.st.store.initArena) {
        const rootSlot = g.st.store.initArena(options.leaves);
        if (rootSlot >= 0) {
          g.st.arenaMode = true;
          const first = g.active[0];
          first.offset = 0; first.histSlot = rootSlot;
          delete first.ids; delete first.hist;
        }
      }
    }
    g.active[0].proposal = proposeSplit(g.st, g.active[0], g.active);
  }
  return g;
}
function growTree(grown, splits = Infinity) {
  if (!grown.st?.device) return growSync(grown, splits);
  return drive(growSteps(grown, splits));
}
function copyTree(node, locals = null) {
  return node.left ? {...node, left: copyTree(node.left, locals), right: copyTree(node.right, locals)}
    : {...node, local: locals ? locals.get(node) : node.local};
}
function snapshotPrefix({active, root, predictor}, prefix) {
  const locals = new Map(active.map((item, i) => [item.node, i]));
  const tree = guardReferences(copyTree(root, locals), predictor, active.length);
  prefix.tree = tree.left ? tree : null;
}
function growSync(grown, splits = Infinity) {
  if (grown.done) return true;
  const {st, reserve, active} = grown, {options, candidates, store, clusters, table} = st, arenaMode = !(typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) || st.arenaMode;
  const clustered = (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && st.clustered;
  const retainMin = Math.max(RETAIN, st.count > 65535 ? 4096 : Math.min(256, st.count >>> 4));
  const prefix = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : options.prefix;
  const scores = new Float64Array(Math.max(active.length + 1, options.leaves));
  for (let i = 0; i < active.length; i++) {
    const p = active[i].proposal;
    scores[i] = p && p.score > 0 ? p.score : 0;
  }
  for (let made = 0; grown.leaves < options.leaves - reserve; made++) {
    if (prefix && prefix.tree === undefined && grown.leaves >= prefix.leaves - reserve) snapshotPrefix(grown, prefix);
    if (made === splits) return false;
    let chosen, bestScore;
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      chosen = -1;
      for (;;) {
      chosen = -1;
      let bestScore = 0;
      for (let i = 0, n = active.length; i < n; i++) {
        const s = scores[i];
        if (s > bestScore) { bestScore = s; chosen = i; }
      }
      if (chosen < 0 || !clustered || active[chosen].proposal.epoch === st.epoch) break;
      const s = scoreClusterProposal(st, active[chosen], active[chosen].proposal);
      scores[chosen] = s > 0 ? s : 0;
    }
    } else {
      chosen = -1, bestScore = 0;
      for (;;) {
      chosen = -1;
      bestScore = 0;
      for (let i = 0, n = active.length; i < n; i++) {
        const s = scores[i];
        if (s > bestScore) { bestScore = s; chosen = i; }
      }
      if (chosen < 0 || !clustered || active[chosen].proposal.epoch === st.epoch) break;
      const s = scoreClusterProposal(st, active[chosen], active[chosen].proposal);
      scores[chosen] = s > 0 ? s : 0;
    }
    }
    if (prefix && prefix.tree === undefined && (chosen < 0 || active[chosen].proposal.score <= prefix.extraCharge * Q * st.count)) snapshotPrefix(grown, prefix);
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      if (chosen < 0) break;
    } else {
      if (chosen < 0) {
      if (!clustered && st.pred8Safe) {
        for (let i = 0, n = active.length; i < n; i++) if (active[i].ub8 > 0) { st.pred8Safe = false; break; }
      }
      break;
    }
      if (!clustered && st.pred8Safe) {
      if (active[chosen].predHi) st.pred8Safe = false;
      else for (let i = 0, n = active.length; i < n; i++) {
        if (i === chosen) continue;
        const u = active[i].ub8;
        if (u !== undefined && (u > bestScore || (u === bestScore && i < chosen))) { st.pred8Safe = false; break; }
      }
    }
    }
    const item = active[chosen], proposal = item.proposal;
    store.recordWin?.(proposal.k ?? st.columns.indexOf(proposal.column));
    const highChoice = clustered ? {selected: proposal.hiChoice.pred} : proposal.hi;
    const lowChoice = clustered ? {selected: proposal.loChoice.pred} : proposal.lo;
    const left = leaf(candidates[highChoice.selected]), right = leaf(candidates[lowChoice.selected]);
    Object.assign(item.node, split(proposal.column.property, proposal.column.cuts[proposal.bin], left, right));
    const high = {node: left, choice: highChoice, ownBits: proposal.hi.bits, ownHdr: proposal.hiHdr, depth: item.depth + 1};
    const low = {node: right, choice: lowChoice, ownBits: proposal.lo.bits, ownHdr: proposal.loHdr, depth: item.depth + 1};
    const children = [high, low];
    if (arenaMode) {
      const below = store.partitionArena(item.offset, item.length, proposal.k ?? st.columns.indexOf(proposal.column), proposal.bin);
      high.offset = item.offset + below; high.length = item.length - below; high.histSlot = proposal.hiSlot;
      low.offset = item.offset; low.length = below; low.histSlot = proposal.loSlot;
    } else {
      high.ids = proposal.highIds; high.length = high.ids.length; high.hist = proposal.high;
      low.ids = proposal.lowIds; low.length = low.ids.length; low.hist = proposal.low;
    }
    if (clustered) {
      const {hiChoice, loChoice, shared} = proposal;
      const g0 = item.cluster, c0 = clusters[g0];
      let freed = -1;
      const ownSelHist = arenaMode ? store.histSlotSubarray(item.histSlot, item.choice.selected) : item.hist[item.choice.selected];
      if (c0.members === 1) freed = g0;
      else removeFromCluster(c0, ownSelHist, table);
      const alloc = (h, stats) => {
        const cl = makeCluster(h, stats);
        if (freed >= 0) { const s = freed; freed = -1; clusters[s] = cl; return s; }
        clusters.push(cl); return clusters.length - 1;
      };
      const hiSelHist = arenaMode ? store.histSlotSubarray(proposal.hiSlot, hiChoice.pred) : proposal.high[hiChoice.pred];
      const loSelHist = arenaMode ? store.histSlotSubarray(proposal.loSlot, loChoice.pred) : proposal.low[loChoice.pred];
      const hiStats = histStats(hiSelHist, table, st.rawPrice);
      const loStats = histStats(loSelHist, table, st.rawPrice);
      let gHi, gLo;
      if (shared) {
        if (hiChoice.cl === -1) { gHi = gLo = alloc(hiSelHist, hiStats); addToCluster(clusters[gHi], loSelHist, table); }
        else { gHi = gLo = hiChoice.cl; addToCluster(clusters[gHi], hiSelHist, table); addToCluster(clusters[gLo], loSelHist, table); }
      } else {
        gHi = hiChoice.cl === -1 ? alloc(hiSelHist, hiStats) : (addToCluster(clusters[hiChoice.cl], hiSelHist, table), hiChoice.cl);
        gLo = loChoice.cl === -1 ? alloc(loSelHist, loStats) : (addToCluster(clusters[loChoice.cl], loSelHist, table), loChoice.cl);
      }
      if (freed >= 0) {
        clusters.splice(freed, 1);
        if (gHi > freed) gHi--;
        if (gLo > freed) gLo--;
        for (const it of active) if (it !== item && it.cluster > freed) it.cluster--;
      }
      st.epoch++;
      high.curStats = hiStats; high.cluster = gHi;
      low.curStats = loStats; low.cluster = gLo;
    }
    if (arenaMode) { store.freeHistSlot(item.histSlot); item.histSlot = undefined; proposal.loSlot = proposal.hiSlot = undefined; }
    if (grown.leaves + 1 < options.leaves - reserve) {
      const baseMask = childConstMasks(item, proposal.k ?? st.columns.indexOf(proposal.column), proposal.bin, proposal.column.cuts.length, high, low);
      const [small, large] = high.length <= low.length ? children : [low, high];
      const smallLen = small.length, largeLen = large.length;
      const largeDerivable = Boolean(item.handle && large.depth < options.depth && largeLen >= 64 && large.ownBits > 0);
      if (largeDerivable && small.constMask !== baseMask) small.evalMask = baseMask;
      if (item.handle && (!arenaMode || smallLen >= (item.handle.u16 ? 512 : 2048))) { small.forSibling = true; small.parentU16 = !!item.handle.u16; }
      small.proposal = proposeSplit(st, small, active);
      if (largeDerivable) {
        if (small.handle) {
          large.parent = item.handle; large.sibling = small.handle; large.reuseParent = true;
        } else if (arenaMode && largeLen >= 1024) {
          store.peelArena(item.handle, small.offset, smallLen, small.histSlot, large.constMask);
          large.parent = item.handle; large.sibling = null; large.reuseParent = true;
        }
      }
      large.proposal = proposeSplit(st, large, active);
      if (large.handle && large.handle === item.handle) item.handle = null;
      if (small.handle && (small.handle.transient || smallLen < retainMin || !small.proposal)) { store.release(small.handle); small.handle = null; }
      if (large.handle && !large.proposal) { store.release(large.handle); large.handle = null; }
    } else if (arenaMode) {
      store.freeHistSlot(children[0].histSlot); children[0].histSlot = undefined;
      store.freeHistSlot(children[1].histSlot); children[1].histSlot = undefined;
    }
    if (item.handle) { store.release(item.handle); item.handle = null; }
    const prevLen = active.length;
    active.splice(chosen, 1, ...children); grown.leaves++;
    if (chosen + 1 < prevLen) scores.copyWithin(chosen + 2, chosen + 1, prevLen);
    scores[chosen] = high.proposal && high.proposal.score > 0 ? high.proposal.score : 0;
    scores[chosen + 1] = low.proposal && low.proposal.score > 0 ? low.proposal.score : 0;
    if (clustered && (grown.leaves & 31) === 0) maybeMergeClusters(st, active);
  }
  if (prefix && prefix.tree === undefined) snapshotPrefix(grown, prefix);
  if (arenaMode) for (const it of active) { releaseProposalSlots(store, it.proposal); if (it.histSlot !== undefined) { store.freeHistSlot(it.histSlot); it.histSlot = undefined; } }
  grown.done = true;
  return true;
}
function* growSteps(grown, splits = Infinity) {
  if (grown.done) return true;
  const {st, reserve, active} = grown, {options, candidates, store, clusters, table} = st, arenaMode = !(typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) || st.arenaMode;
  const clustered = (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && st.clustered;
  const retainMin = Math.max(RETAIN, st.count > 65535 ? 4096 : Math.min(256, st.count >>> 4));
  const prefix = options.prefix;
  const scores = new Float64Array(Math.max(active.length + 1, options.leaves));
  for (let i = 0; i < active.length; i++) {
    const p = active[i].proposal;
    scores[i] = p && p.score > 0 ? p.score : 0;
  }
  for (let made = 0; grown.leaves < options.leaves - reserve; made++) {
    if (!st.device && made > 0 && (made & 63) === 0) yield 0;
    if (prefix && prefix.tree === undefined && grown.leaves >= prefix.leaves - reserve) snapshotPrefix(grown, prefix);
    if (made === splits) return false;
    let chosen, bestScore;
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      chosen = -1;
      for (;;) {
      chosen = -1;
      let bestScore = 0;
      for (let i = 0, n = active.length; i < n; i++) {
        const s = scores[i];
        if (s > bestScore) { bestScore = s; chosen = i; }
      }
      if (chosen < 0 || !clustered || active[chosen].proposal.epoch === st.epoch) break;
      const s = scoreClusterProposal(st, active[chosen], active[chosen].proposal);
      scores[chosen] = s > 0 ? s : 0;
    }
    } else {
      chosen = -1, bestScore = 0;
      for (;;) {
      chosen = -1;
      bestScore = 0;
      for (let i = 0, n = active.length; i < n; i++) {
        const s = scores[i];
        if (s > bestScore) { bestScore = s; chosen = i; }
      }
      if (chosen < 0 || !clustered || active[chosen].proposal.epoch === st.epoch) break;
      const s = scoreClusterProposal(st, active[chosen], active[chosen].proposal);
      scores[chosen] = s > 0 ? s : 0;
    }
    }
    if (prefix && prefix.tree === undefined && (chosen < 0 || active[chosen].proposal.score <= prefix.extraCharge * Q * st.count)) snapshotPrefix(grown, prefix);
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      if (chosen < 0) break;
    } else {
      if (chosen < 0) {
      if (!clustered && st.pred8Safe) {
        for (let i = 0, n = active.length; i < n; i++) if (active[i].ub8 > 0) { st.pred8Safe = false; break; }
      }
      break;
    }
      if (!clustered && st.pred8Safe) {
      if (active[chosen].predHi) st.pred8Safe = false;
      else for (let i = 0, n = active.length; i < n; i++) {
        if (i === chosen) continue;
        const u = active[i].ub8;
        if (u !== undefined && (u > bestScore || (u === bestScore && i < chosen))) { st.pred8Safe = false; break; }
      }
    }
    }
    const item = active[chosen], proposal = item.proposal;
    store.recordWin?.(proposal.k ?? st.columns.indexOf(proposal.column));
    const highChoice = clustered ? {selected: proposal.hiChoice.pred} : proposal.hi;
    const lowChoice = clustered ? {selected: proposal.loChoice.pred} : proposal.lo;
    const left = leaf(candidates[highChoice.selected]), right = leaf(candidates[lowChoice.selected]);
    Object.assign(item.node, split(proposal.column.property, proposal.column.cuts[proposal.bin], left, right));
    const high = {node: left, choice: highChoice, ownBits: proposal.hi.bits, ownHdr: proposal.hiHdr, depth: item.depth + 1};
    const low = {node: right, choice: lowChoice, ownBits: proposal.lo.bits, ownHdr: proposal.loHdr, depth: item.depth + 1};
    const children = [high, low];
    if (arenaMode) {
      const below = store.partitionArena(item.offset, item.length, proposal.k ?? st.columns.indexOf(proposal.column), proposal.bin);
      high.offset = item.offset + below; high.length = item.length - below; high.histSlot = proposal.hiSlot;
      low.offset = item.offset; low.length = below; low.histSlot = proposal.loSlot;
    } else {
      high.ids = proposal.highIds; high.length = high.ids.length; high.hist = proposal.high;
      low.ids = proposal.lowIds; low.length = low.ids.length; low.hist = proposal.low;
    }
    if (clustered) {
      const {hiChoice, loChoice, shared} = proposal;
      const g0 = item.cluster, c0 = clusters[g0];
      let freed = -1;
      const ownSelHist = arenaMode ? store.histSlotSubarray(item.histSlot, item.choice.selected) : item.hist[item.choice.selected];
      if (c0.members === 1) freed = g0;
      else removeFromCluster(c0, ownSelHist, table);
      const alloc = (h, stats) => {
        const cl = makeCluster(h, stats);
        if (freed >= 0) { const s = freed; freed = -1; clusters[s] = cl; return s; }
        clusters.push(cl); return clusters.length - 1;
      };
      const hiSelHist = arenaMode ? store.histSlotSubarray(proposal.hiSlot, hiChoice.pred) : proposal.high[hiChoice.pred];
      const loSelHist = arenaMode ? store.histSlotSubarray(proposal.loSlot, loChoice.pred) : proposal.low[loChoice.pred];
      const hiStats = histStats(hiSelHist, table, st.rawPrice);
      const loStats = histStats(loSelHist, table, st.rawPrice);
      let gHi, gLo;
      if (shared) {
        if (hiChoice.cl === -1) { gHi = gLo = alloc(hiSelHist, hiStats); addToCluster(clusters[gHi], loSelHist, table); }
        else { gHi = gLo = hiChoice.cl; addToCluster(clusters[gHi], hiSelHist, table); addToCluster(clusters[gLo], loSelHist, table); }
      } else {
        gHi = hiChoice.cl === -1 ? alloc(hiSelHist, hiStats) : (addToCluster(clusters[hiChoice.cl], hiSelHist, table), hiChoice.cl);
        gLo = loChoice.cl === -1 ? alloc(loSelHist, loStats) : (addToCluster(clusters[loChoice.cl], loSelHist, table), loChoice.cl);
      }
      if (freed >= 0) {
        clusters.splice(freed, 1);
        if (gHi > freed) gHi--;
        if (gLo > freed) gLo--;
        for (const it of active) if (it !== item && it.cluster > freed) it.cluster--;
      }
      st.epoch++;
      high.curStats = hiStats; high.cluster = gHi;
      low.curStats = loStats; low.cluster = gLo;
    }
    if (arenaMode) { store.freeHistSlot(item.histSlot); item.histSlot = undefined; proposal.loSlot = proposal.hiSlot = undefined; }
    if (grown.leaves + 1 < options.leaves - reserve) {
      const baseMask = childConstMasks(item, proposal.k ?? st.columns.indexOf(proposal.column), proposal.bin, proposal.column.cuts.length, high, low);
      const [small, large] = high.length <= low.length ? children : [low, high];
      const smallLen = small.length, largeLen = large.length;
      const largeDerivable = Boolean(item.handle && large.depth < options.depth && largeLen >= 64 && large.ownBits > 0);
      if (largeDerivable && small.constMask !== baseMask) small.evalMask = baseMask;
      if (((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && st.device) yield* st.device(st, [small, large]);
      if (item.handle && (!arenaMode || smallLen >= (item.handle.u16 ? 512 : 2048))) { small.forSibling = true; small.parentU16 = !!item.handle.u16; }
      small.proposal = proposeSplit(st, small, active);
      if (largeDerivable) {
        if (small.handle) {
          large.parent = item.handle; large.sibling = small.handle; large.reuseParent = true;
        } else if (arenaMode && largeLen >= 1024) {
          store.peelArena(item.handle, small.offset, smallLen, small.histSlot, large.constMask);
          large.parent = item.handle; large.sibling = null; large.reuseParent = true;
        }
      }
      large.proposal = proposeSplit(st, large, active);
      if (large.handle && large.handle === item.handle) item.handle = null;
      if (small.handle && (small.handle.transient || smallLen < retainMin || !small.proposal)) { store.release(small.handle); small.handle = null; }
      if (large.handle && !large.proposal) { store.release(large.handle); large.handle = null; }
    } else if (arenaMode) {
      store.freeHistSlot(children[0].histSlot); children[0].histSlot = undefined;
      store.freeHistSlot(children[1].histSlot); children[1].histSlot = undefined;
    }
    if (item.handle) { store.release(item.handle); item.handle = null; }
    const prevLen = active.length;
    active.splice(chosen, 1, ...children); grown.leaves++;
    if (chosen + 1 < prevLen) scores.copyWithin(chosen + 2, chosen + 1, prevLen);
    scores[chosen] = high.proposal && high.proposal.score > 0 ? high.proposal.score : 0;
    scores[chosen + 1] = low.proposal && low.proposal.score > 0 ? low.proposal.score : 0;
    if (clustered && (grown.leaves & 31) === 0) maybeMergeClusters(st, active);
  }
  if (prefix && prefix.tree === undefined) snapshotPrefix(grown, prefix);
  if (arenaMode) for (const it of active) { releaseProposalSlots(store, it.proposal); if (it.histSlot !== undefined) { store.freeHistSlot(it.histSlot); it.histSlot = undefined; } }
  grown.done = true;
  return true;
}
function treeState(grown) {
  if (grown.done) return {done: true, tree: treeOf(grown)};
  const {st, active, root, predictor, leaves, done} = grown, {store} = st;
  for (const item of active) if (item.handle) { store.release(item.handle); item.handle = null; }
  return {root, predictor, leaves, done, clusters: st.clusters, epoch: st.epoch, active: active.map(item => {
    const ids = store.readArenaMembers(item.offset, item.length);
    const hist = store.readArenaHistograms(item.histSlot);
    let savedProp = null;
    if (item.proposal) {
      const {pairStats, loSlot, hiSlot, hiHdr, loHdr, k, lowIds, highIds, ...rest} = item.proposal;
      savedProp = {...rest, low: store.readArenaHistograms(loSlot), high: store.readArenaHistograms(hiSlot),
        column: k ?? st.columns.indexOf(item.proposal.column)};
    }
    return {node: item.node, ids, hist, choice: item.choice, ownBits: item.ownBits, curStats: item.curStats, cluster: item.cluster, depth: item.depth, proposal: savedProp};
  })};
}
function treeOf(grown) {
  const {st, active, root, predictor} = grown;
  if (!active.length) return root;
  for (const item of active) if (item.handle) st.store.release(item.handle);
  if ((!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && st.clustered) {
    maybeMergeClusters(st, active);
    for (const item of active) item.node.local = item.cluster;
  } else active.forEach((item, i) => { item.node.local = i; });
  const out = guardReferences(root, predictor, (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && st.clustered ? st.clusters.length : active.length);
  return out;
}
const MAX_LEARNED_DEPTH = 54;
function learnSampledOpts(options, sampled) {
  const {depth: rawDepth = 24, clusters = 192, charge = 32, leafBits, histBase, histSym} = options, depth = Math.min(rawDepth, MAX_LEARNED_DEPTH);
  let {leaves = 60} = options;
  const clustered = (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && (!!options.clustered || leaves > 255);
  if (!(!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__))) leaves = Math.min(leaves, 255);
  return {leaves, depth, clustered, clusters, charge, leafBits, histBase, histSym, alphabet: sampled.alphabet, device: options.device, prefix: options.prefix, ...(options.predTrack && {predTrack: options.predTrack})};
}
function sameIntArray(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function isPrefixArray(prefix, full) {
  if (prefix.length >= full.length) return false;
  for (let i = 0; i < prefix.length; i++) if (prefix[i] !== full[i]) return false;
  return true;
}
function quantizedCutsSig(quantized) {
  let s = '';
  for (let i = 0; i < quantized.length; i++) {
    const q = quantized[i], c = q.cuts;
    s += (i ? '|' : '') + q.property + ':' + c.length;
    for (let j = 0; j < c.length; j++) s += ',' + c[j];
  }
  return s;
}
function learnSampledSync(plane, w, h, options = {}, answer, entry = null) {
  const {predictors = PREDICTORS} = options, sampled = sampleColumns(plane, w, h, options, answer, entry);
  if (!sampled) { if (options.predTrack) options.predTrack.max = 0; return null; }
  let tree, opts, canCacheCuts, cutsKey, out;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    tree = learnSampleSync(sampled.quantized, sampled.symbolSets, predictors, w * h, learnSampledOpts(options, sampled));
    return tree.left ? tree : null;
  } else {
    opts = learnSampledOpts(options, sampled);
    canCacheCuts = entry?.byCuts && !journaling() && !opts.clustered && !opts.device && (options.bins ?? BINS) > 0;
    cutsKey = null;
    if (canCacheCuts) {
    const m = sampled.symbolSets[0].length, refs = options.references ?? [];
    cutsKey = `${m}|${opts.charge}|${opts.leafBits ?? ''}|${opts.histBase ?? ''}|${opts.histSym ?? ''}|${options.sampleBias ?? ''}|${quantizedCutsSig(sampled.quantized)}`;
    if (!opts.prefix) {
      const bucket = entry.byCuts.get(cutsKey);
      if (bucket) {
        for (let i = 0; i < bucket.length; i++) {
          const rec = bucket[i];
          if (rec.refs.length !== refs.length || !refs.every((r, j) => capturePlanesEqual(rec.refs[j], r))) continue;
          if (!sameIntArray(rec.predictors, predictors) && !(isPrefixArray(predictors, rec.predictors) && (rec.maxPredIdx < predictors.length || (predictors.length === 8 && rec.pred8Safe)))) continue;
          if (rec.hitLeaves ? (opts.leaves !== rec.leaves) : (rec.finalLeaves > opts.leaves - rec.reserve)) continue;
          if (rec.hitDepth ? (opts.depth !== rec.depth) : (opts.depth < rec.maxDepth)) continue;
          if (options.predTrack) options.predTrack.max = rec.pred8Safe ? Math.min(7, rec.maxPredIdx) : rec.maxPredIdx;
          return rec.tree && copyTree(rec.tree);
        }
      }
    }
    opts.metaTrack = {maxPredIdx: 0, pred8Safe: false, finalLeaves: 1, maxDepth: 0, hitLeaves: false, hitDepth: false, reserve: 0};
  }
    tree = learnSampleSync(sampled.quantized, sampled.symbolSets, predictors, w * h, opts);
    out = tree.left ? tree : null;
    if (canCacheCuts) {
    const mt = opts.metaTrack, refs = options.references ?? [];
    let bucket = entry.byCuts.get(cutsKey);
    if (!bucket) {
      if (entry.byCuts.size >= 64) entry.byCuts.delete(entry.byCuts.keys().next().value);
      entry.byCuts.set(cutsKey, bucket = []);
    }
    if (bucket.length < 8) {
      bucket.push({
        refs: refs.map(r => isImmutablePlane(r) ? r : r.slice()),
        predictors: Array.from(predictors),
        leaves: opts.leaves, depth: opts.depth,
        finalLeaves: mt.finalLeaves, maxDepth: mt.maxDepth,
        hitLeaves: mt.hitLeaves, hitDepth: mt.hitDepth,
        maxPredIdx: mt.maxPredIdx, pred8Safe: mt.pred8Safe, reserve: mt.reserve,
        tree: out && copyTree(out),
      });
    }
  }
    return out;
  }
}
function* learnSampledSteps(plane, w, h, options = {}, answer, entry = null) {
  if (!options?.device) return learnSampledSync(plane, w, h, options, answer, entry);
  const {predictors = PREDICTORS} = options, sampled = sampleColumns(plane, w, h, options, answer, entry);
  if (!sampled) return null;
  const tree = yield* learnSampleSteps(sampled.quantized, sampled.symbolSets, predictors, w * h, learnSampledOpts(options, sampled));
  return tree.left ? tree : null;
}
function sampleColumns(plane, w, h, {samples = SAMPLES, bins = 32, properties: wanted = PROPERTIES, predictors = PREDICTORS,
  references = [], referenceKinds = [0, 1, 2, 3], least = 4096} = {}, answer, entry = null, answerOf = null) {
  const n = w * h;
  if (n < least) return null;
  const positions = positionsOf(n, samples), m = positions.length;
  const properties = [...wanted];
  for (let r = 0; r < references.length; r++) for (const kind of referenceKinds) properties.push(16 + 4 * r + kind);
  const canShare = entry && plane instanceof Int16Array && n <= 1048576;
  if (!canShare) {
    answer ||= answerOf?.();
    const sampled = captureTreeSample(plane, w, h, positions, Int32Array.from(properties), Int32Array.from(predictors), answer.residuals, answer.properties, references, bins);
    let maxSym = 0;
    for (let i = 0; i < sampled.symMax.length; i++) if (sampled.symMax[i] > maxSym) maxSym = sampled.symMax[i];
    return {...sampled, alphabet: maxSym + 1};
  }
  let known = entry.sampledAt.get(m);
  if (!known) entry.sampledAt.set(m, known = {sets: [], max: new Uint8Array(16), selfQuant: new Map()});
  let selfAtBins = bins > 0 ? known.selfQuant.get(bins) : null;
  if (bins > 0 && !selfAtBins) known.selfQuant.set(bins, selfAtBins = new Array(16));
  const refShapeKey = bins > 0 ? m + ':' + bins : null;
  const refSlots = bins > 0 && references.length ? references.map(ref => {
    if (!(ref instanceof Int16Array)) return null;
    const rKey = planeKey(ref, w, h);
    let idx = sampledRefs.findIndex(e => e.key === rKey && samePlane(e.plane, ref));
    let refEntry;
    if (idx >= 0) {
      refEntry = sampledRefs[idx];
      if (idx > 0) { sampledRefs.splice(idx, 1); sampledRefs.unshift(refEntry); }
    } else {
      refEntry = {key: rKey, plane: isImmutablePlane(ref) ? ref : ref.slice(), byShape: new Map()};
      sampledRefs.unshift(refEntry);
      if (sampledRefs.length > WEIGHTED_KEPT) sampledRefs.length = WEIGHTED_KEPT;
    }
    let kinds = refEntry.byShape.get(refShapeKey);
    if (!kinds) refEntry.byShape.set(refShapeKey, kinds = new Array(4));
    return kinds;
  }) : null;
  const missingProps = [], propTarget = [];
  if (bins > 0) {
    for (let idx = 0; idx < properties.length; idx++) {
      const p = properties[idx];
      if (p >= 0 && p < 16) {
        if (!selfAtBins[p]) { missingProps.push(p); propTarget.push({self: true, p}); }
      } else if (p >= 16) {
        const r = (p - 16) >> 2, kind = (p - 16) & 3, kinds = refSlots?.[r];
        if (!kinds?.[kind]) { missingProps.push(p); propTarget.push({self: false, kinds, p, kind}); }
      } else {
        missingProps.push(p); propTarget.push({raw: true, idx});
      }
    }
  }
  const missing = [...new Set(predictors)].filter(predictor => !known.sets[predictor]);
  let rawSampled = null;
  if (bins <= 0) {
    answer ||= answerOf?.();
    rawSampled = captureTreeSample(plane, w, h, positions, Int32Array.from(properties), Int32Array.from(missing), answer.residuals, answer.properties, references, bins);
    for (let i = 0; i < missing.length; i++) { known.sets[missing[i]] = rawSampled.symbolSets[i]; known.max[missing[i]] = rawSampled.symMax[i]; }
  } else if (missingProps.length || missing.length) {
    if (missingProps.includes(15) || missing.includes(6)) answer ||= answerOf?.();
    const sampled = captureTreeSample(plane, w, h, positions, Int32Array.from(missingProps), Int32Array.from(missing), answer?.residuals ?? null, answer?.properties ?? null, references, bins);
    for (let i = 0; i < missing.length; i++) { known.sets[missing[i]] = sampled.symbolSets[i]; known.max[missing[i]] = sampled.symMax[i]; }
    for (let i = 0; i < propTarget.length; i++) {
      const t = propTarget[i], q = sampled.quantized[i];
      if (t.self) selfAtBins[t.p] = q;
      else if (t.kinds) t.kinds[t.kind] = {cuts: q.cuts, indices: q.indices};
      else t.q = q;
    }
  }
  let maxSym = 0;
  const symbolSets = Array.from(predictors, predictor => { if (known.max[predictor] > maxSym) maxSym = known.max[predictor]; return known.sets[predictor]; });
  if (bins <= 0) return {...rawSampled, symbolSets, alphabet: maxSym + 1};
  const quantized = properties.map((p, idx) => {
    if (p >= 0 && p < 16) return selfAtBins[p];
    if (p >= 16) {
      const kinds = refSlots[(p - 16) >> 2], cached = kinds?.[(p - 16) & 3];
      if (cached) return {property: p, cuts: cached.cuts, indices: cached.indices};
    }
    return propTarget.find(t => t.raw && t.idx === idx).q;
  });
  return {quantized, symbolSets, alphabet: maxSym + 1};
}
export function* sharedTreeSteps(planes, options) {
  const {bins = 32, predictors = PREDICTORS, depth: rawDepth = 24, clusters = 192, charge = 32, leaves = 60, leafBits, histBase, histSym, regionSamples} = options, depth = Math.min(rawDepth, MAX_LEARNED_DEPTH);
  const population = planes.reduce((n, p) => n + p.w * p.h, 0);
  const positionsList = planes.map(({w, h}) => positionsOf(w * h, regionSamples ? Math.max(1, Math.round(regionSamples * (w * h) / population)) : w * h));
  const offsets = new Array(planes.length);
  let total = 0;
  for (let i = 0; i < planes.length; i++) { offsets[i] = total; total += positionsList[i].length; }
  const allProps = Int32Array.from([...PROPERTIES, ...planes[0].references.flatMap((_, r) => [0, 1, 2, 3].map(kind => 16 + 4 * r + kind))]);
  const predsArr = Int32Array.from(predictors), emptyI32 = new Int32Array(0);
  const symbolSets = Array.from({length: predictors.length}, () => new Uint8Array(total));
  const batchCap = Math.min(4, Math.max(1, allProps.length));
  let batch = Array.from({length: batchCap}, () => new Int32Array(total));
  for (let i = 0; i < planes.length; i++) batch[0].fill(planes[i].id, offsets[i], offsets[i] + positionsList[i].length);
  const quantized = [{property: 1, ...captureQuantize(batch[0], 256)}];
  if (!allProps.length) {
    for (let i = 0; i < planes.length; i++) {
      const {plane, w, h, answer, references} = planes[i];
      captureTreeSample(plane, w, h, positionsList[i], emptyI32, predsArr, answer.residuals, answer.properties, references, 0, {columns: null, symbolSets, offset: offsets[i]});
    }
  } else {
    for (let p0 = 0; p0 < allProps.length; p0 += batchCap) {
      const p1 = Math.min(allProps.length, p0 + batchCap), subProps = allProps.subarray(p0, p1);
      const colsView = p1 - p0 === batchCap ? batch : batch.slice(0, p1 - p0);
      for (let i = 0; i < planes.length; i++) {
        const {plane, w, h, answer, references} = planes[i];
        captureTreeSample(plane, w, h, positionsList[i], subProps, p0 === 0 ? predsArr : emptyI32, answer.residuals, answer.properties, references, 0,
          {columns: colsView, symbolSets: p0 === 0 ? symbolSets : null, offset: offsets[i]});
      }
      for (let j = 0; j < subProps.length; j++) quantized.push({property: subProps[j], ...captureQuantize(colsView[j], bins)});
    }
  }
  batch = null;
  return yield* learnSampleSteps(quantized, symbolSets, predictors, population, {leaves, depth, clustered: true, clusters, charge, leafBits, histBase, histSym, sampleBias: options.sampleBias, device: options.device});
}
export function sampleTreePrice(plane, w, h, options = {}, answer = null, references = []) {
  if (isZeroPlane(plane)) return 0;
  const norm = {...normalizeLearnOptions(w, h, {...options, references, clustered: false}), clustered: false, device: null};
  const useEntry = plane instanceof Int16Array && w <= KERNEL_WIDTH && w * h <= KERNEL_SAMPLES;
  if (useEntry && inCall() && !treePoolHooked) { treePoolHooked = true; onCallEnd(() => {}, clearTreePools); }
  const own = useEntry ? planeKey(plane, w, h) : null;
  const entryKey = own && (norm.wp ? own + ':wp' + norm.wp.values.join() : own);
  const entry = useEntry ? planeEntryOf(plane, w, h, entryKey, norm.wp, answer, WEIGHTED_KEPT, WEIGHTED_MAX_SAMPLES, false) : null;
  const answerOf = () => answer || (entry ? ensureEntryAnswer(entry, plane, w, h, norm.wp) : weighted(plane, w, h, norm.wp));
  const sampled = sampleColumns(plane, w, h, norm, answer || entry?.answer || null, entry, answerOf);
  if (!sampled) return 0;
  const grown = sampleTree(sampled.quantized, sampled.symbolSets, norm.predictors, w * h, {...norm, alphabet: sampled.alphabet});
  growTree(grown);
  for (const item of grown.active) if (item.handle) grown.st.store.release(item.handle);
  const {scale} = grown.st;
  let bits = grown.leaves * 20 * Q;
  for (const item of grown.active) bits += item.ownBits * scale + (item.ownHdr ?? 32) * Q;
  return bits / Q;
}
export const streamTreeOf = (tree, id) => tree.left ? tree.property === 1 ? streamTreeOf(id > tree.splitval ? tree.left : tree.right, id)
  : split(tree.property, tree.splitval, streamTreeOf(tree.left, id), streamTreeOf(tree.right, id)) : tree;

const gradient = (w, n, nw) => Math.max(Math.min(w, n), Math.min(Math.max(w, n), w + n - nw));
export {rankingPositions} from './sample-positions.mjs';
export function transformRanking(rgba, width, height, samples = 32768) {
  const positions = positionsOf(width * height, samples), count = positions.length, table = nlogQ12(count);
  const gathered = samples === 32768 ? journalFact(rgba, FACTS)?.ranking?.() : null, source = gathered ?? rgba;
  const prices = captureRctPrices(source, positions, width, !!gathered, table);
  const ranked = Array.from({length: 42}, (_, type) => ({type, price: transformKeys(type).reduce((n, key) => n + prices[key], 0)}));
  ranked.sort((a, b) => a.price - b.price || a.type - b.type);
  return !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) ? Object.assign(ranked.map(entry => entry.type), {bits: ranked[0].price / 4096 / count}) : ranked.map(entry => entry.type);
}


const fitted = (nodes, w, h) => Math.min(nodes, 255 + Math.floor(w * h / 16));
function gradientPassesInt32(plane, w, h) {
  if (!(plane instanceof Int32Array || plane instanceof Uint32Array)) return false;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const left = x ? plane[i - 1] : y ? plane[i - w] : 0, top = y ? plane[i - w] : left, nw = x && y ? plane[i - w - 1] : left;
    const value = left + top - nw;
    if (value !== (value | 0)) return true;
  }
  return false;
}
function normalizeLearnOptions(w, h, {nodes = 119, samples = SAMPLES, bins = BINS, properties = PROPERTIES, predictors = PREDICTORS,
  references = [], referenceKinds = [0, 1, 2, 3], least = 4096, depth = 24, charge = 32, leafBits, histBase, histSym, clustered = false, clusters = 192, wp = null, device = null} = {}) {
  nodes = fitted(nodes, w, h);
  depth = Math.min(depth, MAX_LEARNED_DEPTH);
  const count = (nodes + 1) >> 1, deep = (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__));
  return {nodes, leaves: deep ? count : Math.min(count, 255), depth, samples, bins, properties, predictors, references, referenceKinds, least, charge, leafBits, histBase, histSym, clustered: deep && (clustered || count > 255), clusters, wp, device};
}
export function learnTree(plane, w, h, raw, answer = null, entry = null, prefixEntry = null) {
  if (raw?.device) return drive(treeSteps(plane, w, h, raw, answer, entry, prefixEntry));
  return treeSync(plane, w, h, raw, answer, entry, prefixEntry);
}
function isZeroPlane(plane) {
  if (typeof plane.constant === 'boolean') return plane.constant && plane[0] === 0;
  for (let i = 0; i < plane.length; i++) if (plane[i] !== 0) return false;
  return true;
}
function treeSync(plane, w, h, raw, answer = null, entry = null, prefixEntry = null) {
  if (isZeroPlane(plane)) { if (raw?.predTrack) raw.predTrack.max = 0; return null; }
  const options = normalizeLearnOptions(w, h, raw);
  if (raw?.predTrack && !options.clustered && !options.device) options.predTrack = raw.predTrack;
  answer ||= entry ? entry.answer : weighted(plane, w, h, options.wp);
  if (options.properties.includes(9) && gradientPassesInt32(plane, w, h)) options.properties = options.properties.filter(p => p !== 9);
  const prefixPair = prefixEntry && !journaling() && !options.clustered && !options.device &&
    options.samples === 65536 && options.bins === 128 && options.depth === 12 && w * h >= Math.max(64, options.least) &&
    Number.isSafeInteger(48 * Q * Math.min(w * h, options.samples) * (w * h));
  const makePrefix = prefixPair && options.leaves === 128 && options.charge === 2;
  const usePrefix = prefixPair && options.leaves === 64 && options.charge === 8;
  let tree, key;
  if (makePrefix || usePrefix) {
    key = JSON.stringify([options.leafBits, options.histBase, options.histSym, options.clusters,
      Array.from(options.predictors), Array.from(options.properties), Array.from(options.referenceKinds)]);
    const kept = prefixEntry.prefix;
    if (usePrefix && kept && kept.key === key && kept.references.length === options.references.length &&
        options.references.every((ref, i) => capturePlanesEqual(kept.references[i], ref))) {
      tree = kept.tree && copyTree(kept.tree);
    }
  }
  if (tree === undefined) {
    if (makePrefix) options.prefix = {leaves: 64, extraCharge: 6, tree: undefined};
    tree = learnSampledSync(plane, w, h, options, answer, entry);
    if (makePrefix && options.prefix.tree !== undefined) {
      prefixEntry.prefix = {key, references: options.references.map(r => r.slice()), tree: options.prefix.tree};
    }
  }
  const learned = tree && numbered(tree);
  return learned && {...learned, ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && tree.bits > 0 && {bits: tree.bits}), ...codePlane(tree, plane, w, h, answer.residuals, answer.properties, options.references)};
}
function* treeSteps(plane, w, h, raw, answer = null, entry = null, prefixEntry = null) {
  if (!raw?.device) return treeSync(plane, w, h, raw, answer, entry, prefixEntry);
  if (isZeroPlane(plane)) return null;
  const options = normalizeLearnOptions(w, h, raw);
  answer ||= entry ? entry.answer : weighted(plane, w, h, options.wp);
  if (options.properties.includes(9) && gradientPassesInt32(plane, w, h)) options.properties = options.properties.filter(p => p !== 9);
  const prefixPair = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && prefixEntry && !journaling() && !options.clustered && !options.device &&
    options.samples === 65536 && options.bins === 128 && options.depth === 12 && w * h >= Math.max(64, options.least) &&
    Number.isSafeInteger(48 * Q * Math.min(w * h, options.samples) * (w * h));
  const makePrefix = prefixPair && options.leaves === 128 && options.charge === 2;
  const usePrefix = prefixPair && options.leaves === 64 && options.charge === 8;
  let tree, key;
  if (makePrefix || usePrefix) {
    key = JSON.stringify([options.leafBits, options.histBase, options.histSym, options.clusters,
      Array.from(options.predictors), Array.from(options.properties), Array.from(options.referenceKinds)]);
    const kept = prefixEntry.prefix;
    if (usePrefix && kept && kept.key === key && kept.references.length === options.references.length &&
        options.references.every((ref, i) => capturePlanesEqual(kept.references[i], ref))) {
      tree = kept.tree && copyTree(kept.tree);
    }
  }
  if (tree === undefined) {
    if (makePrefix) options.prefix = {leaves: 64, extraCharge: 6, tree: undefined};
    tree = yield* learnSampledSteps(plane, w, h, options, answer, entry);
    if (makePrefix && options.prefix.tree !== undefined) {
      prefixEntry.prefix = {key, references: options.references.map(r => r.slice()), tree: options.prefix.tree};
    }
  }
  const learned = tree && numbered(tree);
  return learned && {...learned, ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && tree.bits > 0 && {bits: tree.bits}), ...codePlane(tree, plane, w, h, answer.residuals, answer.properties, options.references)};
}
function numbered(tree) {
  const leaves = [], remap = new Map();
  const collect = node => {
    if (node.left) { collect(node.left); collect(node.right); return; }
    if (!remap.has(node.local)) remap.set(node.local, remap.size);
    node.local = remap.get(node.local); leaves.push(node);
  };
  collect(tree);
  return leaves.length > 1 ? {tree, leaves, classes: remap.size} : null;
}
const TREE_SPLITS = 8;
export function* learnTreeSteps(plane, w, h, raw, answer = null) {
  const {device, ...options} = normalizeLearnOptions(w, h, raw);
  if (!journaling()) return learnTree(plane, w, h, options, answer);
  const sampled = yield* unit('tree-columns', () => sampleColumns(plane, w, h, options, answer ?? weighted(plane, w, h, options.wp)));
  if (!sampled) return null;
  const grow = state => sampleTree(sampled.quantized, sampled.symbolSets, options.predictors, w * h, {...options, alphabet: sampled.alphabet}, state);
  let state = null;
  do {
    const saved = yield* carried('tree-splits', () => { const grown = grow(state); growTree(grown, TREE_SPLITS); return treeState(grown); });
    if (saved !== PASSED) state = saved;
  } while (!state?.done);
  return numbered(state.tree ?? treeOf(grow(state)));
}
export function* planeTreeSteps(plane, w, h, options, references = []) {
  const none = plainAnswer(w, h), learn = learnOf(options, references, none);
  return none && learn.predictors.length < 3 ? null : yield* learnTreeSteps(plane, w, h, learn, none);
}
export function codePlane(tree, plane, w, h, residuals, wpProperty, references = []) {
  const countNodes = node => node.left ? 1 + countNodes(node.left) + countNodes(node.right) : 1;
  const flat = new Int32Array(countNodes(tree) * 4);
  let next = 0;
  const emit = node => {
    const k = next++, o = k * 4;
    if (node.left) {
      flat[o] = node.property; flat[o + 1] = node.splitval; flat[o + 2] = emit(node.left); flat[o + 3] = emit(node.right);
    } else {
      flat[o] = -1; flat[o + 1] = node.local; flat[o + 2] = node.predictor; flat[o + 3] = 0;
    }
    return k;
  };
  emit(tree);
  return captureTreeWalk(flat, plane, w, h, residuals, wpProperty, references);
}

const noCopies = captureZeroDistances;
const learnedPlanes = new Map(), KEPT = 256, LEAF_PREDICTORS = [5, 6, 1, 2, 3, 4, 0], SMOOTH_LEAF = 0.01, SMOOTH_PREDICTORS = [5, 1, 2, 7];
let immutableHashes = /* @__PURE__ */ new WeakMap(), immutablePlanes = /* @__PURE__ */ new WeakSet();
export const markImmutablePlane = plane => { if (plane) immutablePlanes.add(plane); return plane; };
const isImmutablePlane = plane => typeof plane?.constant === 'boolean' || immutablePlanes.has(plane);
function planeKey(plane, w, h) {
  if (isImmutablePlane(plane)) {
    let hStr = immutableHashes.get(plane);
    if (!hStr) immutableHashes.set(plane, hStr = capturePlaneHash(plane));
    return w + 'x' + h + ':' + hStr;
  }
  return w + 'x' + h + ':' + capturePlaneHash(plane);
}
const samePlane = (a, b) => (a === b && isImmutablePlane(a)) || capturePlanesEqual(a, b);
const weightedPlanes = [], sampledRefs = [], WEIGHTED_KEPT = 128, WEIGHTED_MAX_SAMPLES = 12 * 1048576;
const clearTreePools = () => { weightedPlanes.length = 0; sampledRefs.length = 0; };
function trimWeightedAnswers(maxSamples = WEIGHTED_MAX_SAMPLES) {
  let ansSamples = 0, live = 0;
  for (let i = 0; i < weightedPlanes.length; i++) if (weightedPlanes[i].answer) { ansSamples += weightedPlanes[i].plane.length; live++; }
  for (let i = weightedPlanes.length - 1; i >= 0 && live > 1 && ansSamples > maxSamples; i--) {
    const e = weightedPlanes[i];
    if (e.answer) { ansSamples -= e.plane.length; e.answer = null; live--; }
  }
}
function ensureEntryAnswer(entry, plane, w, h, wp, givenAnswer = null, maxSamples = WEIGHTED_MAX_SAMPLES) {
  if (!entry.answer) {
    entry.answer = givenAnswer || weighted(plane, w, h, wp);
    trimWeightedAnswers(maxSamples);
  }
  return entry.answer;
}
function planeEntryOf(plane, w, h, key = planeKey(plane, w, h), wp = null, givenAnswer = null, maxKept = WEIGHTED_KEPT, maxSamples = WEIGHTED_MAX_SAMPLES, needAnswer = true) {
  const idx = weightedPlanes.findIndex(e => e.key === key && samePlane(e.plane, plane));
  if (idx >= 0) {
    const hit = weightedPlanes[idx];
    if (idx > 0) { weightedPlanes.splice(idx, 1); weightedPlanes.unshift(hit); }
    if (needAnswer && !hit.answer) ensureEntryAnswer(hit, plane, w, h, wp, givenAnswer, maxSamples);
    return hit;
  }
  const answer = needAnswer ? (givenAnswer || weighted(plane, w, h, wp)) : (givenAnswer || null);
  const entry = {
    key,
    plane: isImmutablePlane(plane) ? plane : plane.slice(),
    answer,
    sampledAt: new Map(),
    trees: new Map(),
    ...((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? {} : {
      byCuts: new Map()
    })
  };
  weightedPlanes.unshift(entry);
  if (weightedPlanes.length > maxKept) weightedPlanes.length = maxKept;
  trimWeightedAnswers(maxSamples);
  return entry;
}
export function warmLearnedPlanes(planes, w, h, wp = null, preSample = null) {
  const n = w * h;
  if (planes.length < 2 || w < 1 || h < 1 || w > KERNEL_WIDTH || n > KERNEL_SAMPLES) return;
  const wpTag = wp ? ':wp' + wp.values.join() : '';
  const missing = [], keys = [];
  for (const plane of planes) {
    if (!(plane instanceof Int16Array) || plane.length < n || isZeroPlane(plane)) continue;
    const key = planeKey(plane, w, h) + wpTag;
    const hit = weightedPlanes.find(e => e.key === key && samePlane(e.plane, plane));
    if (hit) {
      if (preSample) {
        const ready = preSample.every(sp => {
          const m = positionsOf(n, sp.samples).length, k = hit.sampledAt.get(m);
          if (!k || !k.sets[6]) return false;
          const sq = k.selfQuant.get(sp.bins);
          return Boolean(sq && sq[15]);
        });
        if (ready) continue;
      } else if (hit.answer) continue;
    }
    if (missing.some((m, i) => keys[i] === key && samePlane(m, plane))) continue;
    missing.push(plane);
    keys.push(key);
  }
  if (!missing.length || (!preSample && missing.length < 2)) return;
  for (let i = 0; i < missing.length; i += 4) {
    const chunk = missing.slice(i, i + 4);
    const answers = wp ? (wp.weightedLanes ? wp.weightedLanes(chunk, w, h) : chunk.map(p => wp.weighted(p, w, h))) : captureResidualsLanes(chunk, w, h);
    if (preSample) {
      for (let j = 0; j < chunk.length; j++) {
        const entry = planeEntryOf(chunk[j], w, h, keys[i + j], wp, null, WEIGHTED_KEPT, WEIGHTED_MAX_SAMPLES, false);
        const ans = answers[j];
        for (let s = 0; s < preSample.length; s++) sampleColumns(chunk[j], w, h, preSample[s], ans, entry);
        answers[j] = null;
      }
    } else {
      for (let j = 0; j < chunk.length; j++) planeEntryOf(chunk[j], w, h, keys[i + j], wp, answers[j]);
    }
  }
}
function weightedOf(plane, w, h, key = planeKey(plane, w, h), wp = null) {
  return planeEntryOf(plane, w, h, key, wp).answer;
}
export function learnedModel(plane, w, h, answer = null, options = undefined, references = []) {
  if (options?.device) return drive(learnedModelSteps(plane, w, h, answer, options, references));
  return learnedModelSync(plane, w, h, answer, options, references);
}
function learnedModelSync(plane, w, h, answer = null, options = undefined, references = []) {
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && options?.leaf && w * h <= 4096) {
    if (screenFlatShortCircuit()) {
      const {small, samples: _samples, ...rest} = options;
      options = {...rest, samples: 4096, least: 64, charge: 2, ...small};
    } else options = {...options, least: 64, charge: 2, ...options.small};
  }
  const own = planeKey(plane, w, h);
  const wp = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? options?.wp ?? null : null;
  const retain = options?.retainWeighted !== false && (Boolean(options?.retainWeighted) || (options?.samples ?? SAMPLES) >= 65536);
  const keyOptions = options ? (({retainWeighted: _rw, ...rest}) => ({...rest, retainWeighted: Boolean(options.retainWeighted || (options.samples ?? SAMPLES) >= 65536)}))(options) : undefined;
  const key = own + (keyOptions ? ':' + JSON.stringify(keyOptions) + (options.device ? ':device' : '') : '') + references.map(r => '|' + planeKey(r, w, h)).join('');
  let learned = learnedPlanes.get(key);
  if (learned === null && !options?.leaf) return null;
  const useEntry = retain || (!options?.leaf && options?.retainWeighted !== false && inCall());
  if (useEntry && !retain && !treePoolHooked) { treePoolHooked = true; onCallEnd(() => {}, clearTreePools); }
  const entryKey = wp ? own + ':wp' + wp.values.join() : own;
  const entry = useEntry ? planeEntryOf(plane, w, h, entryKey, wp, answer, retain ? 6 : 4, retain ? 6 * 1048576 : 2 * 1048576)
    : weightedPlanes.find(e => e.key === entryKey && samePlane(e.plane, plane)) ?? null;
  answer ||= entry ? entry.answer : weighted(plane, w, h, wp);
  if (learned === undefined) {
    if (learnedPlanes.size >= KEPT) learnedPlanes.delete(learnedPlanes.keys().next().value);
    learned = treeSync(plane, w, h, references.length ? {...options, references} : options, answer, entry);
    learnedPlanes.set(key, learned && {tree: learned.tree, leaves: learned.leaves, classes: learned.classes, ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && learned.bits > 0 && {bits: learned.bits})});
  } else if (learned) {
    const {residuals, properties} = answer;
    const fresh = cloneLearned(learned);
    learned = {...fresh, ...codePlane(fresh.tree, plane, w, h, residuals, properties, references)};
  }
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !learned && options?.leaf) {
    const {residuals, properties} = answer, any = w * h <= 4096 || options.whole;
    let best = null;
    for (const predictor of options.predictors ?? (any ? LEAF_PREDICTORS : SMOOTH_PREDICTORS)) {
      const node = Object.assign(leaf(predictor), {local: 0}), coded = codePlane(node, plane, w, h, residuals, properties, references);
      const values = coded.values, first = values[0];
      let bits = 0, same = 0;
      while (same < values.length && values[same] === first) same++;
      if (same < values.length) {
        const counts = new Map();
        for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
        for (const c of counts.values()) bits -= c * Math.log2(c / values.length);
      }
      if (!best || bits < best.bits) best = {bits, tree: node, coded};
      if (!any && bits <= SMOOTH_LEAF * w * h) break;
    }
    if (any || best.bits <= SMOOTH_LEAF * w * h) learned = {tree: best.tree, leaves: [best.tree], ...best.coded};
  }
  if (!learned) return null;
  const {tree, leaves, classes = leaves.length, values, contexts} = learned, n = w * h;
  return {kind: 'smooth', tree, leaves, classes, ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && learned.bits > 0 && {bits: learned.bits}), width: w, height: h, stride: w, origin: 0, plane, minimum: 4,
    count: n, pieceValue: values, pieceDistance: noCopies(n), pieceContext: contexts};
}

export function* learnedModelSteps(plane, w, h, answer = null, options = undefined, references = []) {
  if (!options?.device) return learnedModelSync(plane, w, h, answer, options, references);
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && options?.leaf && w * h <= 4096) {
    if (screenFlatShortCircuit()) {
      const {small, samples: _samples, ...rest} = options;
      options = {...rest, samples: 4096, least: 64, charge: 2, ...small};
    } else options = {...options, least: 64, charge: 2, ...options.small};
  }
  const own = planeKey(plane, w, h);
  const wp = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? options?.wp ?? null : null;
  const retain = options?.retainWeighted !== false && (Boolean(options?.retainWeighted) || (options?.samples ?? SAMPLES) >= 65536);
  const keyOptions = options ? (({retainWeighted: _rw, ...rest}) => ({...rest, retainWeighted: Boolean(options.retainWeighted || (options.samples ?? SAMPLES) >= 65536)}))(options) : undefined;
  const key = own + (keyOptions ? ':' + JSON.stringify(keyOptions) + (options.device ? ':device' : '') : '') + references.map(r => '|' + planeKey(r, w, h)).join('');
  let learned = learnedPlanes.get(key);
  if (learned === null && !options?.leaf) return null;
  const useEntry = retain || (!options?.leaf && options?.retainWeighted !== false && inCall());
  if (useEntry && !retain && !treePoolHooked) { treePoolHooked = true; onCallEnd(() => {}, clearTreePools); }
  const entryKey = wp ? own + ':wp' + wp.values.join() : own;
  const entry = useEntry ? planeEntryOf(plane, w, h, entryKey, wp, answer, retain ? 6 : 4, retain ? 6 * 1048576 : 2 * 1048576)
    : weightedPlanes.find(e => e.key === entryKey && samePlane(e.plane, plane)) ?? null;
  answer ||= entry ? entry.answer : weighted(plane, w, h, wp);
  if (learned === undefined) {
    if (learnedPlanes.size >= KEPT) learnedPlanes.delete(learnedPlanes.keys().next().value);
    learned = yield* treeSteps(plane, w, h, references.length ? {...options, references} : options, answer, entry);
    learnedPlanes.set(key, learned && {tree: learned.tree, leaves: learned.leaves, classes: learned.classes, ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && learned.bits > 0 && {bits: learned.bits})});
  } else if (learned) {
    const {residuals, properties} = answer;
    const fresh = cloneLearned(learned);
    learned = {...fresh, ...codePlane(fresh.tree, plane, w, h, residuals, properties, references)};
  }
  if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && !learned && options?.leaf) {
    const {residuals, properties} = answer, any = w * h <= 4096 || options.whole;
    let best = null;
    for (const predictor of options.predictors ?? (any ? LEAF_PREDICTORS : SMOOTH_PREDICTORS)) {
      const node = Object.assign(leaf(predictor), {local: 0}), coded = codePlane(node, plane, w, h, residuals, properties, references);
      const values = coded.values, first = values[0];
      let bits = 0, same = 0;
      while (same < values.length && values[same] === first) same++;
      if (same < values.length) {
        const counts = new Map();
        for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
        for (const c of counts.values()) bits -= c * Math.log2(c / values.length);
      }
      if (!best || bits < best.bits) best = {bits, tree: node, coded};
      if (!any && bits <= SMOOTH_LEAF * w * h) break;
    }
    if (any || best.bits <= SMOOTH_LEAF * w * h) learned = {tree: best.tree, leaves: [best.tree], ...best.coded};
  }
  if (!learned) return null;
  const {tree, leaves, classes = leaves.length, values, contexts} = learned, n = w * h;
  return {kind: 'smooth', tree, leaves, classes, ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) && !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && (typeof __RAPIER_JXL_JPEG__ === 'undefined' || !__RAPIER_JXL_JPEG__)) && learned.bits > 0 && {bits: learned.bits}), width: w, height: h, stride: w, origin: 0, plane, minimum: 4,
    count: n, pieceValue: values, pieceDistance: noCopies(n), pieceContext: contexts};
}

export function treeModel(plane, w, h, learned = null, references = [], answer = null) {
  const leaves = learned ? learned.leaves : [Object.assign(leaf(5), {local: 0})], tree = learned ? learned.tree : leaves[0];
  const {residuals, properties} = answer || weighted(plane, w, h);
  const {values, contexts} = learned?.values ? learned : codePlane(tree, plane, w, h, residuals, properties, references);
  return {kind: 'smooth', tree, leaves, classes: learned?.classes ?? leaves.length, width: w, height: h, stride: w, origin: 0, plane, minimum: 4,
    count: w * h, pieceValue: learned?.values ? Int32Array.from(values) : values, pieceDistance: noCopies(w * h), pieceContext: contexts};
}
function mergedCuts(cuts, residuals, properties, header) {
  const k = cuts.length + 1, TOK = 48, {hist, raw} = captureCutHistogram(cuts, residuals, properties);
  const cost = (h, r) => { let total = 0, bits = r, used = 0; for (let t = 0; t < TOK; t++) total += h[t];
    for (let t = 0; t < TOK; t++) if (h[t]) { bits += h[t] * Math.log2(total / h[t]); used++; } return total ? bits + header * used + 16 : 0; };
  let groups = Array.from({length: k}, (_, g) => ({h: hist.slice(g * TOK, (g + 1) * TOK), r: raw[g], cut: g < cuts.length ? cuts[g] : null}));
  for (;;) {
    let best = 0, at = -1;
    for (let g = 0; g + 1 < groups.length; g++) {
      const a = groups[g], b = groups[g + 1], h = a.h.map((v, t) => v + b.h[t]), save = cost(a.h, a.r) + cost(b.h, b.r) - cost(h, a.r + b.r);
      if (save > best) { best = save; at = g; }
    }
    if (at < 0) break;
    const a = groups[at], b = groups[at + 1];
    groups.splice(at, 2, {h: a.h.map((v, t) => v + b.h[t]), r: a.r + b.r, cut: b.cut});
  }
  return groups.slice(0, -1).map(g => g.cut);
}
export function weightedTrees(plane, w, h, counts) {
  if (w > KERNEL_WIDTH || w * h > KERNEL_SAMPLES) {
    const none = {residuals: new Uint32Array(w * h), properties: new Int32Array(w * h)};
    return counts.map(() => treeModel(plane, w, h, null, [], none));
  }
  const answer = weightedOf(plane, w, h), props = answer.properties;
  return counts.map(count => {
    let {cuts} = captureQuantize(props, count || 16, true);
    if (!count) cuts = mergedCuts(cuts, answer.residuals, props, 4);
    const leaves = [], tree = intervals(15, cuts, () => { const node = leaf(6); node.local = leaves.length; leaves.push(node); return node; });
    return treeModel(plane, w, h, {tree, leaves}, [], answer);
  });
}
const KERNEL_WIDTH = 16384, KERNEL_SAMPLES = 1 << 20;
export const planeModelOf = (plane, w, h, learned, references = []) => treeModel(plane, w, h, learned, references, plainAnswer(w, h));
const plainAnswer = (w, h) => w > KERNEL_WIDTH || w * h > KERNEL_SAMPLES ? {residuals: new Uint32Array(w * h), properties: new Int32Array(w * h)} : null;
const learnOf = (options, references, none) => none
  ? {...options, references, predictors: options.predictors.filter(p => p !== 6), properties: options.properties.filter(p => p !== 15)} : {...options, references};
let treePoolHooked = false, treeDropHooked = false;
export function planeTree(plane, w, h, options, references = []) {
  const none = plainAnswer(w, h), learn = learnOf(options, references, none);
  const entry = none ? null : planeEntryOf(plane, w, h), answer = none ?? entry.answer;
  if (none && learn.predictors.length < 3) return {learned: null, answer};
  if ((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ||
      (typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) ||
      (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || !entry)
    return {learned: learnTree(plane, w, h, learn, answer, entry, entry), answer};
  if (!treePoolHooked) {
    treePoolHooked = true;
    onCallEnd(() => {}, clearTreePools);
  }
  if (!treeDropHooked) {
    treeDropHooked = true;
    onTransientDrop(clearTreePools, true);
  }
  const refSig = references.map(r => '|' + planeKey(r, w, h)).join(''), nPx = w * h;
  const norm = (learn.samples > nPx || (learn.least && nPx >= learn.least))
    ? {...learn, samples: Math.min(nPx, learn.samples ?? SAMPLES), least: nPx >= (learn.least ?? 4096) ? 0 : learn.least}
    : learn;
  const keyOf = opts => JSON.stringify(opts, (k, v) => (k === 'references' || k === 'crossAns' || k === 'ans' || k === 'ansExtra' || k === 'subsampledReferences' || k === 'key' || k === 'predTrack') ? undefined : v) + refSig;
  const tKey = keyOf(norm);
  const hit = entry.trees.get(tKey);
  if (hit && hit.refs.length === references.length && references.every((r, i) => capturePlanesEqual(hit.refs[i], r)))
    return {learned: cloneLearned(hit.learned), answer};
  const track = !learn.clustered && !learn.device && learn.predictors?.length === 14 ? {max: 99} : null;
  const learned = learnTree(plane, w, h, track ? {...learn, predTrack: track} : learn, answer, entry, entry);
  const savedRefs = references.map(r => r.slice());
  const savedLearned = learned && {tree: learned.tree, leaves: learned.leaves, classes: learned.classes};
  entry.trees.set(tKey, {refs: savedRefs, learned: savedLearned});
  if (track && track.max < 8) entry.trees.set(keyOf({...norm, predictors: learn.predictors.slice(0, 8)}), {refs: savedRefs, learned: savedLearned});
  return {learned, answer};
}
export function planeModel(plane, w, h, options, references = []) {
  let none, learn, entry, answer, refSig, keyOf, tKey, hit, track, learned, savedRefs, savedLearned;
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    none = plainAnswer(w, h), learn = learnOf(options, references, none);
    entry = none ? null : planeEntryOf(plane, w, h), answer = none ?? entry.answer;
    if (none && learn.predictors.length < 3) return treeModel(plane, w, h, null, references, answer);
    if ((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ||
      (typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) ||
      (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || !entry || !inCall())
    return treeModel(plane, w, h, learnTree(plane, w, h, learn, answer, entry, entry), references, answer);
    if (!treePoolHooked) { treePoolHooked = true; onCallEnd(() => {}, clearTreePools); }
    refSig = references.map(r => '|' + planeKey(r, w, h)).join('');
    keyOf = opts => JSON.stringify(opts, (k, v) => (k === 'references' || k === 'crossAns' || k === 'ans' || k === 'ansExtra' || k === 'subsampledReferences' || k === 'key' || k === 'predTrack') ? undefined : v) + refSig;
    tKey = keyOf(learn);
    hit = entry.trees.get(tKey);
    if (hit && hit.refs.length === references.length && references.every((r, i) => capturePlanesEqual(hit.refs[i], r)))
    return treeModel(plane, w, h, cloneLearned(hit.learned), references, answer);
    track = !learn.clustered && !learn.device && learn.predictors?.length === 14 ? {max: 99} : null;
    learned = learnTree(plane, w, h, track ? {...learn, predTrack: track} : learn, answer, entry, entry);
    savedRefs = references.map(r => r.slice());
    savedLearned = learned && {tree: learned.tree, leaves: learned.leaves, classes: learned.classes};
    entry.trees.set(tKey, {refs: savedRefs, learned: savedLearned});
    if (track && track.max < 8) entry.trees.set(keyOf({...learn, predictors: learn.predictors.slice(0, 8)}), {refs: savedRefs, learned: savedLearned});
  } else {
    ({learned, answer} = planeTree(plane, w, h, options, references));
  }
  return treeModel(plane, w, h, learned, references, answer);
}
function cloneLearned(learned) {
  if (!learned) return learned;
  const leaves = [], copy = node => {
    if (node.left) return {...node, left: copy(node.left), right: copy(node.right)};
    const out = {...node};
    leaves.push(out);
    return out;
  };
  return {...learned, tree: copy(learned.tree), leaves};
}
export function letGoTrees(keep) {
  learnedPlanes.clear(); clearTreePools(); immutableHashes = new WeakMap(); immutablePlanes = new WeakSet(); letGoPositions(); releaseZeroDistances();
  if (entropyTable.length > keep) entropyTable = entropyTable.slice(0, keep);
}
