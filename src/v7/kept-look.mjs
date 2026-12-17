// SPDX-License-Identifier: MIT
import {exactAnswer} from '../effort-job.mjs';
import {EXACT, watchComposed} from '../photo-shown.mjs';
import {withAnnounced} from './measured-search.mjs';
import {selectedYCbCrRGBA, selectedYCbCrLinear} from '../photo-ycbcr-shown.mjs';
import {ssimulacra2, ssimulacra2Reference} from '../ssimulacra2.mjs';
import {cpuMeasure} from '../photo-measure.mjs';
import {reconstruct} from '../reconstruct.mjs';
import {materialize} from '../varblock-core.mjs';
import {rebuildable, rebuildPicture} from '../photo-rebuild.mjs';
import {bandedRGBA} from '../photo-reconstruct-bands.mjs';
import {linearFromRGBA} from '../ssimulacra2.mjs';
import {linearFromTransform, linearOfCodedBytes, codedBytesFromLinear, srgbView} from '../color-bytes.mjs';
import {admitSampleFormat, statedSpace} from '../admit-samples.mjs';
import {finitePlanes} from '../ssimulacra2-input.mjs';
import {captureLinearRGBA as toRGBA} from '../capture-kernels.mjs';
import {nativeRGBA} from '../photo-output.mjs';
import {SCORE_BAND_ROWS} from '../photo-band-storage.mjs';
import {wholePhotoTarget} from '../photo-whole-policy.mjs';
import {smallPicture, smallPictures} from '../photo-v6-settings.mjs';
import {askedLook, measuredLook, subFourShift} from '../photo-quality-table.mjs';
import {captureComposeOver} from '../capture-kernels.mjs';
import {P3_TRANSFORM} from '../color-transform.mjs';
import {drainPlain as drain} from './drain.mjs';
import {exactCodec} from './page-route.mjs';
import {MEASURED_EFFORT} from '../effort-level.mjs';
import {screenLike} from '../screen.mjs';
import {lookReference, lookReferenceLinear, prepareLook} from '../photo-look.mjs';
import {lookMetadata} from '../look-table.mjs';
import {knownIntentFacts} from './low-intent-quality.mjs';

export const takesLowScreen = ({data, width, height}, codec, hooks, intent) => codec.effort >= 2 && codec.effort < MEASURED_EFFORT &&
  codec.quality < 100 && intent !== undefined && !hooks.fit && !hooks.measureScreen &&
  (data instanceof Uint8Array || data instanceof Uint8ClampedArray) && (knownIntentFacts(data, width, height)?.screenLike ?? screenLike(data, width, height));
const LOW_SCREEN_SLOPE = 0.6, LOW_SCREEN_OVER = 1;
export async function lowScreenPicture(picture, codec, hooks, helpers, intent, selected, run) {
  let facts = null;
  const report = found => { facts = found; };
  const floor = keptFloor(intent, picture);
  const read = async (coding, runHooks) => {
    facts = null;
    const {bytes, image} = await keptShown(pool => run(coding, runHooks, report, pool), helpers, out => exactAnswer(out) || facts?.kept === 'pixels');
    const look = image ? await keptLook(picture, image, hooks.signal) : null;
    return {bytes, look, room: !Number.isFinite(look) ? null : look - floor, facts};
  };
  const first = await read(codec, hooks);
  if (exactAnswer(first.bytes) || first.facts?.kept === 'pixels' || first.room === null) { if (first.facts) selected?.(first.facts); return first.bytes; }
  const stand = ({bytes, look, facts: found}) => { selected?.({...found, kept: 'lossy', measurements: [{metric: 'ssimulacra2', score: look, floor, domain: 'encoder-reconstruction'}]}); return bytes; };
  if (first.room >= 0) return stand(first);
  const quality = Math.min(99.9, Math.round((codec.quality + Math.max(1, (0.3 - first.room) / LOW_SCREEN_SLOPE)) * 100) / 100);
  const again = await read({...codec, quality}, {...hooks, onProgress: undefined});
  const lossy = r => r.room !== null && !exactAnswer(r.bytes);
  const passes = lossy(again) && again.room >= 0;
  if (lossy(again) && (!passes || again.room > LOW_SCREEN_OVER) && again.room > first.room + 0.05) {
    const slope = (again.room - first.room) / (quality - codec.quality);
    const aim = Math.min(99.9, Math.max(codec.quality + 0.05, Math.round((codec.quality + (0.3 - first.room) / slope) * 100) / 100));
    if (Math.abs(aim - quality) > 0.1) {
      const third = await read({...codec, quality: aim}, {...hooks, onProgress: undefined});
      if (lossy(third) && third.room >= 0 && (!passes || third.bytes.length < again.bytes.length)) return stand(third);
    }
  }
  if (passes) return stand(again);
  return run(exactCodec(codec), hooks, selected);
}

const statedSmall = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? () => null : picture => {
  if (!picture || picture.icc !== undefined || picture.orientation !== undefined || picture.extraChannels !== undefined) return null;
  if (picture.colorEncoding === undefined && (picture.transferFunction === undefined || picture.transferFunction === 'srgb') &&
      (picture.colorSpace === undefined || picture.colorSpace === 'srgb')) return null;
  try { return statedSpace(admitSampleFormat(picture.data, picture)); } catch { return null; }
};
export const takesSmallPhoto = (picture, codec, hooks, intent) => {
  const {data, width, height, colorSpace = 'srgb', transferFunction, colorEncoding, icc} = picture;
  if (!(codec.effort >= 1 && codec.effort <= 3 && codec.quality < 100 && intent !== undefined && !hooks.fit && !hooks.measureScreen &&
      (data instanceof Uint8Array || data instanceof Uint8ClampedArray) && data.length === width * height * 4 && smallPicture(width, height) && opaque(data))) return false;
  if (colorSpace === 'srgb' && (transferFunction === undefined || transferFunction === 'srgb') && colorEncoding === undefined && icc === undefined) return !screenLike(data, width, height);
  const stated = statedSmall(picture);
  return !!stated && !screenLike(srgbView(data, width * height, stated.transform), width, height);
};
export const takesAlphaPhoto = ({data, width, height, colorSpace = 'srgb', colorEncoding, icc}, codec, hooks, intent) => 
  codec.effort === 5 && codec.quality < 100 && intent !== undefined && !hooks.fit && !hooks.measureScreen &&
  (data instanceof Uint8Array || data instanceof Uint8ClampedArray) && data.length === width * height * 4 && width >= 8 && height >= 8 &&
  colorSpace === 'srgb' && colorEncoding === undefined && icc === undefined && !opaque(data) && !screenLike(data, width, height);
export const lowAlphaPhoto = (picture, codec, hooks, helpers, intent, selected, run) => lowSmallPhoto(picture, codec, hooks, helpers, intent,
  selected, run, (image, signal) => alphaOneLook(picture, image, {space: 'srgb'}, signal), picture.width * picture.height <= ALPHA_HELD ? everyShown : smallestShown,
  keptFloor(intent, picture), Math.max(0.5, 0.9 + 0.02 * (codec.quality - 70)));
const ALPHA_HELD = 1 << 20;
function alphaOneLook({data, width, height}, image, color, signal) {
  if (image.parts) return null;
  const n = width * height, transform = color.transform;
  let outputs;
  if (transform) outputs = [codedBytesFromLinear(image.ycbcr ? selectedYCbCrLinear(image, color, signal) : reconstruct(materialize(image)), n, transform)];
  else if (image.ycbcr) outputs = [selectedYCbCrRGBA(image, color, signal), selectedYCbCrRGBA(image, color, signal, true)];
  else {
    const linear = reconstruct(materialize(image));
    outputs = [toRGBA(linear, width, height), nativeRGBA(linear, width, height)];
  }
  const over = (rgba, background) => {
    const out = Uint8Array.from(rgba);
    return captureComposeOver(out, rgba, width, height, background) ? out : null;
  };
  const looks = [];
  for (const background of [255, 0]) {
    const source = over(data, background);
    if (!source) return null;
    const reference = transform ? lookReferenceLinear(linearFromTransform(source, n, transform), width, height) : lookReference(source, width, height);
    try {
      for (const rgba of outputs) {
        if (rgba.length !== data.length) return null;
        const shown = Uint8Array.from(rgba);
        for (let at = 3; at < shown.length; at += 4) shown[at] = data[at];
        const composed = over(shown, background);
        if (!composed) return null;
        looks.push(transform ? reference.readLinear(linearFromTransform(composed, n, transform)) : reference.read(composed));
      }
    } finally { reference.release(); }
  }
  return looks.every(Number.isFinite) ? Math.min(...looks) : null;
}
const SMALL_STEPS = 4, SMALL_BACK = 2, SMALL_SLOPE = 0.6, SMALL_LEAST = 1;
export async function lowSmallPhoto(picture, codec, hooks, helpers, intent, selected, run, look = (image, signal) => smallLook(picture, image, signal),
  held = everyShown, floor = measuredLook(intent) + (smallPictures() && Math.min(picture.width, picture.height) < 57 && intent >= 0.7 - 1e-9 ? Math.min(0, subFourShift(askedLook(intent), Math.sqrt(picture.width * picture.height))) : 0), firstSlope = SMALL_SLOPE) {
  let facts = null;
  const report = found => { facts = found; };
  await prepareLook();
  const read = async (coding, runHooks) => {
    facts = null;
    const {bytes, image} = await keptShown(pool => run(coding, runHooks, report, pool), helpers, out => exactAnswer(out) || facts?.kept === 'pixels', held);
    const out = {bytes, look: image ? await look(image, hooks.signal) : null, quality: coding.quality, facts};
    return out;
  };
  const first = await read(codec, hooks);
  if (exactAnswer(first.bytes) || first.facts?.kept === 'pixels' || !Number.isFinite(first.look)) { if (first.facts) selected?.(first.facts); return first.bytes; }
  const stand = ({bytes, look, facts: found}) => { selected?.({...found, kept: 'lossy', measurements: [{...lookMetadata(), score: look, floor, domain: 'encoder-reconstruction'}]}); return bytes; };
  if (first.look >= floor) return stand(first);
  let last = first, slope = firstSlope;
  for (let step = 0; step < SMALL_STEPS && last.quality < 99.9; step++) {
    const quality = Math.min(99.9, Math.round((last.quality + Math.max(SMALL_LEAST, (floor + 0.3 - last.look) / slope)) * 100) / 100);
    const next = await read({...codec, quality}, {...hooks, onProgress: undefined});
    if (exactAnswer(next.bytes) || next.facts?.kept === 'pixels') break;
    if (!Number.isFinite(next.look)) { last = {...last, quality}; continue; }
    if (next.look >= floor) {
      let under = last, over = {...next, quality};
      for (let k = 0; k < SMALL_BACK && over.look - floor > LOW_SCREEN_OVER; k++) {
        const back = (over.look - under.look) / (over.quality - under.quality);
        const aim = Math.round((under.quality + (floor + 0.3 - under.look) / back) * 100) / 100;
        if (!(back > 0 && aim > under.quality + 0.05 && aim < over.quality - 0.1)) break;
        const between = await read({...codec, quality: aim}, {...hooks, onProgress: undefined});
        if (exactAnswer(between.bytes) || between.facts?.kept === 'pixels' || !Number.isFinite(between.look)) break;
        if (between.look >= floor && between.bytes.length <= over.bytes.length) over = between;
        else if (between.look < floor) under = between;
        else break;
      }
      return stand(over);
    }
    slope = Math.min(3, Math.max(0.1, (next.look - last.look) / (quality - last.quality)));
    last = next;
  }
  return run(exactCodec(codec), hooks, selected);
}
const opaque = data => { for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) return false; return true; };
function smallLook(picture, image, signal) {
  if (image.parts) return null;
  const {data, width, height} = picture, stated = statedSmall(picture);
  if (stated) {
    const n = width * height, tr = stated.transform;
    const coded = image.ycbcr ? selectedYCbCrLinear(image, {space: 'stated', transform: tr}, signal) : reconstruct(materialize(image));
    const reference = lookReferenceLinear(finitePlanes(linearFromTransform(data, n, tr)), width, height);
    try {
      const score = reference.readLinear(finitePlanes(linearOfCodedBytes(coded, n, tr)));
      return Number.isFinite(score) ? score : null;
    } finally { reference.release(); }
  }
  const color = {space: 'srgb'};
  const output = image.ycbcr
    ? selectedYCbCrRGBA(image, color, signal, true)
    : nativeRGBA(reconstruct(materialize(image)), width, height);
  const reference = lookReference(data, width, height);
  try {
    const score = reference.read(output);
    return Number.isFinite(score) ? score : null;
  } finally { reference.release(); }
}

export const smallestShown = () => {
  let held = null;
  const hold = (file, image) => { if (image && image !== EXACT && (!held || file.length <= held.file.length)) held = {file, image}; };
  return {seen: hold, composed: (file, parts) => hold(file, {parts}),
    of: bytes => { const image = held && sameFile(held.file, bytes) ? held.image : null; held = null; return image; }};
};
const everyShown = () => {
  let held = [];
  const hold = (file, image) => { if (image && image !== EXACT) held.push({file, image}); };
  return {seen: hold, composed: (file, parts) => hold(file, {parts}),
    of: bytes => { const image = held.findLast(h => sameFile(h.file, bytes))?.image ?? null; held = []; return image; }};
};
const sameFile = (a, b) => {
  if (a === b) return true;
  if (!b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
const withShown = (produce, shown) => {
  const stop = watchComposed(shown.composed);
  return withAnnounced(produce, shown.seen).finally(stop);
};
export const keptFloor = (intent, {width, height}) => smallPicture(width, height) ? wholePhotoTarget(0, intent, false, true, Math.min(width, height) < 57 && Math.sqrt(width * height)) : measuredLook(intent);
export async function keptShown(write, helpers, measured = () => false, held = smallestShown) {
  if (helpers) {
    const bytes = await write(helpers);
    if (measured(bytes)) return {bytes, image: null};
  }
  const shown = held(), bytes = await withShown(() => write(null), shown);
  return {bytes, image: shown.of(bytes)};
}

function composedLook(data, width, height, {base = null, crops = [], exact = null}, space, alpha, signal, arithmetic = 'binary64') {
  if (alpha || space !== 'srgb' || base && !base.ycbcr || crops.some(({image}) => !image.ycbcr)) return null;
  const color = {space: 'srgb'}, shown = base ? selectedYCbCrRGBA(base, color, signal) : Uint8Array.from(data);
  if (shown.length !== data.length) return null;
  for (const {image, x, y} of crops) {
    const rgba = selectedYCbCrRGBA(image, color, signal), w = image.width;
    if (x + w > width || y + image.height > height || rgba.length !== w * image.height * 4) return null;
    for (let row = 0; row < image.height; row++) shown.set(rgba.subarray(row * w * 4, (row + 1) * w * 4), ((y + row) * width + x) * 4);
  }
  if (exact) for (let i = 0; i < width * height; i++) if (exact[i]) shown.set(data.subarray(i * 4, i * 4 + 4), i * 4);
  for (let i = 3; i < shown.length; i += 4) shown[i] = 255;
  const reference = ssimulacra2Reference({rgba: data}, width, height, {immutable: true, arithmetic});
  try {
    const score = ssimulacra2(reference, {rgba: shown}, width, height, {arithmetic})?.score;
    return Number.isFinite(score) ? score : null;
  } finally { reference.release(); }
}
const WHOLE = Object.freeze({banded: false});
function wholeLooks(data, width, height, color, signal) {
  const n = width * height, tr = color.transform, f32x3 = () => [0, 1, 2].map(() => new Float32Array(n));
  const measure = cpuMeasure(data, width, height, {native: !tr, immutable: true, cacheBytes: 0,
    reference: tr ? () => finitePlanes(linearFromTransform(data, n, tr, f32x3())) : null,
    reconstruct: image => {
      if (!tr) return image.ycbcr ? linearFromRGBA(selectedYCbCrRGBA(image, color, signal), n) : reconstruct(materialize(image));
      if (image.ycbcr) return finitePlanes(linearOfCodedBytes(selectedYCbCrLinear(image, color, signal), n, tr, f32x3()));
      return finitePlanes(linearOfCodedBytes(rebuildable(image) ? rebuildPicture(image, {rgba: false, linear: true, views: true}).linear
        : reconstruct(materialize(image)), n, tr, f32x3()));
    },
    bandedRGBA: image => image.ycbcr ? selectedYCbCrRGBA(image, color, signal) : bandedRGBA(image, SCORE_BAND_ROWS),
    rgbaOutputs: (image, output) => (image.ycbcr ? [selectedYCbCrRGBA(image, color, signal), selectedYCbCrRGBA(image, color, signal, true)]
      : [toRGBA(output.linear, width, height), nativeRGBA(output.linear, width, height)]).map((rgba, k) => ({kind: k ? 'native' : 'package', rgba})),
  });
  return {measure: (image, want) => measure(image, want), destroy: () => measure.destroy()};
}
export const keptMetric = ({data}) => {
  if (data instanceof Uint8Array || data instanceof Uint8ClampedArray) for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) return lookMetadata();
  return {metric: 'ssimulacra2'};
};
export const keptLook = (picture, image, signal, arithmetic) => drain(keptLookSteps(picture, image, signal, arithmetic), {signal});
export function* keptLookSteps({data, width, height, colorSpace: space = 'srgb', colorEncoding, icc}, image, signal, arithmetic = 'binary64') {
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || data.length !== width * height * 4 ||
      colorEncoding !== undefined || icc !== undefined || space !== 'srgb' && space !== 'display-p3') return null;
  let alpha = false;
  for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) { alpha = true; break; }
  if (image.parts) return composedLook(data, width, height, image.parts, space, alpha, signal, arithmetic);
  const color = {space, ...(space === 'display-p3' && {transform: P3_TRANSFORM})};
  if (alpha) return alphaOneLook({data, width, height}, image, color, signal);
  const meter = wholeLooks(data, width, height, color, signal);
  try {
    let scores = meter.measure(image, {ssimulacra2: true, butteraugli: false, ...(arithmetic === 'libjxl' && {exact: true, arithmetic})});
    if (typeof scores?.next === 'function') scores = yield* scores;
    return Number.isFinite(scores?.ssimulacra2) ? scores.ssimulacra2 : null;
  } finally { meter.destroy(); }
}
