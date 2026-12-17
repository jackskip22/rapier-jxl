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
import {varDCTSteps} from './vardct.mjs';
import {strategyCoefficientSteps, admitStrategyOptions, TRANSFORMS} from './vardct-strategies.mjs';
import {buildAnsCoding, writeModularAnsHistograms} from './ans.mjs';
import {progressivePasses, progressiveOrders} from './vardct-progressive.mjs';
import {admitNoise, photonNoise} from './noise.mjs';
import {photoCoefficientSteps} from './photo-dct.mjs';
import {photoXYBSteps, preferXYB} from './photo-xyb.mjs';
import {admitPhotoFilter} from './photo-job.mjs';
import {coefficientAnsSteps} from './coefficient-ans.mjs';
import {admitLFFrames, lfFrameSteps, prependLFFrames} from './lf-frames.mjs';
import {cropPhotoCanvas, photoLevelContainer} from './photo-crop.mjs';
import {readImageHeader} from './framing.mjs';
import {quantParamCoding} from './quantization-params.mjs';
import {prepareCoefficientOrders, COEFFICIENT_ORDER_BUCKETS} from './coefficient-orders.mjs';
import {admitPhotoLayout, padPhotoLayout, applyPhotoLayout} from './photo-layout.mjs';
import {admitPhotoExtras, applyPhotoExtras} from './photo-extras.mjs';
import {channelPowers} from './planar-input.mjs';
import {encodeChannelsSteps} from './channels.mjs';
import {shown} from './photo-shown.mjs';

export {TRANSFORMS, photonNoise, COEFFICIENT_ORDER_BUCKETS};
export {LIMITS};

function exactPhotoExtraSteps(data, width, height, options, samples) {
  if (!Array.isArray(options.extraChannels)) throw fault('JXL_INPUT', 'extraChannels: array');
  const source = data instanceof Float32Array ? new Uint32Array(data.buffer, data.byteOffset, data.length) : data;
  const count = width * height, colorCount = samples.colorChannels ?? 3;
  const color = Array.from({length: colorCount}, (_, c) => source.constructor.from({length: count}, (_, i) => source[i * 4 + c]));
  const opaque = samples.exponentBits ? samples.bitDepth === 32 ? 0x3f800000 : 0x3c00 : channelPowers[samples.bitDepth] - 1;
  let alpha = false;
  for (let i = 3; i < source.length; i += 4) if (source[i] !== opaque) { alpha = true; break; }
  const extraChannels = options.extraChannels.slice();
  if (alpha) extraChannels.unshift({...Object.fromEntries([['type', 'alpha']]), data: source.constructor.from({length: count}, (_, i) => source[i * 4 + 3]),
    bitDepth: samples.bitDepth, sampleFormat: samples.sampleFormat, exponentBits: samples.exponentBits,
    alphaPremultiplied: samples.alphaPremultiplied});
  return encodeChannelsSteps({width, height, color, extraChannels}, {quality: 100,
    bitDepth: samples.bitDepth, sampleFormat: samples.sampleFormat, exponentBits: samples.exponentBits,
    colorSpace: options.icc === undefined ? samples.colorSpace : undefined,
    transferFunction: options.icc === undefined ? samples.transferFunction : undefined,
    intensityTarget: samples.intensityTarget, icc: options.icc, iccCompression: options.iccCompression,
    level: options.level, orientation: options.orientation, ...(options.extraChannels.some(c => c?.tolerance > 0) && {effort: options.effort})});
}

export function admitFeatures(options, width, height, quality) {
  if (options.level !== undefined && options.level !== 5 && options.level !== 10) throw fault('JXL_INPUT', 'level: 5 or 10');
  admitPhotoLayout(width, height, options, quality);
  const progression = progressivePasses(options.progressive);
  admitNoise(options.noise, width, height); admitLFFrames(options.lfFrames);
  prepareCoefficientOrders(options.coefficientOrders, progression?.count || 1); admitStrategyOptions(options);
}
export function encodePhoto(data, width, height, options) { return complete(encodePhotoSteps(data, width, height, options)); }
export function encodePhotoSteps(data, width, height, options = {}) {
  const {quality, colorSpace} = admitOptions(options, 90), effort = admitEffort(options);
  if (options.level !== undefined && options.level !== 5 && options.level !== 10) throw fault('JXL_INPUT', 'level: 5 or 10');
  const layout = admitPhotoLayout(width, height, options, quality);
  admitPixels(data, layout.codedWidth, layout.codedHeight, LIMITS);
  const samples = admitSampleFormat(data, options), progression = progressivePasses(options.progressive);
  const noiseLut = admitNoise(options.noise, width, height), lfLevels = admitLFFrames(options.lfFrames);
  const authoredOrderPasses = prepareCoefficientOrders(options.coefficientOrders, progression?.count || 1);
  const strategyOptions = admitStrategyOptions(options), filter = admitPhotoFilter(options);
  if (quality === 100 && options.extraChannels !== undefined && (!Array.isArray(options.extraChannels) || options.extraChannels.length)) {
    return exactPhotoExtraSteps(data, width, height, options, samples);
  }
  const extras = admitPhotoExtras(data, layout, options);
  if (options.orientation !== undefined && options.orientation !== 1 && (quality >= 100 || !samples.native8))
    throw fault('JXL_UNSUPPORTED', 'orientation: 8-bit lossy sRGB only');
  if (!samples.native8 && quality < 100 && (strategyOptions.variable || progression || noiseLut || lfLevels || authoredOrderPasses || extras || layout.factor !== 1 || layout.colorTransform))
    throw fault('JXL_INPUT', 'transforms: 8-bit sRGB only');
  if (quality < 100 && lfLevels) {
    if (colorSpace !== 'srgb') throw fault('JXL_INPUT', 'lfFrames: sRGB only');
  }
  return job(steps(data, layout.codedWidth, layout.codedHeight, {quality, colorSpace, effort, samples, options, progression, noiseLut, strategyOptions, filter, lfLevels, authoredOrderPasses, layout, extras}));
}

function* photoV6Producer(data, width, height, quality, gaborish = true, effort = 7) {
  const v6 = v6For(width, height);
  if (gaborish && effort <= 3) { yield 0; return complete(photoXYBSteps(data, width, height, quality, {...v6, fast: true, fastBand: true})); }
  if (gaborish) return yield* photoXYBBands(data, width, height, quality, {...v6, ...GABORISH});
  yield 0;
  return complete(photoXYBSteps(data, width, height, quality, v6));
}

function* steps(data, width, height, call) {
  const {effort, strategyOptions, layout, options, extras, progression, noiseLut, lfLevels, authoredOrderPasses, colorSpace, samples, quality} = call;
  const stream = yield* stepsAt(data, width, height, call), bytes = options.level === 10 && stream[0] === 255 ? photoLevelContainer(stream, 10) : stream;
  if (effort < 3 || !samples.native8 || quality >= 100 || strategyOptions.variable || layout.factor !== 1 || layout.colorTransform || layout.xybTransform ||
    extras || progression || noiseLut || lfLevels || authoredOrderPasses || options.orientation !== undefined || colorSpace !== 'srgb') return bytes;
  const lower = yield* steps(data, width, height, {...call, effort: effort >= 6 ? 5 : 2});
  return lower.length < bytes.length ? lower : bytes;
}

function* stepsAt(data, width, height, {quality, colorSpace, effort, samples, options, progression, noiseLut, strategyOptions, filter, lfLevels, authoredOrderPasses, layout, extras}) {
  if (!samples.native8) return yield* nativeSteps(data, width, height, {quality, samples, effort});
  if (quality >= 100) return yield* losslessSteps(data, width, height, {colorSpace, fast: effort < 2});
  const padded = padPhotoLayout(data, width, height, layout, noiseLut);
  if (padded) ({data, width, height} = padded);
  const variable = strategyOptions.variable;
  const ordinary = !variable && effort >= 4 && !padded && layout.factor === 1 && !layout.colorTransform && !layout.xybTransform && !extras &&
    !progression && !noiseLut && !lfLevels && !authoredOrderPasses && options.orientation === undefined && colorSpace === 'srgb' &&
    preferXYB(data, width, height);
  if (ordinary) return yield* encodeOrdinaryPhotoSteps(data, width, height, {quality, effort});
  let frames;
  const finish = bytes => {
    if (frames) bytes = prependLFFrames(bytes, frames);
    if (variable && bytes[0] === 255 && !readImageHeader(bytes).modular16) bytes = photoLevelContainer(bytes, 10);
    return padded ? cropPhotoCanvas(bytes, layout.width, layout.height) : bytes;
  };
  const done = (bytes, shows) => shown(finish(bytes), padded || frames ? null : shows);
  const producer = variable ? strategyCoefficientSteps(data, width, height, quality, colorSpace, options, strategyOptions) :
    colorSpace === 'srgb' && (lfLevels || noiseLut || preferXYB(data, width, height)) ? photoV6Producer(data, width, height, quality, !lfLevels && !noiseLut, effort) :
    photoCoefficientSteps(data, width, height, quality, colorSpace);
  const image = yield* part(producer, 0, lfLevels ? 3 : 2);
  applyPhotoLayout(image, layout, !!padded);
  applyPhotoExtras(image, extras, layout, effort);
  image.orientation = options.orientation ?? 1;
  image.progression = progression;
  image.noiseLut = noiseLut;
  image.authoredOrderPasses = authoredOrderPasses;
  image.progressiveOrders = authoredOrderPasses ? null : progressiveOrders(progression);
  frames = lfLevels && (yield* part(lfFrameSteps(image, lfLevels), 1, 3));
  if (!variable) {
    return done(yield* part(coefficientAnsSteps(image, effort), lfLevels ? 2 : 1, lfLevels ? 3 : 2), image);
  }
  const shared = {}, plan = effort >= 3 ? {clusters: {maxClusters: 32, newClusterCost: 160}} : {};
  if (image.wideCoefficients) return done(yield* part(varDCTSteps(image, {...plan, coding: quantParamCoding}, shared), lfLevels ? 2 : 1, lfLevels ? 3 : 2), image);
  if (effort < 2) return done(yield* part(varDCTSteps(image, plan, shared), lfLevels ? 2 : 1, lfLevels ? 3 : 2), image);
  const prefix = yield* part(varDCTSteps(image, plan, shared), lfLevels ? 4 : 2, lfLevels ? 6 : 4), searchAt = lfLevels ? 5 / 6 : .75;
  if (yield searchAt) return done(prefix, image);
  try {
    const candidate = varDCTSteps(image, {...plan, coding: buildAnsCoding, modularAns: writeModularAnsHistograms}, shared);
    let step;
    while (!(step = candidate.next()).done) if ((yield searchAt + step.value * (1 - searchAt)) && step.value < 1) {
      candidate.return(); return done(prefix, image);
    }
    return done(step.value.length < prefix.length ? step.value : prefix, image);
  } catch (error) {
    if (error.code !== 'JXL_SIZE') throw error;
    return done(prefix, image);
  }
}
