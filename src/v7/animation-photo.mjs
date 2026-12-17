// SPDX-License-Identifier: MIT
import {admitAnimation, ANIMATION_OBSERVER, ANIMATION_FORM, ANIMATION_DIFFS, ANIMATION_FLOOR, ANIMATION_PLAIN, ANIMATION_SHEET_ONLY, exactFiles, unprovedFrames, additiveFiles, additiveBytes} from '../animation-frames.mjs';
import {WINDOW_BYTES} from './frame-source.mjs';
import {displayedAnimationFrames} from '../animation-timeline.mjs';
import {ordinaryStillReader} from './ordinary-still-policy.mjs';
import {described} from './describe.mjs';
import {check} from './primitives.mjs';
import {measuredAnimation, checkedFile, rebuildInSpace} from './animation-search.mjs';
import {pictureMeasure} from '../photo-picture-measure.mjs';
import {nativeRGBA, nativeGammaRGBA} from '../photo-output.mjs';
import {askedLook, measuredLook, smallPicture, animOpt} from '../photo-quality-table.mjs';
import {measuredTarget, djxlResidual} from '../photo-browser-margin.mjs';
import {MEASURED_EFFORT} from '../effort-level.mjs';
import {coeffLookSettle} from '../photo-dct.mjs';
import {uploadFlat, uploadGrain, uploadBandPicture} from '../photo-v6-settings.mjs';
import {screenLike} from '../screen-samples.mjs';
import {prepareKernels} from '../kernels.mjs';
import {inspectPixels} from '../lossless.mjs';

const LADDER = 3;
import {pagePicture, pageWithoutPhotograph} from './page-route.mjs';
import {screenPhotoRegions} from '../screen-photo-regions.mjs';
import {unchangedShare, alphaAny} from '../animation-diff.mjs';

const SCENE_KEPT = 0.5;
function pageScene(frames, {width, height, colorSpace}, codec) {
  const settings = {...codec, quality: Math.min(codec.quality, 99), colorSpace};
  return frames.some(({data}, k) => (k === 0 || unchangedShare(frames[k - 1].data, data, width, [0, 0, width, height]) < SCENE_KEPT &&
    pageWithoutPhotograph(data, width, height)) && pagePicture(data, width, height, settings) && !screenPhotoRegions(data, width, height).length);
}

export async function animationPhoto(animation, settings, encodeAt, {signal, maxPixels, onProgress} = {}) {
  const {qualityIntent, ...codec} = settings;
  const diffs = new WeakMap();
  if (!codec[ANIMATION_PLAIN] && codec.effort >= 8 && codec.quality < 100) {
    const planes = additiveBytes(animation.width, animation.height);
    if (planes > WINDOW_BYTES / 2 || animation.frames.length * animation.width * animation.height * 4 + planes > WINDOW_BYTES) codec[ANIMATION_PLAIN] = true;
  }
  const encode = (quality, progress = onProgress, probe = false, prepare, keep, plain = false, effort = codec.effort, sheetOnly = false) => encodeAt({...codec, effort, quality, [ANIMATION_DIFFS]: diffs,
    ...(probe && {probe}), ...(prepare && {[ANIMATION_OBSERVER]: prepare}), ...(keep && {[ANIMATION_FLOOR]: keep}), ...(plain && {[ANIMATION_PLAIN]: true}), ...(sheetOnly && {[ANIMATION_SHEET_ONLY]: true})}, progress);
  const fixed = async (quality, keep) => {
    const bytes = await encode(quality, onProgress, false, undefined, keep); check(signal);
    const exact = quality === 100 || exactFiles.has(bytes);
    const nativeSdr = !codec.icc && !codec.colorEncoding && (codec.transferFunction ?? 'srgb') === 'srgb' &&
      (codec.bitDepth ?? 8) === 8 && (codec.sampleFormat ?? 'uint') === 'uint';
    const measurements = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && animOpt() && nativeSdr && qualityIntent !== undefined && qualityIntent > 0.92 + 1e-9 &&
      codec.effort < MEASURED_EFFORT && !exact && !smallPicture(animation.width, animation.height)
      ? [{metric: 'ssimulacra2', domain: 'predicted', floor: measuredLook(qualityIntent)}] : [];
    return {bytes, quality, exact, measurements,
      ...(unprovedFrames.has(bytes) && {unproved: unprovedFrames.get(bytes)})};
  };
  check(signal);
  if (qualityIntent === undefined) return fixed(codec.quality);
  admitAnimation(animation, codec);
  if (codec[ANIMATION_FORM]?.page !== false && pageScene(displayedAnimationFrames(animation), animation, codec)) return fixed(100);
  const opt = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && animOpt();
  const floor = opt && !smallPicture(animation.width, animation.height) ? measuredLook(qualityIntent) : askedLook(qualityIntent);
  const look = measuredTarget(floor), target = opt && floor > 86 ? floor + 0.045 : look + djxlResidual(look, animation.width * animation.height);
  const keep = frameFloor(animation, target, {signal, maxPixels});
  let cachedSettle;
  if (codec.effort >= MEASURED_EFFORT && animation.width >= 8 && animation.height >= 8) {
    const search = coder => measuredAnimation(animation, {ssimulacra2: target}, coder, {start: codec.quality, signal, onProgress, maxPixels});
    let answer = await search(encode);
    if (answer && additiveFiles.has(answer.bytes)) {
      const plain = await search((quality, progress, probe, prepare) => encode(quality, progress, probe, prepare, undefined, true));
      if (plain && plain.bytes.length < answer.bytes.length) answer = plain;
    }
    if (answer && codec.effort >= 8) {
      const seven = await search((quality, progress, probe, prepare) => encode(quality, progress, probe, prepare, undefined, false, 7));
      if (seven && seven.bytes.length <= answer.bytes.length) answer = seven;
    }
    if (answer) {
      if (answer.exact) return answer;
      const opt = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && animOpt();
      const ladder = {...codec, effort: LADDER, quality: await predicted({...settings, effort: LADDER}), [ANIMATION_FLOOR]: keep, ...(opt && {[ANIMATION_DIFFS]: diffs})};
      const lower = await encodeAt(ladder); check(signal);
      if (lower instanceof Uint8Array && lower.length < answer.bytes.length) {
        if (exactFiles.has(lower)) {
          if (opt) answer = {...answer, bytes: lower, quality: 100, exact: true, measurements: []};
        } else {
          const checked = await checkedFile(animation, {ssimulacra2: target}, prepare => encodeAt({...ladder, [ANIMATION_OBSERVER]: prepare}), {signal, maxPixels});
          if (checked) answer = {...answer, ...checked, quality: ladder.quality, unproved: unprovedFrames.get(checked.bytes)};
        }
      }
      if (opt && !codec[ANIMATION_FORM]?.mode) {
        const shown = displayedAnimationFrames(animation);
        const totalPx = animation.width * animation.height * shown.length;
        const firstData = shown[0]?.data;
        const isPalette = firstData instanceof Uint8Array && Boolean(inspectPixels(firstData, animation.width, animation.height).palette);
        if (!answer.exact) {
          const bpp = answer.bytes.length * 8 / totalPx;
          const tryExact = firstData instanceof Uint8Array && (bpp >= 0.7 || alphaAny(firstData, animation.width, animation.height) || isPalette);
          if (tryExact) {
            let ex = await encode(100, undefined, false, undefined, undefined, false, 1); check(signal);
            const exClose = ex instanceof Uint8Array && ex.length && ex.length <= answer.bytes.length * (isPalette ? 1.55 : 1.35);
            if (exClose && (totalPx <= 250000 || isPalette)) {
              const deepEff = Math.min(codec.effort, 7);
              if (deepEff > 1) {
                const ex2 = await encode(100, undefined, false, undefined, undefined, false, deepEff); check(signal);
                if (ex2 instanceof Uint8Array && ex2.length && ex2.length < ex.length) ex = ex2;
              }
            }
            if (ex instanceof Uint8Array && ex.length && ex.length <= answer.bytes.length) {
              return {bytes: ex, quality: 100, exact: true, measurements: []};
            }
            if (exClose && isPalette) return {...answer, checkExact: true};
          }
        } else if (totalPx <= 250000 || isPalette) {
          const deepEff = Math.min(codec.effort, 7);
          if (deepEff > LADDER) {
            const ex2 = await encode(100, undefined, false, undefined, undefined, false, deepEff); check(signal);
            if (ex2 instanceof Uint8Array && ex2.length && ex2.length < answer.bytes.length) {
              return {bytes: ex2, quality: 100, exact: true, measurements: []};
            }
          }
        }
      }
      return answer;
    }
  }
  async function settleQuality(curSettings, allowPalette) {
    if (!((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && animOpt()) || curSettings.effort >= MEASURED_EFFORT || qualityIntent < 0.7 - 1e-9 || qualityIntent >= 1 ||
        curSettings.icc || curSettings.colorEncoding || (curSettings.transferFunction ?? 'srgb') !== 'srgb' ||
        (curSettings.colorSpace ?? 'srgb') !== 'srgb' || animation.width < 128 || animation.height < 128) return null;
    const shown = displayedAnimationFrames(animation), {width, height} = animation;
    if (!(shown[0]?.data instanceof Uint8Array) || alphaAny(shown[0].data, width, height) || screenLike(shown[0].data, width, height)) return null;
    await prepareKernels(); check(signal);
    const picks = [...new Set([0, shown.length >> 1, shown.length - 1])];
    let maxQ = 0, sawPalette = false;
    const aim = target + (width * height > 2.1e6 && qualityIntent > 0.92 + 1e-9 ? 1.8 : 1.2), startQ = Math.min(98, Math.max(70, qualityIntent * 100));
    for (const idx of picks) {
      const d = shown[idx].data;
      if (alphaAny(d, width, height) || screenLike(d, width, height)) return null;
      if (inspectPixels(d, width, height).palette) { if (!allowPalette) return null; sawPalette = true; }
      const flat = uploadFlat(d, width, height), grain = !flat && uploadGrain(d, width, height);
      const res = coeffLookSettle(d, width, height, aim, startQ, q => uploadBandPicture(flat, grain, q), flat, 524288);
      if (!res) return null;
      if (res.quality > maxQ) maxQ = res.quality;
    }
    return maxQ > 0 ? {quality: Math.min(99.9, maxQ), palette: sawPalette} : null;
  }
  if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && animOpt() && codec.effort < MEASURED_EFFORT && !codec[ANIMATION_FORM]?.mode && displayedAnimationFrames(animation).length >= 3) {
    cachedSettle = await settleQuality(settings, true);
    if (cachedSettle) {
      let hadSheet = false;
      const trySheet = qTry => checkedFile(animation, {ssimulacra2: target}, async prepare => {
        const b = await encode(qTry, onProgress, false, prepare, undefined, false, codec.effort, true);
        if (b instanceof Uint8Array && b.length > 0) hadSheet = true;
        return b;
      }, {signal, maxPixels});
      let usedQ = cachedSettle.quality, sheet = await trySheet(usedQ);
      if (!sheet && hadSheet && usedQ < 99.9) { usedQ = Math.min(99.9, usedQ + 2.0); sheet = await trySheet(usedQ); }
      if (sheet) {
        if (cachedSettle.palette) {
          let ex = await encode(100, undefined, false, undefined, undefined, false, 1); check(signal);
          if (ex instanceof Uint8Array && ex.length && ex.length <= sheet.bytes.length * 1.25 && codec.effort >= 3) {
            const ex2 = await encode(100, undefined, false, undefined, undefined, false, Math.min(codec.effort, 5)); check(signal);
            if (ex2 instanceof Uint8Array && ex2.length && ex2.length < ex.length) ex = ex2;
          }
          if (ex instanceof Uint8Array && ex.length && ex.length <= sheet.bytes.length)
            return {bytes: ex, quality: 100, exact: true, measurements: []};
        }
        return {...sheet, quality: usedQ, exact: false};
      }
    }
  }
  return fixed(await predicted(settings), keep);

  async function predicted(settings) {
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && animOpt() && settings.effort < MEASURED_EFFORT) {
      const res = cachedSettle !== undefined ? (cachedSettle && !cachedSettle.palette ? cachedSettle : null) : await settleQuality(settings, false);
      if (res) return res.quality;
    }
    const reader = ordinaryStillReader({signal, maxPixels, filteredStill: false});
    let quality = 1;
    try {
      const description = described(animation), {width, height} = animation;
      for (const frame of displayedAnimationFrames(animation)) {
        check(signal);
        const picture = {...description, data: frame.data, width, height};
        const decision = reader.read(settings, picture) ?? await reader.project(settings, picture);
        quality = Math.max(quality, decision.quality);
        if (opt && quality === 100) break;
      }
    } finally { reader.destroy(); }
    return quality;
  }
}

function frameFloor(animation, floor, {signal, maxPixels}) {
  const {width, height} = animation, first = displayedAnimationFrames(animation)[0];
  if (width < 8 || height < 8 || !first) return undefined;
  const reader = data => pictureMeasure({...animation, frames: undefined, data}, {signal, maxPixels});
  const probe = reader(first.data);
  if (!probe) return undefined;
  probe.destroy();
  const isP3 = animation.colorSpace === 'display-p3';
  return {floor,
    render(picture, x, y) {
      const entry = rebuildInSpace(picture, isP3, false);
      if (!entry) return null;
      if (isP3) return entry.rgba;
      const out = (entry.kind === 'gamma' ? nativeGammaRGBA : nativeRGBA)(entry.planes, entry.width, entry.height, {x, y});
      if (picture.alpha) for (let at = 3; at < out.length; at += 4) out[at] = entry.rgba[at];
      return out;
    },
    reader(data) {
      const measure = reader(data);
      return {score: rgba => measure.measure({width, height, rgba}, {ssimulacra2: true, butteraugli: false}).ssimulacra2, destroy: () => measure.destroy()};
    }};
}
