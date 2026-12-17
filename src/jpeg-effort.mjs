// SPDX-License-Identifier: MIT
import {coefficientEffortSteps, coefficientOrderSteps, candidateSteps} from './coefficient-effort.mjs';
import {scaled} from './bits.mjs';
import {buildExactTokenCoding} from './coefficient-coding.mjs';

export const jpegEffortSteps = (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)
  ? (jpeg, effort, retain, baseline = coefficientEffortSteps, shared = {}) => baseline(jpeg, effort, undefined, retain, shared)
  : function* jpegEffortSteps(jpeg, effort, retain, baseline = coefficientEffortSteps, shared = {}) {
  if (effort < 8) return yield* baseline(jpeg, effort, undefined, retain, shared);
  let best, step, hurry;
  const floor = baseline(jpeg, 7, undefined, retain, shared);
  let reply;
  try { while (!(step = floor.next(reply)).done) {
    if (typeof step.value !== 'number') { reply = yield scaled(step.value, done => done / 2); continue; }
    reply = hurry = yield step.value / 2;
  } } finally { if (!step?.done) floor.return?.(); }
  best = step.value;
  if (hurry) return best;
  const alternate = {maxClusters: 32, newClusterCost: 160}, parts = effort === 8 ? 2 : 11;
  let part = 0;
  function* learn(bucket) {
    const steps = coefficientOrderSteps(jpeg.components, bucket);
    while (!(step = steps.next()).done) {
      hurry = yield 0.5 + (part + step.value) / (2 * parts);
      if (hurry) { steps.return(); return null; }
    }
    part++;
    return step.value;
  }
  function* write(plan) {
    const steps = candidateSteps(jpeg, plan, shared);
    let reply;
    while (!(step = steps.next(reply)).done) {
      reply = undefined;
      if (typeof step.value !== 'number') { reply = yield scaled(step.value, done => 0.5 + (part + done) / (2 * parts)); continue; }
      hurry = yield 0.5 + (part + step.value) / (2 * parts);
      if (hurry && step.value < 1) { steps.return(); return; }
    }
    if (step.value.length < best.length) best = step.value;
    retain?.(step.value, plan);
    part++;
  }
  try {
    const orders = yield* learn(8);
    if (hurry) return best;
    yield* write({orders, clusters: alternate});
    if (hurry || effort === 8) return best;
    for (const order of [undefined, orders]) for (const clusters of [undefined, alternate]) {
      yield* write({orders: order, clusters, coding: buildExactTokenCoding});
      if (hurry) return best;
    }
    const exact = yield* learn(1);
    if (hurry) return best;
    for (const coding of [undefined, buildExactTokenCoding]) for (const clusters of [undefined, alternate]) {
      yield* write({orders: exact, clusters, coding});
      if (hurry) return best;
    }
    return best;
  } catch (error) {
    if (error.code !== 'JXL_SIZE') throw error;
    return best;
  }
};
