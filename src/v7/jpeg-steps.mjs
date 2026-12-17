// SPDX-License-Identifier: MIT
import {checkField, EFFORT_9_RULE, BOOL_RULE} from './options-table.mjs';
import {JPEG_DEFAULTS} from './defaults.mjs';
import {jpegSteps} from '../jpeg-job.mjs';
import {jpegAnsEffortSteps} from '../jpeg-ans-effort.mjs';
import {longTail} from '../jpeg-tail.mjs';
import {promotedGainMap} from '../gain-map-xmp.mjs';
import {answer} from '../admit.mjs';
import {exactResult} from './result-record.mjs';
import {pixelLimit} from './primitives.mjs';
import {keys, restoreSteps} from './jpeg-restore-steps.mjs';

export {restoreSteps};

export const STEPS = Symbol.for('rapier-jxl.steps');

export function jpegSettings({effort = JPEG_DEFAULTS.effort}) {
  checkField('effort', effort, EFFORT_9_RULE);
  return effort;
}

export function recompressSteps(kernels) {
  return Object.freeze({id: 'jpeg:recompress', prepare: kernels, eager: false, restore: restoreSteps,
    normalize(options) {
      keys(options, ['effort', 'maxPixels', 'gainMap']);
      checkField('gainMap', options?.gainMap, BOOL_RULE);
      const effort = jpegSettings(options), maxPixels = pixelLimit(options.maxPixels);
      return {options: {...options}, effort, maxPixels, gainMap: options?.gainMap !== false};
    },
    *open(plan, jpeg, source, straight = false) {
      let shown = null, otherDecoders = null;
      const bytes = yield* jpegSteps(jpeg, {effort: plan.effort, maxPixels: plan.maxPixels, ...(plan.gainMap && {gainMap: promotedGainMap}), tails: longTail, outside: missing => { otherDecoders = {missing, reason: 'past-jbrd'}; },
        ...(!straight && {bands: {from: 0, packed: 0}})},
        jpegAnsEffortSteps, size => { shown = {width: size.width, height: size.height}; });
      return {bytes: answer(bytes), facts: {...shown, originalBytes: jpeg.length, ...(otherDecoders && {otherDecoders})}};
    },
    record: (bytes, plan, source, shown) => exactResult(bytes, shown, {fidelity: 'exact', kept: 'jpeg-bytes', originalBytes: shown.originalBytes, owned: true, ...(shown?.otherDecoders && {otherDecoders: shown.otherDecoders})})});
}

