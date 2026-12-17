import {timedSteps} from '../stage-trace.mjs';
import {shrinkSharedKernels} from '../kernel-runtime.mjs';
import {dropTransientPools} from '../call-scope.mjs';
// SPDX-License-Identifier: MIT
import {PHOTO_LEVELS, measuredLook, LAND_KEEP, settlesOnCoefficients} from '../photo-quality-table.mjs';
import {usesCoeffLookLanding} from './native-still-prediction.mjs';
import {part} from '../bits.mjs';
import {admitSampleFormat, statedSpace} from '../admit-samples.mjs';
import {screenLike, flatSamples, screenFlatShortCircuit} from '../screen.mjs';
import {screenPhotoRegions} from '../screen-photo-regions.mjs';
import {lettersFound} from './letters-found.mjs';
import {softPicture} from './intent-quality.mjs';
import {namedColour} from '../text-floor.mjs';
import {capture} from '../call-memo.mjs';
import {markCaptureExact} from '../capture-codec.mjs';
import {smallPicture, subSixScale, smallLanding, smoothTileLayout} from '../photo-v6-settings.mjs';
import {wholePhotoTarget} from '../photo-whole-policy.mjs';
import {wholePhotoSteps, planGate, lowPlanPictureSteps} from '../photo-whole-search.mjs';
import {unifiedWholeRange} from '../photo-unified-options.mjs';
import {prepareV6} from '../photo-v6-planes.mjs';
import {stillPhotoProvider} from '../photo-v6-provider.mjs';
import {plainLayout} from '../photo-plane-levels.mjs';
import {fixedStrategyImage} from '../varblock-core.mjs';
import {writeImageSteps} from '../photo-image-write.mjs';
import {deadzoneMapSteps} from '../deadzone-map.mjs';
import {wholeRebuildMeasure} from '../photo-whole-rebuild.mjs';
import {lookMetadata} from '../look-table.mjs';
import {over} from '../photo-look.mjs';
import {alphaRebuildMeasure} from '../photo-alpha-measure.mjs';
import {captureFillClear} from '../capture-kernels.mjs';
import {fail} from './primitives.mjs';
import {MEASURED_EFFORT, STILL_MEASURED_EFFORT} from '../effort-level.mjs';
import {textFloorEligible, textFloorCapture} from '../text-floor.mjs';
import {unit, stage, journaling} from '../step-journal.mjs';
export const SMALL_LADDER = 512 * 512;
import {inspectPixels} from '../lossless.mjs';
import {knownIntentFacts} from './low-intent-quality.mjs';
import {seedLexer} from '../visual-lexer-plan.mjs';
import {stillWholeLowTargetSteps, LOW_MEASURED_PIXELS} from './still-whole-low.mjs';
import {fastShapeEffort5Steps} from './still-whole-low.mjs';
export {LOW_MEASURED_PIXELS};
import {smoothPhoto} from './low-photo.mjs';
const unifiedOnly = /* @__PURE__ */ (() => Object.assign(() => { throw fail('JXL_INTERNAL', 'still photo: stock measure'); },
  {[Symbol.for('rapier-jxl.whole-rebuild')]: true, [Symbol.for('rapier-jxl.alpha-rebuild')]: true, [Symbol.for('rapier-jxl.stated-colors')]: true}))();

const markMeasured = steps => (steps && (steps.measured = true), steps);
export function stillPhotoTargetSteps(data, width, height, settings, {intent, signal, exact, selected, maxPixels, fit, lexer, onLexerEvaluated, screen = false, banded = false, rapier = false} = {}) {
  const low = settings.effort < STILL_MEASURED_EFFORT;
  const singleSmall = smallLanding(width, height, settings.effort);
  const smoothSmall = singleSmall && (data instanceof Uint8Array || data instanceof Uint8ClampedArray) && smoothPhoto(data, width, height);
  if (intent === undefined || (settings.lowIntent === undefined && !smoothSmall) || (low && !((lexer || singleSmall) && settings.effort >= 3)) || settings.quality >= 100 ||
      !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
      settings.orientation !== undefined || settings.extraChannels !== undefined) return null;
  const samples = admitSampleFormat(data, settings);
  const stated = statedSpace(samples);
  if (!samples.native8 && !stated || !(screen && !low) && screenLike(data, width, height)) return null;
  if (stated) settings = {...settings, colorSpace: stated};
  if (low) return stillWholeLowTargetSteps(data, width, height, settings, {intent, signal, selected, lexer, onLexerEvaluated, fit});
  if (settings.e5Shape && fastShapeEffort5Steps && settings.effort === MEASURED_EFFORT && !fit && !screen) {
    const {e5Shape, ...six} = settings, opts = {intent, signal, exact, maxPixels, fit, lexer, onLexerEvaluated, screen, banded, rapier};
    if (stillPhotoTargetSteps(data, width, height, six, {...opts, selected: null}))
      return markMeasured(sixOverShapes(data, width, height, e5Shape, {intent, signal, selected, lexer, onLexerEvaluated},
        report => stillPhotoTargetSteps(data, width, height, six, {...opts, selected: report})));
  }
  if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) && !fit && !screen &&
      settings.effort === STILL_MEASURED_EFFORT) {
    if (settings.e5ShapeFast && fastShapeEffort5Steps) return markMeasured(fastShapeEffort5Steps(data, width, height, settings, {intent, signal, selected, lexer, onLexerEvaluated}));
    if (Number.isFinite(settings.measuredScore) && settings.measuredScore >= settings.measuredFloor) return null;
  }
  if (!fit && intent >= 0.9 && screenFlatShortCircuit() && (settings.colorSpace ?? 'srgb') === 'srgb' && namedColour(settings) &&
      (screen || screenLike(data, width, height) || Math.min(width, height) < 32 && lettersFound(data, width, height)) &&
      !softPicture(data, width, height) && !screenPhotoRegions(data, width, height).length) {
    const shape = inspectPixels(data, width, height);
    if (!shape.alpha || width * height <= 262144) {
      if (shape.palette || width * height <= 262144 || flatSamples(data, width, height) >= 192) {
        return markMeasured(flatScreenTargetSteps(data, width, height, settings, shape, exact, selected, () => {
          const opts = {intent, signal, exact, selected, maxPixels, fit, lexer, onLexerEvaluated, banded, rapier};
          return measuredSteps(data, width, height, settings, opts);
        }));
      }
    }
  }
  return markMeasured(measuredSteps(data, width, height, settings, {intent, signal, exact, selected, maxPixels, fit, lexer, onLexerEvaluated, banded, rapier}));
}

const SHAPED_SLOPE_UNDER = 0.12, SHAPED_SLOPE_OVER = 0.06;
const scoreOf = report => report?.measurements?.[0]?.score;
function* sixOverShapes(data, width, height, five, {intent, signal, selected, lexer, onLexerEvaluated}, own) {
  let shapedReport = null, ownReport = null;
  const shaped = yield* fastShapeEffort5Steps(data, width, height, five, {intent, signal, selected: r => { shapedReport = r; }, lexer, onLexerEvaluated, shapesOnly: true});
  const bytes = yield* own(r => { ownReport = r; });
  const s5 = scoreOf(shapedReport), s6 = scoreOf(ownReport);
  if (shaped && bytes && ownReport?.kept === 'lossy' && Number.isFinite(s5) && Number.isFinite(s6)) {
    const atFive = bytes.length * Math.exp((s5 >= s6 ? SHAPED_SLOPE_UNDER : SHAPED_SLOPE_OVER) * (s5 - s6));
    if (atFive > 0.99 * shaped.length) { selected?.(shapedReport); return shaped; }
  }
  if (ownReport) selected?.(ownReport);
  return bytes;
}

export function floorLfGroup(data, width, height, settings, intent, lexer) {
  if (inspectPixels(data, width, height).palette || textFloorEligible(data, width, height, settings)) return -1;
  return (lexer?.seed ? lexer : seedLexer()).lfGroup(data, width, height, intent);
}


function* measuredSteps(data, width, height, settings, {intent, signal, exact, selected, maxPixels, fit, lexer, onLexerEvaluated, banded = false, rapier = false}) {
  let photoFacts = null, fitted = null;
  const exactFloors = new Set(), exactByEffort = new Map();
  const admission = {record(bytes, passed, measurements) { photoFacts = {bytes, passed, measurements}; }};
  const retainFloor = function* (bytes, effort = 5, limit) {
    if (bytes) return null;
    if (palette && limit > 0 && width * height > 65536 && screenLike(data, width, height)) {
      const cap = yield* capture({data, width, height, colorSpace: settings.colorSpace});
      if (cap instanceof Uint8Array && cap.length > limit * 1.2) return null;
    }
    let file = exactByEffort.get(effort);
    if (!file) {
      file = yield* exact(effort, limit);
      if (file && !(limit > 0 && file.length >= limit)) exactByEffort.set(effort, file);
    }
    if (file && !(limit > 0 && file.length >= limit)) exactFloors.add(file);
    return file && limit > 0 && file.length >= limit ? null : file;
  };
  let alpha = false;
  for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) { alpha = true; break; }
  const pixels = alpha ? captureFillClear(data, width, height) : data;
  const journalLadder = (typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && journaling()
    && unifiedWholeRange(width, height, {...settings, readingIntent: intent, alpha, fit, _measureFive: true});
  const statedStock = (settings.colorSpace ?? 'srgb') !== 'srgb' && !(typeof __RAPIER_JXL_RAPIER__ === 'undefined' ? rapier : __RAPIER_JXL_RAPIER__ === true);
  const smallHolds = !fit && !statedStock && (!journaling() || journalLadder) && width * height < SMALL_LADDER &&
    !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
    !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)
    ? PHOTO_LEVELS[settings.effort]?.smallHolds : undefined;
  let floorGroup;
  const chooseFloorGroup = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) &&
    !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && lexer && !fit && !alpha &&
    settings.effort === MEASURED_EFFORT && (settings.colorSpace ?? 'srgb') === 'srgb' ? () => {
      if (floorGroup === undefined) floorGroup = floorLfGroup(data, width, height, settings, intent, lexer);
      return floorGroup;
    } : undefined;
  const palette = !fit && (yield* unit('palette-floor', () => {
    const known = knownIntentFacts(data, width, height);
    return known ? known.paletteSlots !== null : Boolean(inspectPixels(data, width, height).palette);
  }));
  const photo = yield* part(wholePhotoSteps(pixels, width, height, {
    quality: settings.quality, ...(settings.sixQuality !== undefined && {sixQuality: settings.sixQuality}), lowFilteredQuality: settings.lowFilteredQuality, effort: settings.effort, colorSpace: settings.colorSpace,
    readingIntent: intent, firstEffort: Math.min(settings.effort, MEASURED_EFFORT), _measureFive: true, retainFloor, signal, maxPixels, photoAdmission: admission, imageMeasure: (typeof __RAPIER_JXL_RAPIER__ === 'undefined' ? rapier : __RAPIER_JXL_RAPIER__ === true) ? unifiedOnly : alpha ? alphaRebuildMeasure : wholeRebuildMeasure, alpha, palette,
    deadzones: deadzoneMapSteps, chooseFloorGroup, ...(banded && {_pictureBand: true}), ...(smallHolds !== undefined && {smallHolds}), ...(lexer && {lexer}), ...(onLexerEvaluated && {onLexerEvaluated}),
    ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && typeof globalThis.__RAPIER_JXL_TEACH === 'function'
      && {onRecipes: (file, recipe) => globalThis.__RAPIER_JXL_TEACH({decision: 'recipe', effort: settings.effort, bytes: file.length, recipe})}),
    ...(fit && {fit: {...fit, found: found => { fitted = found; }}}),
  }), 0, 1);
  if (photo && exactFloors.has(photo)) {
    if (photoFacts && (photoFacts.bytes !== photo || photoFacts.passed !== true || !Array.isArray(photoFacts.measurements) || photoFacts.measurements.length))
      throw fail('JXL_INTERNAL', 'still-photo-target:measure-1');
    selected?.({kept: 'pixels', measurements: [], ...(fitted && {fitted})});
    return photo;
  }
  if (!photo || photoFacts?.bytes !== photo || photoFacts.passed !== true || !Array.isArray(photoFacts.measurements) || !photoFacts.measurements.length)
    throw fail('JXL_INTERNAL', 'still-photo-target:measure-2');
  const captured = !fit && (yield* unit('text-floor', () => textFloorEligible(data, width, height, settings))) ? yield* textFloorCapture(photo, data, width, height, settings.colorSpace) : null;
  if (captured) { selected?.({kept: 'pixels', measurements: []}); return captured; }
  selected?.({kept: 'lossy', measurements: photoFacts.measurements, ...(fitted && {fitted})});
  return photo;
}

function* flatScreenTargetSteps(data, width, height, settings, shape, exact, selected, fallback) {
  const cap = yield* capture({data, width, height, colorSpace: settings.colorSpace});
  const pixels = width * height;
  if (cap instanceof Uint8Array && (Boolean(shape.palette) || (pixels <= 262144 || flatSamples(data, width, height) >= 192) && cap.length * 8 <= 0.4 * pixels)) {
    selected?.({kept: 'pixels', measurements: []});
    return markCaptureExact(cap);
  }
  if (shape.palette && pixels <= 65536) {
    const own = yield* exact(5);
    if (own instanceof Uint8Array) {
      selected?.({kept: 'pixels', measurements: []});
      return markCaptureExact(own);
    }
  }
  return yield* fallback();
}
