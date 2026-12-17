// SPDX-License-Identifier: MIT
import {s2CellMap} from './s2-cells.mjs';
import {TRANSFORMS} from './vardct-strategies.mjs';
import {stage} from './step-journal.mjs';
import {chromaDzMode} from './photo-v6-settings.mjs';
import {packLayoutDct} from './varblock-core.mjs';

const check = signal => { if (signal?.aborted) throw signal.reason; };

const AQ_SCALES = /* @__PURE__ */ Object.freeze([1.0, 0.76, 0.88, 1.12, 1.28]);
const DZ_SCALES = /* @__PURE__ */ Object.freeze([1.0, 0.66, 0.74, 0.82, 0.90, 1.12, 1.25, 1.42, 1.62]);
const DZ_SCALES_HUGE = /* @__PURE__ */ Object.freeze([1.0, 0.68, 0.78, 0.88, 1.16, 1.32, 1.54]);
const CFL_COARSE_SMALL = /* @__PURE__ */ Object.freeze([0, -20, -12, -7, -4, -2, 2, 4, 7, 12, 20, 999]);
const CFL_COARSE_HUGE = /* @__PURE__ */ Object.freeze([0, -12, -5, 5, 12, 999]);
const CFL_FINE = /* @__PURE__ */ Object.freeze([0, -2, -1, 1, 2]);
const HUGE_PIXELS = 2500000;
const RATE_STRENGTHS = /* @__PURE__ */ Object.freeze([0.84, 0.92, 1.08, 1.16]);
const EARNS_UNDER_NINE = 0.99;

function* rendered(make, q, config, reference, width, height, at, tag, held, cellSums, cellsMap = null) {
  return yield* stage(tag, function* () {
    let picture = yield* make(q, config);
    const rate = picture.rates, mapped = cellsMap
      ? yield* cellsMap(picture, at)
      : s2CellMap(yield* cellSums(picture, reference, width, height, false, held), width, height, at);
    picture = null;
    const {cells, score, norms} = mapped;
    let D = 0, R = 0;
    for (let i = 0; i < cells.length; i++) { D += cells[i]; R += rate[i]; }
    return {cells, rate, score, norms, D, R};
  });
}

import {codedOrder} from './deadzone-map.mjs';
export function viterbiField(maps, width, height, given, mu) {
  const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), n = stride * rows, layout = codedOrder(given, stride);
  const T = maps[0].D, switchPenalty = 0.00075 * T;
  const K = AQ_SCALES.length, nb = layout.length;
  const dp = new Float64Array(nb * K), back = new Int32Array(nb * K);
  let ones = 0;
  for (let bi = 0; bi < nb; bi++) {
    const b = layout[bi], t = TRANSFORMS[b.id], bw = Math.max(1, t.width >> 3), bh = Math.max(1, t.height >> 3);
    for (let k = 0; k < K; k++) {
      let m = 0;
      for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) m += maps[k].cells[(b.by + dy) * stride + b.bx + dx];
      const cost = m + mu * (maps[k].rate[b.by * stride + b.bx] + (k === 0 ? 0.4 : 2.8));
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
  if (!(dp[(nb - 1) * K + bestK] < ones)) return null;
  const chosen = new Int32Array(nb);
  chosen[nb - 1] = bestK;
  for (let bi = nb - 1; bi > 0; bi--) chosen[bi - 1] = back[bi * K + chosen[bi]];
  const field = new Float64Array(n).fill(1);
  let nonUniform = 0;
  for (let bi = 0; bi < nb; bi++) {
    const b = layout[bi], s = AQ_SCALES[chosen[bi]];
    if (chosen[bi] !== 0) nonUniform++;
    const t = TRANSFORMS[b.id], bw = Math.max(1, t.width >> 3), bh = Math.max(1, t.height >> 3);
    for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) field[(b.by + dy) * stride + b.bx + dx] = s;
  }
  if (nonUniform < 8) return null;
  let logSum = 0;
  for (let i = 0; i < n; i++) logSum += Math.log(field[i]);
  const mean = Math.exp(logSum / n);
  for (let i = 0; i < n; i++) field[i] /= mean;
  return field;
}

function deadzoneMapOf(maps, scales, idxs, width, height, layout, mu) {
  const stride = Math.ceil(width / 8), out = new Float64Array(stride * Math.ceil(height / 8)).fill(1);
  for (const b of layout) {
    const t = TRANSFORMS[b.id], bw = Math.max(1, t.width >> 3), bh = Math.max(1, t.height >> 3);
    let best = idxs[0], bestJ = Infinity;
    for (const k of idxs) {
      let m = 0;
      for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) m += maps[k].cells[(b.by + dy) * stride + b.bx + dx];
      const J = m + mu * maps[k].rate[b.by * stride + b.bx];
      if (J < bestJ) { bestJ = J; best = k; }
    }
    for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) out[(b.by + dy) * stride + b.bx + dx] = scales[best];
  }
  return out;
}

function tileCosts(r, cfl, ch, width, height) {
  const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), tw = cfl.width, nTiles = tw * Math.ceil(rows / 8);
  const tDist = new Float64Array(nTiles), tRate = new Float64Array(nTiles), v = cfl[ch];
  for (let by = 0; by < rows; by++) for (let bx = 0; bx < stride; bx++) {
    const idx = by * stride + bx, ti = (by >> 3) * tw + (bx >> 3);
    tDist[ti] += r.cells[idx]; tRate[ti] += r.rate[idx];
  }
  for (let ti = 0; ti < nTiles; ti++) {
    const diff = Math.abs(v[ti] - (ti % tw > 0 ? v[ti - 1] : 0));
    tRate[ti] += diff === 0 ? 1.1 : 1.8 + Math.log2(1 + diff * 2);
  }
  return {tDist, tRate};
}
const shifted = (v, d) => Int8Array.from(v, x => d === 999 ? 0 : Math.max(-128, Math.min(127, x + d)));

function* landStrengthSteps(probeAt, maxProbes, signal) {
  let pass = null, fail = null;
  const keepPass = cur => { if (pass && pass !== cur) pass.img = null; pass = cur; };
  const probe = function* (s) { check(signal); const r = yield* probeAt(Math.round(s * 1000) / 1000); return {...r, s: Math.round(s * 1000) / 1000}; };
  let cur = yield* probe(1), n = 1;
  if (cur.pass) keepPass(cur); else { cur.img = null; fail = cur; }
  for (let step = 0.12; n < maxProbes && (!pass || !fail); n++, step *= 1.6) {
    cur = yield* probe(pass ? pass.s + step : fail.s - step);
    if (cur.pass) { if (!pass || cur.s > pass.s) keepPass(cur); else cur.img = null; }
    else { cur.img = null; if (!fail || cur.s < fail.s) fail = cur; }
    if (!pass && cur.s < 0.5) break;
  }
  while (n < maxProbes && pass && fail && fail.s - pass.s > 0.012) {
    cur = yield* probe((pass.s + fail.s) / 2); n++;
    if (cur.pass) { if (cur.s > pass.s) keepPass(cur); else cur.img = null; }
    else { cur.img = null; fail = cur; }
  }
  return pass;
}

function* landFineSteps(buildAt, qSeed, targetS2, evalProbe, maxProbes = 10, signal) {
  const tried = new Map();
  const probe = function* (q) {
    check(signal);
    const rq = Math.max(1, Math.min(99.9, Math.round(q * 200) / 200));
    if (tried.has(rq)) return tried.get(rq);
    const obs = yield* evalProbe(rq, buildAt);
    tried.set(rq, {q: obs.q, s2: obs.s2, pass: obs.pass});
    return obs;
  };

  let cur = yield* probe(qSeed);
  let bestPass = cur.pass ? cur : null, highFail = !cur.pass ? cur : null;
  if (!cur.pass) cur.img = null;
  let slope = 0.85;

  for (let i = 0; i < 5 && (!bestPass || !highFail); i++) {
    let step;
    if (cur.pass) {
      step = -Math.max(0.18, (cur.s2 - targetS2 + 0.025) / slope);
    } else {
      step = Math.max(0.18, (targetS2 + 0.015 - cur.s2) / slope);
    }
    step = Math.max(-4.0, Math.min(4.0, step));
    const prev = cur;
    cur = yield* probe(cur.q + step);
    if (Math.abs(cur.q - prev.q) > 0.02 && Math.abs(cur.s2 - prev.s2) > 1e-4)
      slope = Math.max(0.2, Math.min(2.2, (cur.s2 - prev.s2) / (cur.q - prev.q)));
    if (cur.pass && (!bestPass || cur.q < bestPass.q)) { if (bestPass) bestPass.img = null; bestPass = cur; }
    else cur.img = null;
    if (!cur.pass && (!highFail || cur.q > highFail.q)) highFail = cur;
  }

  while (tried.size < maxProbes && bestPass) {
    const room = bestPass.s2 - targetS2;
    if (room <= 0.004 && (!highFail || bestPass.q - highFail.q <= 0.01)) break;
    let nextQ;
    if (highFail && highFail.q < bestPass.q) {
      if (bestPass.q - highFail.q <= 0.005) break;
      if (bestPass.s2 - highFail.s2 > 1e-4 && highFail.s2 < targetS2) {
        const sec = highFail.q + ((targetS2 + 0.003 - highFail.s2) / (bestPass.s2 - highFail.s2)) * (bestPass.q - highFail.q);
        nextQ = Math.max(highFail.q + 0.005, Math.min(bestPass.q - 0.005, sec));
      } else nextQ = (highFail.q + bestPass.q) / 2;
    } else nextQ = bestPass.q - Math.max(0.025, room / slope);
    const r = yield* probe(nextQ);
    if (r.pass) {
      if (r.q < bestPass.q) { bestPass.img = null; bestPass = r; }
      else { r.img = null; break; }
    } else {
      r.img = null;
      if (!highFail || r.q > highFail.q) highFail = r;
      else break;
    }
  }
  return bestPass;
}


export function* photoEffortTenPass2Steps(args) {
  const held = {cells: {}, rebuild: {}, constants: null};
  try { return yield* pass2Steps(args, held); } finally { held.cells.release?.(); held.rebuild.release?.(); }
}
function* pass2Steps({
  provider, data, width, height, quality, nineBytes, nineScore, nineFloor, recipes, s2Ref = null, boundSteps = null,
  pruneLayout, plainLayout, planeLayoutSteps, cellSums, cellsMap = null, facts = null, scoreExact, writeAtNine, writeAtTen, trim = null, prepareWinner = null, writeWinner = null, recipeAt, recipeProvider = null, journal, banded, offloading, signal,
}, held) {
  const targetS2 = Math.max(nineFloor ?? 0, nineScore);
  const pixels = width * height, huge = pixels > HUGE_PIXELS;
  let bestBytes = nineBytes, bestScore = nineScore, seq = 0;
  const keepIfBetter = (candBytes, s2) => {
    if (candBytes && candBytes.length < bestBytes.length && candBytes.length <= EARNS_UNDER_NINE * nineBytes.length && s2 >= targetS2) {
      bestBytes = candBytes;
      bestScore = s2;
    }
  };

  const gentleChromaDz = quality > 85;
  const blocksOf = (rec, base) => ({...(rec.providerBlocks || !rec.options ? provider.blockOptions(base) : {}), ...(rec.options ?? {})});
  const evalProbe = (rq, buildAt, keepImg = false) => stage(`e10-probe-${seq++}`, function* () {
    const img = yield* buildAt(rq);
    const s2 = yield* scoreExact(img);
    const pass = s2 >= targetS2;
    return {q: rq, s2, pass, ...(keepImg && !journal && (pass || s2 === nineScore) && {img})};
  });

  const primary = recipes[0];
  if (!primary) return {bytes: bestBytes, score: bestScore};
  const primeBase = yield* (recipeProvider?.(primary) ?? provider).baseSteps(primary.quality, {keepPlanes: true});
  if (journal) yield* provider.baseSteps(primary.quality > 85 ? 80 : 90, {keepPlanes: true});
  {
    const q9 = primary.quality, buildExact9 = recipeAt(primary, primary.layout ?? plainLayout(primeBase));
    const obs9 = yield* evalProbe(q9, buildExact9, true);
    const same = obs9.s2 === nineScore;
    if (same || obs9.pass) {
      trim?.();
      const img9 = obs9.img ?? (yield* buildExact9(q9));
      obs9.img = null;
      const e10Rewrite = yield* writeAtTen(img9, `seed9`);
      if (same) { if (e10Rewrite && e10Rewrite.length < bestBytes.length) bestBytes = e10Rewrite; }
      else keepIfBetter(e10Rewrite, obs9.s2);
    } else obs9.img = null;
  }
  yield 0.1;

  const activeRecipes = huge ? recipes.slice(0, 1) : recipes.slice(0, 2);
  const reference = s2Ref ?? {rgba: data};
  const skip = function* (img, e, cap) {
    if (journal || !(cap < Infinity)) return false;
    return !!boundSteps && (yield* boundSteps(img, e, cap));
  };
  let bestPass2 = null, dctPlanes = null;

  for (let ri = 0; ri < activeRecipes.length; ri++) {
    check(signal);
    const rec = activeRecipes[ri], tag = `r${ri}`, span = part => 0.12 + 0.78 * ((ri + part) / activeRecipes.length);
    const q0 = rec.quality, baseSample = yield* provider.baseSteps(q0, {keepPlanes: true});
    const layout = pruneLayout(rec.layout) ?? plainLayout(baseSample);
    const epfScale = rec.epfScale ?? 1.0;
    const blocks = {...blocksOf(rec, baseSample), ...(rec.transforms && {transforms: rec.transforms})};
    delete blocks.deadzoneMap;
    delete blocks.rated;
    const options = (deadzoneMap, extra) => ({...blocks, ...(gentleChromaDz && {gentleChromaDz: blocks.gentleChromaDz || chromaDzMode(facts?.grain, facts?.flat)}), ...(deadzoneMap && {deadzoneMap}), ...extra});
    const recSharpness = rec.sharpness ?? null;
    const canPackDct = pixels <= 4194304 && !journal && !offloading('score-band') && !provider.onDevice?.() && !blocks.transforms;
    let dctCache = null;
    const base = function* (p, fieldScale, cfl, sharpness = recSharpness, useDct = true) {
      let made = yield* provider.baseSteps(p, {keepPlanes: true, ...(fieldScale && {fieldScale}), ...(rec.pooledField && {pooledField: true}), ...(cfl && {cfl}), ...(sharpness && {sharpness}),
        ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && rec.octileQf && {octileQf: true}),
        ...(rec.tableRecipe && {recipe: rec.tableRecipe})});
      if (epfScale !== 1.0 && made.epf) made = {...made, epf: made.epf * epfScale};
      if (canPackDct && useDct) {
        const gab = made.rowsRecipe?.gaborish;
        if (!dctCache || dctCache.gab !== gab) {
          const st = made.components[0].stride, rw = made.components[0].rows, W = st * 8, H = rw * 8, len = W * H;
          const taken = !banded ? provider.takePlanes?.(p) : null;
          let rawPlanes = taken ?? made.planes ?? null;
          if (rawPlanes && rawPlanes[0]?.arenaHandle) rawPlanes = [rawPlanes[0].view(), rawPlanes[1].view(), rawPlanes[2].view()];
          if (!dctPlanes || dctPlanes[0].length < len) dctPlanes = [new Float64Array(len), new Float64Array(len), new Float64Array(len)];
          if (!rawPlanes && typeof made.planeRows === 'function') {
            for (let y = 0; y < H; y += 256) {
              const y1 = Math.min(H, y + 256), band = made.planeRows(y, y1), start = (y - band.top) * W, end = start + (y1 - y) * W;
              for (let c = 0; c < 3; c++) {
                const src = band.planes[c].arenaHandle ? band.planes[c].view() : band.planes[c];
                dctPlanes[c].set(src.subarray(start, end), y * W);
              }
            }
            rawPlanes = dctPlanes;
          }
          if (rawPlanes) dctCache = {pack: packLayoutDct(rawPlanes, st, rw, layout, rawPlanes === dctPlanes ? null : dctPlanes), gab};
        }
        if (dctCache?.pack && gab === dctCache.gab) made = {...made, dctPack: dctCache.pack};
      }
      return made;
    };
    const buildPic = (p, {fieldScale = null, cfl = null, deadzoneMap = null}, extra, keep, useDct = true) => (function* () {
      const b = yield* base(p, fieldScale, cfl, recSharpness, useDct), o = options(deadzoneMap, extra);
      return journal || (banded || offloading('score-band')) && b.rowsRecipe ? provider.lazy(b, layout, o, keep) : yield* planeLayoutSteps(b, width, height, layout, o, signal);
    })();
    const make = (p, cfg) => buildPic(p, cfg, {rated: true}, false, true);
    const makeCoding = (cfg, compact) => p => buildPic(p, cfg, compact ? {compactDct8: true, tableBands: 6, dct8Bands: 8} : {compactDct8: false}, true, true);

    let config = {fieldScale: rec.field ?? null, cfl: null, deadzoneMap: rec.options?.deadzoneMap ?? null};
    trim?.();
    let cur = yield* rendered(make, q0, config, reference, width, height, null, `e10-${tag}-at`, held, cellSums, cellsMap);
    yield span(0.04);
    const nCells = Math.ceil(width / 8) * Math.ceil(height / 8), at = {norms: cur.norms}, side = [], ones = new Float64Array(nCells).fill(1);
    for (const [si, st] of RATE_STRENGTHS.entries()) {
      const r = yield* rendered(make, q0, {...config, deadzoneMap: Float64Array.from(config.deadzoneMap ?? ones, v => v * st)}, reference, width, height, at, `e10-${tag}-side${st}`, held, cellSums, cellsMap);
      side.push({D: r.D, R: r.R});
      yield span(0.04 + 0.08 * ((si + 1) / RATE_STRENGTHS.length));
    }
    const meanD = side.reduce((a, r) => a + r.D, 0) / side.length, meanR = side.reduce((a, r) => a + r.R, 0) / side.length;
    const mu = -side.reduce((a, r) => a + (r.D - meanD) * (r.R - meanR), 0) / side.reduce((a, r) => a + (r.R - meanR) ** 2, 0);
    side.length = 0;
    const render = (cfg, label, q = q0) => rendered(make, q, cfg, reference, width, height, at, `e10-${tag}-${label}`, held, cellSums, cellsMap);
    const gateCompact = huge ? !!blocks.compactDct8 : true;
    let kept = null;
    const save9 = function* (buildAt, landed, label, capRef) {
      let img = landed.img ?? (yield* buildAt(landed.q));
      landed.img = null;
      const cap = capRef ? Math.max(capRef.bytes9.length, bestBytes.length) : Infinity;
      if (cap < Infinity && (yield* skip(img, 9, cap))) return null;
      trim?.();
      const file = yield* writeAtNine(img, label, cap);
      if (!(file instanceof Uint8Array)) return null;
      keepIfBetter(file, landed.s2);
      const out = {bytes9: file, landed, buildAt, img: null};
      if (!bestPass2 || file.length < bestPass2.bytes9.length) {
        if (bestPass2) bestPass2.img = null;
        out.img = !banded || pixels <= 4194304 ? img : null;
        bestPass2 = out;
      }
      return out;
    };
    const landAt = function* (cfg, label, compact = gateCompact, capOverride = undefined) {
      const map = cfg.deadzoneMap ?? ones, bySt = st => makeCoding({...cfg, deadzoneMap: Float64Array.from(map, v => v * st)}, compact);
      const landed = yield* landStrengthSteps(st => evalProbe(q0, () => bySt(st)(q0), true), huge ? 7 : 9, signal);
      const capRef = capOverride !== undefined ? capOverride : (kept && bestPass2 ? kept : null);
      if (!landed?.pass) { if (landed) landed.img = null; return null; }
      return yield* save9(bySt(landed.s), {...landed, q: q0}, `${tag}-${label}`, capRef);
    };
    kept = yield* landAt(config, 'base');
    yield span(0.18);
    const gate = function* (cfg, label, needCur = true) {
      const landed = yield* landAt(cfg, label);
      if (!landed || kept && landed.bytes9.length >= kept.bytes9.length) return false;
      kept = landed; config = cfg; if (needCur) cur = yield* render(cfg, label);
      return true;
    };
    if (Number.isFinite(mu) && mu > 0) {
      let cfl = {width: baseSample.cfl.width, x: Int8Array.from(baseSample.cfl.x), b: Int8Array.from(baseSample.cfl.b)};
      trim?.();
      const cflRounds = huge ? [CFL_COARSE_HUGE] : [CFL_COARSE_SMALL, CFL_FINE];
      const cflTotal = Math.max(1, cflRounds.reduce((n, d) => n + 2 * d.length, 0));
      let cflDone = 0;
      for (const [round, deltas] of cflRounds.entries()) for (const ch of ['x', 'b']) {
        check(signal);
        const costs = [tileCosts(cur, cfl, ch, width, height)];
        for (let k = 1; k < deltas.length; k++) {
          const cand = {...cfl, [ch]: shifted(cfl[ch], deltas[k])};
          costs.push(tileCosts(yield* render({...config, cfl: cand}, `cfl-${round}-${ch}-${k}`), cand, ch, width, height));
          cflDone++;
          yield span(0.18 + 0.22 * (cflDone / cflTotal));
        }
        const next = Int8Array.from(cfl[ch]);
        let changed = 0;
        for (let ti = 0; ti < next.length; ti++) {
          let bestK = 0, bestJ = Infinity;
          for (let k = 0; k < deltas.length; k++) {
            const J = costs[k].tDist[ti] + mu * costs[k].tRate[ti];
            if (J < bestJ) { bestJ = J; bestK = k; }
          }
          if (bestK) { next[ti] = shifted(cfl[ch].subarray(ti, ti + 1), deltas[bestK])[0]; changed++; }
        }
        const cand = {...cfl, [ch]: next};
        if (changed && (yield* gate({...config, cfl: cand}, `cfl-${round}-${ch}-gate`))) cfl = cand;
        cflDone++;
        yield span(0.18 + 0.22 * (cflDone / cflTotal));
      }
      yield span(0.4);

      if (!rec.field) {
        trim?.();
        const maps = [];
        for (let i = 0; i < AQ_SCALES.length; i++) {
          check(signal);
          maps.push(yield* render({...config, fieldScale: new Float64Array(nCells).fill(AQ_SCALES[i])}, `aq-${i}`));
          yield span(0.4 + 0.16 * ((i + 1) / AQ_SCALES.length));
        }
        const field = viterbiField(maps, width, height, layout, mu);
        maps.length = 0;
        if (field) yield* gate({...config, fieldScale: field}, 'aq-gate');
      }
      yield span(0.6);

      trim?.();
      const scales = huge ? DZ_SCALES_HUGE : DZ_SCALES, maps = [];
      for (let i = 0; i < scales.length; i++) {
        check(signal);
        if (!journal && !config.deadzoneMap && scales[i] === 1.0) { maps.push(cur); continue; }
        maps.push(yield* render({...config, deadzoneMap: new Float64Array(nCells).fill(scales[i])}, `dz-${i}`));
        yield span(0.6 + 0.16 * ((i + 1) / scales.length));
      }
      const all = Array.from({length: scales.length}, (_, i) => i);
      const zoned = [deadzoneMapOf(maps, scales, all, width, height, layout, mu)];
      if (!huge) zoned.push(deadzoneMapOf(maps, scales, scales.length >= 9 ? [0, 2, 6] : [0, 2, 4], width, height, layout, mu));
      maps.length = 0;
      const start = config;
      for (const [i, map] of zoned.entries()) yield* gate({...start, deadzoneMap: map}, `dz-gate-${i}`, !!journal);
    }
    yield span(0.8);

    let qHint = q0;
    const compactChoices = huge ? [!!blocks.compactDct8] : [true, false];
    for (const [ci, compact] of compactChoices.entries()) {
      const buildAt = makeCoding(config, compact);
      const onQuality = yield* landFineSteps(buildAt, qHint, targetS2, (rq, b) => evalProbe(rq, b, true), huge ? 8 : 10, signal);
      if (onQuality?.pass) qHint = onQuality.q;
      yield span(0.8 + 0.2 * ((ci + 0.5) / compactChoices.length));
      if (compact !== gateCompact) yield* landAt(config, 'other', compact, bestPass2);
      if (onQuality?.pass) yield* save9(buildAt, onQuality, `${tag}c${compact ? 1 : 0}q`, bestPass2);
      else if (onQuality) onQuality.img = null;
      yield span(0.8 + 0.2 * ((ci + 1) / compactChoices.length));
    }
    dctCache = null;
    yield span(1);
  }
  dctPlanes = null;

  if (bestPass2) {
    yield 0.95;
    let img10 = bestPass2.img ?? (yield* bestPass2.buildAt(bestPass2.landed.q));
    bestPass2.img = null;
    if (!(yield* skip(img10, 10, bestBytes.length))) {
      const ready = prepareWinner ? yield* prepareWinner(img10) : img10;
      img10 = null;
      const wFile = yield* (writeWinner ?? writeAtTen)(ready, 'winner', bestBytes.length);
      if (wFile instanceof Uint8Array) keepIfBetter(wFile, bestPass2.landed.s2);
    }
  }
  yield 1;

  return {bytes: bestBytes, score: bestScore};
}
