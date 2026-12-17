// SPDX-License-Identifier: MIT
import {part} from './bits.mjs';
import {rgbCoefficientBandsSteps} from './photo-coefficient-bands.mjs';
import {writeImageSteps} from './photo-image-write.mjs';
import {stage} from './step-journal.mjs';

export function* pageFrameSteps(rows, width, height, {effort = 4, placement = {}, ...options}) {
  const image = yield* part(rgbCoefficientBandsSteps(rows, width, height, options), 0, 2);
  return yield* part(options.strategy ? writeImageSteps(image, effort, placement)
    : stage('frame-writer', function* () {
        let bytes = yield* writeImageSteps(image, effort, placement);
        if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && effort === 4) {
          const low = yield* writeImageSteps(image, 3, placement);
          if (low.length < bytes.length) bytes = low;
        }
        return bytes;
      }, undefined, true), 1, 2);
}
