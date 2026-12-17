// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';
import {complete, part, scaled} from './bits.mjs';
import {transformDCT8, dct8Basis} from './photo-dct.mjs';
import {photoXYBSteps, FAST_RANGE, XYB_TABLES} from './photo-xyb.mjs';
import {photoXYBBands, photoFastBands, photoFastImage} from './photo-bands.mjs';
import {offloading} from './offload.mjs';
import {photoSplitSteps, photoSplitCandidates, splitRoute, encodeSplit} from './photo-split.mjs';
import {coefficientAnsSteps, fastBudgets, fastSmallSteps} from './coefficient-ans.mjs';
import {SPLIT_HOOKS} from './split-hooks.mjs';
import {stage, unit} from './step-journal.mjs';
import {e13Smooth} from './photo-quality-table.mjs';
import {V6, v6For, smallPicture, GABORISH, UPLOAD_PICTURE, UPLOAD_FLAT_PICTURE, uploadFlat, uploadGrain, grainOf, uploadBandPicture, profiledUploadPicture, blockSearchOptions, v6Trace} from './photo-v6-settings.mjs';
import {admitV6Memory, prepareV6, v6Options, recycleBandPlanes, gaborishRows, photoV6Image, v6Image} from './photo-v6-planes.mjs';

export {V6, GABORISH, UPLOAD_PICTURE, UPLOAD_FLAT_PICTURE, blockSearchOptions, v6Trace,
  admitV6Memory, prepareV6, v6Options, recycleBandPlanes, gaborishRows, photoV6Image, v6Image};

const effortOne = (width, height, quality, effort, screen) => effort === 1 && quality < 100 && !screen && splitRoute(width, height);

function* bandsThenCoefficients(bands, encode) {
  let step, reply, coefficients = null, first = null, next;
  try {
    while (!(step = bands.next(reply)).done) {
      reply = undefined;
      if (step.value?.offload === 'image') {
        coefficients = encode(step.value.image); first = coefficients.next();
        if (!first.done && first.value?.offload === 'prefetch') { yield {...first.value, after: step.value.bands, at: () => 0}; first = null; }
        continue;
      }
      reply = yield scaled(step.value, done => done / 2);
    }
    const image = step.value;
    yield {offload: 'placed', image, at: () => 0.5};
    coefficients ??= encode(image);
    next = first ?? coefficients.next();
    while (!next.done) next = coefficients.next(yield scaled(next.value, done => 0.5 + done / 2));
    return next.value;
  } finally {
    if (!step?.done) bands.return?.();
    if (coefficients && !next?.done && !first?.done) coefficients.return?.();
  }
}

const SMALL_LADDER = 512 * 512;
export const photoV6Steps = (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)
  ? (data, width, height, quality, effort, encodeCoefficients, search, color, gpu, memory, screen = false, both = false) =>
      pictureSteps(data, width, height, quality, color ? Math.min(effort, 8) : effort, encodeCoefficients, color ? undefined : search, color, gpu, memory, screen, false, false, both)
  : function* photoV6Steps(data, width, height, quality, effort, encodeCoefficients, search, color, gpu, memory, screen = false, both = false) {
  const blocks8 = !screen && effort >= 8 && quality < 100 && width >= 128 && height >= 128 && encodeCoefficients.splits;
  if (effort <= 3 || color && !blocks8) return yield* pictureSteps(data, width, height, quality, color ? Math.min(effort, 8) : effort, encodeCoefficients, color ? undefined : search, color, gpu, memory, screen, false, false, both);
  if (color) search = undefined;
  let hurry = false;
  function* share(steps, from, to) {
    let step, reply;
    try { while (!(step = steps.next(reply)).done) {
      const value = step.value;
      reply = yield typeof value === 'number' ? from + value * (to - from) : value;
      if (typeof value === 'number' && reply) hurry = true;
    } } finally { if (!step?.done) steps.return?.(); }
    return step.value;
  }
  if (!screen && (effort === 4 || effort === 5 || effort === 6 || effort === 7) && quality < 100 && width >= 128 && height >= 128 && encodeCoefficients.splits) {
    const bytes = yield* share(pictureSteps(data, width, height, quality, effort, encodeCoefficients, search, color, gpu, memory, screen, true, false, both), 0, 1);
    if (!hurry && bytes) return bytes;
    const late = yield* share(pictureSteps(data, width, height, quality, 1, encodeCoefficients, undefined, color, undefined, memory, screen), 1, 1);
    return bytes && bytes.length < late.length ? bytes : late;
  }
  const below = effort === 8 ? 1 : 0.85;
  function* written(made) {
    const {full} = made;
    made.full = null;
    let best = full, image = full?.image;
    if (full?.write) { v6Trace('write the full picture'); best = yield* share(full.write(), 0.8 * below, below); }
    v6Trace(`written (picture ${best?.length ?? 0} B)`);
    return best ? {bytes: best, image} : null;
  }
  if (blocks8) {
    let pair = {};
    const picture = (e, deferred = true) => pictureSteps(data, width, height, quality, e, encodeCoefficients, search, color, gpu, memory, screen, true, deferred, both, pair);
    let made;
    if (gpu) { made = yield* overlapped(picture(8, 'prelearn'), below); hurry ||= made.hurry; }
    else {
      made = {full: yield* share(picture(8), 0, 0.8 * below)};
      v6Trace('full picture done');
    }
    pair = null;
    const floor7 = hurry ? null : yield* written(made);
    made = null;
    const six = !hurry && floor7 && width * height < SMALL_LADDER ? yield* share(photoV6Steps(data, width, height, quality, 7, encodeCoefficients, undefined, color, undefined, memory, screen, both), below, below) : null;
    const least = bytes => six && six.length < bytes.length ? six : bytes;
    if (!hurry && floor7 && (effort === 8 || !search)) return least(floor7.bytes);
    if (!hurry && floor7) {
      const wantPlanes = width * height <= 2048 * 2048 && !color?.transform;
      const prepared = prepareV6(data, width, height, color, memory, {banded: !wantPlanes});
      const found = yield* share(search(prepared, () => photoV6Image(prepared, quality, true), quality, effort - 1, floor7, gpu), below, 1);
      return least(found && found.length < floor7.bytes.length ? found : floor7.bytes);
    }
    const best = floor7?.bytes ?? null;
    v6Trace('hurried: effort 1');
    const late = yield* share(pictureSteps(data, width, height, quality, 1, encodeCoefficients, undefined, color, undefined, memory, screen), 1, 1);
    return best && best.length < late.length ? best : late;
  }
  v6Trace('floor');
  const floor = yield* share(pictureSteps(data, width, height, quality, 1, encodeCoefficients, undefined, color, undefined, memory, screen), 0, 0.1);
  v6Trace('floor done');
  if (hurry) return floor;
  const bytes = yield* share(pictureSteps(data, width, height, quality, effort, encodeCoefficients, search, color, gpu, memory, screen, true, false, both), 0.1, 1);
  v6Trace('full picture done');
  return bytes && bytes.length < floor.length ? bytes : floor;
};

export function idleWork(steps) {
  let resolve;
  const work = {done: false, value: undefined, finished: new Promise(r => { resolve = r; }),
    step() { if (work.done) return; const s = steps.next(); if (s.done) { work.done = true; work.value = s.value; resolve(s.value); } },
    run() { while (!work.done) work.step(); return work.value; }};
  return work;
}
const nextTurn = () => new Promise(resolve => {
  if (typeof MessageChannel === 'function') try {
    const {port1, port2} = new MessageChannel();
    port1.onmessage = () => { port1.close(); port2.close(); resolve(null); };
    port2.postMessage(0); return;
  } catch {}
  setTimeout(() => resolve(null), 0);
});
const overlapped = (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ? null : function* overlapped(it, scale = 1) {
  let shown = 0, hurry = false, reply, pending = null, done = false, val = null;
  const bg = [];
  try {
    for (;;) {
      while (!hurry && !done && !pending) {
        const step = it.next(reply); reply = undefined;
        if (step.done) { done = true; val = step.value; break; }
        const v = step.value;
        if (typeof v === 'number') { shown = Math.max(shown, v * 0.8 * scale); if (yield shown) { hurry = true; break; } }
        else if (v?.gpu && v.later) reply = yield v;
        else if (v?.idle) { if (!v.idle.done) bg.push(v.idle); }
        else if (v?.await !== undefined) { if (typeof v.await?.then === 'function') pending = v.await; else reply = v.await; }
        else if (v?.gpu) { const s = yield {gpu: v.gpu, later: true}; if (typeof s?.then === 'function') pending = s; else reply = s; }
        else reply = yield v;
      }
      if (hurry || done) return {full: val, hurry};
      const tagged = pending.then(v => [1, v]);
      let first = null;
      for (let w; !first && (w = bg.find(x => !x.done));) { w.step(); first = yield {await: Promise.race([tagged, nextTurn()])}; }
      reply = (first ?? (yield {await: tagged}))[1]; pending = null;
    }
  } finally { if (!done) try { it.return?.(); } catch {} }
};

function* uploadPictureSteps(data, width, height, quality, effort) {
  const [flat, grain] = yield* unit('upload-facts', () => { const flat = uploadFlat(data, width, height); return [flat, !flat && uploadGrain(data, width, height, effort)]; });
  return uploadBandPicture(flat, grain, quality);
}

function* pictureSteps(data, width, height, quality, effort, encodeCoefficients, search, color, gpu, memory, screen = false, floored = false, deferred = false, both = true, pair = null) {
  if (effort <= 5 && !color && !screen && quality < 100 && smallPicture(width, height)) {
    const budgets = fastBudgets(effort, false, width * height);
    if (splitRoute(width, height)) return yield* photoSplitCandidates(data, width, height, quality, budgets, {screen: false});
    if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) admitV6Memory(data, width, height, memory);
    const image = photoFastImage(data, width, height, quality, v6For(width, height), {fastBand: true});
    return yield* fastSmallSteps(image, effort, {hurried: false}, true);
  }
  if (effort <= 3 && !color) {
    const smoothDc = e13Smooth(), gaborish = quality < 100 && !screen;
    const basePic = gaborish && (yield* uploadPictureSteps(data, width, height, quality, effort)), flat = basePic === UPLOAD_FLAT_PICTURE, grain = grainOf(basePic?.uploadGrain);
    const picture = basePic && smoothDc ? {...basePic, smoothDc: true} : basePic;
    if (quality < 100 && splitRoute(width, height) && (encodeCoefficients.splits || effort === 1)) {
      const bytes = yield {split: {pixels: width * height, run: (helpers, options) =>
        encodeSplit(data, width, height, quality, helpers, {...options, gaborish, uploadFlat: flat, grain, smoothDc})}};
      if (bytes) return bytes;
      if (gaborish && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) admitV6Memory(data, width, height, memory);
      return yield* photoSplitSteps(data, width, height, quality, {gaborish, uploadFlat: flat, grain, smoothDc});
    }
    if (gaborish) {
      if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) admitV6Memory(data, width, height, memory);
      if ((!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && offloading())) return yield* bandsThenCoefficients(photoXYBBands(data, width, height, quality, picture, {}), image => encodeCoefficients(image, 3));
      const image = yield* part(photoXYBBands(data, width, height, quality, picture), 0, 2);
      return yield* part(encodeCoefficients(image, 3), 1, 2);
    }
    const fastPic = {...v6For(width, height), fast: true, ...(screen ? {calibrationRow: 'screen'} : {fastBand: true}), ...(smoothDc && {smoothDc: true})};
    const image = (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && offloading()) && !screen ? yield* part(photoFastBands(data, width, height, quality, fastPic), 0, 2)
      : complete(photoXYBSteps(data, width, height, quality, fastPic));
    const coded = encodeCoefficients(image, effort);
    return yield* ((!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && offloading()) ? part(coded, 1, 2) : coded);
  }
  if (effort <= 3 && color?.transform && !color.transform.gray) {
    if (smallPicture(width, height)) {
      if (quality < 100 && splitRoute(width, height)) {
        try { return yield* photoSplitCandidates(data, width, height, quality, [], {color, screen: false}); } catch (error) { if (error !== FAST_RANGE) throw error; }
      }
      if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) admitV6Memory(data, width, height, memory);
      const image = photoFastImage(data, width, height, quality, v6For(width, height), {color, fallback: false});
      if (image) return yield* (effortOne(width, height, quality, effort, false) ? coefficientAnsSteps(image, 2) : encodeCoefficients(image, effort));
    } else if (quality < 100 && !screen && splitRoute(width, height) && (encodeCoefficients.splits || effort === 1)) {
      const smoothDc = e13Smooth(), picture = yield* uploadPictureSteps(data, width, height, quality, effort);
      const flat = picture === UPLOAD_FLAT_PICTURE, grain = grainOf(picture?.uploadGrain);
      if (effort === 1) {
        const bytes = yield {split: {pixels: width * height, run: (helpers, options) =>
          encodeSplit(data, width, height, quality, helpers, {...options, gaborish: true, color, screen: false, uploadFlat: flat, grain, smoothDc})}};
        if (bytes) return bytes;
      }
      if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) admitV6Memory(data, width, height, memory);
      return yield* photoSplitSteps(data, width, height, quality, {gaborish: true, color, screen: false, uploadFlat: flat, grain, smoothDc});
    }
  }
  const blockDesign = (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ? null : screen ? (effort >= 8 ? 'full' : null) : effort === 6 || effort === 7 ? 'fast' : effort === 8 ? 'full' : null;
  const perceptualBlocks = blockDesign !== null && quality < 100 && width >= 128 && height >= 128 &&
    (!color || color.space || color.transform && !color.transform.gray);
  if (perceptualBlocks && !encodeCoefficients.blocks) throw fault('JXL_INTERNAL', 'photo-v6:blocks');
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && (effort === 4 || effort === 5) && quality < 100 && !screen && color?.transform && !color.transform.gray && smallPicture(width, height)) {
    if (splitRoute(width, height)) {
      try { return yield* photoSplitCandidates(data, width, height, quality, fastBudgets(effort, false, width * height), {color, screen: false}); } catch (error) { if (error !== FAST_RANGE) throw error; }
    }
    admitV6Memory(data, width, height, memory);
    const image = photoFastImage(data, width, height, quality, v6For(width, height), {color});
    return yield* fastSmallSteps(image, effort, {hurried: false}, true);
  }
  const commonUpload = (effort <= 5 && (effort >= 4 || !!color)) && quality < 100 && !screen && (!color || color.transform && !color.transform.gray);
  const picture = commonUpload && (yield* uploadPictureSteps(data, width, height, quality, effort));
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && gpu && effort <= 7 && !color && !screen && !perceptualBlocks && !commonUpload) {
    const image = yield {gpu: {kind: 'v6image', data, width, height, quality, options: {...v6For(width, height), ...GABORISH}, lib: {complete, photoXYBSteps, transformDCT8, dct8Basis, xyb: XYB_TABLES}}};
    if (image) return yield* encodeCoefficients(image, effort);
  }
  if (perceptualBlocks) return yield* encodeCoefficients.blocks({data, width, height, quality, effort, encodeCoefficients, color, gpu, memory, screen, floored, blockDesign, deferred, both, pair});
  if ((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || effort <= 7 || !search || width < 8 || height < 8) {
    if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && (effort === 4 || effort === 5) && !color && !screen && quality < 100 && width * height > 512 * 512 && encodeCoefficients.splits && SPLIT_HOOKS.ladder) {
      const bytes = yield {split: {pixels: width * height, run: (leased, options) => SPLIT_HOOKS.ladder(data, width, height, quality, leased, {...options, effort, uploadFlat: picture === UPLOAD_FLAT_PICTURE, grain: grainOf(picture?.uploadGrain)})}};
      if (bytes) return bytes;
    }
    if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) admitV6Memory(data, width, height, memory);
    const options = picture && color ? {...profiledUploadPicture(width, height, picture, color), ...(e13Smooth() && {smoothDc: true})}
      : picture || {...v6For(width, height), ...GABORISH, ...color};
    const write = image => effortOne(width, height, quality, effort, screen) ? coefficientAnsSteps(image, 2) : encodeCoefficients(image, effort);
    if ((!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && offloading())) return yield* bandsThenCoefficients(photoXYBBands(data, width, height, quality, options, color || {}), write);
    const image = yield* part(stage('floor-picture', () => photoXYBBands(data, width, height, quality, options)), 0, 2);
    return yield* part(write(image), 1, 2);
  }
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) {
    const wantPlanes = width >= 128 && height >= 128 && width * height <= 2048 * 2048 && !color?.transform && effort >= 9;
    const prepared = prepareV6(data, width, height, color, memory, {banded: !wantPlanes});
    return yield* search(prepared, () => photoV6Image(prepared, quality, true), quality, effort >= 9 ? effort - 1 : effort, null, gpu);
  }
}
