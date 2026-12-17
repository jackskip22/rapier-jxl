// SPDX-License-Identifier: MIT
import {PHOTO_LEVELS} from '../photo-quality-table.mjs';
import {MEASURED_EFFORT} from '../effort-level.mjs';
import {seedLexer, lexerQuantOn} from '../visual-lexer-plan.mjs';
import {wholePhotoSteps, planGate} from '../photo-whole-search.mjs';
import {declineSampledSeed} from '../photo-seed-sample.mjs';
import {unifiedWholeRange} from '../photo-unified-options.mjs';
import {prepareMeter} from '../unified-meter.mjs';
import {readStill} from '../framing.mjs';
import {part, complete} from '../bits.mjs';
import {watchedSteps} from '../photo-shown.mjs';
import {varDCTSteps} from '../vardct.mjs';
import {writeImageSteps} from '../photo-image-write.mjs';
import {windowsReady} from './ordinary-still-window.mjs';
import {createStillWholeLowReader, LOW_MEASURED_PIXELS} from './still-whole-low.mjs';
import {lowIntentEligible, lowIntentFacts, knownIntentFacts, settledFacts} from './low-intent-quality.mjs';
import {inspectPixels} from '../lossless.mjs';
import {encodeCaptureBytes} from '../capture-codec.mjs';
import {captureFillClear} from '../capture-kernels.mjs';
import {textFloorEligible} from '../text-floor.mjs';

const SMALL_LADDER = 512 * 512;

export function floorLfGroup(data, width, height, settings, intent, lexer) {
  if (inspectPixels(data, width, height).palette || textFloorEligible(data, width, height, settings)) return -1;
  return (lexer?.seed ? lexer : seedLexer()).lfGroup(data, width, height, intent);
}

function* tagPhotoOutput(steps) {
  let step, reply;
  try {
    while (!(step = steps.next(reply)).done) {
      const val = step.value;
      if (val && typeof val === 'object' && val.await !== undefined && val.photoOutput !== true) {
        reply = yield {...val, photoOutput: true};
      } else {
        reply = yield val;
      }
    }
    return step.value;
  } finally {
    if (!step?.done) steps.return?.();
  }
}

function* prepareStillWhole(data, width, height, {
  effort = 7,
  readingIntent,
  signal,
  photoAdmission,
  retainFloor,
  lexer: givenLexer,
  onLexerEvaluated,
  allowAlpha = false,
  regionStill = false,
}) {
  yield {await: Promise.all([prepareMeter(), windowsReady(signal)]), photoOutput: true};

  let alpha = false;
  if (allowAlpha) {
    for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) { alpha = true; break; }
  }

  const picture = {data, width, height, colorSpace: 'srgb'};
  let facts = settledFacts.get(data);
  if (!facts && lowIntentEligible(picture)) {
    facts = lowIntentFacts(picture);
    settledFacts.set(data, facts);
  }
  if (regionStill && facts?.screenLike && (!facts.preferXYB || facts.palette)) return {exact: true};

  let settled;
  if (alpha) {
    settled = {quality: readingIntent * 100};
  } else {
    const reader = createStillWholeLowReader({signal});
    try {
      const codec = {effort, quality: readingIntent * 100, qualityIntent: readingIntent};
      const settleOnce = exactAllowed => {
        if (reader.settleSync) return reader.settleSync(codec, picture, {exactAllowed});
        return reader.read(codec, picture, {exactAllowed});
      };
      settled = settleOnce(true);
      if (!settled && reader.project) {
        const projected = reader.project(codec, picture);
        projected.catch(() => {});
        settled = yield {await: projected, photoOutput: true};
      }
      if (!regionStill && settled && !(settled.quality < 100)) {
        settled = settleOnce(false) ?? {quality: readingIntent * 100};
      }
      if (settled && effort === MEASURED_EFFORT && settled.quality < 100 && readingIntent >= 0.95) {
        const fifth = reader.read
          ? reader.read({...codec, effort: MEASURED_EFFORT - 1}, picture, {exactAllowed: true, floorLater: true, fifthStart: true})?.quality ?? null
          : reader.fifthQuality({...codec, effort: MEASURED_EFFORT - 1}, picture);
        if (fifth !== null && fifth < settled.quality) settled = {...settled, quality: fifth};
      }
    } finally {
      reader.destroy();
    }
  }
  if (!settled || !Number.isFinite(settled.quality)) return null;
  if (!(settled.quality < 100)) return regionStill ? {exact: true} : null;

  const codedPixels = alpha ? captureFillClear(data, width, height) : data;
  const smallSeed = effort === MEASURED_EFFORT && width * height <= LOW_MEASURED_PIXELS;
  const seeded = !smallSeed && effort >= MEASURED_EFFORT && effort <= (lexerQuantOn() ? 7 : 6);
  let lexer = givenLexer ?? (seeded ? seedLexer(width, height, effort) : null);
  if (!givenLexer && lexer && effort === MEASURED_EFFORT && width * height > LOW_MEASURED_PIXELS) {
    if (declineSampledSeed(data, width, height, settled.quality,
      planGate(lexer, data, width, height, settled.quality, readingIntent, MEASURED_EFFORT).plan)) {
      lexer = null;
    }
  }
  const smallHolds = width * height < SMALL_LADDER ? PHOTO_LEVELS[effort]?.smallHolds : undefined;
  let floorGroup;
  const settings = {...picture, ...settled, effort, colorSpace: 'srgb'};
  const chooseFloorGroup = !alpha && lexer && effort === MEASURED_EFFORT
    ? () => {
        if (floorGroup === undefined) floorGroup = floorLfGroup(data, width, height, settings, readingIntent, lexer);
        return floorGroup;
      }
    : undefined;
  const known = knownIntentFacts(data, width, height);
  const palette = known ? known.paletteSlots !== null : Boolean(inspectPixels(data, width, height).palette);

  return {
    codedPixels,
    baseOpts: {
      quality: settled.quality,
      ...(settled.lowFilteredQuality !== undefined && {lowFilteredQuality: settled.lowFilteredQuality}),
      effort,
      colorSpace: 'srgb',
      readingIntent,
      firstEffort: Math.min(effort, MEASURED_EFFORT),
      _measureFive: true,
      retainFloor: retainFloor ?? function* () { return null; },
      signal,
      maxPixels: width * height,
      photoAdmission,
      alpha,
      palette,
      ...(chooseFloorGroup && {chooseFloorGroup}),
      ...(smallHolds !== undefined && {smallHolds}),
      ...(lexer && {lexer}),
      ...(onLexerEvaluated && {onLexerEvaluated}),
      noPhoneRoute: true,
      ...(regionStill && {regionStill: true}),
    },
  };
}

export function* encodeWholeStillSteps(data, width, height, options) {
  const {effort = 7, readingIntent, colorSpace = 'srgb', signal, photoAdmission, retainFloor, lexer, onLexerEvaluated} = options;
  if (colorSpace !== 'srgb' || !(readingIntent > 0 && readingIntent <= 0.98 + 1e-12) || effort < MEASURED_EFFORT) return null;
  const prepared = yield* prepareStillWhole(data, width, height, {
    effort, readingIntent, signal, photoAdmission, retainFloor, lexer, onLexerEvaluated, allowAlpha: true, regionStill: false,
  });
  if (!prepared?.baseOpts || !unifiedWholeRange(width, height, prepared.baseOpts)) return null;
  return yield* part(tagPhotoOutput(wholePhotoSteps(prepared.codedPixels, width, height, prepared.baseOpts)), 0, 1);
}

function withCoefficients(img) {
  if (typeof img.coefficientRows !== 'function') return img;
  const observed = img.coefficientRows(0, img.components[0].rows ?? Math.ceil(img.height / 8));
  const {coefficientRows: _rows, ...rest} = img;
  return {...rest, components: img.components.map((c, ch) => ({...c, coeffs: observed[ch]}))};
}

export function* encodeStillRegionSteps(pixels, width, height, {
  effort = 7,
  readingIntent,
  colorSpace = 'srgb',
  signal,
  photoSearch,
  onLexerEvaluated,
} = {}) {
  if (colorSpace !== 'srgb' || !(readingIntent > 0 && readingIntent < 1) || effort < MEASURED_EFFORT) return null;
  if (width < 16 || height < 16) return null;

  let recorded = null;
  const localAdmission = {
    record(bytes, passed, measurements) {
      recorded = {bytes, passed, measurements};
      return bytes;
    },
    accepts(bytes) {
      return recorded?.bytes === bytes && recorded?.passed === true;
    },
  };

  const prepared = yield* prepareStillWhole(pixels, width, height, {
    effort, readingIntent, signal, photoAdmission: localAdmission, onLexerEvaluated, allowAlpha: false, regionStill: true,
  });
  if (!prepared) return null;
  if (prepared.exact) return {exact: true};

  const {codedPixels, baseOpts} = prepared;
  if (!unifiedWholeRange(width, height, baseOpts)) return null;
  const rawSteps = wholePhotoSteps(codedPixels, width, height, baseOpts);
  const hasCoeffs = img => Boolean(img && (img.strategyData || img.lazyStrategy || typeof img.coefficientRows === 'function' || img.components?.every(c => c.coeffs?.length > 0)));
  const shownMap = new Map();
  const watched = watchedSteps(rawSteps, (bytes, image, plan) => {
    if (!bytes || !image) return;
    const prev = shownMap.get(bytes);
    shownMap.set(bytes, {image: hasCoeffs(prev?.image) ? prev.image : image, plan: prev?.plan ?? plan ?? null});
  }, () => {});
  let stillBytes = yield* part(tagPhotoOutput(watched), 0, 1);

  if (!stillBytes) return null;
  let chosen = shownMap.get(stillBytes);
  if (effort >= 8 && hasCoeffs(chosen?.image)) {
    const rewriteShown = new Map();
    const rewritten = yield* watchedSteps(writeImageSteps(withCoefficients(chosen.image), effort), (bytes, image, plan) => {
      if (!bytes || !image) return;
      const prev = rewriteShown.get(bytes);
      rewriteShown.set(bytes, {image: hasCoeffs(prev?.image) ? prev.image : image, plan: prev?.plan ?? plan ?? null});
    }, () => {});
    if (rewritten && rewritten.length < stillBytes.length) {
      if (recorded && recorded.bytes === stillBytes) recorded = {...recorded, bytes: rewritten};
      stillBytes = rewritten;
      chosen = rewriteShown.get(rewritten) ?? chosen;
    }
  }
  let still;
  try {
    still = readStill(stillBytes);
  } catch {
    return null;
  }
  if (!still || still.frames.length !== 1 || still.frames[0].passes !== 1) return null;
  if (still.frames[0].modular) return {exact: true};
  if (stillBytes.length * 40 < width * height && encodeCaptureBytes(pixels, width, height, {effort: 1, colorSpace: 'srgb'}).length <= stillBytes.length) return {exact: true};
  if (recorded && (!recorded.passed || recorded.bytes !== stillBytes)) return null;
  if (!still.image.xyb && still.frames[0].ycbcr) return null;
  return {
    still,
    stillBytes,
    measurements: recorded?.measurements ?? [],
    writeFrame: hasCoeffs(chosen?.image) && chosen?.plan
      ? (placement, alphaBuf) => {
          let img = chosen.image;
          if (img.lazyStrategy) img = img.lazyStrategy.materialize();
          return complete(varDCTSteps({...withCoefficients(img), alpha: alphaBuf, placement}, {...chosen.plan, pooled: false}));
        }
      : null,
  };
}
