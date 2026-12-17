// SPDX-License-Identifier: MIT
import {screenPlan, screenFrameSteps} from './screen.mjs';
import {patchSteps} from './screen-patches.mjs';
import {scaled} from './bits.mjs';
import {fault} from './admit.mjs';
export function* screenSteps(rgba, width, height, shape, colorSpace, {fastFloor = 0, effort = 3, deep} = {}) {
  if (effort >= 8 && !deep) throw fault('JXL_INTERNAL', 'screen-search:candidates');
  let best = null;
  for (const [pass, minLength] of [7, 4].entries()) {
    const steps = screenPass(rgba, width, height, shape, colorSpace, {fastFloor, effort, minLength, deep});
    let step, reply, hurried = false;
    try { while (!(step = steps.next(reply)).done) {
      reply = yield scaled(step.value, done => (pass + done) / 2);
      hurried = reply === null || (typeof reply === 'object' ? reply.hurried : reply);
    } } finally { if (!step?.done) steps.return?.(); }
    if (step.value && (!best || step.value.length < best.length)) best = step.value;
    if (hurried) break;
  }
  return best;
}

function* screenPass(rgba, width, height, shape, colorSpace, {fastFloor, effort, minLength, deep}) {
  let best = null, bestMode, deepen;
  const plans = new Map();
  const modes = ['global-lz', 'patch-lz', 'scalar-lz', 'global', 'scalar'];
  if (effort >= 5) modes.push('global-deep', 'frequency-deep', 'patch-deep', 'scalar-deep', 'direct-deep');
  if (effort >= 8) modes.push('palette');
  if (effort === 9) modes.push('global-deeper', 'frequency-deeper');
  if (effort >= 8) modes.push('local-copy');
  if (effort === 9) modes.push('local-fine', 'local-deeper');
  for (let i = 0; i < modes.length; i++) {
    if (yield (i + 0.01) / modes.length) return best;
    if (minLength === 4 && ['global', 'scalar', 'palette'].includes(modes[i])) continue;
    const deeper = modes[i].endsWith('-deeper') && !modes[i].startsWith('local-');
    if (deeper) {
      deepen ??= plans.get('global')?.meta[0].width <= 64 || bestMode === 'global-deep' || bestMode === 'frequency-deep';
      if (!deepen) continue;
    }
    let steps;
    if (modes[i].startsWith('local-')) steps = deep.localScreenSteps(rgba, width, height, shape, colorSpace,
      {dim: modes[i] === 'local-fine' ? 512 : 1024, depths: modes[i] === 'local-copy' ? [64] : [64, 256], ceiling: best?.length ?? Infinity, minLength});
    else if (modes[i] === 'patch-lz') steps = patchSteps(rgba, width, height, shape, colorSpace, {tokenCodec: 1, minLength});
    else if (modes[i] === 'patch-deep') steps = patchSteps(rgba, width, height, shape, colorSpace, {search: {}, limit: best?.length ?? Infinity, minLength});
    else if (modes[i] === 'palette') steps = deep.paletteSteps(rgba, width, height, shape, colorSpace,
      {plan: plans.get('global'), ceiling: best?.length ?? Infinity});
    else {
      const mode = modes[i].replace(/-(lz|deep|deeper)$/, '');
      if (!plans.has(mode)) plans.set(mode, screenPlan(rgba, width, height, shape, mode));
      const plan = plans.get(mode);
      if (!plan) continue;
      steps = screenFrameSteps(rgba, width, height, shape, colorSpace, plan, {
        tokenCodec: modes[i].endsWith('-lz') ? 1 : null,
        search: deeper ? {depth: 64} : modes[i].endsWith('-deep') ? {} : null, minLength
      });
    }
    let step, reply, hurry = false;
    try { while (!(step = steps.next(reply)).done) {
      reply = yield scaled(step.value, done => (i + 0.01 + 0.99 * done) / modes.length);
      hurry = reply === null || (typeof reply === 'object' ? reply.hurried : reply);
    } } finally { if (!step?.done) steps.return?.(); }
    if (step.value && (!best || step.value.length < best.length)) { best = step.value; bestMode = modes[i]; }
    if (hurry) return best;
    if (i === 1 && fastFloor && best && best.length * 4 <= fastFloor * 3) return best;
  }
  return best;
}
