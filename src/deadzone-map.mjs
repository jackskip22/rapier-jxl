// SPDX-License-Identifier: MIT
import {offloadWorkers as _e8OffloadWorkers} from './offload.mjs';
import {s2CellMap, dropS2CellRef} from './s2-cells.mjs';
import {pictureCellSums, pictureCellSumsBatch} from './photo-cell-sums.mjs';
import {bandedRGBA} from './photo-reconstruct-bands.mjs';
import {leftDevice, trialDue, phoneLumaSkip} from './device-trial.mjs';
import {TRANSFORMS} from './vardct-strategies.mjs';
import {forcedLayout, xybStrategies} from './varblocks.mjs';
import {zoneCellsTask} from './photo-zone-cells.mjs';

const DEADZONE_SCALES = Object.freeze([1, 0.72, 0.82, 1.22, 1.44]);
const E8_SCALES = Object.freeze([1, 0.78, 1.28]);
const E7_SCALES = Object.freeze([1, 0.80, 1.26]), E7_PRUNED_SCALES = Object.freeze([1, 1.26]);
const E7_THREE_TO = 0.72;
const CLOSED_IDS = Object.freeze([5, 10, 11, 4, 6, 7]);
const AQ_SCALES = Object.freeze([1.0, 0.70, 0.85, 1.18, 1.42]);

const groupOf = (b, columns) => (b.by >> 5) * columns + (b.bx >> 5);
export function codedOrder(layout, stride) {
  const columns = Math.ceil(stride / 32), before = (a, b) => groupOf(a, columns) - groupOf(b, columns) || a.by - b.by || a.bx - b.bx;
  for (let i = 1; i < layout.length; i++) if (before(layout[i - 1], layout[i]) > 0) return [...layout].sort(before);
  return layout;
}

function* scoreRatedPictures(count, makePic, reference, width, height, yOnly, signal, scale0 = null, firstOnly = false) {
  const pixels = width * height, maps = [], rates = [], scores = [];
  const held = {cells: {}, rebuild: {}, constants: null}, made = new Map();
  let layout = null, at = null, score0 = 75;
  try {
    const has0 = !!(scale0?.cells && scale0.rate && scale0.norms && scale0.layout);
    const due = Array.from({length: firstOnly ? 1 : count}, (_, i) => i).filter(i => !(i === 0 && has0));
    const addMap = (sums, rate) => {
      const {cells, score, norms} = s2CellMap(sums, width, height, at);
      if (!at) { at = {norms}; score0 = score; }
      maps.push(cells); rates.push(rate); scores.push(score);
      return cells;
    };
    if (has0) {
      layout = scale0.layout; at = {norms: scale0.norms}; score0 = scale0.score;
      maps.push(scale0.cells); rates.push(scale0.rate); scores.push(scale0.score);
      if (signal?.aborted) throw signal.reason;
    }
    const takePic = function* (i) {
      const early = made.get(i); made.delete(i);
      const p = early ? early.picture : yield* makePic(i);
      layout ??= p.layout ?? p.strategyData.blocks.map(({id, bx, by}) => ({id, bx, by}));
      return [p, early?.task];
    };
    let multiSums = null;
    if (!firstOnly && due.length > 1 && _e8OffloadWorkers() >= 2 && (_e8OffloadWorkers() > due.length || pixels > 1048576)) {
      const [p0] = yield* takePic(due[0]);
      if (typeof p0?.multiZoneSteps === 'function') {
        const pics = [p0];
        for (const i of due.slice(1)) { const [p] = yield* takePic(i); pics.push(p); }
        multiSums = yield* pics[0].multiZoneSteps(pics, yOnly);
        if (multiSums) {
          for (let k = 0; k < pics.length; k++) addMap(multiSums[k], pics[k].rates);
          if (signal?.aborted) throw signal.reason;
        } else for (let k = 0; k < due.length; k++) made.set(due[k], {picture: pics[k], task: null});
      } else made.set(due[0], {picture: p0, task: null});
    }
    if (due.length && !multiSums) {
      const [p0] = yield* takePic(due[0]), task0 = zoneCellsTask(p0, reference, width, height, yOnly);
      made.set(due[0], {picture: p0, task: task0});
      if (task0) {
        for (const i of due.slice(1)) {
          const [p] = yield* takePic(i);
          made.set(i, {picture: p, task: zoneCellsTask(p, reference, width, height, yOnly)});
        }
        yield {offload: 'prefetch', tasks: due.map(i => made.get(i).task).filter(Boolean)};
      }
    }
    if (!multiSums && !firstOnly && due.length > 1 && !made.get(due[0])?.task && !made.get(due[0])?.picture?._ipPacked && (leftDevice('photo-rebuild', pixels) || trialDue('photo-rebuild', pixels)) && !leftDevice('s2-cells', pixels) && !phoneLumaSkip(pixels, yOnly)) {
      const maxChunk = Math.max(1, Math.floor((32 * 1024 * 1024) / Math.max(4, pixels * 4)));
      for (let pos = 0; pos < due.length; pos += maxChunk) {
        const rgbas = [], chunkRates = [];
        for (const i of due.slice(pos, pos + maxChunk)) {
          let [picture] = yield* takePic(i);
          const streamed = picture.zoneSteps ? yield* picture.zoneSteps(yOnly) : null;
          chunkRates.push(picture.rates); rgbas.push(streamed && !streamed.scales ? streamed : bandedRGBA(picture));
          picture = null;
          if (signal?.aborted) throw signal.reason;
        }
        const sumsList = yield* pictureCellSumsBatch(rgbas, reference, width, height, yOnly, held);
        for (let k = 0; k < sumsList.length; k++) addMap(sumsList[k], chunkRates[k]);
        if (signal?.aborted) throw signal.reason;
      }
    } else if (!multiSums) for (const i of due) {
      let [picture, task] = yield* takePic(i);
      const reply = task ? yield {offload: 'run', task} : null, rate = reply ? reply.rates : picture.rates;
      const sums = reply ? reply.sums : yield* pictureCellSums(picture, reference, width, height, yOnly, held, true);
      picture = null;
      const cells = addMap(sums, rate);
      if (signal?.aborted) throw signal.reason;
      if (firstOnly) return {cells, rate, norms: at.norms, layout, score: score0};
    }
    return {maps, rates, scores, layout, at, score0};
  } finally { held.cells.release?.(); held.rebuild.release?.(); }
}

export function* deadzoneMapSteps(pictureAt, reference, width, height, signal, effort = 9, basePicture = null, reading = 0, baseQuality = 0, scale0 = null, firstOnly = false, pruneScales = false) {
  const scales = effort >= 9 ? DEADZONE_SCALES : effort >= 8 ? E8_SCALES
    : ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && pruneScales === true && reading > E7_THREE_TO) ? E7_PRUNED_SCALES
    : E7_SCALES;
  const yOnly = effort < 8, stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), n = stride * rows;
  const makePic = function* (i) { return i === 0 && basePicture?.rates ? basePicture : yield* pictureAt(new Float64Array(n).fill(scales[i])); };
  const scored = yield* scoreRatedPictures(scales.length, makePic, reference, width, height, yOnly, signal, scale0, firstOnly);
  if (firstOnly) return scored;
  const {maps, rates, scores, layout, at, score0} = scored;
  const totals = new Float64Array(scales.length), deltas = new Float64Array(scales.length);
  let T = 0, Rt = 0, zonedCells = 0;
  for (let i = 0; i < n; i++) {
    T += maps[0][i]; Rt += rates[0][i];
    for (let k = 1; k < scales.length; k++) totals[k] += maps[k][i];
  }
  const lam = effort >= 9 ? 2.35 : 2.4;
  const lambda = lam * (30 / Math.max(8, 100 - score0)), map = new Float64Array(n).fill(1);
  if (!(T > 0 && Rt > 0)) return map;
  let mChosen = 0;
  for (const b of layout) {
    const t = TRANSFORMS[b.id], bw = Math.max(1, t.width / 8), bh = Math.max(1, t.height / 8);
    let best = 0, bestJ = Infinity, bestM = 0, m0 = 0;
    for (let k = 0; k < scales.length; k++) {
      let m = 0;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) m += maps[k][(b.by + y) * stride + b.bx + x];
      if (k === 0) m0 = m;
      const J = m / T + lambda * rates[k][b.by * stride + b.bx] / Rt;
      if (J < bestJ) { bestJ = J; best = k; bestM = m; }
    }
    mChosen += bestM;
    if (best) deltas[best] += bestM - m0;
    if (scales[best] < 0.99) zonedCells += bw * bh;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) map[(b.by + y) * stride + b.bx + x] = scales[best];
  }
  const dLnD = baseQuality > 0 ? 0.09 / Math.max(0.19, 0.1 + 0.09 * (100 - Math.min(99, baseQuality))) : 0.065;
  const dzGain = scores.length > 1 ? Math.max(0, scores[1] - score0) : 0;
  const slope = Math.max(0.45, Math.min(1.25,
    0.45 * (dzGain / Math.max(0.05, -Math.log(scales[1] ?? 0.8))) * 6.0 * dLnD +
    0.55 * Math.max(8, 100 - score0) * 0.62 * dLnD));
  let scoreZoned = score0;
  if (scores.length > 2) {
    for (let k = 1; k < scales.length; k++) {
      scoreZoned += (scales[k] < 1 ? totals[k] < T : totals[k] > T)
        ? (deltas[k] / (totals[k] - T)) * (scores[k] - score0) : 0;
    }
  } else scoreZoned = score0 + dzGain * Math.min(1, (zonedCells / Math.max(1, n)) * 1.65) + 0.01;
  const sDrop = ((mChosen - T) / Math.max(1e-9, T)) * Math.max(10, 100 - score0) * 0.42;
  return Object.assign(map, {qShift: Math.max(-1.2, Math.min(1.8, sDrop)), scoreZoned, slope, score0,
    ...(effort === 8 && {cells0: maps[0], rates0: rates[0], norms0: at?.norms ?? null, layout0: layout})});
}
deadzoneMapSteps.dropRef = dropS2CellRef;

export function* aqFieldSteps(pictureOfField, reference, width, height, signal) {
  const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), n = stride * rows, K = AQ_SCALES.length;
  const makePic = function* (i) { return yield* pictureOfField(new Float64Array(n).fill(AQ_SCALES[i])); };
  const {maps, rates, scores, layout: rawLayout, score0} = yield* scoreRatedPictures(K, makePic, reference, width, height, false, signal);
  const totals = new Float64Array(K), rateTotals = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    let D = 0, R = 0;
    for (let i = 0; i < n; i++) { D += maps[k][i]; R += rates[k][i]; }
    totals[k] = D; rateTotals[k] = R;
  }
  const T = totals[0];
  if (!(T > 0 && rateTotals[0] > 0)) return null;
  let meanD = 0, meanR = 0;
  for (let k = 0; k < K; k++) { meanD += totals[k] / K; meanR += rateTotals[k] / K; }
  let num = 0, den = 0;
  for (let k = 0; k < K; k++) { num += (totals[k] - meanD) * (rateTotals[k] - meanR); den += (rateTotals[k] - meanR) ** 2; }
  const mu = den > 0 ? 1.05 * (-num / den) : 0;
  if (!(Number.isFinite(mu) && mu > 0)) return null;
  const layout = codedOrder(rawLayout, stride), nb = layout.length, switchPenalty = 0.00075 * T;
  const dp = new Float64Array(nb * K), back = new Int32Array(nb * K);
  let ones = 0;
  for (let bi = 0; bi < nb; bi++) {
    const b = layout[bi], t = TRANSFORMS[b.id], bw = Math.max(1, t.width >> 3), bh = Math.max(1, t.height >> 3);
    for (let k = 0; k < K; k++) {
      let m = 0;
      for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) m += maps[k][(b.by + dy) * stride + b.bx + dx];
      const cost = m + mu * (rates[k][b.by * stride + b.bx] + (k === 0 ? 0.4 : 2.8));
      if (k === 0) ones += cost;
      if (bi === 0) { dp[k] = cost; continue; }
      let bestPrev = Infinity, bestP = 0;
      for (let p = 0; p < K; p++) {
        const v = dp[(bi - 1) * K + p] + (p === k ? 0 : switchPenalty * (1 + Math.abs(Math.log(AQ_SCALES[k] / AQ_SCALES[p]))));
        if (v < bestPrev) { bestPrev = v; bestP = p; }
      }
      dp[bi * K + k] = bestPrev + cost; back[bi * K + k] = bestP;
    }
  }
  let bestK = 0;
  for (let k = 1; k < K; k++) if (dp[(nb - 1) * K + k] < dp[(nb - 1) * K + bestK]) bestK = k;
  if (!((ones - dp[(nb - 1) * K + bestK]) > 0.22 * T)) return null;
  const chosen = new Int32Array(nb), deltas = new Float64Array(K);
  chosen[nb - 1] = bestK;
  for (let bi = nb - 1; bi > 0; bi--) chosen[bi - 1] = back[bi * K + chosen[bi]];
  const field = new Float64Array(n).fill(1);
  let nonUniform = 0;
  for (let bi = 0; bi < nb; bi++) {
    const b = layout[bi], c = chosen[bi], s = AQ_SCALES[c];
    if (c !== 0) nonUniform++;
    const t = TRANSFORMS[b.id], bw = Math.max(1, t.width >> 3), bh = Math.max(1, t.height >> 3);
    let m = 0, m0 = 0;
    for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) {
      const idx = (b.by + dy) * stride + b.bx + dx;
      field[idx] = s;
      m += maps[c][idx]; m0 += maps[0][idx];
    }
    if (c) deltas[c] += m - m0;
  }
  if (nonUniform < 8) return null;
  let logSum = 0;
  for (let i = 0; i < n; i++) logSum += Math.log(field[i]);
  const mean = Math.exp(logSum / n);
  for (let i = 0; i < n; i++) field[i] /= mean;
  let scoreField = score0;
  for (let k = 1; k < K; k++) {
    if (Math.abs(totals[k] - T) > 1e-9) scoreField += (deltas[k] / (totals[k] - T)) * (scores[k] - score0);
  }
  return {field, scoreField};
}

export function* closedLayoutSteps(base, pictureOfLayout, reference, width, height, signal, options = {}, lambda = 2.2) {
  const stride = base.components[0].stride, rows = base.components[0].rows, n = stride * rows, all = [0, ...CLOSED_IDS];
  const layouts = all.map(id => forcedLayout(id, stride, rows));
  const {maps, rates, scores, score0} = yield* scoreRatedPictures(all.length, i => pictureOfLayout(layouts[i]), reference, width, height, false, signal);
  const byId = [], rateMap = new Map(), idxOf = new Map(), totals = new Float64Array(all.length), deltas = new Float64Array(all.length);
  let T = 0;
  for (let j = 0; j < n; j++) T += maps[0][j];
  for (let i = 0; i < all.length; i++) {
    byId[all[i]] = maps[i];
    rateMap.set(all[i], rates[i]);
    idxOf.set(all[i], i);
    if (i > 0) for (let j = 0; j < n; j++) totals[i] += maps[i][j];
  }
  const layout = xybStrategies(base, width, height, {...options, perceptual: false, ids: CLOSED_IDS, maps: byId, rates: rateMap, lambda, chooseOnly: true}).layout;
  for (const b of layout) {
    if (!b.id) continue;
    const k = idxOf.get(b.id), t = TRANSFORMS[b.id], bw = Math.max(1, t.width / 8), bh = Math.max(1, t.height / 8);
    let m = 0, m0 = 0;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const idx = (b.by + y) * stride + b.bx + x;
      m += maps[k][idx]; m0 += maps[0][idx];
    }
    deltas[k] += m - m0;
  }
  let scoreClosed = score0;
  for (let k = 1; k < all.length; k++) {
    if (Math.abs(totals[k] - T) > 1e-9) scoreClosed += (deltas[k] / (totals[k] - T)) * (scores[k] - score0);
  }
  return {layout, scoreClosed};
}

deadzoneMapSteps.threeScalesTo = E7_THREE_TO;
deadzoneMapSteps.cellSums = pictureCellSums;
deadzoneMapSteps.closedLayout = closedLayoutSteps;
deadzoneMapSteps.aqField = aqFieldSteps;
