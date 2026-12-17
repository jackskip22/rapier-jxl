// SPDX-License-Identifier: MIT
import {photoIntentReader} from '../photo-intent.mjs';
import {lowIntentFacts, lowIntentDecision, lowPhotoReading, p3StillQuality, coeffLookEligibleFacts} from './low-intent-quality.mjs';
import {nativeStillPrediction, filteredStillQuality, alphaStillQuality, ALPHA_OPAQUE, NATIVE_STILL_CALIBRATION, usesCoeffLookLanding} from './native-still-prediction.mjs';
import {qualityForIntent, smallReading, SMALL_TEXTURE} from './intent-quality.mjs';
import {fault} from '../fault.mjs';
import {admitSampleFormat, statedSpace} from '../admit-samples.mjs';
import {srgbView} from '../color-bytes.mjs';
import {P3_TRANSFORM} from '../color-transform.mjs';
const statedPicture = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? () => false : picture => {
  if (!picture || picture.icc !== undefined || picture.orientation !== undefined || picture.extraChannels !== undefined) return false;
  try { return !!statedSpace(admitSampleFormat(picture.data, picture)); } catch { return false; }
};
const statedView = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : (picture, transform = statedSpace(admitSampleFormat(picture.data, picture)).transform) =>
  ({data: srgbView(picture.data, picture.width * picture.height, transform), width: picture.width, height: picture.height});
import {measuredLook, usesRegionalCalibration, landsAtEffort, settlesOnCoefficients, landSteps, landsModel, singleGroup, smallPictures, smallPicture} from '../photo-quality-table.mjs';
import {kernelHooks} from '../kernel-hooks.mjs';
import {MEASURED_EFFORT, STILL_MEASURED_EFFORT} from '../effort-level.mjs';
import {profileTransform} from '../icc-transform.mjs';
import {largePhoto} from '../memory-device.mjs';
import {filteredQuality} from '../photo-low.mjs';
import {UPLOAD_HIGH} from '../photo-v6-settings.mjs';
import {S2_LOOK, lookMetadata} from '../look-table.mjs';
import {needsStillWindow, needsWideWindow, ownedStillWindow, ordinaryStillWindow, ordinaryStillWindowNow, earlierStillWindow, stillFloor, stillFloorSync,
  windowsReady, releaseWindows, windowsNow, stillWindowNow, retainedStillWindow, stillFloorNow, releaseSharedWindowState} from './ordinary-still-window.mjs';
import {qualityLanding} from '../model-weights.mjs';
import {prepareKernels, ensureKernels} from '../kernels.mjs';

const CAPTURE_PHOTO = typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true;
const MODEL_LEAST = 20, MODEL_ROOM = 3, MODEL_SIDE = 1280;

const GRAIN_INTENT = /* @__PURE__ */ Object.freeze({intent: [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95],
  opaque: [0.7929, 0.8133, 0.8327, 0.8438, 0.8699, 0.8927, 0.9211, 0.9613], alpha: [0.8082, 0.8255, 0.8394, 0.8494, 0.8728, 0.8949, 0.9352, 0.9663],
  xybIntent: [0.5, 0.6, 0.7, 0.71, 0.75, 0.77, 0.8, 0.85, 0.9, 0.95],
  xyb: [0.57, 0.655, 0.7, 0.76, 0.769, 0.796, 0.825, 0.868, 0.9, 0.95]});
const grainIntent = (intent, f, effort, still) => {
  const b = f.blocks, side = f.shorterSide;
  if (!b || !(side >= 128 && side < 256) || intent < 0.5 - 1e-9 || intent > 0.95 + 1e-9 || !(effort >= 1 && effort < (still ? 5 : MEASURED_EFFORT))) return intent;
  const opaque = f.alpha === false, xyb = opaque && f.preferXYB === true && f.gradient < SMALL_TEXTURE;
  const grain = Math.max(0, Math.min(1, (b.slope50 - b.spread50 - 0.5) / (xyb ? 0.02 : 0.1)));
  if (!(grain > 0) || effort === 4 && opaque && (smallPictures() && singleGroup(f.width, f.height) || intent < 0.85 - 1e-9)) return intent;
  const knots = xyb ? GRAIN_INTENT.xybIntent : GRAIN_INTENT.intent;
  const need = xyb ? GRAIN_INTENT.xyb : opaque ? GRAIN_INTENT.opaque : GRAIN_INTENT.alpha;
  let i = 0;
  while (i + 2 < knots.length && knots[i + 1] < intent) i++;
  const want = need[i] + (need[i + 1] - need[i]) * Math.max(0, Math.min(1, (intent - knots[i]) / (knots[i + 1] - knots[i])));
  return want > intent ? intent + grain * (want - intent) : intent;
};

const fastFivePhoto = (effort, intent, facts, {filteredStill, wide, stated, fifthStart}) =>
  !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) &&
  !(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) &&
  !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
  effort === STILL_MEASURED_EFFORT && filteredStill && !wide && !stated && !fifthStart &&
  usesRegionalCalibration(intent, effort) &&
  !!facts && facts.eligible && facts.alpha === false && !facts.palette && !facts.screenLike && facts.shorterSide >= 256 &&
  facts.width * facts.height > 400000;

export function ordinaryStillDecision(intent, picture, {exactAllowed = true, facts: suppliedFacts, effort, filteredStill = false, wide = false, stated = false, fifthStart = false, jpeg, shared: sharedLow = true, measuringEffort = MEASURED_EFFORT} = {}) {
  if (!exactAllowed) return null;
  const read = suppliedFacts ?? lowIntentFacts(picture, {wide});
  if (!read.eligible) return null;
  intent = grainIntent(intent, read, effort, filteredStill);
  const recast = read.soft === true && read.palette && read.smooth !== true && !read.screenLike && intent < NATIVE_STILL_CALIBRATION.exactIntent &&
    effort >= 1 && effort < MEASURED_EFFORT;
  const facts = recast ? {...read, palette: false} : read;
  if (facts.screenLike) {
    const quality = Math.min(100, qualityForIntent(intent, picture) + (facts.smooth && effort >= 1 && effort < MEASURED_EFFORT ? smoothScreenLift(intent) : 0));
    return {quality, route: quality === 100 ? 'exact' : 'photo', settled: true, facts};
  }
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && facts.alpha !== false) {
    if (effort >= measuringEffort) return {quality: intent * 100, route: 'photo', facts};
    const opaque = facts.visibleShare >= ALPHA_OPAQUE.share
      ? nativeStillPrediction(intent, {...facts, alpha: false}, lowIntentDecision(intent, picture, {facts}).quality, {effort, jpeg}) : null;
    return {quality: alphaStillQuality(intent, facts, opaque), route: 'photo', facts};
  }
  if (facts.smooth === true && effort >= 1) return {quality: 100, route: 'exact', facts};
  const shared = lowIntentDecision(intent, picture, {facts});
  const fastFive = fastFivePhoto(effort, intent, facts, {filteredStill, wide, stated, fifthStart});
  const decisionFacts = fastFive && !facts.preferXYB ? {...facts, preferXYB: true} : facts;
  const decisionEffort = filteredStill && measuringEffort < MEASURED_EFFORT && effort >= measuringEffort && !fastFive && !fifthStart ? MEASURED_EFFORT : effort;
  const commonLow = sharedLow && sharesLowPicture(intent, decisionFacts, decisionEffort, {filteredStill, wide});
  const predictionEffort = wide && decisionEffort < MEASURED_EFFORT ? 1 : commonLow ? 3 : decisionEffort;
  const e5ShapeFast = !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_LOW_SHAPES === false) && fastFive && facts.width * facts.height <= 4300000 && intent >= 0.85 - 1e-9 && intent < 0.995 && facts.blocks?.spread10 <= 0.65;
  const predicted = nativeStillPrediction(intent, decisionFacts, shared.quality, {effort: predictionEffort, jpeg});
  const reading = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && wide && predicted < 100 ? lowPhotoReading(intent, picture, predicted) : predicted;
  const curve = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && wide && predicted < 100 && intent <= 0.92 && smallReading(intent, facts.shorterSide) === Infinity
    ? Math.max(1, p3StillQuality(intent, reading, largePhoto(facts.width, facts.height), Math.max(facts.width, facts.height))) : reading;
  if (decisionEffort >= MEASURED_EFFORT && effort < MEASURED_EFFORT) return {quality: curve, route: curve === 100 ? 'exact' : 'photo', facts};
  const filtered = q => filteredStill ? filteredStillQuality(intent, facts, q, commonLow ? 3 : effort, jpeg) : undefined;
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && usesCoeffLookLanding(intent) && sharedLow && filteredStill && !wide && settlesOnCoefficients(effort) &&
      curve < 100 && coeffLookEligibleFacts(decisionFacts)) {
    const highQ = intent > NATIVE_STILL_CALIBRATION.intent[2] + 1e-9;
    const start = decisionFacts.blocks ? Math.max(MODEL_LEAST, Math.min(98.5, Math.round(qualityLanding(intent, false, 3, decisionFacts).quality * 100) / 100)) : curve;
    return {quality: Math.min(NATIVE_STILL_CALIBRATION.maximumLossy, Math.round((start + 0.5) * 100) / 100),
      lowFilteredQuality: start, coeffLand: 'one-check', ...(highQ && {lowHighQ: true}), calibratedWindow: true, ...(fastFive && {fastFive: true}), ...(e5ShapeFast && {e5ShapeFast: true, noFloor: true}), route: 'photo', facts: decisionFacts};
  }
  if (landsModel(effort, intent) && sharedLow && filteredStill && !wide && curve < 100 && coeffLookEligibleFacts(facts)) {
    const highQ = intent > NATIVE_STILL_CALIBRATION.intent[2] + 1e-9;
    const lowFloor = Math.max(facts.width, facts.height) > MODEL_SIDE ? (largePhoto(facts.width, facts.height) ? 0.5 : 0.7) : 0.85;
    if (highQ || intent >= lowFloor - 1e-9) {
      const start = highQ ? 94
        : facts.blocks ? Math.max(MODEL_LEAST, Math.min(98.5, Math.round(qualityLanding(intent, false, 3, facts).quality * 100) / 100)) : (filtered(curve) ?? curve);
      return {quality: Math.min(NATIVE_STILL_CALIBRATION.maximumLossy, Math.round((start + 0.5) * 100) / 100),
        lowFilteredQuality: start, landModel: true, lowHighQ: highQ, calibratedWindow: true, noFloor: true, route: 'photo', facts};
    }
  }
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && landsAtEffort(effort) && commonLow && curve < 100 && decisionFacts.blocks) {
    const start = Math.max(MODEL_LEAST, Math.min(98.5, Math.round(qualityLanding(intent, false, 3, decisionFacts).quality * 100) / 100));
    return {quality: Math.min(NATIVE_STILL_CALIBRATION.maximumLossy, Math.round((start + 0.5) * 100) / 100),
      lowFilteredQuality: start, calibratedWindow: true, landSteps: landSteps(effort), ...(fastFive && {fastFive: true}), ...(e5ShapeFast && {e5ShapeFast: true, noFloor: true}), route: 'photo', facts: decisionFacts};
  }
  const windowed = usesRegionalCalibration(intent, effort) || ownedStillWindow({route: 'photo', quality: curve, facts}, effort, intent);
  const model = !wide && sharedLow && filteredStill && curve < 100 && effort >= 1 && effort < MEASURED_EFFORT && windowed &&
    Math.max(facts.width, facts.height) <= MODEL_SIDE &&
    facts.blocks && facts.shorterSide >= 256 && !facts.palette && facts.preferXYB
    ? Math.max(MODEL_LEAST, commonLow && curve >= 80 ? 80 : 0, Math.round(qualityLanding(intent, false, 3, facts).quality * 100) / 100) : Infinity;
  const quality = model < curve - MODEL_ROOM ? model : curve, lowFilteredQuality = filtered(quality);
  return {quality, route: quality === 100 ? 'exact' : 'photo', facts: decisionFacts, ...(fastFive && {fastFive: true}), ...(e5ShapeFast && {e5ShapeFast: true, noFloor: true}),
    ...(quality < curve - 0.011 && {today: {quality: curve, lowFilteredQuality: filtered(curve)}}),
    ...(lowFilteredQuality !== undefined && {lowFilteredQuality})};
}

const sharesLowPicture = (intent, facts, effort, {filteredStill, wide}) => usesRegionalCalibration(intent, effort) && filteredStill && !wide &&
  effort >= 1 && effort < MEASURED_EFFORT && facts.shorterSide >= 256 && !facts.palette && facts.preferXYB;

const smoothScreenLift = q => 3 * Math.max(0, Math.min(1, (0.6 - q) / 0.1)) + 3 * Math.max(0, Math.min(1, (q - 0.85) / 0.07));

export const lowerOf = (reading, earlier) => {
  const lower = (a, b) => a < b - 0.011 ? a : b;
  const {lowFilteredQuality: filtered, today: _, ...rest} = reading;
  const quality = lower(reading.quality, earlier.quality);
  const lifted = reading.quality > earlier.quality + 0.011;
  const low = earlier.lowFilteredQuality === undefined ? undefined
    : filtered !== undefined ? lifted ? earlier.lowFilteredQuality : lower(filtered, earlier.lowFilteredQuality)
    : earlier.lowFilteredQuality < quality - 0.51 ? earlier.lowFilteredQuality : undefined;
  return {...rest, quality, ...(low !== undefined && {lowFilteredQuality: low})};
};

export function earlierStill(intent, picture, capabilities, decision) {
  const {effort} = capabilities, facts = decision.facts;
  const at = e => ordinaryStillDecision(intent, picture, {...capabilities, effort: e, filteredStill: true, shared: false, facts});
  const shared = sharesLowPicture(intent, facts, effort, {filteredStill: true, wide: false});
  if ((!S2_LOOK || intent >= 0.85 - 1e-9) && shared && effort <= 3) return {earlier: at(3), first: null};
  const first = effort > 1 && shared ? at(1) : null;
  return {earlier: at(effort), first};
}

const firstOwned = (first, intent) => !!first && ownedStillWindow(first, 1, intent);
export const firstStill = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : async (intent, picture, first, signal, effort) =>
  firstOwned(first, intent) ? earlierStillWindow(intent, picture, first, 1, signal, null, effort) : first;

const atMost = (a, b) => a <= b + 0.011;
export const lowerOfEarlier = (reading, earlier, first) => {
  const own = lowerOf(reading, earlier), low = first && lowerOf(reading, first);
  const filtered = low && atMost(low.lowFilteredQuality ?? filteredQuality(low.quality), own.lowFilteredQuality ?? filteredQuality(own.quality, false));
  const pick = low && atMost(low.quality, own.quality) && filtered ? low : own;
  const kept = earlier.lowFilteredQuality !== undefined && own.lowFilteredQuality === undefined && {...own, lowFilteredQuality: earlier.lowFilteredQuality};
  return low ? bothPictures(acrossStep(pick, [own, kept, low]), own, low) : acrossStep(pick, [own, kept]);
};

const bothPictures = (pick, own, low) => {
  const facts = pick.facts;
  if (!facts || !largePhoto(facts.width, facts.height) || (own.lowFilteredQuality === undefined) === (low.lowFilteredQuality === undefined)) return pick;
  const [filtered, plain] = own.lowFilteredQuality !== undefined ? [own, low] : [low, own];
  if (Math.abs(filtered.quality - plain.quality) > 1) return pick;
  return {...pick, quality: plain.quality, lowFilteredQuality: filtered.lowFilteredQuality, lowBoth: true};
};

const gaborishOf = d => d.lowFilteredQuality ?? (d.quality >= 80 ? filteredQuality(d.quality) : undefined);
const acrossStep = (pick, candidates) => {
  const g = gaborishOf(pick);
  if (!(g < UPLOAD_HIGH)) return pick;
  const other = Math.min(...candidates.filter(Boolean).map(gaborishOf).filter(q => q >= UPLOAD_HIGH && q - g <= 1));
  return other < Infinity ? {...pick, lowFilteredOther: other} : pick;
};

export const needsFloor = (decision, effort, intent) => {
  const f = decision?.facts;
  const smallLand = smallPictures() && !!f && singleGroup(f.width, f.height) && intent <= 0.98 + 1e-9 &&
    (effort >= 4 || effort === 3 && smallPicture(f.width, f.height));
  return !!f && (smallLand || usesRegionalCalibration(intent, effort) && (landsAtEffort(effort) || intent <= 0.9 + 1e-9) && f.shorterSide >= 256) && effort >= 1 && effort < MEASURED_EFFORT && decision.route === 'photo' && !decision.settled && !decision.noFloor &&
    decision.quality < NATIVE_STILL_CALIBRATION.maximumLossy && f.eligible && f.alpha === false && (!f.palette || smallLand && smallPicture(f.width, f.height)) && !f.screenLike;
};

function nativeNow(intent, picture, native, effort, signal, floor = stillFloorNow) {
  const landEffort = !S2_LOOK && effort < 3 && native.decision?.facts && sharesLowPicture(intent, native.decision.facts, effort, {filteredStill: true, wide: false}) ? 3 : effort;
  if (native.decision?.calibratedWindow) {
    const d = stillWindowNow(intent, picture, native.decision, landEffort, signal, false, null, null);
    return needsFloor(d, landEffort, intent) ? floor(intent, picture, d, signal, landEffort) : d;
  }
  const sharedState = {};
  try {
    const first = native.first && (firstOwned(native.first, intent) ? retainedStillWindow(intent, picture, native.first, 1, signal, sharedState, landEffort) : native.first);
    let decision;
    if (native.earlier && landEffort < 3) {
      const cap = ownedStillWindow(native.earlier, landEffort, intent) ? retainedStillWindow(intent, picture, native.earlier, landEffort, signal, sharedState) : native.earlier;
      decision = lowerOfEarlier(stillWindowNow(intent, picture, native.decision, landEffort, signal, false, cap, sharedState), cap, first);
    } else {
      decision = stillWindowNow(intent, picture, native.decision, landEffort, signal, false, native.cap ?? null, sharedState);
      if (native.cap && native.cap.quality < decision.quality - 0.011) {
        const c = {quality: native.cap.quality, ...(native.cap.quality >= 80 && {lowFilteredQuality: filteredQuality(native.cap.quality, false)})};
        decision = {...lowerOf(decision, c), route: 'photo', facts: native.decision.facts};
      }
      if (native.earlier) decision = lowerOfEarlier(decision, ownedStillWindow(native.earlier, landEffort, intent)
        ? retainedStillWindow(intent, picture, native.earlier, landEffort, signal, sharedState) : native.earlier, first);
    }
    return needsFloor(decision, landEffort, intent) ? floor(intent, picture, decision, signal, landEffort, sharedState) : decision;
  } finally { releaseSharedWindowState(sharedState); }
}

export function stillCoding(rest, decision, qualityIntent) {
  return decision.route === 'exact' ? {...rest, quality: 100}
    : decision.settled ? {...rest, quality: decision.quality} : {...rest, quality: decision.quality, lowIntent: qualityIntent,
      ...(decision.lowFilteredQuality !== undefined && {lowFilteredQuality: decision.lowFilteredQuality}),
      ...(decision.lowFilteredOther !== undefined && {lowFilteredOther: decision.lowFilteredOther}),
      ...(decision.lowBoth && {lowBoth: true}),
      ...(decision.lowHighQ && {lowHighQ: decision.lowHighQ}),
      ...(decision.measuredScore !== undefined && {measuredScore: decision.measuredScore, measuredFloor: decision.measuredFloor})};
}

export function ordinaryStillReader(options) {
  const filteredStill = options?.filteredStill !== false, measuringEffort = options?.measuringEffort ?? MEASURED_EFFORT;
  let pending = null;
  let later = null, laterAsked = false, fifthAsked = false;
  const deferred = (intent, picture, decision) => { later = decision; return decision; };
  const floorOf = (intent, picture, decision, signal, effort, sharedState = null) => laterAsked ? deferred(intent, picture, decision) : stillFloorNow(intent, picture, decision, signal, effort, sharedState);
  const withFiveShapes = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ||
    (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true))
    ? (intent, picture, capabilities, decision) => decision : (intent, picture, capabilities, decision) => {
      if (capabilities?.effort !== MEASURED_EFFORT || decision?.route !== 'photo' || decision.settled) return decision;
      const asFive = {...capabilities, effort: STILL_MEASURED_EFFORT};
      if (!ordinaryStillDecision(intent, picture, {...asFive, filteredStill, measuringEffort, ...(fifthAsked && {fifthStart: true})})?.e5ShapeFast) return decision;
      const held = pending;
      const five = nativeRead(intent, picture, asFive);
      pending = held;
      return five?.e5ShapeFast && five.route !== 'exact' ? {...decision, e5Shape: five} : decision;
    };
  const nativeRead = (intent, picture, capabilities) => {
    let decision = ordinaryStillDecision(intent, picture, {...capabilities, filteredStill, measuringEffort, ...(fifthAsked && {fifthStart: true})});
    if (filteredStill && options?.isPage && !capabilities?.forPhotoRetry && decision?.route === 'photo' &&
        decision.quality < 100 && intent < 1 && kernelHooks.acGroup &&
        options.isPage(picture.data, picture.width, picture.height, {...picture, quality: decision.quality, effort: capabilities.effort})) {
      return {...decision, settled: true};
    }
    if (filteredStill && capabilities?.effort >= measuringEffort && !decision?.fastFive && !fifthAsked) return withFiveShapes(intent, picture, capabilities, decision);
    const capQ = (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) && capabilities?.effort === 3 && capabilities?.capQuality !== undefined && decision?.route === 'photo' &&
      !decision.settled && !decision.calibratedWindow && usesRegionalCalibration(intent, 3) &&
      decision.facts?.shorterSide >= 256 && !decision.facts.palette && decision.facts.preferXYB ? capabilities.capQuality : undefined;
    if (capQ !== undefined) {
      const cap = {quality: capQ, ...(capQ >= 80 && {lowFilteredQuality: filteredQuality(capQ, false)})};
      if (capQ < decision.quality - 0.011) decision = {...lowerOf(decision, cap), route: 'photo', facts: decision.facts};
      else if (decision.today && capQ < decision.today.quality - 0.011) decision = {...decision, today: lowerOf(decision.today, cap)};
    }
    if (filteredStill && decision?.calibratedWindow) {
      const landed = d => needsFloor(d, capabilities.effort, intent) ? floorOf(intent, picture, d, options?.signal, capabilities.effort) : d;
      const now = ordinaryStillWindowNow(intent, picture, decision, capabilities.effort, options?.signal, null, landed);
      if (now) return now;
      if (windowsNow()) {
        try { return landed(stillWindowNow(intent, picture, decision, capabilities.effort, options?.signal, false, null, null)); }
        finally { releaseWindows(); }
      }
      pending = {decision}; return null;
    }
    if (filteredStill && needsStillWindow(decision, capabilities.effort, intent)) {
      const winCap = capQ !== undefined ? {quality: capQ} : null;
      const landEffort = !S2_LOOK && capabilities.effort < 3 && decision?.facts && sharesLowPicture(intent, decision.facts, capabilities.effort, {filteredStill: true, wide: false}) ? 3 : capabilities.effort;
      const {earlier, first} = !winCap && usesRegionalCalibration(intent, capabilities.effort) ? earlierStill(intent, picture, capabilities, decision) : {};
      const now = !winCap && earlier && !ownedStillWindow(earlier, landEffort, intent) && !firstOwned(first, intent) && ordinaryStillWindowNow(intent, picture, decision, landEffort, options?.signal, earlier,
        (reading, sharedState) => { const lower = lowerOfEarlier(reading, earlier, first);
          return needsFloor(lower, landEffort, intent) ? floorOf(intent, picture, lower, options?.signal, landEffort, sharedState) : lower; });
      if (now) return now;
      if (windowsNow()) {
        try { return nativeNow(intent, picture, {decision, earlier, first, cap: winCap}, capabilities.effort, options?.signal, floorOf); }
        finally { releaseWindows(); }
      }
      pending = {decision, earlier, first, cap: winCap}; return null;
    }
    return filteredStill ? floorNow(intent, picture, capabilities.effort, decision) : decision;
  };
  const reader = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : photoIntentReader(nativeRead, options);
  const floorNow = (intent, picture, effort, decision) => {
    if (!needsFloor(decision, effort, intent)) return decision;
    if (laterAsked) return deferred(intent, picture, decision);
    const floored = stillFloorSync(intent, picture, decision, options?.signal, effort);
    if (floored) return floored;
    pending = {floor: decision}; return null;
  };
  const nativeOwned = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : async (codec, ownedPicture, native) => {
    let decision;
    if (native.floor) {
      const fe = !S2_LOOK && codec.effort < 3 && native.floor?.facts && sharesLowPicture(codec.qualityIntent, native.floor.facts, codec.effort, {filteredStill: true, wide: false}) ? 3 : codec.effort;
      decision = await stillFloor(codec.qualityIntent, ownedPicture, native.floor, options?.signal, fe);
    }
    else {
      await windowsReady(options?.signal);
      try { decision = nativeNow(codec.qualityIntent, ownedPicture, native, codec.effort, options?.signal, floorOf); }
      finally { releaseWindows(); }
    }
    if (closed) throw fault('JXL_INTERNAL', 'ordinary-still-policy:closed');
    return decision;
  };
  const statedNative = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : async (codec, view, facts, jpeg) => {
    const asked = laterAsked;
    laterAsked = false;
    try {
      const now = nativeRead(codec.qualityIntent, view, {effort: codec.effort, jpeg, facts, stated: true});
      if (now !== null) return now;
      const native = pending; pending = null;
      return native && await nativeOwned(codec, view, native);
    } finally { laterAsked = asked; }
  };
  const coding = (codec, decision) => {
    if (codec.qualityIntent === undefined) return codec;
    const {qualityIntent, ...rest} = codec;
    if (decision.e5ShapeFast && decision.route !== 'exact') Object.assign(rest, {e5ShapeFast: true, e5Floor: decision});
    if (decision.e5Shape) rest.e5Shape = stillCoding({...rest, effort: STILL_MEASURED_EFFORT, e5ShapeFast: true, e5Floor: decision.e5Shape}, decision.e5Shape, qualityIntent);
    return stillCoding(rest, decision, qualityIntent);
  };
  let closed = false;
  const number = codec => {
    if (options?.signal?.aborted) throw options.signal.reason;
    if (closed) throw fault('JXL_INTERNAL', 'ordinary-still-policy:result');
    return coding(codec, {quality: codec.qualityIntent * 100, route: 'photo', settled: true});
  };
  if ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) return {
    settleSync(codec, picture, {exactAllowed = true, jpeg, capQuality} = {}) {
      pending = null; later = null; laterAsked = false;
      const now = nativeRead(codec.qualityIntent, picture, {exactAllowed, effort: codec.effort, jpeg, capQuality});
      if (now !== null) return coding(codec, now);
      const native = pending; pending = null;
      if (!native) return number(codec);
      try {
        const decision = native.floor
          ? stillFloorNow(codec.qualityIntent, picture, native.floor, options?.signal, codec.effort)
          : nativeNow(codec.qualityIntent, picture, native, codec.effort, options?.signal, stillFloorNow);
        return coding(codec, decision);
      } finally { releaseWindows(); }
    },
    destroy() { closed = true; pending = null; later = null; reader?.destroy(); },
    fifthQuality(codec, picture) {
      pending = null; later = null; laterAsked = true; fifthAsked = true;
      try {
        const now = nativeRead(codec.qualityIntent, picture, {exactAllowed: true, effort: codec.effort});
        return now !== null ? coding(codec, now).quality : null;
      } finally { laterAsked = false; fifthAsked = false; }
    },
  }; else return {
    read(codec, picture, asked) {
      pending = null; later = null; laterAsked = asked?.floorLater === true; fifthAsked = asked?.fifthStart === true;
      try {
        const capabilities = asked && ('floorLater' in asked || 'fifthStart' in asked) ? (({floorLater: _later, fifthStart: _fifth, ...rest}) => rest)(asked) : asked;
        if (codec.qualityIntent !== undefined && capabilities?.exactAllowed === false) {
          const decision = codec.effort < measuringEffort ? reader.read(codec, picture, {...capabilities, exactAllowed: true}) : null;
          later = null;
          return decision?.facts && decision.facts.alpha !== false && decision.route === 'photo' ? coding(codec, decision) : number(codec);
        }
        const decision = reader.read(codec, picture, capabilities);
        return decision === null ? null : coding(codec, decision);
      } finally { fifthAsked = false; }
    },
    settleSync(codec, picture, {exactAllowed = true, jpeg, capQuality} = {}) {
      pending = null; later = null; laterAsked = false;
      const now = nativeRead(codec.qualityIntent, picture, {exactAllowed, effort: codec.effort, jpeg, capQuality});
      if (now !== null) return coding(codec, now);
      const native = pending; pending = null;
      if (!native) return number(codec);
      try {
        const decision = native.floor
          ? stillFloorNow(codec.qualityIntent, picture, native.floor, options?.signal, codec.effort)
          : nativeNow(codec.qualityIntent, picture, native, codec.effort, options?.signal, stillFloorNow);
        return coding(codec, decision);
      } finally { releaseWindows(); }
    },
    async project(codec, ownedPicture, {jpeg, floorLater = false} = {}) {
      const native = pending; pending = null; later = null; laterAsked = floorLater;
      const projected = await reader.project(ownedPicture);
      if (native) return coding(codec, await nativeOwned(codec, ownedPicture, native));
      if ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) return number(codec);
      if (codec.qualityIntent === undefined || !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && ownedPicture?.icc && !profileTransform(ownedPicture.icc)) return coding(codec, projected);
      if (ownedPicture?.colorSpace === 'display-p3') {
        if (filteredStill && codec.qualityIntent > 0.92 + 1e-9 && codec.effort < measuringEffort) {
          const view = statedView(ownedPicture, P3_TRANSFORM), facts = lowIntentFacts(view);
          const decision = facts.eligible && !facts.screenLike ? await statedNative(codec, view, facts, jpeg) : null;
          if (decision) return coding(codec, decision);
        }
        let decision = ordinaryStillDecision(codec.qualityIntent, ownedPicture, {effort: codec.effort, filteredStill, wide: true, jpeg, measuringEffort});
        if (filteredStill && codec.effort >= measuringEffort) return decision ? coding(codec, decision) : number(codec);
        if (decision && filteredStill && needsWideWindow(decision, codec.effort)) {
          decision = await ordinaryStillWindow(codec.qualityIntent, ownedPicture, decision, codec.effort, options?.signal, true);
          if (closed) throw fault('JXL_INTERNAL', 'ordinary-still-policy:closed');
        }
        if (decision) return coding(codec, decision);
      }
      if (statedPicture(ownedPicture)) {
        const {data, width, height} = ownedPicture, view = filteredStill ? statedView(ownedPicture) : {data, width, height}, facts = lowIntentFacts(view);
        const decision = facts.eligible && !facts.screenLike && (filteredStill ? await statedNative(codec, view, facts, jpeg)
          : ordinaryStillDecision(codec.qualityIntent, ownedPicture, {effort: codec.effort, filteredStill: true, jpeg, facts, measuringEffort}));
        if (decision) return coding(codec, decision);
      }
      return number(codec);
    },
    pending() { return pending !== null; },
    deferredFloor() { return later; },
    async floor(codec, picture, decision) {
      const fe = !S2_LOOK && codec.effort < 3 && decision?.facts && sharesLowPicture(codec.qualityIntent, decision.facts, codec.effort, {filteredStill: true, wide: false}) ? 3 : codec.effort;
      const floored = await stillFloor(codec.qualityIntent, picture, decision, options?.signal, fe);
      if (closed) throw fault('JXL_INTERNAL', 'ordinary-still-policy:closed');
      return coding(codec, floored);
    },
    destroy() { closed = true; pending = null; later = null; reader.destroy(); },
  };
}

export function predictedFacts(codec) {
  const intent = codec?.lowIntent;
  if (intent === undefined || !(intent > 0.92) || !(codec.quality < 100) || !((codec.effort ?? 0) < STILL_MEASURED_EFFORT)) return null;
  return {kept: 'lossy', measurements: [{...lookMetadata(), domain: 'predicted', floor: measuredLook(intent)}]};
}
