// SPDX-License-Identifier: MIT
import {guard} from './admit.mjs';
import {complete, part} from './bits.mjs';
import {checkSignal} from './async-job.mjs';
import {admitAnimation, animationSteps} from './animation-frames.mjs';
import {photoXYBSteps} from './photo-xyb.mjs';
import {photoXYBBands} from './photo-bands.mjs';
import {rebuildPicture} from './photo-rebuild.mjs';
import {coefficientAnsSteps, estimateBytes} from './coefficient-ans.mjs';
import {V6, GABORISH, blockSearchOptions, SMALL_V6, smallPicture, uploadFlat, uploadGrain, grainRegime, grainSample, uploadBandPicture} from './photo-v6-settings.mjs';
import {animOpt} from './photo-quality-table.mjs';
import {E7_SCALE} from './photo-v6-blocks.mjs';
import {perceptualMaskField} from './photo-mask.mjs';
import {xybStrategies, encodeStrategyImageSteps} from './varblocks.mjs';
import {screenLike} from './screen-samples.mjs';
import {inspectPixels} from './lossless.mjs';
import {captureFillClear} from './capture-kernels.mjs';
import {partsOf, shown as markShown} from './photo-shown.mjs';

const ADDITIVE_PLANS = new WeakMap();
const xybFrameRebuild = image => rebuildPicture(image, {rgba: false, xyb: true}).xyb;
const xybTargetPlanes = (rgba, w, h, quality) => complete(photoXYBSteps(rgba, w, h, quality, {...V6, planesOnly: true})).planes;

function* monotoneDctAnsSteps(image, effort) {
  if (effort <= 1) return yield* part(coefficientAnsSteps(image, 1), 0, 1);
  if (effort <= 3) {
    const fast = yield* part(coefficientAnsSteps(image, effort), 0, 1);
    if (fast.length <= 16384) {
      const floor1 = yield* part(coefficientAnsSteps(image, 1), 0, 1);
      if (floor1.length < fast.length) return floor1;
    }
    return fast;
  }
  let floor = yield* part(coefficientAnsSteps(image, 3), 0, 1);
  if (floor.length <= 16384) {
    const floor1 = yield* part(coefficientAnsSteps(image, 1), 0, 1);
    if (floor1.length < floor.length) floor = floor1;
  }
  return yield* part(coefficientAnsSteps(image, effort, floor), 0, 1);
}

const unfiltered = image => { image.epf = 0; image.gab = null; image.adaptiveLFSmoothing = false; return image; };

function* blocksOrDct(a, pixels, w, h, sharpDct, base, weight, ansEffort, residual, isScreen = false) {
  const opt = animOpt();
  const ids = opt && !residual && isScreen ? [4, 5, 6, 7, 3, 12, 13] : [4, 5, 6, 7];
  const searchOpts = {...blockSearchOptions(pixels, w, h, V6.deadzone), ids, lowScale: E7_SCALE, maskWeight: weight, priceOnly: true, keepChosen: true};
  let varImage = xybStrategies(base, w, h, searchOpts).image;
  base.planes = base.components = null;
  if (residual) unfiltered(varImage);
  const primed = {};
  const blocksWin = opt && isScreen && !residual || estimateBytes(varImage, primed) < estimateBytes(sharpDct) * 0.97;
  if (!blocksWin) varImage = null;
  if (a.effort < 8) {
    const bytes = blocksWin
      ? yield* part(encodeStrategyImageSteps(varImage, ansEffort >= 7, ansEffort, false, primed, a.effort >= 7), 0, 1)
      : yield* part(coefficientAnsSteps(sharpDct, ansEffort), 0, 1);
    return [bytes, blocksWin ? varImage : sharpDct];
  }
  if (blocksWin) {
    const varBytes = yield* part(encodeStrategyImageSteps(varImage, ansEffort >= 7, ansEffort, false, null, true), 0, 1);
    const dctFloor = yield* monotoneDctAnsSteps(sharpDct, 5);
    return varBytes.length < dctFloor.length ? [varBytes, varImage] : [dctFloor, sharpDct];
  }
  return [yield* monotoneDctAnsSteps(sharpDct, ansEffort), sharpDct];
}

function* xybFrameCandidates(a, crop, w, h, floor) {
  const additive = ADDITIVE_PLANS.get(crop);
  const pixels = floor.alpha ? captureFillClear(crop, w, h) : crop;
  const small = a.small ?? smallPicture(w, h);
  const probeFast = a.probe && a.effort >= 6;
  const opt = animOpt();
  const ansEffort = probeFast || opt && a.effort === 1 && w * h > 64 * 64 ? 2 : Math.min(a.effort, 7);
  let plain = null;
  if (additive) {
    const residual = {filter: 'off', gaborish: null, pre: additive.deltaPlanes};
    let sharpDct = unfiltered(complete(photoXYBSteps(pixels, w, h, a.quality, {...(small ? SMALL_V6 : V6), ...residual, calibrationRow: true})));
    if (additive.checkPlain) plain = complete(photoXYBSteps(pixels, w, h, a.quality, {...(small ? SMALL_V6 : V6), filter: a.filter, fast: true}));
    additive.usedAdditive = !plain || estimateBytes(plain) > estimateBytes(sharpDct) + additive.dictBytes;
    if (additive.usedAdditive) {
      plain = null;
      const searchBlocks = a.filter !== 'off' && !small && a.effort > 5 && !probeFast && w >= 128 && h >= 128;
      const base = searchBlocks ? unfiltered(complete(photoXYBSteps(pixels, w, h, a.quality,
        {...V6, ...residual, lowScale: E7_SCALE, keepPlanes: true}))) : null;
      additive.deltaPlanes = residual.pre = null;
      if (!base) return [yield* monotoneDctAnsSteps(sharpDct, ansEffort), sharpDct];
      return yield* blocksOrDct(a, pixels, w, h, sharpDct, base, additive.maskWeight, ansEffort, true);
    }
    additive.deltaPlanes = residual.pre = sharpDct = null;
  }
  const isScreen = screenLike(pixels, w, h);
  const canUpload = opt && a.effort <= 5 && a.filter !== 'off' && !small && !floor.alpha && w >= 128 && h >= 128 && a.quality < 99.5 && !isScreen && (a.sheet || !a.palette);
  if (canUpload && a.effort === 5 && !plain) {
    const base = complete(photoXYBSteps(pixels, w, h, a.quality, {...V6, ...GABORISH, lowScale: E7_SCALE, keepPlanes: true, noLevels: true}));
    const sOpts = {...blockSearchOptions(pixels, w, h, V6.deadzone), ids: [4, 5], lowScale: E7_SCALE, perceptual: false, priceOnly: true, keepChosen: true};
    const varImage = xybStrategies(base, w, h, sOpts).image;
    const varBytes = yield* part(encodeStrategyImageSteps(varImage, false, 3, false, null, false), 1, 2);
    if (w * h <= 524288) {
      const flat = uploadFlat(pixels, w, h);
      const upImg = yield* part(photoXYBBands(pixels, w, h, a.quality, uploadBandPicture(flat, !flat && uploadGrain(pixels, w, h), a.quality)), 0, 2);
      const upBytes = yield* part(coefficientAnsSteps(upImg, 3), 1, 2);
      if (upBytes.length <= varBytes.length) return [upBytes, upImg];
    }
    return [varBytes, varImage];
  }
  const sharpArt = opt && a.effort >= 6 && !a.sheet && !small && !floor.alpha && a.filter !== 'off' && w >= 128 && h >= 128 && w * h <= 200000 &&
    (isScreen || Boolean(inspectPixels(pixels, w, h).palette) && grainSample(pixels, w, h).flatShare >= 0.5);
  if (a.filter === 'off' || small || a.effort <= 5 || floor.alpha || (probeFast && !sharpArt) || w < 128 || h < 128 || (isScreen && !sharpArt)) {
    const up = canUpload ? (() => { const flat = uploadFlat(pixels, w, h); return uploadBandPicture(flat, !flat && uploadGrain(pixels, w, h), a.quality); })() : null;
    const img = plain ?? (yield* part(up ? photoXYBBands(pixels, w, h, a.quality, up) : photoXYBSteps(pixels, w, h, a.quality, {...(small ? SMALL_V6 : V6), filter: a.filter, fast: true}), 0, 2));
    img.alpha = floor.alpha ? crop : null;
    if (!floor.alpha && a.effort >= 8) return [yield* part(monotoneDctAnsSteps(img, ansEffort), 1, 2), img];
    return [yield* part(coefficientAnsSteps(img, ansEffort), 1, 2), img];
  }
  const sharpDct = plain ?? complete(photoXYBSteps(pixels, w, h, a.quality, {...V6, filter: a.filter, fast: true}));
  const grain = opt && !a.sheet ? grainRegime(pixels, w, h) : null;
  const base = complete(photoXYBSteps(pixels, w, h, a.quality, {...V6, ...GABORISH, ...grain, lowScale: E7_SCALE, keepPlanes: true}));
  return yield* blocksOrDct(a, pixels, w, h, sharpDct, base, perceptualMaskField(base.planes, Math.ceil(w / 8), Math.ceil(h / 8)).weight, ansEffort, false, sharpArt);
}

function* xybAnimationFrameSteps(a, crop, w, h, floor) {
  const [bytes, picture] = yield* partsOf(xybFrameCandidates(a, crop, w, h, floor));
  return markShown(bytes, picture);
}

export function encodeAnimationJob(animation, options = {}, captures = false) {
  const admitted = admitAnimation(animation, {
    ...options,
    xybSteps: xybAnimationFrameSteps,
    xybRebuild: xybFrameRebuild,
    xybTargetPlanes,
    additivePlans: ADDITIVE_PLANS,
  });
  const it = (function* () {
    const steps = animationSteps(admitted);
    let step, last, reply;
    try { while (!(step = guard(() => steps.next(reply ?? it.hurry))).done) {
      checkSignal(admitted.signal);
      if (typeof step.value === 'number') { reply = undefined; yield last = step.value; } else reply = captures ? yield step.value : undefined;
    } } finally { if (!step?.done) steps.return?.(); }
    if (last < 1) yield 1;
    return it.bytes = step.value;
  })();
  it.bytes = null; it.hurry = false;
  return it;
}
