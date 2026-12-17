// SPDX-License-Identifier: MIT
import {smallHostCounts} from './memory-device.mjs';
import {offloading as _e8Offloading, offloadWorkers as _e8OffloadWorkers, callerIsSlow as _e8CallerIsSlow} from './offload.mjs';
import {serializePackedPicture as _serializePacked, lfSection} from './packed-payload.mjs';
import {tokenCountsFrom, warmClustersOn} from './entropy.mjs';
import {fault, hostShort} from './fault.mjs';
import {onCallEnd, onTransientDrop} from './call-scope.mjs';
import {coefficientEffortSteps, coefficientOrderSteps, candidateSteps, shownCandidate, prefetch, prefixPlans} from './coefficient-effort.mjs';
import {offloading} from './offload.mjs';
import {varDCTSteps, vdLfGroupCount, seedLfSections, cachedLfSections, WRITE_BOUND} from './vardct.mjs';
export {WRITE_BOUND};
import {part, complete, scaled} from './bits.mjs';
import {ansCodingsKept, buildAnsCoding, writeModularAnsHistograms} from './ans.mjs';
import {progressiveImage, progressiveSearch, progressiveWritten} from './progressive-mode.mjs';
import {bandOrders, bandBuckets} from './vardct-progressive.mjs';
import {ORDER_STRATEGY_BUCKETS} from './coefficient-layout.mjs';
import {watchShown, shown} from './photo-shown.mjs';
import {lfCoderFor, monotonicLfCoderFor} from './lf-coding.mjs';
import {SMALL_PIXELS, SMALL_CLUSTERS, UPLOAD_CLUSTERS} from './photo-v6-settings.mjs';
import {PHOTO_LEVELS} from './photo-quality-table.mjs';
import {journalRequest, journaling, unit, journalNext, plainJournal} from './step-journal.mjs';

const CAPTURE_PHOTO = false;

const PHOTO_CLUSTERS = {maxClusters: 64, newClusterCost: 100, seeds: 128};
const REGION_CLUSTERS = {...UPLOAD_CLUSTERS, passes: 4, everyConfig: true, smallestMap: true};
const REGION_CLUSTERS_3 = {...UPLOAD_CLUSTERS, passes: 4, smallestMap: true};
const warmed = list => list.map(b => ({...b, warm: true}));
export const BUDGETS = warmed([{maxClusters: 64, newClusterCost: 80, seeds: 128, switchCost: 5}, {maxClusters: 48, newClusterCost: 130, seeds: 128}, {maxClusters: 64, newClusterCost: 90, seeds: 128, everyConfig: true}]);
const EXTRA_BUDGETS = warmed([{maxClusters: 64, newClusterCost: 70, seeds: 128, switchCost: 4, everyConfig: true}, {maxClusters: 64, newClusterCost: 58, seeds: 128, switchCost: 4, everyConfig: true}, {maxClusters: 64, newClusterCost: 44, seeds: 128, switchCost: 3, everyConfig: true}, {maxClusters: 32, newClusterCost: 175, seeds: 128, everyConfig: true}]);
const SHAPED_BUDGETS = (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ? [] : warmed([
  {maxClusters: 64, newClusterCost: 24, seeds: 128, switchCost: 2.5, everyConfig: true, passes: 6, shapedMerge: true},
  {maxClusters: 64, newClusterCost: 38, seeds: 128, switchCost: 3, everyConfig: true, passes: 6, shapedMerge: true},
]);
const E10_BUDGETS = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? warmed([
  {maxClusters: 64, newClusterCost: 58, seeds: 128, switchCost: 3.5, passes: 6, everyConfig: true, shapedMerge: true},
  {maxClusters: 64, newClusterCost: 38, seeds: 128, switchCost: 3, passes: 6, everyConfig: true, shapedMerge: true},
  {maxClusters: 64, newClusterCost: 24, seeds: 128, switchCost: 2.5, passes: 6, everyConfig: true, shapedMerge: true},
  {maxClusters: 64, newClusterCost: 95, seeds: 128, switchCost: 4.5, passes: 6, everyConfig: true, shapedMerge: true},
  {maxClusters: 48, newClusterCost: 125, seeds: 128, switchCost: 4.5, passes: 6, everyConfig: true, shapedMerge: true},
]) : [];

export const rungs = (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)
  ? () => [{orders: true, lf: 3, clusters: UPLOAD_CLUSTERS}]
  : function rungs(effort) {
      if (effort < 4) return [{orders: true, lf: 3, clusters: UPLOAD_CLUSTERS}];
      const lf = effort >= 7 ? 7 : 5, list = [...(effort >= 5 ? [{orders: true}] : []), {orders: true, lf}, {lf}];
      for (let i = 0; i < (effort >= 5 ? Math.min(3, effort - 4) : 0); i++) list.push({orders: 'best', lf, clusters: BUDGETS[i]});
      if (effort >= 8) list.push({orders: 'best', lf: 9});
      if (effort >= 9) list.push({orders: 'best', lf: 8}, {orders: 'best', lf: 7});
      if (effort >= 8 && effort < 10) for (const clusters of SHAPED_BUDGETS.slice(0, effort - 7)) list.push({orders: 'best', lf: 9, clusters});
      if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && effort >= 10) for (const clusters of E10_BUDGETS) list.push({orders: 'best', lf: 10, clusters});
      return list;
    };

function closeCandidate(steps, preserveOutcome) {
  try { steps?.return(); }
  catch (error) { if (!preserveOutcome) throw error; }
}

function* quiet(steps) { let step; try { while (!(step = steps.next()).done) yield step.value; } finally { if (!step?.done) steps.return?.(); } return step.value; }

const FAST_LAST = 3;

export const ansPlan = (rung, orders, effort) => ({coding: buildAnsCoding, modularAns: writeModularAnsHistograms, ...((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (rung.fast ?? effort <= FAST_LAST) ? {fast: true} : {}),
  ...(rung.lf ? {lfCoder: lfCoderFor(rung.lf)} : {}), ...(orders ? {orders} : {}), clusters: rung.clusters ?? PHOTO_CLUSTERS});

const isSizeFailure = error => error?.code === 'JXL_SIZE';

const PREFIX_PIXELS = 128 * 128;
const FLOOR_BYTES = 2048;

const regionLexer = carried => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  (globalThis.__RAPIER_JXL_REGION_LEXER === true || carried === true);

function coefficientAnsPolicy(jpeg, effort) {
  const regionFastGuard = effort >= 3 && effort <= 5 && !jpeg.xyb && !!jpeg.quantTable && jpeg.width * jpeg.height >= 32768;
  const regionThree = regionFastGuard && effort === 3;
  const list = effort <= 3 && jpeg.xyb && jpeg.width * jpeg.height < SMALL_PIXELS ? [{orders: true, clusters: SMALL_CLUSTERS}] : regionThree ? [{orders: true, lf: 3, clusters: REGION_CLUSTERS_3}] : rungs(effort), learn = list.some(rung => rung.orders) ? 1 : 0, small = jpeg.width * jpeg.height <= PREFIX_PIXELS;
  const lazyFloor = !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 4 && effort <= 6 && !small && (!!jpeg.xyb || !!jpeg.quantTable), floorFirst = !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 4 && !lazyFloor, parts = learn + list.length + 1;
  return {list, learn, small, lazyFloor, floorFirst, parts, regionFastGuard, adaptiveFast: !!(jpeg.xyb && !jpeg.strategyData && effort <= FAST_LAST)};
}
const coefficientAnsKey = (rung, use, orders) => (use === orders && use ? 'o' : use ? '?' : 'n') + ':' + (rung.lf ?? 0) + ':' + (rung.clusters ? (SHAPED_BUDGETS.includes(rung.clusters) ? 200 + SHAPED_BUDGETS.indexOf(rung.clusters) : (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && BUDGETS.indexOf(rung.clusters) < 0 ? 100 + E10_BUDGETS.indexOf(rung.clusters) : BUDGETS.indexOf(rung.clusters)) : -1);
const coefficientAnsNeedsFloor = ({floorFirst, small, lazyFloor}, best, hurry) =>
  !floorFirst && (small || best && best.length <= FLOOR_BYTES) && !(hurry && best) || lazyFloor && hurry || !best;

let DCT8_SHARED = new WeakMap();
export const dct8SharedOf = (jpeg, effort) => {
  const c0 = jpeg.components?.[0];
  if (effort < 4 || !c0 || jpeg.strategyData || jpeg.placement !== undefined || jpeg.band)
    return {acCoding: buildAnsCoding};
  const hit = DCT8_SHARED.get(c0);
  if (hit && hit.quantScale === jpeg.quantScale && hit.field === jpeg.quantFieldBase && hit.cfl === jpeg.cfl && hit.epf === jpeg.epf && hit.sharpness === jpeg.sharpness && hit.alpha === jpeg.alpha && hit.useDCFrame === jpeg.useDCFrame)
    return hit.shared;
  const shared = {acCoding: buildAnsCoding};
  DCT8_SHARED.set(c0, {quantScale: jpeg.quantScale, field: jpeg.quantFieldBase, cfl: jpeg.cfl, epf: jpeg.epf, sharpness: jpeg.sharpness, alpha: jpeg.alpha, useDCFrame: jpeg.useDCFrame, shared});
  return shared;
};
export function* coefficientAnsSteps(jpeg, effort, fallback, retain, pooled = false) {
  if ((typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true) && jpeg.progressiveOrders && effort <= 5) jpeg = {...jpeg, authoredOrderPasses: jpeg.progressiveOrders, progressiveOrders: null};
  const shared = retain ? {} : dct8SharedOf(jpeg, effort);
  if (effort < 2) return yield* part(coefficientEffortSteps(jpeg, effort, fallback, retain, shared, pooled), 0, 1);
  ansCodingsKept(true);
  try {
  const policy = coefficientAnsPolicy(jpeg, effort), {list, learn, small, lazyFloor, floorFirst, parts, adaptiveFast} = policy;
  let best = fallback, hurry = false, at = 0, orders;
  function* run(steps) {
    const from = at / parts;
    let step, reply, settled = false;
    try {
      while (!(step = steps.next(reply)).done) {
        const value = step.value, response = yield scaled(value, done => Math.min(1, from + done / parts));
        reply = response;
        if (typeof value === 'number' ? response : !value?.gpu && !journalRequest(value) && (response === null || response?.hurried)) hurry = true;
        if (typeof value === 'number' && response && best && value < 1) return null;
      }
      settled = true;
      return step.value;
    } finally { at++; closeCandidate(steps, !settled); }
  }
  let bestPlan = null;
  const keep = (bytes, plan) => {
    if (pooled && bytes === null) { if (!best) throw fault('JXL_INTERNAL', 'coefficient-ans:ac-1'); return; }
    if (bytes && (!best || bytes.length < best.length)) { best = bytes; bestPlan = plan; }
    if (bytes) retain?.(bytes, plan);
  };
  const floor = () => coefficientEffortSteps(jpeg, 1, undefined, undefined, {}, pooled);
  if (!pooled && (true && (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && offloading()))) yield prefetch(jpeg, [...(floorFirst || small ? prefixPlans(1) : []),
    ...list.filter(rung => rung.orders !== 'best').map(rung => ansPlan(rung, rung.orders ? 'learned' : null, effort))]);
  if (floorFirst) {
    try { keep(yield* run(floor()), {}); }
    catch (error) { if (!isSizeFailure(error)) throw error; }
  }
  if (learn) orders = yield* run(quiet(coefficientOrderSteps(jpeg.components, 8, adaptiveFast)));
  let bestOrders = null;
  const written = new Set();
  const keyOf = (rung, use) => coefficientAnsKey(rung, use, orders);
  let named = false;
  for (const rung of list) {
    if (hurry && best) break;
    if (rung.orders === 'best' && !named && !pooled && (true && (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && offloading()))) {
      named = true;
      if (!journaling() && !hurry) {
        const batch = [];
        for (const r of list) {
          if (r.orders !== 'best') continue;
          const k = keyOf(r, bestOrders);
          if (written.has(k)) continue;
          written.add(k);
          const localPlan = ansPlan(r, bestOrders, effort);
          batch.push({localPlan, task: {kind: 'vardct', image: jpeg, plan: localPlan}});
        }
        if (batch.length) {
          const workers = _e8OffloadWorkers(), slowCaller = _e8CallerIsSlow();
          const out = new Array(batch.length), inFlight = [], inFlightIdx = [], fallback = [];
          let nextPos = 0, doneBatch = 0;
          for (;;) {
            while (inFlight.length) {
              const hit = yield {offload: 'race', tasks: inFlight, poll: true};
              if (!hit) break;
              inFlight.splice(hit.idx, 1);
              const [doneIdx] = inFlightIdx.splice(hit.idx, 1);
              if (hit.result instanceof Uint8Array) { out[doneIdx] = hit.result; doneBatch++; }
              else fallback.push(doneIdx);
            }
            while (inFlight.length < workers && (slowCaller ? nextPos < batch.length : nextPos + 1 < batch.length)) {
              const idx = nextPos++;
              inFlight.push(batch[idx].task);
              inFlightIdx.push(idx);
              yield {offload: 'prefetch', tasks: [batch[idx].task]};
            }
            if (!slowCaller && (fallback.length || nextPos < batch.length)) {
              const idx = fallback.length ? fallback.pop() : nextPos++;
              try {
                const gen = varDCTSteps(jpeg, batch[idx].localPlan, shared);
                let lastPoll = performance.now(), st, rep;
                try {
                  while (!(st = gen.next(rep)).done) {
                    rep = undefined;
                    if (typeof st.value !== 'number') rep = yield st.value;
                    else if (performance.now() - lastPoll >= 8) {
                      lastPoll = performance.now();
                      if (yield Math.min(0.999, (at + doneBatch + st.value * 0.9) / parts)) hurry = true;
                      while (inFlight.length) {
                        const hit = yield {offload: 'race', tasks: inFlight, poll: true};
                        if (!hit) break;
                        inFlight.splice(hit.idx, 1);
                        const [doneIdx] = inFlightIdx.splice(hit.idx, 1);
                        if (hit.result instanceof Uint8Array) { out[doneIdx] = hit.result; doneBatch++; }
                        else fallback.push(doneIdx);
                      }
                      while (inFlight.length < workers && nextPos < batch.length) {
                        const nIdx = nextPos++;
                        inFlight.push(batch[nIdx].task);
                        inFlightIdx.push(nIdx);
                        yield {offload: 'prefetch', tasks: [batch[nIdx].task]};
                      }
                    }
                  }
                  out[idx] = st.value;
                } finally { if (!st?.done) gen.return?.(); }
              } catch (error) { if (!isSizeFailure(error)) throw error; }
              doneBatch++;
              continue;
            }
            if (fallback.length) {
              const idx = fallback.pop();
              try { out[idx] = complete(varDCTSteps(jpeg, batch[idx].localPlan, shared)); }
              catch (error) { if (!isSizeFailure(error)) throw error; }
              doneBatch++;
              continue;
            }
            if (!inFlight.length) break;
            const won = yield {offload: 'race', tasks: inFlight};
            if (!won) {
              for (const remIdx of inFlightIdx.splice(0)) fallback.push(remIdx);
              inFlight.length = 0;
              if (!fallback.length) break;
              continue;
            }
            inFlight.splice(won.idx, 1);
            const [doneIdx] = inFlightIdx.splice(won.idx, 1);
            if (won.result instanceof Uint8Array) { out[doneIdx] = won.result; doneBatch++; }
            else fallback.push(doneIdx);
          }
          for (let i = 0; i < batch.length; i++) {
            at++;
            if (out[i]) keep(shownCandidate(out[i], jpeg, batch[i].localPlan), batch[i].localPlan);
          }
          break;
        }
      } else {
        const plans = list.filter(r => r.orders === 'best' && !written.has(keyOf(r, bestOrders)))
          .map(r => ansPlan(r, bestOrders && (bestOrders === orders ? 'learned' : bestOrders), effort));
        if (plans.length) yield prefetch(jpeg, plans);
      }
    }
    const use = rung.orders === 'best' ? bestOrders : rung.orders ? orders : null;
    const key = keyOf(rung, use);
    if (rung.orders === true && !orders && !adaptiveFast || written.has(key)) { at++; continue; }
    written.add(key);
    const plan = ansPlan(rung, use, effort);
    try {
      const before = best;
      keep(yield* run(candidateSteps(jpeg, pooled ? {...plan, pooled: true, abortable: !!best} : plan, shared)), plan);
      if (best !== before) bestOrders = use;
    } catch (error) { if (!isSizeFailure(error)) throw error; }
  }
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && (typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true) && jpeg.progressiveOrders && bestPlan?.coding && !hurry) {
    try { keep(yield* run(candidateSteps({...jpeg, authoredOrderPasses: jpeg.progressiveOrders}, {...bestPlan, orders: undefined}, retain ? {} : {acCoding: buildAnsCoding})), bestPlan); }
    catch (error) { if (!isSizeFailure(error)) throw error; }
  }
  if (!pooled && !hurry && (!((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_SMALL_PICTURES === false)) && Math.max(jpeg.width, jpeg.height) <= 256 && list.length) {
    const topLf = list[list.length - 1];
    const lfPlan = {clusters: BUDGETS[0], modularAns: writeModularAnsHistograms, lfCoder: ansPlan(topLf, null, effort).lfCoder};
    try { keep(yield* candidateSteps(jpeg, lfPlan, {}), lfPlan); }
    catch (error) { if (!isSizeFailure(error)) throw error; }
  }
  if (policy.regionFastGuard && !pooled && !hurry && orders && (effort >= 4 || !best || best.length < 72000)) {
    for (const clusters of effort >= 4 ? [REGION_CLUSTERS, UPLOAD_CLUSTERS] : [UPLOAD_CLUSTERS]) {
      const fastPlan = ansPlan({orders: true, lf: 3, clusters, fast: true}, orders, effort);
      try { keep(yield* candidateSteps(jpeg, fastPlan, {acCoding: buildAnsCoding}), fastPlan); }
      catch (error) { if (!isSizeFailure(error)) throw error; }
    }
  }
  if (coefficientAnsNeedsFloor(policy, best, hurry)) {
    try { keep(yield* run(floor()), {}); }
    catch (error) { if (!isSizeFailure(error) || !best) throw error; }
  }
  if (at < parts) yield 1;
  return best;
  } finally { ansCodingsKept(false); if (smallHostCounts()) DCT8_SHARED = new WeakMap(); }
}

coefficientAnsSteps.splits = true;

const WIDE_LF_PIXELS = 2000000;
const wideStrategyLf = (image, effort) => true && effort === 7 && image.width * image.height >= WIDE_LF_PIXELS;
const strategyLfCoder = (image, effort) => effort >= 8 ? monotonicLfCoderFor(effort) : wideStrategyLf(image, effort) ? monotonicLfCoderFor(8) : lfCoderFor(Math.max(5, effort));
export const strategyLfSteps = (false) ? null : function* strategyLfSteps(image, effort = 7) {
  const plan = {clusters: BUDGETS[0], coding: buildAnsCoding, modularAns: writeModularAnsHistograms, lfCoder: strategyLfCoder(image, effort)};
  const n = vdLfGroupCount(image), groups = [];
  for (let g = 0; g < n; g++) { groups.push(complete(varDCTSteps(image, {...plan, lfGroup: g}))); yield (g + 1) / n; }
  seedLfSections(image, plan, groups);
}
export const strategyLfLowerBound = (false) ? null : function strategyLfLowerBound(image, effort = 7) {
  if (image.width * image.height <= PREFIX_PIXELS) return 0;
  const lf = strategyLfCoder(image, effort);
  const plan = {clusters: BUDGETS[0], coding: buildAnsCoding, modularAns: writeModularAnsHistograms, lfCoder: lf};
  const n = vdLfGroupCount(image), groups = new Array(n);
  const single = Math.ceil(image.width / 256) * Math.ceil(image.height / 256) === 1;
  let bits = 0;
  for (let g = 0; g < n; g++) {
    const group = complete(varDCTSteps(image, {...plan, lfGroup: g}));
    groups[g] = group;
    const gBits = group.at * 8 + group.pending;
    bits += single ? gBits : Math.ceil(gBits / 8) * 8;
  }
  if (!(_e8Offloading('score-band') && n > 1 && effort >= 9)) seedLfSections(image, plan, groups);
  return bits;
}
export const PLAN_LF = Symbol();
let STRATEGY_SHARED = new WeakMap();
const dropAnsShared = () => { DCT8_SHARED = new WeakMap(); STRATEGY_SHARED = new WeakMap(); };
onCallEnd(dropAnsShared, dropAnsShared);
onTransientDrop(dropAnsShared);
export const strategyOrderEntry = (image, authored) => {
  const sd = image.strategyData;
  if (!sd || image.placement !== undefined) return {img: {...image, authoredOrderPasses: authored}, shared: {acCoding: buildAnsCoding}};
  let byOrder = STRATEGY_SHARED.get(sd);
  if (!byOrder) STRATEGY_SHARED.set(sd, byOrder = new Map());
  let entry = byOrder.get(authored ?? null);
  if (!entry) byOrder.set(authored ?? null, entry = {img: {...image, authoredOrderPasses: authored}, shared: {acCoding: buildAnsCoding}});
  return entry;
};
function strategyAnsRuns(image, effort = 7, learned = null, primed = null, both = true) {
  const budgets = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && effort >= 10 ? [...BUDGETS, ...EXTRA_BUDGETS, ...E10_BUDGETS] : effort >= 9 ? [...BUDGETS, ...EXTRA_BUDGETS] : effort >= 8 ? [BUDGETS[0], EXTRA_BUDGETS[0]] : BUDGETS.slice(0, Math.max(1, Math.min(3, effort - 6)));
  if (effort === 9) budgets.push(...SHAPED_BUDGETS);
  const lf = strategyLfCoder(image, effort);
  const plain = () => primed?.image === image ? {img: primed.img, shared: primed.shared} : strategyOrderEntry(image, null);
  const authoredOrders = Array.isArray(learned) && (learned.length === 0 || Array.isArray(learned[0])) ? learned.filter(Boolean) : learned ? [learned] : [];
  const skipNatural = true && both && (effort === 7 ? authoredOrders.length : effort === 8 && authoredOrders.length > 1) && image.width * image.height > 65536 && !image.alpha && !image.extraChannels?.length;
  const orderList = authoredOrders.length ? (both && !skipNatural ? [null, ...authoredOrders] : authoredOrders) : [null];
  const runs = [];
  if (effort <= 6) for (const authored of orderList) {
    const entry = authored ? strategyOrderEntry(image, authored) : plain();
    const seedLf = effort >= 5 && authoredOrders.length ? lfCoderFor(7) : lf;
    runs.push({...entry, plan: {clusters: BUDGETS[0], coding: buildAnsCoding, modularAns: writeModularAnsHistograms, lfCoder: image[PLAN_LF] ?? seedLf, ...(image.lowDesigns && {designs: image.lowDesigns})}});
  }
  else for (const authored of orderList) {
    const {img, shared} = authored ? strategyOrderEntry(image, authored) : plain();
    const oneGroupSmall = (!((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_SMALL_PICTURES === false)) && Math.max(image.width, image.height) <= 256;
    if (oneGroupSmall || image.width * image.height <= PREFIX_PIXELS) runs.push({img, shared, plan: {clusters: BUDGETS[0]}});
    if (oneGroupSmall) runs.push({img, shared, plan: {clusters: BUDGETS[0], modularAns: writeModularAnsHistograms, lfCoder: lf}});
    if (effort >= 9) runs.push({img, shared, plan: {clusters: BUDGETS[0], coding: buildAnsCoding, modularAns: writeModularAnsHistograms, lfCoder: lf}});
    for (const clusters of budgets) runs.push({img, shared, plan: {clusters, coding: buildAnsCoding, modularAns: writeModularAnsHistograms, lfCoder: lf, richContexts: true}});
  }
  return runs;
}
const tocEntryBits = b => b < 1024 ? 12 : b < 17408 ? 16 : b < 4211712 ? 24 : 32;
const pricedRunBits = (info, fixed) => {
  if (info.single) return info.orderHdrBits + info.ctxHdrBits + info.bits;
  const dcB = Math.ceil((fixed.dcFixedBits + info.ctxHdrBits) / 8);
  const acB = Math.ceil((fixed.acFixedBits + info.orderHdrBits + info.histHdrBits) / 8);
  return (dcB + acB) * 8 + tocEntryBits(dcB) + tocEntryBits(acB) + info.payloadBits;
};
const sameBitSpan = (a, b) => a.at === b.at && a.pending === b.pending && a.acc === b.acc &&
  a.bytes.subarray(0, a.at).every((v, i) => v === b.bytes[i]);
const samePricedDesign = (a, b) => a.run.img.authoredOrderPasses === b.run.img.authoredOrderPasses &&
  a.run.plan.lfCoder === b.run.plan.lfCoder &&
  a.info.ctxHdrBits === b.info.ctxHdrBits && a.info.histHdrBits === b.info.histHdrBits &&
  a.info.payloadBits === b.info.payloadBits &&
  sameBitSpan(a.info.chosenDesign.header, b.info.chosenDesign.header) &&
  sameBitSpan(a.info.chosenDesign.parts[0].header, b.info.chosenDesign.parts[0].header);
const budgetRank = plan => {
  const c = plan.clusters;
  if (!plan.richContexts) return 1;
  if (c === BUDGETS[0]) return 0;
  if (c === BUDGETS[2]) return 2;
  if (c === EXTRA_BUDGETS[0]) return 3;
  if (c === BUDGETS[1]) return 4;
  if (c?.shapedMerge) return 8;
  return 5;
};
function pricingSchedule(runs) {
  const prefixRuns = [], byOrder = new Map();
  for (let idx = 0; idx < runs.length; idx++) {
    const run = runs[idx];
    if (!run.plan.coding) { prefixRuns.push({idx, run}); continue; }
    const ord = run.img.authoredOrderPasses ?? null;
    let list = byOrder.get(ord);
    if (!list) byOrder.set(ord, list = []);
    list.push({idx, run});
  }
  const authored = [], natural = [];
  for (const [ord, list] of byOrder) {
    list.sort((a, b) => budgetRank(a.run.plan) - budgetRank(b.run.plan) || a.idx - b.idx);
    if (ord === null) natural.push({ord, list}); else authored.push({ord, list});
  }
  authored.reverse();
  return {prefixRuns, groups: [...authored, ...natural]};
}
function* priceStrategyAnsRuns(runs, image, primed, onStep = null) {
  const {prefixRuns, groups} = pricingSchedule(runs);
  const numGroups = Math.ceil(image.width / 256) * Math.ceil(image.height / 256);
  const tieMargin = Math.max(32, Math.ceil(24 * Math.sqrt(numGroups)));
  const totalAns = groups.reduce((n, g) => n + g.list.length, 0);
  const priced = [];
  const subsumePlain = new Map();
  const clearCounts = image.width * image.height > 2097152 || smallHostCounts();
  let bestPrice = Infinity, fixed = null, done = 0, hurried = false;
  const priceOne = function* (ord, idx, run) {
    if (!run.plan.richContexts && run.plan.clusters === BUDGETS[0] && subsumePlain.has(ord)) {
      const sub = subsumePlain.get(ord);
      if (sub !== true) {
        const priceBits = pricedRunBits(sub, fixed);
        if (priceBits < bestPrice) bestPrice = priceBits;
        priced.push({idx, run, info: sub, priceBits});
      }
      done++;
      if (onStep && (yield onStep(done, totalAns))) hurried = true;
      return;
    }
    if (run.shared && !run.shared.acCoding) run.shared.acCoding = run.plan.coding;
    const ordHdrBits = run.img.authoredOrderPasses ? run.img.authoredOrderPasses[0].header.bitLength : 2;
    let cutoffBits = Infinity;
    if (bestPrice < Infinity) {
      if (numGroups === 1) cutoffBits = bestPrice + tieMargin - ordHdrBits;
      else if (fixed) cutoffBits = bestPrice + tieMargin - (fixed.dcFixedBits + fixed.acFixedBits + ordHdrBits + 24);
    }
    const plan = {...run.plan, designOnly: true, priceInfo: true, ...(!fixed && numGroups > 1 && {priceFixed: true}), ...(cutoffBits < Infinity && {cutoffBits})};
    const info = complete(varDCTSteps(run.img, plan, run.shared));
    if (run.plan.richContexts && run.plan.clusters === BUDGETS[0]) {
      if (!info) subsumePlain.set(ord, true);
      else if (info.plainDesign) subsumePlain.set(ord, info);
    }
    if (info) {
      if (info.fixedBits) fixed = info.fixedBits;
      const priceBits = pricedRunBits(info, fixed);
      if (priceBits < bestPrice) bestPrice = priceBits;
      priced.push({idx, run, info, priceBits});
    }
    done++;
    if (onStep && (yield onStep(done, totalAns))) hurried = true;
  };
  if (!clearCounts && groups.length > 1) {
    for (const {ord, list} of groups) {
      if (hurried && priced.length) break;
      if (list.length) yield* priceOne(ord, list[0].idx, list[0].run);
    }
    for (const {ord, list} of groups) {
      for (let k = 1; k < list.length; k++) {
        if (hurried && priced.length) break;
        yield* priceOne(ord, list[k].idx, list[k].run);
      }
      if (hurried && priced.length) break;
    }
  } else for (const {ord, list} of groups) {
    const groupShared = list[0].run.shared;
    for (const {idx, run} of list) {
      if (hurried && priced.length) break;
      yield* priceOne(ord, idx, run);
    }
    if (clearCounts && primed?.shared !== groupShared) {
      groupShared.countedByOrder?.clear(); groupShared.fineCountedByOrder?.clear(); groupShared.dc3dCounted?.clear();
    }
    if (hurried && priced.length) break;
  }
  const finalists = [];
  if (priced.length) {
    const keep = priced.filter(p => p.priceBits <= bestPrice + tieMargin).sort((a, b) => a.idx - b.idx);
    for (const item of keep) if (!finalists.some(other => samePricedDesign(other, item))) finalists.push(item);
  }
  return {finalists, prefixRuns, hurried};
}
const parallelStrategyAnsSteps = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? null : function* parallelStrategyAnsSteps(image, runs, effort, primed = null) {
  const payload = _serializePacked(image);
  if (!payload) return null;
  const toDrop = [payload];
  try {
    const lfCode = effort >= 10 ? 17 : effort === 9 ? 16 : effort === 8 || wideStrategyLf(image, effort) ? 13 : Math.max(5, effort);
    const describe = plan => ({
      fast: !!plan.fast,
      clusters: plan.clusters ?? null,
      ans: plan.coding === buildAnsCoding,
      modularAns: plan.modularAns === writeModularAnsHistograms,
      lf: plan.lfCoder ? lfCode : 0,
      richContexts: !!plan.richContexts,
      ...(!warmClustersOn() && {warmClusters: false}),
    });
    if (!runs.every(r => !r.plan.coding || r.plan.coding === buildAnsCoding)) return null;

    const numDcGroups = vdLfGroupCount(image);
    const needLf = runs.some(r => r.plan.lfCoder && r.plan.modularAns);
    const numGroups = payload.packed.length;
    const orderMap = new Map(), countReqs = [];
    for (const r of runs) {
      if (!r.plan.coding) continue;
      const ord = r.img.authoredOrderPasses ?? null;
      if (!orderMap.has(ord)) {
        const existing = r.shared?.countedByOrder?.get(ord);
        if (existing?.[0] && r.shared.blockCounts) {
          toDrop.push(r.shared.blockCounts);
          orderMap.set(ord, {rawCounts: existing[0], blockCounts: r.shared.blockCounts});
        } else {
          orderMap.set(ord, null);
          countReqs.push({ord, shared: r.shared, img: r.img});
        }
      }
    }

    const sampleLfRun = runs.find(r => r.plan.lfCoder && r.plan.modularAns);
    let lfSections = sampleLfRun ? cachedLfSections(image, sampleLfRun.plan, numDcGroups) : null;
    let lfWide = lfSections ? lfSections.some(s => s.wide) : false;

    const slowCaller = _e8CallerIsSlow(), workers = _e8OffloadWorkers();
    const allCountTasks = [];
    for (const req of countReqs) {
      const localShare = !slowCaller && (countReqs.length === 1 || !needLf || !!lfSections) && numGroups >= 4;
      const partsCount = Math.min(numGroups, Math.max(1, workers + (localShare ? 1 : 0)));
      req.ranges = Array.from({length: partsCount}, (_, k) => [Math.floor(k * numGroups / partsCount), Math.floor((k + 1) * numGroups / partsCount)]);
      req.localRange = localShare && partsCount >= 2 ? req.ranges[partsCount - 1] : null;
      const remoteRanges = req.localRange ? req.ranges.slice(0, -1) : req.ranges;
      req.tasks = remoteRanges.map(([from, to]) => ({
        kind: 'packed-count', packedPayload: payload, orderPasses: req.ord, from, to
      }));
      allCountTasks.push(...req.tasks);
    }

    const mergeCountReqs = function* () {
      for (const req of countReqs) {
        if (req.localRange && !req.localPart) req.localPart = complete(varDCTSteps(req.img, {countGroups: req.localRange}));
        const parts = [];
        for (const t of req.tasks) {
          const res = yield {offload: 'run', task: t};
          if (!res) return false;
          parts.push(res);
        }
        const merged = parts.length ? tokenCountsFrom(parts[0].counts) : req.localPart.counts;
        const blockCounts = parts.length ? parts[0].blockCounts : req.localPart.blockCounts;
        for (let pi = 1; pi < parts.length; pi++) {
          const p = parts[pi];
          merged.merge(tokenCountsFrom(p.counts));
          p.blockCounts.forEach((from, c) => { const into = blockCounts[c]; if (from) for (let i = 0; i < from.length; i++) if (from[i] > into[i]) into[i] = from[i]; });
        }
        if (req.localPart && parts.length) {
          merged.merge(req.localPart.counts);
          req.localPart.blockCounts.forEach((from, c) => { const into = blockCounts[c]; if (from) for (let i = 0; i < from.length; i++) if (from[i] > into[i]) into[i] = from[i]; });
        }
        if (req.shared) {
          req.shared.jpeg = req.img;
          req.shared.cflInput = null;
          (req.shared.countedByOrder ||= new Map()).set(req.ord, [merged]);
          req.shared.blockCounts = blockCounts;
        }
        toDrop.push(blockCounts);
        orderMap.set(req.ord, {rawCounts: merged, blockCounts});
      }
      return true;
    };

    if (needLf && !lfSections) {
      const lfPlan = runs.find(r => r.plan.lfCoder).plan;
      if (numDcGroups > 1) {
        const lfPlanDesc = {fast: false, clusters: BUDGETS[0], ans: true, modularAns: true, lf: lfCode, richContexts: false};
        const lfTasks = Array.from({length: numDcGroups}, (_, g) => ({kind: 'packed-lf', packedPayload: payload, plan: lfPlanDesc, g}));
        const out = new Array(numDcGroups), inFlight = [];
        let nextLf = 0, endLf = numDcGroups - 1;
        const initWave = Math.min(slowCaller ? numDcGroups : workers, numDcGroups);
        for (; nextLf < initWave; nextLf++) inFlight.push(lfTasks[nextLf]);
        if (allCountTasks.length || inFlight.length) yield {offload: 'prefetch', tasks: [...allCountTasks, ...inFlight]};
        for (const req of countReqs) {
          if (req.localRange) req.localPart = complete(varDCTSteps(req.img, {countGroups: req.localRange}));
        }
        if (countReqs.length && !(yield* mergeCountReqs())) return null;
        for (;;) {
          while (inFlight.length) {
            const hit = yield {offload: 'race', tasks: inFlight, poll: true};
            if (!hit) break;
            const [doneTask] = inFlight.splice(hit.idx, 1);
            if (!hit.result) return null;
            out[doneTask.g] = hit.result;
          }
          while (inFlight.length < workers && nextLf <= endLf) {
            const t = lfTasks[nextLf++];
            inFlight.push(t);
            yield {offload: 'prefetch', tasks: [t]};
          }
          if (!slowCaller && nextLf <= endLf) {
            const g = endLf--;
            out[g] = lfSection(complete(varDCTSteps(image, {...lfPlan, lfGroup: g})));
            continue;
          }
          if (!inFlight.length) break;
          const won = yield {offload: 'race', tasks: inFlight};
          if (!won?.result) return null;
          const [doneTask] = inFlight.splice(won.idx, 1);
          out[doneTask.g] = won.result;
        }
        lfSections = out;
      } else {
        if (allCountTasks.length) yield {offload: 'prefetch', tasks: allCountTasks};
        for (const req of countReqs) {
          if (req.localRange) req.localPart = complete(varDCTSteps(req.img, {countGroups: req.localRange}));
        }
        const g0 = yield* varDCTSteps(image, {...lfPlan, lfGroup: 0});
        lfSections = [lfSection(g0)];
        if (countReqs.length && !(yield* mergeCountReqs())) return null;
      }
      lfWide = lfSections.some(s => s.wide);
      if (sampleLfRun) seedLfSections(image, sampleLfRun.plan, lfSections);
    } else {
      if (allCountTasks.length) yield {offload: 'prefetch', tasks: allCountTasks};
      if (countReqs.length && !(yield* mergeCountReqs())) return null;
    }

    for (const r of runs) if (r.shared) r.shared.modular16bit = !lfWide;
    const writeParallelRun = function* (r0, chosenDesign) {
      const ord = r0.img.authoredOrderPasses ?? null, pre = orderMap.get(ord);
      const localWrite = !slowCaller;
      const totalParts = Math.min(numGroups, _e8OffloadWorkers() + (localWrite ? 1 : 0));
      if (numGroups >= 4 && totalParts >= 2 && pre && chosenDesign) {
        const writeRanges = Array.from({length: totalParts}, (_, k) => [Math.floor(k * numGroups / totalParts), Math.floor((k + 1) * numGroups / totalParts)]);
        const remoteRanges = localWrite ? writeRanges.slice(0, -1) : writeRanges;
        const helperWriteTasks = remoteRanges.map(([from, to]) => ({
          kind: 'packed-write', packedPayload: payload, orderPasses: ord, plan: describe(r0.plan),
          lfWide, chosenDesign, blockCounts: pre.blockCounts, from, to,
        }));
        yield {offload: 'prefetch', tasks: helperWriteTasks};
        const acGroupWriters = new Array(numGroups);
        let okWrite = true;
        if (localWrite) {
          const [localFrom, localTo] = writeRanges[writeRanges.length - 1];
          const localWritten = complete(varDCTSteps(r0.img, {...r0.plan, chosenDesign, writeGroups: [localFrom, localTo]}, r0.shared));
          okWrite = Array.isArray(localWritten) && localWritten.length === localTo - localFrom;
          if (okWrite) for (let i = 0; i < localWritten.length; i++) acGroupWriters[localFrom + i] = localWritten[i];
        }
        for (let k = 0; k < helperWriteTasks.length; k++) {
          const part = yield {offload: 'run', task: helperWriteTasks[k]};
          const [from, to] = remoteRanges[k];
          if (okWrite && Array.isArray(part) && part.length === to - from) {
            for (let i = 0; i < part.length; i++) acGroupWriters[from + i] = part[i];
          } else okWrite = false;
        }
        return complete(varDCTSteps(r0.img, okWrite ? {...r0.plan, chosenDesign, acGroupWriters} : {...r0.plan, chosenDesign}, r0.shared));
      }
      return complete(varDCTSteps(r0.img, chosenDesign ? {...r0.plan, chosenDesign} : r0.plan, r0.shared));
    };

    if (runs.length === 1 && runs[0].plan.coding) {
      const r0 = runs[0];
      if (r0.shared && !r0.shared.acCoding) r0.shared.acCoding = r0.plan.coding;
      const chosenDesign = complete(varDCTSteps(r0.img, {...r0.plan, designOnly: true}, r0.shared));
      const outBytes = yield* writeParallelRun(r0, chosenDesign);
      return shown(outBytes, r0.img, r0.plan);
    }

    const {finalists, prefixRuns} = complete(priceStrategyAnsRuns(runs, image, primed));
    const toWrite = [
      ...finalists.map(f => ({idx: f.idx, run: f.run, chosenDesign: f.info.chosenDesign})),
      ...prefixRuns.map(p => ({idx: p.idx, run: p.run, chosenDesign: null})),
    ].sort((a, b) => a.idx - b.idx);
    let best = null, bestRun = null;
    for (let i = 0; i < toWrite.length; i++) {
      const {run, chosenDesign} = toWrite[i];
      const file = run.plan.coding ? yield* writeParallelRun(run, chosenDesign) : complete(varDCTSteps(run.img, run.plan, run.shared));
      if (!best || file.length < best.length) { best = file; bestRun = run; }
      yield (i + 1) / toWrite.length;
    }
    return best ? shown(best, bestRun.img, bestRun.plan) : null;
  } finally {
    delete image._packedRaw.serialized;
    yield {offload: 'run', task: {kind: 'drop-inputs', values: toDrop}};
  }
}

export function* strategyAnsSteps(image, effort = 7, learned = null, pooled = false, primed = null, both = true) {
  const runs = strategyAnsRuns(image, effort, learned, primed, both);
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !pooled && !journaling() && effort >= 7 && runs.length >= 1 && _e8Offloading('score-band') && _e8OffloadWorkers() >= 1 && image?._packedRaw) {
    ansCodingsKept(true);
    try {
      const fastOut = yield* parallelStrategyAnsSteps(image, runs, effort, primed);
      if (fastOut) return fastOut;
    } finally { ansCodingsKept(false); }
  }
  const ansCount = runs.reduce((n, r) => n + (r.plan.coding === buildAnsCoding ? 1 : 0), 0);
  let best = null;
  ansCodingsKept(true);
  if (!pooled && journaling()) try {
    const plain = plainJournal({aborted: false}), drain = steps => { let step; while (!(step = journalNext(steps, undefined, plain)).done); return step.value; };
    if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && ansCount > 1) {
      const run = yield* unit('ans-run', () => {
        const {finalists, prefixRuns} = drain(priceStrategyAnsRuns(runs, image, primed));
        const toWrite = [
          ...finalists.map(f => ({idx: f.idx, run: f.run, chosenDesign: f.info.chosenDesign})),
          ...prefixRuns.map(p => ({idx: p.idx, run: p.run, chosenDesign: null})),
        ].sort((a, b) => a.idx - b.idx);
        let kept = null;
        for (const {idx, run: r, chosenDesign} of toWrite) {
          const file = drain(varDCTSteps(r.img, chosenDesign ? {...r.plan, chosenDesign} : r.plan, r.shared));
          if (!kept || file.length < kept.length) kept = {length: file.length, file, k: idx};
        }
        return kept;
      });
      return shown(run.file, runs[run.k].img, runs[run.k].plan);
    }
    const smallest = list => {
      let kept = null;
      list.forEach(({img, shared, plan}, k) => { const file = drain(varDCTSteps(img, plan, shared)); if (!kept || file.length < kept.length) kept = {length: file.length, file, k}; });
      return kept;
    };
    for (let at = 0; at < runs.length;) {
      let end = at + 1;
      while (end < runs.length && runs[end].shared === runs[at].shared) end++;
      for (const list of [runs.slice(at, at + 1), runs.slice(at + 1, end)]) {
        if (!list.length) continue;
        const run = yield* unit('ans-run', () => smallest(list));
        if (!best || run.length < best.length) best = {...run, written: list[run.k]};
      }
      at = end;
    }
    return shown(best.file, best.written.img, best.written.plan);
  } finally { ansCodingsKept(false); }
  const outerCap = image?.[WRITE_BOUND] ?? Infinity;
  let minPruned = Infinity;
  try {
    if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && !pooled && ansCount > 1) {
      const {finalists, prefixRuns, hurried} = yield* priceStrategyAnsRuns(runs, image, primed, (done, total) => 0.7 * done / total);
      const toWrite = [
        ...finalists.map(f => ({idx: f.idx, run: f.run, chosenDesign: f.info.chosenDesign})),
        ...(hurried ? [] : prefixRuns.map(p => ({idx: p.idx, run: p.run, chosenDesign: null}))),
      ].sort((a, b) => a.idx - b.idx);
      for (let at = 0; at < toWrite.length; at++) {
        const {run: {img, shared, plan}, chosenDesign} = toWrite[at];
        const cap = best ? Math.min(best.length, outerCap) : outerCap;
        const runPlan = {...plan, ...(chosenDesign && {chosenDesign}), ...(cap < Infinity && {[WRITE_BOUND]: cap})};
        const candidate = varDCTSteps(img, runPlan, shared);
        let settled = false, hurry = false;
        try {
          let step, reply;
          while (!(step = candidate.next(reply)).done) {
            const value = step.value, response = yield scaled(value, done => 0.7 + 0.3 * (at + done) / toWrite.length);
            reply = typeof value === 'number' ? undefined : response;
            if (typeof value === 'number' ? response : !value?.gpu && !journalRequest(value) && (response === null || response?.hurried)) hurry = true;
          }
          if (step.value?.[WRITE_BOUND]) {
            if (step.value.length < minPruned) minPruned = step.value.length;
          } else if (!best || step.value.length < best.length) best = step.value;
          settled = true;
          if (hurry && best) return best;
        } finally { closeCandidate(candidate, !settled); }
      }
      return best ?? {length: minPruned < Infinity ? minPruned : outerCap, [WRITE_BOUND]: true};
    }
    for (let at = 0; at < runs.length; at++) {
      const {img, shared, plan} = runs[at];
      const cap = best ? Math.min(best.length, outerCap) : outerCap;
      const runPlan = pooled
        ? {...plan, pooled: true, abortable: !!best, ...(pooled === 'split' ? {splitGroups: true} : {})}
        : cap < Infinity ? {...plan, [WRITE_BOUND]: cap} : plan;
      const candidate = varDCTSteps(img, runPlan, shared);
      let settled = false, hurry = false;
      try {
        let step, reply;
        while (!(step = candidate.next(reply)).done) {
          const value = step.value, response = yield scaled(value, done => (at + done) / runs.length);
          reply = typeof value === 'number' ? undefined : response;
          if (typeof value === 'number' ? response : !value?.gpu && !journalRequest(value) && (response === null || response?.hurried)) hurry = true;
        }
        if (pooled && step.value === null) {
          if (!best) throw fault('JXL_INTERNAL', 'coefficient-ans:ac-2');
          settled = true; return best;
        }
        if (step.value?.[WRITE_BOUND]) {
          if (step.value.length < minPruned) minPruned = step.value.length;
        } else if (!best || step.value.length < best.length) best = step.value;
        settled = true;
        if (hurry && best) return best;
      } finally {
        closeCandidate(candidate, !settled);
        if ((image.width * image.height > 2097152 || smallHostCounts()) && (at + 1 === runs.length || runs[at + 1].shared !== shared) && primed?.shared !== shared) {
          shared.countedByOrder?.clear(); shared.fineCountedByOrder?.clear(); shared.dc3dCounted?.clear();
        }
      }
    }
  } finally { ansCodingsKept(false); if (image.width * image.height > 2097152 && !primed) dropAnsShared(); }
  return best ?? {length: minPruned < Infinity ? minPruned : outerCap, [WRITE_BOUND]: true};
}

export function estimateBytes(image, primed = null) {
  const plan = {clusters: BUDGETS[0], coding: buildAnsCoding, modularAns: writeModularAnsHistograms, lfCoder: lfCoderFor(5), estimate: true};
  const img = {...image, authoredOrderPasses: null}, shared = {};
  if (primed) Object.assign(primed, {image, img, shared});
  const value = complete(varDCTSteps(img, plan, shared));
  return typeof value === 'number' ? value : value.length;
}

export function* withProgressive(enabled, steps, effort) {
  if (!enabled || !(typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true)) return yield* steps;
  const written = new WeakMap();
  return yield* progressiveLayout(yield* progressiveProbe(steps, written), written, effort);
}
export function* progressiveProbe(steps, written) {
  const stop = watchShown((bytes, picture, plan) => { if (plan && !plan.pooled) written.set(bytes, {picture, plan}); });
  try { return yield* progressiveSearch(steps, written); } finally { stop(); }
}
export function* progressiveLayout(value, written, effort) {
  const bytes = value instanceof Uint8Array ? value : value?.bytes;
  if (!bytes) return value;
  const plain = written.get(bytes) ?? written.kept?.find(kept => sameBytes(kept.bytes, bytes));
  const image = plain && progressiveImage(plain.picture);
  const laid = journaling() ? yield* unit('progressive', () => plain?.laid ?? (image?.progressiveOrders ? complete(passes(image, plain.plan, effort, bytes.length)) : bytes), undefined, true)
    : plain?.laid ?? (image?.progressiveOrders ? yield* passes(image, plain.plan, effort, bytes.length) : bytes);
  return value instanceof Uint8Array ? laid : {...value, bytes: laid};
}
export function* progressiveTwin(bytes, effort) {
  const laid = yield* passesKept(bytes, effort);
  return laid ? {progressiveValue: bytes, progressiveLaid: laid} : bytes;
}
export const passesKept = !(typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true)
  ? function* () { return null; }
  : function* passesKept(bytes, effort) {
      const plain = journaling() && progressiveWritten()?.get(bytes), image = plain && progressiveImage(plain.picture);
      return image?.progressiveOrders ? yield* unit('progressive-twin', () => complete(passes(image, plain.plan, effort, bytes.length))) : null;
    };
export const progressiveCarried = body => !(typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true) ? body : function* () {
  const value = yield* body(), written = journaling() && progressiveWritten(), bytes = value instanceof Uint8Array ? value : value?.bytes;
  const laid = written && bytes && (written.get(bytes) ?? written.kept?.find(kept => sameBytes(kept.bytes, bytes)))?.laid;
  return laid ? {progressiveValue: value, progressiveLaid: laid} : value;
};
export const progressiveKept = !(typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true)
  ? stored => stored
  : function progressiveKept(stored) {
      if (!stored?.progressiveLaid) return stored;
      const value = stored.progressiveValue;
      keptPasses(value instanceof Uint8Array ? value : value.bytes, stored.progressiveLaid);
      return value;
    };
export function* answeredLength(bytes, effort) {
  const written = (typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true) && progressiveWritten();
  if (!written || !(bytes instanceof Uint8Array)) return null;
  const plain = written.get(bytes) ?? written.kept?.find(kept => sameBytes(kept.bytes, bytes));
  if (plain && !plain.laid && !journaling()) {
    const image = progressiveImage(plain.picture);
    if (image?.progressiveOrders) plain.laid = yield* passes(image, plain.plan, effort, bytes.length);
  }
  return (plain?.laid ?? bytes).length;
}
export function keptPasses(bytes, laid) {
  const written = (typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true) && progressiveWritten();
  if (!written || !laid) return;
  const kept = {bytes, laid};
  written.set(bytes, kept);
  (written.kept ??= []).push(kept);
}
const sameBytes = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const passCoding = !(typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true) ? null : (counts, opts) => buildAnsCoding(counts, {...opts, passes: Math.max(opts.passes ?? 2, 2), everyConfig: true, switchCost: opts.switchCost ?? 5, mapLz: true});
const passes = !(typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true)
  ? function* () { return null; }
  : function* passes(image, {pooled, abortable, splitGroups, countGroups, lfGroup, writeGroups, estimate, ...plan}, effort) {
      const lfCoder = !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 6 ? monotonicLfCoderFor(9) : (plan.lfCoder ?? (effort >= 2 ? lfCoderFor(Math.min(effort, 3)) : undefined));
      const ord = bandOrders(image.progression, bandBuckets(image.strategyData, ORDER_STRATEGY_BUCKETS));
      const base = {...plan, fast: plan.fast, lfCoder, orders: ord ? undefined : (plan.orders ?? (effort >= 2 && !image.strategyData ? complete(coefficientOrderSteps(image.components)) : undefined)), coding: effort < 6 ? plan.coding : passCoding}, img = {...image, authoredOrderPasses: ord, progressiveOrders: null};
      return yield* varDCTSteps(img, base);
    };

export const SMALL_BUDGET = [BUDGETS[0]];
const MAP_BUDGET = [{...SMALL_CLUSTERS, mapLz: true}];
export const plannedEffort = (effort, pixels) => PHOTO_LEVELS[effort].plan[pixels >= SMALL_PIXELS ? 1 : 0];
export const fastBudgets = (effort, filter, pixels) => {
  effort = plannedEffort(effort, pixels);
  if (effort < 2) return [];
  if (effort === 2) return pixels < SMALL_PIXELS ? MAP_BUDGET : [];
  return filter ? SMALL_BUDGET : BUDGETS.slice(0, effort - 1);
};
export const choose = (incumbent, bytes) => !incumbent || bytes.length < incumbent.length ? bytes : incumbent;
export const sizeFailure = error => (error?.code === 'JXL_SIZE' || error?.code === 'JXL_MEMORY') && !hostShort(error);

export function* retainedSteps(steps, best, control = {hurried: false}) {
  let step, reply, failed = false;
  try {
    for (;;) {
      try { step = steps.next(reply); }
      catch (error) { if (best && sizeFailure(error)) return best; throw error; }
      if (step.done) return choose(best, step.value);
      reply = yield step.value;
      if (typeof step.value === 'number' && reply || reply?.hurried) control.hurried = true;
    }
  } catch (error) { failed = true; throw error; }
  finally { try { steps.return?.(); } catch (error) { if (!failed) throw error; } }
}

export function* fastSmallSteps(image, effort, control, entropyOnly) {
  const stages = entropyOnly ? (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 5 ? 5 : effort) : Math.min(effort, 2) + (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 5 ? 1 : 0);
  let best = yield* part(coefficientAnsSteps(image, 1), 0, stages), plan = null;
  if (effort < 2 || control.hurried) return best;
  const remember = entropyOnly && effort >= 3 ? (bytes, candidate) => { if (candidate.coding) plan = candidate; } : undefined;
  best = yield* retainedSteps(part(coefficientAnsSteps(image, 2, best, remember), 1, stages), best, control);
  const budgets = !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 5 ? [0, 2] : [0, 1].slice(0, effort - 2);
  if (plan) for (const [i, budget] of budgets.entries()) {
    if (control.hurried) break;
    best = yield* retainedSteps(part(candidateSteps(image, {...plan, clusters: BUDGETS[budget]}, {}), 2 + i, stages), best, control);
  }
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 5 && !control.hurried) best = yield* retainedSteps(part(coefficientAnsSteps(image, 5, best), stages - 1, stages), best, control);
  return best;
}
