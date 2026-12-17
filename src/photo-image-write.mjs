// SPDX-License-Identifier: MIT
import {complete} from './bits.mjs';
import {materialize} from './materialize.mjs';
import {encodeStrategyImageSteps} from './varblock-write.mjs';
import {learnedOrders} from './varblock-write.mjs';
import {coefficientAnsSteps, PLAN_LF, WRITE_BOUND} from './coefficient-ans.mjs';
import {strategyAnsSteps} from './coefficient-ans.mjs';
import {packedPictureSteps} from './photo-packed-picture.mjs';
import {bandRecipe} from './photo-layout-picture.mjs';
import {offloading} from './offload.mjs';

export function* writeImageSteps(image, effort = 7, placement, designs, planLf) {
  const wb = image?.[WRITE_BOUND];
  const useLowOrders = !((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) && !!image?.lowOrders;
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) image = image?.lazyStrategy && !image.lazyStrategy.held?.() && (effort >= 7 || !offloading()) ? yield* packedPictureSteps(image, bandRecipe) : materialize(image);
  if (placement !== undefined) image = {...image, placement};
  if (designs) image = {...image, lowDesigns: designs};
  if (planLf) image = {...image, [PLAN_LF]: planLf};
  if (wb < Infinity && image && image[WRITE_BOUND] !== wb) image = {...image, [WRITE_BOUND]: wb};
  if (useLowOrders && (effort === 5 || effort === 6) && image.strategyData) return yield* strategyAnsSteps(image, effort, learnedOrders(image), false, null, effort === 6);
  return yield* (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && image.strategyData ? encodeStrategyImageSteps(image, true, effort) : coefficientAnsSteps(image, effort));
}
export function writeImage(image, effort = 7, placement) { return complete(writeImageSteps(image, effort, placement)); }
