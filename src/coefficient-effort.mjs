// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';
import {stage} from './step-journal.mjs';
import {timedSteps} from './stage-trace.mjs';
import {varDCTSteps, SCAN} from './vardct.mjs';
import {complete, part, scaled} from './bits.mjs';
import {offloading} from './offload.mjs';
import {progressiveRequested} from './progressive-mode.mjs';
import {shown} from './photo-shown.mjs';
import {kernelHooks, ensured, missing, declined} from './kernel-hooks.mjs';

const CAPTURE_PHOTO = typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true;

export function coefficientOrders(components) { return complete(coefficientOrderSteps(components)); }

const orderFromHistogram = (counts, bucket = 8) => [0, ...Array.from({length: 63}, (_, k) => k + 1).sort((a, b) => Math.floor(counts[b] / bucket) - Math.floor(counts[a] / bucket) || a - b)];

function worthFastOrder(lumaCounts, lumaOrder, blocks) {
  if (blocks < 1024) return true;
  let sum = 0, inv = 0;
  for (let k = 1; k < 64; k++) sum += lumaCounts[k];
  for (let i = 1; i < 64; i++) for (let j = i + 1; j < 64; j++) if (lumaOrder[i] > lumaOrder[j]) inv += lumaCounts[lumaOrder[i]] - lumaCounts[lumaOrder[j]];
  return sum > 0 && inv >= sum * 0.38;
}

export function coefficientOrderSteps(components, bucket = 8, adaptiveFast = false) {
  return timedSteps('jpeg:ac-context', coefficientOrderInnerSteps(components, bucket, adaptiveFast));
}
function* coefficientOrderInnerSteps(components, bucket = 8, adaptiveFast = false) {
  if (!adaptiveFast && components.every(c => c.natural)) { yield 1; return ordersFromCounts(components.map(c => Uint32Array.from({length: 64}, (_, k) => k ? c.natural[SCAN[k]] : 0)), bucket); }
  const histograms = components.map(() => new Uint32Array(64)), total = components.reduce((n, c) => n + c.coeffs.length, 0);
  let done = 0;
  const natural = new Uint32Array(64);
  const channelOrder = adaptiveFast && components.length === 3 ? [1, 0, 2] : components.map((_, c) => c);
  for (const c of channelOrder) {
    const {coeffs} = components[c], counts = histograms[c];
    natural.fill(0);
    for (let from = 0; from < coeffs.length; from += 65536) {
      const end = Math.min(from + 65536, coeffs.length);
      if (!(kernelHooks.nonzero ?? ensured().nonzero ?? missing())(coeffs, from, end, natural)) throw declined('nonzero');
      done += end - from;
      if (yield done / total) return null;
    }
    for (let k = 1; k < 64; k++) counts[k] = natural[SCAN[k]];
    if (!(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) && adaptiveFast && c === 1) {
      const lumaOrder = orderFromHistogram(counts, bucket);
      if (!worthFastOrder(counts, lumaOrder, coeffs.length >> 6)) return null;
    }
  }
  return ordersFromCounts(histograms, bucket);
}

export function ordersFromCounts(histograms, bucket = 8, adaptiveFast = false, blocks = Infinity) {
  if (!(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true) && adaptiveFast && histograms.length === 3) {
    const lumaOrder = orderFromHistogram(histograms[1], bucket);
    if (!worthFastOrder(histograms[1], lumaOrder, blocks)) return null;
    return [orderFromHistogram(histograms[0], bucket), lumaOrder, orderFromHistogram(histograms[2], bucket)];
  }
  return histograms.map(counts => orderFromHistogram(counts, bucket));
}

export function* candidateSteps(image, plan, shared) {
  const bytes = yield* stage('candidate', function* () {
    if (!plan.pooled && (true && (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && offloading()))) {
      const bytes = yield {offload: 'run', task: {kind: 'vardct', image, plan}, at: done => done};
      if (bytes) return bytes;
    }
    return yield* varDCTSteps(image, plan, shared);
  });
  return shownCandidate(bytes, image, plan);
}
export const shownCandidate = (bytes, image, plan) => ((typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true) && progressiveRequested()) ? shown(bytes, image, plan) : bytes;
export const prefetch = (image, plans) => ({offload: 'prefetch', tasks: plans.map(plan => ({kind: 'vardct', image, plan})), at: done => done});
const CLUSTERED = Object.freeze({maxClusters: 32, newClusterCost: 160});
const FAST = /* @__PURE__ */ Object.freeze({fast: true, clusters: /* @__PURE__ */ Object.freeze({fixed: true})});
export const prefixPlans = (effort, fallback, retain) => effort <= 3 && !fallback && !retain ? [FAST]
  : [...(!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 4 && !fallback ? [FAST] : []), {}, ...(effort >= 3 ? [{clusters: CLUSTERED}] : []), ...(!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 4 ? [{orders: 'learned'}] : [])];

export function* coefficientEffortSteps(jpeg, effort, fallback, retain, shared = {}, pooled = false) {
  if (effort <= 3 && !fallback && !retain) {
    const fast = jpeg.xyb ? {fast: true} : {};
    const bytes = yield* part(varDCTSteps(jpeg, pooled ? {...fast, pooled: true, abortable: false} : fast, shared), 0, 1);
    if (pooled && bytes === null) throw fault('JXL_INTERNAL', 'coefficient-effort:ac-1');
    return bytes;
  }
  let best = fallback, active, settled = false, suspended = false, hurry = false, interrupted = false;
  if (!pooled && (true && (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && offloading()))) yield prefetch(jpeg, prefixPlans(effort, fallback, retain));
  function* write(plan, fraction, cache = shared) {
    active = candidateSteps(jpeg, pooled ? {...plan, pooled: true, abortable: !!best} : plan, cache);
    let step, reply;
    hurry = false; interrupted = false;
    while (!(step = active.next(reply)).done) {
      suspended = true;
      const value = step.value, response = yield scaled(value, fraction);
      suspended = false;
      reply = typeof value === 'number' ? undefined : response;
      if (typeof value === 'number') {
        hurry = response;
        if (hurry && best && value < 1) { interrupted = true; return; }
      } else if (response?.hurried) hurry = true;
    }
    return step.value;
  }
  const keep = (bytes, plan) => {
    if (interrupted || pooled && bytes === null) {
      if (!best) throw fault('JXL_INTERNAL', 'coefficient-effort:ac-2');
      return false;
    }
    if (!best || bytes.length < best.length) best = bytes;
    retain?.(bytes, plan);
    return true;
  };
  try {
    const ladder = !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort >= 4 && !fallback && jpeg.xyb;
    if (ladder) {
      const fastPlan = {fast: true}, fastBytes = yield* write(fastPlan, done => done / 10, {});
      if (!keep(fastBytes, fastPlan) || hurry) { settled = true; return best; }
    }
    const first = yield* write({}, ladder ? done => 0.1 + 0.4 * done : done => done / 2);
    if (!keep(first, {}) || hurry || effort < 3) { settled = true; return best; }
    const parts = (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || effort < 4 ? 1 : 3;
    const clustered = yield* write({clusters: CLUSTERED}, done => 0.5 + done / (2 * parts));
    if (!keep(clustered, {clusters: CLUSTERED}) || hurry || effort < 4 || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) { settled = true; return best; }
    active = coefficientOrderSteps(jpeg.components);
    let step;
    while (!(step = active.next()).done) {
      suspended = true;
      const response = yield 0.5 + (1 + step.value) / 6;
      suspended = false;
      if (response) { settled = true; return best; }
    }
    const plan = {orders: step.value}, candidate = yield* write(plan, done => 0.5 + (2 + done) / 6);
    keep(candidate, plan);
    settled = true;
    return best;
  } catch (error) {
    if (suspended || !best || error?.code !== 'JXL_SIZE') throw error;
    return best;
  } finally {
    try { active?.return(); }
    catch (error) {
      if (settled && (!best || error?.code !== 'JXL_SIZE')) throw error;
    }
  }
}
