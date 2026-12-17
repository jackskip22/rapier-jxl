// SPDX-License-Identifier: MIT
import {LIMITS} from './limits.mjs';
import {complete, part} from './bits.mjs';
import {GABORISH, v6For} from './photo-v6-settings.mjs';
import {encodePhotoSteps as encodeOrdinaryPhotoSteps} from './photo.mjs';
import {photoXYBBands} from './photo-bands.mjs';
import {admitOptions, admitPixels, fault, job} from './admit.mjs';
import {admitSampleFormat} from './admit-samples.mjs';
import {admitEffort} from './effort-level.mjs';
import {losslessSteps, nativeSteps} from './lossless.mjs';
import {photoCoefficientSteps} from './photo-dct.mjs';
import {photoXYBSteps, preferXYB} from './photo-xyb.mjs';
import {admitPhotoFilter} from './photo-job.mjs';
import {coefficientAnsSteps} from './coefficient-ans.mjs';
import {admitPhotoExtras, applyPhotoExtras} from './photo-extras.mjs';
import {shown} from './photo-shown.mjs';

export function* photoV6Producer(data, width, height, quality, gaborish = true, effort = 7) {
  const v6 = v6For(width, height);
  if (gaborish && effort <= 3) { yield 0; return complete(photoXYBSteps(data, width, height, quality, {...v6, fast: true, fastBand: true})); }
  if (gaborish) return yield* photoXYBBands(data, width, height, quality, {...v6, ...GABORISH});
  yield 0;
  return complete(photoXYBSteps(data, width, height, quality, v6));
}

export function encodeStillPhotoSteps(data, width, height, options = {}) {
  const {quality, colorSpace} = admitOptions(options, 90), effort = admitEffort(options);
  if (options.level !== undefined && options.level !== 5 && options.level !== 10) throw fault('JXL_INPUT', 'level: 5 or 10');
  const layout = {width, height, factor: 1, codedWidth: width, codedHeight: height};
  admitPixels(data, width, height, LIMITS);
  const samples = admitSampleFormat(data, options);
  if (options.orientation !== undefined && (!Number.isInteger(options.orientation) || options.orientation < 1 || options.orientation > 8))
    throw fault('JXL_INPUT', 'orientation: integer 1-8');
  admitPhotoFilter(options);
  if (quality === 100 && options.extraChannels !== undefined && (!Array.isArray(options.extraChannels) || options.extraChannels.length))
    throw fault('JXL_UNSUPPORTED', 'exact extraChannels: use jpegxl/format');
  const extras = admitPhotoExtras(data, layout, options);
  if (options.orientation !== undefined && options.orientation !== 1 && (quality >= 100 || !samples.native8))
    throw fault('JXL_UNSUPPORTED', 'orientation: 8-bit lossy sRGB only');
  if (!samples.native8 && quality < 100 && extras)
    throw fault('JXL_INPUT', 'transforms: 8-bit sRGB only');
  return job(steps(data, width, height, {quality, colorSpace, effort, samples, options, layout, extras}));
}

function* steps(data, width, height, call) {
  const {effort, options, extras, colorSpace, samples, quality} = call;
  const bytes = yield* stepsAt(data, width, height, call);
  if (effort < 3 || !samples.native8 || quality >= 100 || extras || options.orientation !== undefined || colorSpace !== 'srgb') return bytes;
  const lower = yield* steps(data, width, height, {...call, effort: effort >= 6 ? 5 : 2});
  return lower.length < bytes.length ? lower : bytes;
}

function* stepsAt(data, width, height, {quality, colorSpace, effort, samples, options, layout, extras}) {
  if (!samples.native8) return yield* nativeSteps(data, width, height, {quality, samples, effort});
  if (quality >= 100) return yield* losslessSteps(data, width, height, {colorSpace, fast: effort < 2});
  if (effort >= 4 && !extras && options.orientation === undefined && colorSpace === 'srgb' && preferXYB(data, width, height))
    return yield* encodeOrdinaryPhotoSteps(data, width, height, {quality, effort});
  const producer = colorSpace === 'srgb' && preferXYB(data, width, height) ? photoV6Producer(data, width, height, quality, true, effort) :
    photoCoefficientSteps(data, width, height, quality, colorSpace);
  const image = yield* part(producer, 0, 2);
  image.canvasWidth = width;
  image.canvasHeight = height;
  image.upsampling = 1;
  applyPhotoExtras(image, extras, layout, effort);
  image.orientation = options.orientation ?? 1;
  image.progression = null;
  image.noiseLut = null;
  image.authoredOrderPasses = null;
  image.progressiveOrders = null;
  return shown(yield* part(coefficientAnsSteps(image, effort), 1, 2), image);
}
