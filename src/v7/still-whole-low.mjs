// SPDX-License-Identifier: MIT
import {lowWholeCaptureSteps} from './capture-photo-runner.mjs';
import {timedSteps} from '../stage-trace.mjs';
import {shrinkSharedKernels} from '../kernel-runtime.mjs';
import {dropTransientPools} from '../call-scope.mjs';
import {part, complete} from '../bits.mjs';
import {measuredLook, LAND_KEEP, TILE_SIDE, settlesOnCoefficients} from '../photo-quality-table.mjs';
import {usesCoeffLookLanding} from './native-still-prediction.mjs';
import {ordinaryStillReader, predictedFacts, stillCoding} from './ordinary-still-policy.mjs';
import {stillFloorNow} from './ordinary-still-window.mjs';
import {windowsReady} from './ordinary-still-window.mjs';
import {settledFacts} from './low-intent-quality.mjs';
import {lowPhotoSteps, lowPhotoRoute, smoothPhoto} from './low-photo.mjs';
import {letteredSteps, lettersRead} from './page-route.mjs';
import {textFloorEligible, textFloorSteps} from '../text-floor.mjs';
import {smallPicture, subSixScale, singleGroup, smallPictures, smallLanding, smoothTileLayout, chromaDzMode} from '../photo-v6-settings.mjs';
import {wholePhotoTarget} from '../photo-whole-policy.mjs';
import {inspectPixels} from '../lossless.mjs';
import {lfCoderFor} from '../lf-coding.mjs';
import {makeEdgeGrid} from '../low-edge-grid.mjs';
import {lookWhole, lookTiles, over} from '../photo-look.mjs';
import {packLayoutDct, fixedStrategyImage} from '../varblock-core.mjs';
import {layoutPicture} from '../photo-layout-picture.mjs';
import {subImage} from '../photo-reconstruct-bands.mjs';
import {reconstructionRows} from '../band-geometry.mjs';
import {rebuildPicture, rebuildShown} from '../photo-rebuild.mjs';
import {photoXYBSteps} from '../photo-xyb.mjs';
import {prepareV6, v6Options, recycleBandPlanes} from '../photo-v6-planes.mjs';
import {planGate, lowPlanPictureSteps} from '../photo-whole-search.mjs';
import {pruneLayout} from '../photo-whole-search.mjs';
import {stillPhotoProvider} from '../photo-v6-provider.mjs';
import {plainLayout} from '../photo-plane-levels.mjs';
import {writeImageSteps} from '../photo-image-write.mjs';
import {lookMetadata, lowLexer} from '../look-table.mjs';
import {bespokeLookMeasure} from '../photo-look-bespoke.mjs';
import {cpuMeasure} from '../photo-measure.mjs';
import {seedLexer, lexerQuantOn} from '../visual-lexer-plan.mjs';
import {shapeGuideWasm} from '../visual-lexer-core.mjs';
import {journaled, journaling, stage, unit} from '../step-journal.mjs';
import {fail} from './primitives.mjs';
import {STILL_MEASURED_EFFORT} from '../effort-level.mjs';

export const LOW_MEASURED_PIXELS = 400000;
const lowDesigns = quality => quality >= 90 ? ['standard:0', 'dcBuckets:wanted'] : ['standard:0'];
const opaque = data => { for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) return false; return true; };

export const createStillWholeLowReader = options => ordinaryStillReader({...options, measuringEffort: STILL_MEASURED_EFFORT});
export const stillWholeLowPredictedFacts = codec => predictedFacts(codec);
export const prepareStillWholeLow = signal => windowsReady(signal);

export function stillWholeLowLexer(effort, makeLexer = (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_TEACH__ !== 'undefined' && __RAPIER_JXL_TEACH__ === true)) ? seedLexer : null, onLexerEvaluated) {
  if (!(effort >= 4 && effort <= 6) || !makeLexer) return null;
  const base = typeof makeLexer === 'function' ? makeLexer() : makeLexer;
  if (!base || !onLexerEvaluated) return base;
  return {...base,
    ...(base.lfGroup && {lfGroup: (rgba, w, h, intent, cb = onLexerEvaluated) => base.lfGroup(rgba, w, h, intent, cb)}),
    ...(base.plan && {plan: (rgba, w, h, q, intent, asked = effort, cb = onLexerEvaluated) => base.plan(rgba, w, h, q, intent, asked, cb)}),
  };
}

function lowRouteSteps(data, width, height, options, route, lexer = null) {
  return route ? lowPhotoSteps(data, width, height, {...options, colorSpace: 'srgb'}, route, lexer) : null;
}

export const stillWholeLowTargetSteps = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true && !(typeof __RAPIER_JXL_TEACH__ !== 'undefined' && __RAPIER_JXL_TEACH__ === true)) ? null : function stillWholeLowTargetSteps(data, width, height, settings, {intent, signal, selected, lexer, onLexerEvaluated, fit} = {}) {
  const singleSmall = smallLanding(width, height, settings.effort);
  if (settlesOnCoefficients(settings.effort) && (settings.effort === 4 && !singleSmall || width * height > LOW_MEASURED_PIXELS) && usesCoeffLookLanding(intent)) return null;
  if (lexer?.seed && width * height > LOW_MEASURED_PIXELS) return null;
  if (Math.max(width, height) > TILE_SIDE) return null;
  const isSmoothSmall = singleSmall && smoothPhoto(data, width, height);
  if ((settings.colorSpace ?? 'srgb') !== 'srgb' || (singleSmall ? settings.quality >= 100 : settings.quality >= 95) ||
    (singleSmall ? !isSmoothSmall && subSixScale(width, height) : smallPicture(width, height)) || !opaque(data) ||
    (!isSmoothSmall && (inspectPixels(data, width, height).palette || textFloorEligible(data, width, height, settings)))) return null;
  const lowSettings = settings.lowIntent !== undefined ? settings : {...settings, lowIntent: intent};
  const route = lowPhotoRoute(data, width, height, lowSettings, settledFacts.get(data));
  if (!route) return null;
  let {plan} = isSmoothSmall || !lexer ? {plan: null} : planGate(lexer, data, width, height, lowSettings.quality, intent, lowSettings.effort, onLexerEvaluated);
  if (!fit && intent >= 0.75 && (isSmoothSmall || (singleSmall && !plan)))
    plan = {layout: smoothTileLayout(width, height), smoothTile: isSmoothSmall, options: {compactDct8: true, tableBands: 6, dct8Bands: 8}};
  if (width * height > 2097152) { dropTransientPools(); shrinkSharedKernels(); }
  const ownLexer = lowLexer() && (lowSettings.effort === 4 || lowSettings.effort === 5) ? lexer : null;
  return plan ? timedSteps('low-plan-route', lowMeasuredSteps(data, width, height, lowSettings, {signal, selected, intent, route, lexer: ownLexer}, plan)) : null;
}


export const lowShapesOn = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_LOW_SHAPES === false);
const SHAPE_DUMMY_8X8 = /* @__PURE__ */ new Uint8Array(8 * 8 * 4).fill(128);
const SHAPE_WRITTEN_UNDER = 0.15;

export function fastShapeLayout(data, width, height, grid, guide) {
  const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8);
  const hints = guide.hints, mhf = guide.maskHf, rawLay = guide.recipe?.layout ?? [];
  const tilesX = stride >> 2, tilesY = rows >> 2;
  if (!tilesX || !tilesY) return pruneLayout(rawLay);
  const tileBlocks = Array.from({length: tilesX * tilesY}, () => []);
  const out = [];
  for (const b of rawLay) {
    const tx = b.bx >> 2, ty = b.by >> 2;
    if (tx < tilesX && ty < tilesY && (tx * 32 + 32) <= width && (ty * 32 + 32) <= height) tileBlocks[ty * tilesX + tx].push(b);
    else out.push(b);
  }
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      const list = tileBlocks[ty * tilesX + tx];
      const bx = tx * 4, by = ty * 4, left = bx * 8, top = by * 8;
      const h32 = hints[by * stride + bx];
      if (list.length === 1 && list[0].id === 5) {
        if ((h32 & 192) === 0 || !grid.edge(left, top, 32, 32)) { out.push(list[0]); continue; }
        for (let qy = 0; qy < 4; qy += 2) for (let qx = 0; qx < 4; qx += 2) out.push({id: 4, bx: bx + qx, by: by + qy});
        continue;
      }
      let mergedCells = 0;
      for (const b of list) if (b.id !== 0) mergedCells += b.id === 5 ? 16 : b.id === 4 ? 4 : 2;
      if (mergedCells >= 12) {
        let minH = Infinity, maxH = 0, sharpFlag = false;
        for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
          const idx = (by + dy) * stride + bx + dx;
          if ((hints[idx] & 192) !== 0) { sharpFlag = true; break; }
          const v = mhf[idx];
          if (v < minH) minH = v;
          if (v > maxH) maxH = v;
        }
        if (!sharpFlag && maxH <= 3.0 && (maxH - minH) <= 1.75 && (maxH <= 1.55 || !grid.edge(left, top, 32, 32))) {
          out.push({id: 5, bx, by});
          continue;
        }
      }
      for (const b of list) out.push(b);
    }
  }
  out.sort((a, b) => a.by - b.by || a.bx - b.bx);
  return pruneLayout(out);
}

function scoreImageWhole(image, wholeMeter) {
  const {width, height} = image, stride = image.components[0].stride;
  const stream = wholeMeter.begin();
  try {
    for (let y0 = 0; y0 < height; y0 += 256) {
      const y1 = Math.min(height, y0 + 256);
      const [by0, by1] = reconstructionRows(image, y0, y1);
      const skip = (y0 - by0 * 8) * width, count = (y1 - y0) * width;
      const made = rebuildPicture(subImage(image, 0, by0, stride, by1), {views: true, sliceFrom: skip, sliceCount: count});
      const rowRgba = made.sliced ? made.rgba : made.rgba.subarray(skip * 4, (skip + count) * 4);
      stream.push(y0, y1 - y0, [rowRgba]);
    }
    return stream.finish()[0];
  } finally {
    stream.release();
  }
}

function predictShapeStartQuality(intent, qV6, rawSqShare, spread, tilesCount) {
  const qPct = intent * 100, minGabQ = qPct >= 88 ? 85.05 : 36;
  if (tilesCount <= 1) {
    const lift1 = qPct <= 91 ? 0.45 + 1.50 * Math.max(0, rawSqShare - 0.30)
      : qPct <= 96 ? 0.30 + 1.15 * Math.max(0, rawSqShare - 0.30)
      : -0.15 + 0.45 * Math.max(0, rawSqShare - 0.30);
    return Math.max(minGabQ, Math.min(99.2, Math.round((qV6 + lift1) * 100) / 100));
  }
  const shapeLift = (qPct <= 91 ? 2.35 : qPct <= 96 ? 2.15 : 1.55) * Math.max(0, Math.min(1, (rawSqShare - 0.25) / 0.67));
  const qHomo = qV6 + 0.42 + shapeLift;
  if (spread <= 1.46) return Math.max(minGabQ, Math.min(99.2, Math.round(qHomo * 100) / 100));
  const wInhom = Math.min(1, (spread - 1.46) / 0.30);
  const baseShelf = qPct - (qPct <= 91 ? 1.15 : qPct <= 96 ? 1.55 : 1.75);
  const spreadAdd = Math.min(1.45, 0.68 * Math.max(0, spread - 1.80)) * (qPct <= 91 ? 1.0 : qPct <= 96 ? 0.72 : 0.55);
  const qShelf = baseShelf + spreadAdd;
  const qHigh = spread >= 1.76 && qPct > 96 ? qShelf : Math.max(qHomo, qShelf);
  return Math.max(minGabQ, Math.min(99.2, Math.round(((1 - wInhom) * qHomo + wInhom * qHigh) * 100) / 100));
}

export const fastShapeEffort5Steps = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ||
    (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) ||
    (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? null : function* fastShapeEffort5Steps(data, width, height, settings, {intent, signal, selected, lexer, onLexerEvaluated, shapesOnly = false}) {
  const emit = (bytes, score, floor) => {
    if (bytes) selected?.({kept: 'lossy', measurements: Number.isFinite(score) ? [{...lookMetadata(), score, floor, domain: 'encoder-reconstruction'}] : []});
    return bytes;
  };
  const lowSettings = settings.lowIntent !== undefined ? settings : {...settings, lowIntent: intent};
  let liveImg = null, liveRoute = null, liveFloored = null;
  const fallbackDct8 = function* () {
    const rawData = data.subarray(0, data.length);
    const route = liveRoute ?? lowPhotoRoute(rawData, width, height, lowSettings, settledFacts.get(data) ?? settledFacts.get(rawData));
    const floored = liveFloored ?? (yield* unit('e5-fast-fb-floor', () => stillCoding(lowSettings, stillFloorNow(intent, {data: rawData, width, height, colorSpace: 'srgb'}, settings.e5Floor, signal, 5), intent)));
    const ownLex = lowLexer() ? lexer : null;
    const bytes = yield* lowRouteSteps(rawData, width, height, floored, route, ownLex);
    return emit(bytes, floored?.measuredScore ?? measuredLook(intent), measuredLook(intent));
  };
  const landed = yield* unit('e5-fast-land', () => {
    const rawData = data.subarray(0, data.length);
    const facts = settledFacts.get(data) ?? settledFacts.get(rawData);
    const route = lowPhotoRoute(rawData, width, height, lowSettings, facts);
    liveRoute = route;
    if (!lowShapesOn() || (route !== 'xyb' && route !== 'xyb-smooth') || !opaque(rawData) || textFloorEligible(rawData, width, height, lowSettings))
      return {fallback: true};
    const actLex = lexer?.seed ? lexer : seedLexer();
    if (actLex.testPlan) return {fallback: true};
    const guide = shapeGuideWasm(actLex.packet, rawData, width, height, intent, intent * 100);
    actLex.ran = true;
    if (actLex.id && typeof onLexerEvaluated === 'function') onLexerEvaluated(actLex.id);
    const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), totalCells = stride * rows;
    let rawSq = 0;
    for (const b of (guide?.recipe?.layout ?? [])) {
      if (b.id === 5) rawSq += 16;
      else if (b.id === 4) rawSq += 4;
    }
    const rawSqShare = rawSq / totalCells;
    if (!guide?.pays || rawSqShare < 0.50) return {fallback: true};

    const tiles = lookTiles(width, height);
    let spread = 1;
    if (tiles.length > 1) {
      let minT = Infinity, maxT = 0;
      for (const t of tiles) {
        let s = 0, n = 0;
        const y1 = Math.ceil((t.y0 + t.th) / 8), x1 = Math.ceil((t.x0 + t.tw) / 8);
        for (let by = t.y0 >> 3; by < y1; by++) for (let bx = t.x0 >> 3; bx < x1; bx++) { s += guide.maskHf[by * stride + bx]; n++; }
        const m = n ? s / n : 0;
        if (m < minT) minT = m;
        if (m > maxT) maxT = m;
      }
      spread = maxT / (minT + 0.01);
    }
    const grid = makeEdgeGrid(rawData, width * 4);
    const layout = fastShapeLayout(rawData, width, height, grid, guide);
    if (!layout) return {fallback: true};
    let varCells = 0, c32Cells = 0;
    for (const b of layout) if (b.id !== 0) {
      const a = b.id === 5 ? 16 : b.id === 4 ? 4 : 2;
      varCells += a;
      if (b.id === 5) c32Cells += 16;
    }
    if (varCells < 0.20 * totalCells) return {fallback: true};
    const c32Share = c32Cells / totalCells;
    const floor = measuredLook(intent);
    const q0 = predictShapeStartQuality(intent, settings.quality, rawSqShare, spread, tiles.length);
    const initSlope = over('slope', 0.72);
    const prepared = prepareV6(rawData, width, height, {}, {}, {banded: true, upload: true});
    const provider = stillPhotoProvider(prepared);
    const wholeMeter = lookWhole(rawData, width, height, Infinity);
    let dctPack = null;
    try {
      const baseGab = v6Options(prepared, q0).gaborish;
      const base0 = provider.base(q0, {keepPlanes: true, noLevels: true});
      if (!base0.planes) return {fallback: true};
      dctPack = packLayoutDct(base0.planes, stride, rows, layout);
      prepared.pooledPlanes = null;
      prepared.pres?.clear();
      const cleanBase0 = {...base0, planes: undefined, planeRows: undefined};
      const blockOpts = {...provider.blockOptions(base0), compactDct8: true, tableBands: 6, dct8Bands: 8};
      const evalDirect = qTry => {
        signal?.throwIfAborted();
        const optsTry = {...v6Options(prepared, qTry), noLevels: true};
        let b;
        if (optsTry.gaborish !== baseGab) b = {...provider.base(qTry, {keepPlanes: true, noLevels: true}), planeRows: undefined};
        else if (qTry === q0 && dctPack) b = {...cleanBase0, dctPack};
        else {
          const probe = complete(photoXYBSteps(SHAPE_DUMMY_8X8, 8, 8, qTry, optsTry));
          b = {...cleanBase0, components: base0.components.map((c, i) => ({...c, quant: probe.components[i].quant})),
            quantScale: probe.quantScale, epf: probe.epf, deadzone: probe.deadzone, gab: probe.gab, ...(dctPack && {dctPack})};
        }
        const opts = {...blockOpts, deadzone: b.deadzone, ...(qTry > 85 && {gentleChromaDz: chromaDzMode(prepared.facts?.grain, prepared.facts?.flat, intent)})};
        const img = layoutPicture(b, width, height, layout, opts, true);
        const raw = scoreImageWhole(img, wholeMeter);
        return {q: qTry, s: raw - SHAPE_WRITTEN_UNDER, raw, img};
      };

      const r0 = evalDirect(q0);
      const fastOne = !!settings.coeffLand;
      const band = floor + (fastOne ? 0.90 : 0.42);
      let hi = r0.s >= floor ? r0 : null, lo = r0.s < floor ? r0 : null;
      const seen = [r0];
      if (!(hi && hi.s <= band)) {
        const slope0 = Math.max(initSlope, Math.min(2.2, 10.0 / Math.max(3.6, 100 - q0)));
        const stepAim = r0.s < floor ? floor + 0.16 : floor + 0.14;
        const maxJump = q0 >= 94 ? 1.8 : q0 >= 91 ? 2.6 : 4.8;
        const q1 = Math.max(lo ? lo.q + 0.06 : 36, Math.min(hi ? hi.q - 0.06 : 99.3, Math.round((q0 + Math.max(-maxJump, Math.min(maxJump, (stepAim - r0.s) / slope0))) * 100) / 100));
        if (Math.abs(q1 - q0) >= 0.04) {
          const r1 = evalDirect(q1);
          seen.push(r1);
          if (r1.s >= floor) { if (!hi || r1.q < hi.q) hi = r1; }
          else if (!lo || r1.q > lo.q) lo = r1;
        }
      }
      if (!fastOne && hi && !lo && seen.length >= 2 && hi.s > floor + 0.55) {
        const minQ = intent >= 0.88 ? 85.05 : 36;
        const prevHi = seen[0];
        if (prevHi !== hi && prevHi.q > hi.q + 0.05 && hi.q > minQ + 0.08) {
          const sl = Math.max(0.30, Math.min(2.2, (prevHi.s - hi.s) / (prevHi.q - hi.q)));
          const q2 = Math.max(minQ, Math.round((hi.q - Math.min(4.5, (hi.s - (floor + 0.16)) / sl)) * 100) / 100);
          if (hi.q - q2 >= 0.08) {
            const r2 = evalDirect(q2);
            seen.push(r2);
            if (r2.s >= floor) hi = r2; else lo = r2;
          }
        }
      }
      if (lo && hi && hi.s > band && hi.q - lo.q >= 0.25) {
        const sec = Math.max(0.25, Math.min(2.2, (hi.s - lo.s) / (hi.q - lo.q)));
        const qm = Math.round((lo.q + (floor + 0.14 - lo.s) / sec) * 100) / 100;
        if (qm > lo.q + 0.05 && qm < hi.q - 0.05) {
          const rm = evalDirect(qm);
          seen.push(rm);
          if (rm.s >= floor) hi = rm; else lo = rm;
        }
      }
      for (let step = 0; !hi && step < 2; step++) {
        const highest = seen.reduce((m, x) => x.q > m.q ? x : m, seen[0]);
        if (highest.q >= 99.3) break;
        const prev = seen.filter(x => x !== highest).sort((a, b) => b.q - a.q)[0];
        const slope0 = Math.max(initSlope, Math.min(2.2, 10.0 / Math.max(3.6, 100 - q0)));
        const rise = prev && highest.q - prev.q >= 0.05 && (highest.s - prev.s) / (highest.q - prev.q) > 0.10
          ? Math.min(2.2, (highest.s - prev.s) / (highest.q - prev.q)) : slope0;
        const next = Math.min(99.3, Math.round((highest.q + Math.max(0.5, (floor + 0.20 - highest.s) / rise)) * 100) / 100);
        if (next <= highest.q) break;
        const rn = evalDirect(next);
        seen.push(rn);
        if (rn.s >= floor) hi = rn;
      }
      if (!hi) return {fallback: true};
      liveImg = hi.img;
      return {fallback: false, q: hi.q, layout, c32Share, score: hi.raw, floor};
    } finally {
      wholeMeter.release();
      if (dctPack?.planes) recycleBandPlanes(dctPack.planes);
      if (prepared.pres) for (const p of prepared.pres.values()) if (p !== dctPack?.planes) recycleBandPlanes(p);
      if (prepared.pooledPlanes && prepared.pooledPlanes !== dctPack?.planes) recycleBandPlanes(prepared.pooledPlanes);
      prepared.pooledPlanes = null;
      prepared.pres?.clear();
    }
  });
  if (landed.fallback) return shapesOnly ? null : yield* fallbackDct8();
  let img = liveImg;
  if (!img) {
    const rawData = data.subarray(0, data.length);
    const prepared = prepareV6(rawData, width, height, {}, {}, {banded: true, upload: true});
    const provider = stillPhotoProvider(prepared);
    try {
      const b = {...provider.base(landed.q, {keepPlanes: true, noLevels: true}), planeRows: undefined};
      const opts = {...provider.blockOptions(b), compactDct8: true, tableBands: 6, dct8Bands: 8,
        deadzone: b.deadzone, ...(landed.q > 85 && {gentleChromaDz: chromaDzMode(prepared.facts?.grain, prepared.facts?.flat, intent)})};
      img = layoutPicture(b, width, height, landed.layout, opts, true);
    } finally {
      if (prepared.pooledPlanes) { recycleBandPlanes(prepared.pooledPlanes); prepared.pooledPlanes = null; }
      prepared.pres?.clear();
    }
  }
  const pixels = width * height;
  const designs = pixels < 1e6 ? lowDesigns(landed.q) : ['standard:0'];
  const lf = pixels >= 1e6 ? lfCoderFor(4) : undefined;
  const useOrders = !settings.coeffLand && landed.c32Share >= 0.55 && pixels < 3e6;
  const writeImg = useOrders ? {...img, lowOrders: true} : img;
  const bytes = yield* writeImageSteps(writeImg, 5, undefined, designs, lf);
  return emit(bytes, landed.score, landed.floor);
};

function lowShownMeasure(data, width, height) {
  const measure = cpuMeasure(data, width, height, {
    native: true,
    immutable: true,
    cacheBytes: 0,
    rgbaOutputs: image => {
      const shown = rebuildShown(image);
      return [{kind: 'package', rgba: shown.rgba}, {kind: 'native', rgba: shown.native()}];
    },
  });
  return {measure: (image, want) => measure(image, want), destroy: () => measure.destroy()};
}

function* lowMeasuredSteps(data, width, height, settings, {signal, selected, intent, route, lexer = null}, plan) {
  const emitSelected = (bytes, look) => {
    if (bytes)
      selected?.({kept: 'lossy', measurements: Number.isFinite(look) ? [{...lookMetadata(), score: look, domain: 'encoder-reconstruction'}] : []});
    return bytes;
  };
  if (smallPictures() && singleGroup(width, height) && journaling()) {
    const out = yield* stage('low-small', function* () {
      let look = NaN;
      const bytes = yield* runLowMeasuredSteps(data, width, height, settings, {signal, intent, route, lexer}, plan, (b, l) => { look = l; return b; });
      return {bytes, look};
    }, undefined, true);
    return emitSelected(out.bytes, out.look);
  }
  return yield* runLowMeasuredSteps(data, width, height, settings, {signal, intent, route, lexer}, plan, emitSelected);
}

function* runLowMeasuredSteps(data, width, height, settings, {signal, intent, route, lexer = null}, plan, answer) {
  const isSmallSingle = smallPictures() && singleGroup(width, height), smoothTiny = !!(plan.smoothTile && Math.min(width, height) <= 64);
  let plainImage = null;
  let own = smoothTiny ? null : yield* part(lowRouteSteps(data, width, height, {...settings, observe: image => { plainImage = image; }}, route, lexer), 0, 3);
  if (!smoothTiny && !own) throw fail('JXL_INTERNAL', 'still-photo-target:low-own');
  if (!smoothTiny && !plainImage) return answer(own);
  const ownOr = function* () { return own ?? (yield* part(lowRouteSteps(data, width, height, settings, route, lexer), 0, 3)); };
  const meter = (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? lowShownMeasure(data, width, height) : bespokeLookMeasure(data, width, height, signal), want = {ssimulacra2: true, butteraugli: false};
  const keep = over('rebuild', LAND_KEEP);
  try {
    const score = function* (image, minScore) {
      const v = meter.measure(image, minScore === undefined ? want : {...want, minScore});
      return (typeof v?.next === 'function' ? yield* v : v).ssimulacra2;
    };
    const fastLow = lexerQuantOn();
    if (fastLow && intent !== undefined && own) {
      plainImage = null;
      const T = measuredLook(intent), bar = T + keep;
      const made = yield* part(lowPlanSteps(data, width, height, settings, {signal}, plan), 1, 3);
      try {
        const planLook = yield* score(made.image);
        if (planLook < bar) {
          if (planLook >= bar - over('rebuild', 0.35)) {
            const slope = over('slope', Math.max(0.5, 0.9 + 0.02 * (settings.quality - 70)));
            const upperQ = Math.min(99.3, Math.round((settings.quality + (bar + over('rebuild', 0.12) - planLook) / slope) * 100) / 100);
            if (upperQ > settings.quality + 0.04) {
              const lifted = yield* lowPlanSteps(data, width, height, {...settings, quality: upperQ}, {signal}, plan);
              try {
                const liftedLook = yield* score(lifted.image, bar);
                if (liftedLook >= bar) {
                  const smaller = yield* lifted.write();
                  if (smaller && smaller.length < own.length) return answer(smaller, liftedLook);
                }
              } finally { lifted.release(); }
            }
          }
          return answer(own);
        }
        if (planLook > T + over('rebuild', 0.6)) {
          const slope = over('slope', Math.max(0.5, 0.9 + 0.02 * (settings.quality - 70))), lowerQ = Math.round((settings.quality - (planLook - (T + over('rebuild', 0.3))) / slope) * 100) / 100;
          const again = yield* lowPlanSteps(data, width, height, {...settings, quality: lowerQ}, {signal}, plan);
          try {
            const lowerLook = yield* score(again.image);
            if (lowerLook >= bar) {
              const smaller = yield* again.write();
              if (smaller && smaller.length < own.length) return answer(smaller, lowerLook);
            }
          } finally { again.release(); }
        }
        const photo = yield* made.write();
        if (photo && photo.length < own.length) return answer(photo, planLook);
        return answer(own);
      } finally { made.release(); }
    }
    let ownLook = smoothTiny ? NaN : yield* score(plainImage), raisedQ = NaN;
    plainImage = null;
    if (intent !== undefined && !isSmallSingle && !smoothTiny) {
      const T = measuredLook(intent);
      let q = settings.quality, look = ownLook, prevQ = NaN, prevLook = NaN;
      for (let up = 0; up < 3 && look < T + keep && q < 99.2; up++) {
        const defSlope = over('slope', Math.max(0.5, 0.9 + 0.02 * (q - 70)));
        const slope = Number.isFinite(prevQ) && q - prevQ > 0.15 ? Math.max(0.2, Math.min(2.5, (look - prevLook) / (q - prevQ))) : defSlope;
        const nextQ = Math.min(99.3, Math.round((q + Math.max(0.5, (T + keep + 0.25 - look) / slope)) * 100) / 100);
        let image = null;
        const bytes = yield* part(lowRouteSteps(data, width, height, {...settings, quality: nextQ, observe: i => { image = i; }}, route, lexer), 0, 3);
        if (!bytes || !image) break;
        const next = yield* score(image); image = null;
        prevQ = q; prevLook = look; q = nextQ; look = next;
        own = bytes; ownLook = next; raisedQ = q;
      }
      let lo = [prevQ, prevLook], hi = [q, look];
      for (let back = 0; back < 2 && Number.isFinite(lo[0]) && lo[1] < T + keep && hi[1] > T + keep + 0.6; back++) {
        const backQ = Math.round((lo[0] + (T + keep + 0.25 - lo[1]) * (hi[0] - lo[0]) / (hi[1] - lo[1])) * 100) / 100;
        if (!(backQ > lo[0] + 0.05 && backQ < hi[0] - 0.05)) break;
        let image = null;
        const bytes = yield* part(lowRouteSteps(data, width, height, {...settings, quality: backQ, observe: i => { image = i; }}, route, lexer), 0, 3);
        if (!bytes || !image) break;
        const reading = yield* score(image); image = null;
        if (reading >= T + keep) { hi = [backQ, reading]; if (bytes.length < own.length) { own = bytes; ownLook = reading; raisedQ = backQ; } }
        else lo = [backQ, reading];
      }
    }
    const minPlanQ = 8;
    const targetLook = intent !== undefined ? (isSmallSingle && smallPicture(width, height) ? wholePhotoTarget(0, intent, false, true, Math.min(width, height) < 57 && Math.sqrt(width * height)) : measuredLook(intent)) : NaN;
    const bar = smoothTiny ? targetLook + keep : intent !== undefined ? Math.min(ownLook, targetLook + keep) : ownLook;
    let startQ = Math.max(minPlanQ, settings.quality);
    const rose = Number.isFinite(raisedQ);
    let made = yield* part(lowPlanSteps(data, width, height, {...settings, quality: startQ}, {signal}, plan), 1, 3);
    try {
      let planLook = yield* score(made.image, isSmallSingle || rose ? undefined : bar);
      for (let up = 0; (isSmallSingle || rose) && up < 2 && planLook < bar && startQ < 99.2; up++) {
        const sharedPrep = made.prepared;
        made.release();
        startQ = Math.min(99.3, Math.round((startQ + Math.max(2.0, (bar + 0.25 - planLook) / 0.45)) * 100) / 100);
        made = yield* lowPlanSteps(data, width, height, {...settings, quality: startQ}, {signal}, plan, sharedPrep);
        planLook = yield* score(made.image);
      }
      if (planLook < bar) return answer(yield* ownOr(), ownLook);
      let photo = null, kept = planLook;
      photo = yield* made.write();
      if (photo && intent !== undefined) {
        const T = targetLook;
        let curQ = startQ, curLook = planLook, prevQ = NaN, prevLook = NaN, under = null;
        for (let step = 0; step < (isSmallSingle || rose ? 4 : 1) && curLook > T + over('rebuild', 0.6); step++) {
          const defSlope = over('slope', Math.max(0.5, 0.9 + 0.02 * (curQ - 70)));
          const slope = (isSmallSingle || rose) && Number.isFinite(prevQ) && prevQ - curQ > 0.15 ? Math.max(0.08, Math.min(2.5, (prevLook - curLook) / (prevQ - curQ))) : defSlope;
          const lowerQ = under ? Math.round((under[0] + (T + keep + 0.25 - under[1]) * (curQ - under[0]) / (curLook - under[1])) * 100) / 100
            : Math.max(minPlanQ, Math.round((curQ - (curLook - (T + over('rebuild', 0.3))) / slope) * 100) / 100);
          if (under && !(lowerQ > under[0] + 0.05)) break;
          if (!(lowerQ < curQ - 0.05)) break;
          const again = yield* lowPlanSteps(data, width, height, {...settings, quality: lowerQ}, {signal}, plan, isSmallSingle ? made.prepared : null);
          try {
            const lowerLook = yield* score(again.image);
            if (!(lowerLook >= T + keep)) { if (!rose) break; under = [lowerQ, lowerLook]; continue; }
            const smaller = yield* again.write();
            if (smaller && (!photo || smaller.length < photo.length)) { photo = smaller; kept = lowerLook; }
            prevQ = curQ; prevLook = curLook; curQ = lowerQ; curLook = lowerLook;
          } finally { again.release(); }
        }
      }
      if (photo && (!own || photo.length < own.length)) return answer(photo, kept);
      return answer(yield* ownOr(), ownLook);
    } finally { made.release(); }
  } finally { meter.destroy?.(); }
}

function* lowPlanSteps(data, width, height, settings, {signal}, plan, sharedPrepared = null) {
  const useUpload = !(smallPictures() && subSixScale(width, height));
  const quality = settings.quality, prepared = sharedPrepared ?? prepareV6(data, width, height, {}, {}, {banded: true, upload: useUpload, effort: settings.effort});
  const writeEffort = smallPictures() && singleGroup(width, height) ? Math.max(settings.effort, 5) : settings.effort;
  if (plan.smoothTile) {
    const provider = stillPhotoProvider(prepared), base = provider.base(quality, {keepPlanes: true, filter: 'plain'});
    const image = fixedStrategyImage(base, width, height, {...provider.blockOptions(base), ...(plan.options ?? {}), layout: plan.layout}).image;
    signal?.throwIfAborted();
    yield 0.5;
    return {image, prepared, release: () => {}, write: () => timedSteps('entropy-write', part(writeImageSteps(image, writeEffort, undefined, lowDesigns(quality)), 1, 2))};
  }
  const banded = yield* lowPlanPictureSteps(prepared, plan, quality, signal);
  let image;
  if (banded) image = banded.image;
  else {
    const provider = stillPhotoProvider(prepared), {field, sharpness, transforms, epfScale = 1.0} = plan;
    let base = provider.base(quality, {keepPlanes: true, ...(field && {fieldScale: field}), ...(sharpness && {sharpness})});
    if (epfScale !== 1.0 && base.epf) base = {...base, epf: base.epf * epfScale};
    const options = {...(plan.providerBlocks || !plan.options ? provider.blockOptions(base) : {}), ...(plan.options ?? {}), ...(quality > 85 && {gentleChromaDz: chromaDzMode(prepared.facts?.grain, prepared.facts?.flat)}), ...(transforms && {transforms})};
    image = fixedStrategyImage(base, width, height, {...options, layout: plainLayout(base)}).image;
  }
  signal?.throwIfAborted();
  yield 0.5;
  return {image, prepared, release: () => banded?.release(), write: () => timedSteps('entropy-write', part(writeImageSteps(image, writeEffort, undefined, lowDesigns(quality)), 1, 2))};
}

export const stillWholeLowRoute = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : async function stillWholeLowRoute(picture, settings, {intent, target, read, lossy, hooks, selected, exact}) {
  const {data, width, height} = picture;
  const lettered = read && await lettersRead(hooks.journal, picture, settings) ? letteredSteps(picture, settings, intent, exact, selected) : null;
  const route = !lettered && !target ? await journaled(hooks.journal, 'low-route', () => lowPhotoRoute(data, width, height, settings, settledFacts.get(data))) : null;
  const floored = lossy && !target && await journaled(hooks.journal, 'text-floor', () => textFloorEligible(data, width, height, settings, settledFacts.get(data)));
  const low = lettered ? null : target ?? lowRouteSteps(data, width, height, settings, route, lowLexer() && (settings.effort === 4 || settings.effort === 5) ? hooks.lexer : null);
  const measuredFast = !(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) &&
    !lettered && !target && !!route && settings.effort === STILL_MEASURED_EFFORT &&
    Number.isFinite(settings.measuredScore) && settings.measuredScore >= settings.measuredFloor;
  return {
    lettered,
    low,
    wrap: coded => {
      if (!measuredFast) return floored ? textFloorSteps(coded, data, width, height, settings.colorSpace) : coded;
      return (function* () {
        let lossy = null;
        const run = (function* () { return lossy = yield* coded; })();
        const bytes = yield* (floored ? textFloorSteps(run, data, width, height, settings.colorSpace) : run);
        if (bytes && bytes === lossy)
          selected?.({kept: 'lossy', measurements: [{...lookMetadata(), score: settings.measuredScore, floor: settings.measuredFloor, domain: 'encoder-reconstruction'}]});
        return bytes;
      })();
    },
  };
}

export function* stillWholeLowCaptureSteps(data, width, height, {effort, readingIntent, signal, facts, lexer, onLexerEvaluated, exactSteps, capQuality}) {
  const activeLexer = lexer ? stillWholeLowLexer(effort, lexer, onLexerEvaluated) : null;
  const targetSteps = activeLexer && stillWholeLowTargetSteps ? (settings, selected) => stillWholeLowTargetSteps(data, width, height, settings, {
    intent: readingIntent,
    signal,
    selected,
    lexer: activeLexer,
    onLexerEvaluated,
  }) : null;
  return yield* lowWholeCaptureSteps(data, width, height, {effort, readingIntent, signal, facts, exactSteps, capQuality, targetSteps, lexer: activeLexer});
}
