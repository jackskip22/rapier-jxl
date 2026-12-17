// SPDX-License-Identifier: MIT
import {TRANSFORMS} from './vardct-strategies.mjs';
import {fault} from './fault.mjs';
import {journaling, unit} from './step-journal.mjs';
import {twinTakeSteps, twinFieldsSteps} from './photo-twin-cells.mjs';
import {twinQuantField, edgeQfOn} from './meter-cell-twin.mjs';
import {phoneGpuOn} from './int-phone.mjs';

const CHUNK_BYTES = 32 * 1024 * 1024;

const E9 = /* @__PURE__ */ Object.freeze([1, 0.72, 0.82, 1.22, 1.44]);
const E9_EXACT = /* @__PURE__ */ Object.freeze([1, 0.82, 0.91, 1.14, 1.28]);
const E9_EXACT_BUSY = /* @__PURE__ */ Object.freeze([1, 0.84, 0.92, 1.10]);
const E9_BUSY = /* @__PURE__ */ Object.freeze([1, 0.72, 0.82]);
const E8 = /* @__PURE__ */ Object.freeze([1, 0.78, 1.28]);
const E8_TWO = /* @__PURE__ */ Object.freeze([1, 0.78]);
const E7 = /* @__PURE__ */ Object.freeze([1, 0.80, 1.26]);
const E7_TWO = /* @__PURE__ */ Object.freeze([1, 0.80]);
const E7_THREE_TO = 0.72;
const COARSE_DZ_SMOOTH_MIN = 0.10;
const BLOCK_VAR_LIM = 36 * 256 * 256 * 64 * 64;
export function blockSmoothShare(rgba, width, height) {
  const bw = width >> 3, bh = height >> 3;
  if (bw < 1 || bh < 1) return 1;
  const sx = Math.max(1, (bw / 32) | 0), sy = Math.max(1, (bh / 32) | 0);
  let smooth = 0, total = 0;
  for (let by = 0; by < bh; by += sy) {
    for (let bx = 0; bx < bw; bx += sx) {
      let s = 0, s2 = 0;
      for (let y = 0; y < 8; y++) {
        let p = ((by * 8 + y) * width + bx * 8) * 4;
        for (let x = 0; x < 8; x++, p += 4) {
          const l = 77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2];
          s += l; s2 += l * l;
        }
      }
      if (64 * s2 - s * s < BLOCK_VAR_LIM) smooth++;
      total++;
    }
  }
  return total ? smooth / total : 1;
}

export function createUnifiedDeadzones(measureOf) {
  const steps = function* (...args) {
    const held = {};
    try { return yield* mapSteps(held, ...args); } finally { held.release?.(); }
  };
  const mapSteps = function* (held, pictureAt, _reference, width, height, signal, effort = 9, basePicture = null,
    reading = 0, baseQuality = 0, scale0 = null, firstOnly = false, sharedMeasure = null) {
    const referenceRgba = _reference?.rgba ?? _reference?.source;
    const gateOff = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_DZ_GATE === false;
    const allowCoarse = gateOff || !referenceRgba || blockSmoothShare(referenceRgba, width, height) >= COARSE_DZ_SMOOTH_MIN;
    const e9On = effort >= 9 && !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_E9_EARNS === false);
    const scales = e9On ? (allowCoarse ? E9_EXACT : E9_EXACT_BUSY) : effort >= 9 ? (allowCoarse ? E9 : E9_BUSY)
      : effort >= 8 ? (allowCoarse ? E8 : E8_TWO)
      : allowCoarse ? E7 : E7_TWO;
    const stride = Math.ceil(width / 8), n = stride * Math.ceil(height / 8), maps = [], rates = [], scores = [];
    let layout = null, norms = null, score0 = 75;
    const check = () => { if (signal?.aborted) throw signal.reason; };
    const pending = [];
    const chunk = Math.max(1, Math.floor(CHUNK_BYTES / Math.max(4, width * height * 4)));
    let scratchPixels = null;
    const twinMaps = function* () {
      if (!pending.length) return;
      const fields = yield* twinFieldsSteps(pending.map(p => p.taken), referenceRgba, width, height, held);
      pending.forEach(({at, score}, k) => {
        const cells = fields[k], loss = Math.max(0, 100 - score);
        let sum = 0;
        for (let j = 0; j < n; j++) sum += cells[j];
        if (sum > 0) for (let j = 0; j < n; j++) cells[j] *= loss / sum;
        else cells.fill(loss / n);
        maps[at] = cells;
      });
      pending.length = 0;
      check();
    };
    for (let i = 0; i < (firstOnly ? 1 : scales.length); i++) {
      check();
      if (i === 0 && scale0?.cells && scale0.rate && scale0.norms?.kind === 'unified-jod' && scale0.norms.weights && scale0.layout) {
        maps.push(scale0.cells); rates.push(scale0.rate); scores.push(scale0.score);
        layout = scale0.layout; norms = scale0.norms; score0 = scale0.score;
      } else {
        const picture = i === 0 && basePicture?.rates ? basePicture : yield* pictureAt(new Float64Array(n).fill(scales[i]));
        const measure = sharedMeasure ?? measureOf();
        if (!measure) throw fault('JXL_INTERNAL', 'unified zones: missing shared reference');
        if (!picture.rates || picture.rates.length !== n) throw fault('JXL_INTERNAL', 'unified zones: rates');
        if (journaling() && picture.lazyStrategy) {
          const blockRows = Math.ceil(height / 8);
          for (let by = 0; by < blockRows; by += 32) {
            const end = Math.min(blockRows, by + 32), from = by * stride, to = end * stride;
            const rate = yield* unit('unified-zone-rates', () => {
              check();
              picture.lazyStrategy.rows(by, end, true);
              return picture.rates.slice(from, to);
            });
            picture.rates.set(rate, from);
          }
        }
        const packedPhone = effort >= 8 && phoneGpuOn() && picture?._ipPacked && width >= 8 && height >= 8;
        const useExactCells = effort < 8 || e9On;
        const pixels = !useExactCells && !packedPhone ? (chunk === 1 ? (scratchPixels ??= new Uint8ClampedArray(width * height * 4)) : new Uint8ClampedArray(width * height * 4)) : null;
        const field = yield* measure.cellsSteps(picture, !useExactCells ? {cells: false, pixels} : undefined, i > 0 ? norms : null);
        if (useExactCells) maps.push(field.cells);
        else {
          maps.push(null);
          pending.push({at: maps.length - 1, taken: yield* twinTakeSteps(picture, referenceRgba, width, height, held, field.pixels ? pixels : null), score: field.score});
          if (chunk === 1) yield* twinMaps();
        }
        rates.push(picture.rates); scores.push(field.score);
        layout ??= picture.layout ?? picture.strategyData.blocks.map(({id, bx, by}) => ({id, bx, by}));
        if (i === 0) { norms = field.norms; score0 = field.score; }
      }
      check();
      if (firstOnly) { yield* twinMaps(); return {cells: maps[0], rate: rates[0], norms, layout, score: score0}; }
      yield 0;
    }
    yield* twinMaps();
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
    return Object.assign(map, {qShift: Math.max(-1.2, Math.min(1.8, sDrop)), scoreZoned, slope,
      cells0: maps[0], rates0: rates[0], norms0: norms, layout0: layout, score0});
  };
  steps.threeScalesTo = E7_THREE_TO;
  steps.edgeQf = (rgba, w, h, effort, masks = null) => edgeQfOn(effort) ? twinQuantField(rgba, w, h, masks) : null;
  return steps;
}
