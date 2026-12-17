import {makeEdgeGrid} from './low-edge-grid.mjs';
import {shrinkSharedKernels, arenaTop, releaseArena} from './kernel-runtime.mjs';
import {dropTransientPools} from './call-scope.mjs';
import {TRANSFORMS} from './vardct-strategies.mjs';
// SPDX-License-Identifier: MIT
import {retainsWhole, BAND_PIXELS, RETAINED_BYTES, ONE_PLANE_BYTES, smallHost, bandRetainCap} from './memory-device.mjs';
import {shown} from './photo-shown.mjs';
import {complete} from './bits.mjs';
import {inspectPixels} from './lossless.mjs';
import {quantFieldValue} from './vardct-planes.mjs';
import {compatiblePooledMerge} from './quant-field-block.mjs';
import {prepareV6, gaborishRows, v6Options, recycleBandPlanes, takeBandPlanes} from './photo-v6-planes.mjs';
import {V6, GABORISH, blockSearchOptions, grainOf, grainSample, SMALL_PIXELS, LUMA_LOW_MIN_PIXELS, quantWeightsOn, quantWeightBlockExtras, chromaDzMode} from './photo-v6-settings.mjs';
import {edgeColorOn, measureColorEdges, SMALL_EDGE_CHROMA, GRAPHIC_EDGE_CHROMA, SUB98_EDGE_CHROMA, SUB98_GRAPHIC_CHROMA, CANOPY_EDGE_CHROMA} from './photo-v6-settings.mjs';
import {v6For, smallPicture, subSixScale, singleGroup, smallPictures, smoothTileLayout, highQMode, highQSmallBlocks} from './photo-v6-settings.mjs';
const subSixPicture = (w, h) => smallPictures() ? subSixScale(w, h) : smallPicture(w, h);
import {journalFact, JOIN, unit, stage, journaling} from './step-journal.mjs';
import {smoothPhoto} from './v7/low-photo.mjs';
import {stillPhotoProvider} from './photo-v6-provider.mjs';
import {photoXYBSteps, XYB_TABLES} from './photo-xyb.mjs';
import {photoXYBBand} from './photo-bands.mjs';
import {turn} from './turn.mjs';
import {transformDCT8, dct8Basis} from './photo-dct.mjs';
import {lowWholePhoto} from './photo-low.mjs';
import {writeImageSteps} from './photo-image-write.mjs';
import {raisedPlanLf} from './photo-split.mjs';
import {qualitySteps} from './photo-quality-search.mjs';
import {plainLayout, planeLayoutSteps, planeLevelsSteps} from './photo-plane-levels.mjs';
import {planeSearchSteps, planeSearchLayoutSteps} from './photo-plane-search.mjs';
import {SHARED_PHOTO_SEARCH as SHARED_SEARCH} from './photo-plane-measured.mjs';
import {spannedSteps} from './photo-measured-steps.mjs';
import {candidateImageSteps} from './photo-search.mjs';
import {maskEnergy, maskWeights, perceptualMaskField} from './photo-mask.mjs';
import {maskChroma} from './photo-mask-chroma.mjs';
import {octileQf, octileField, withOctileField} from './photo-octile-field.mjs';
import {memoryPlan, s2Admitted} from './memory-plan.mjs';
import {materialize, fixedStrategyImage, packLayoutDct} from './varblock-core.mjs';
import {packedPicture, packedPictureSteps} from './photo-packed-picture.mjs';
import {progressiveWritten} from './progressive-mode.mjs';
import {learnedOrders, optimalLearnedOrders, sameOrderPasses} from './varblock-write.mjs';
import {varDCTSteps, WRITE_BOUND} from './vardct.mjs';
import {coefficientOrderSteps} from './coefficient-effort.mjs';
import {strategyAnsSteps, strategyLfLowerBound, strategyOrderEntry, dct8SharedOf, progressiveTwin, progressiveCarried, progressiveKept, passesKept, keptPasses, answeredLength} from './coefficient-ans.mjs';
import {wholePhotoTarget, wholePhotoFloor, wholePhotoSmaller, wholePhotoMeasurements} from './photo-whole-policy.mjs';
import {admitSize} from './admit.mjs';
import {s2Dimensions, s2RGBA} from './ssimulacra2-input.mjs';
import {EDGE} from './limits.mjs';
import {fault} from './fault.mjs';
import {srgbLinear} from './color-bytes.mjs';
import {trialDue, tryStage, leftDevice} from './device-trial.mjs';
import {offloading, offloadWorkers, sharing, callerIsSlow, noteCallerPace} from './offload.mjs';
import {layoutPicture, scoreBandPicture, bandRecipe, packLayout, unpackLayout} from './photo-layout-picture.mjs';
import {bandScratch} from './band-scratch.mjs';
import {MEASURED_EFFORT, STILL_MEASURED_EFFORT, measuredLevel} from './effort-level.mjs';
import {hostGPU} from './gpu-gate.mjs';
import {timedSteps} from './stage-trace.mjs';
import {dropCellReference} from './s2-cells.mjs';
import {pruneRareTransforms} from './visual-lexer-core.mjs';
import {shapeGuideWasm} from './visual-lexer-core.mjs';
import {lexerBlocksOn, lexerQuantOn, lexerQuantQuality} from './visual-lexer-plan.mjs';
import {photoEffortTenPass2Steps} from './photo-effort-ten.mjs';
import {phoneGpuOn, ipForward} from './int-phone.mjs';
import {unifiedWholeOptions, unifiedWholeRange, blockSmoothShare} from './photo-unified-options.mjs';
import {prepareMeter} from './unified-meter.mjs';
import {recipeKnobs, recipeAuto, pickAutoRecipe} from './photo-quality-table.mjs';
import {e9EarnsOn, E9_MIN_PIXELS, E9_SHAPE_IDS, e9SkipSmallHighQ} from './photo-effort-nine.mjs';


const check = signal => { if (signal?.aborted) throw signal.reason; };
const ROWS = 256;
const lossyE9Banded = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_LOSSY_E9_BANDED === true;
const SHAPE_ZERO_BITS = /* @__PURE__ */ Object.freeze({2: 29 / 64, 4: 5 / 16, 8: 5 / 32, 16: 5 / 64});
const E7_SHAPE_ZERO_BITS = /* @__PURE__ */ Object.freeze({4: 3 / 8, 8: 3 / 16, 16: 5 / 32});
const shapePrice = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_SHAPE_PRICE === false);
const calmDct32 = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_CALM_DCT32 === false);
const twoQuality = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_TWO_QUALITY === false);
const E8_HEADROOM_MIN = 0.20, E8_EARN_NUM = 99, E8_EARN_DEN = 100;
const e8Earn = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_E8_EARN === false);
const largeCellShare = (layout, totalCells) => {
  if (!layout?.length || !(totalCells > 0)) return 0;
  let cells = 0;
  for (const b of layout) if (b.id) {
    const tr = TRANSFORMS[b.id], area = (tr.width >> 3) * (tr.height >> 3);
    if (area >= 8) cells += area;
  }
  return cells / totalCells;
};
const STATED_ZONES = false;
const zoneReference = (data, width, height, color) => STATED_ZONES && color?.transform
  ? {lin: srgbLinear(data, width * height, color.transform), source: data} : {rgba: data};
const DUMMY_8X8 = new Uint8Array(256).fill(128), EMPTY_I16 = new Int16Array(0);

function plainRows(data, width, height, color) {
  let held = null;
  return (from, to) => {
    if (held && from >= held.top && to <= held.top + held.planes[0].length / held.stride) return held;
    if (held?.planes[0].arenaHandle && held.end === arenaTop()) releaseArena(held.mark);
    const top = Math.floor(from / ROWS) * ROWS, end = Math.min(height, Math.max(top + ROWS, to)), mark = arenaTop();
    const {planes} = complete(photoXYBSteps(data.subarray(top * width * 4, end * width * 4), width, end - top, 85,
      {...color, planesOnly: true}));
    return held = {planes, top, stride: Math.ceil(width / 8) * 8, mark, end: arenaTop()};
  };
}

function wholeProvider(prepared, signal, device = false, banded = false, unsaturatedMask = false, octile = false, phoneRoute = false, defaultRecipe = null) {
  const {rgba, width, height, color} = prepared, still = stillPhotoProvider(prepared), sources = new Map();
  let edgeScale, edgeQfArr;
  const getEdgeField = () => prepared.edgeQf ? (edgeScale === undefined ? (edgeScale = prepared.edgeQf()) : edgeScale) : null;
  const getEdgeQf = () => {
    const f = getEdgeField();
    if (!f) return null;
    if (!edgeQfArr) { edgeQfArr = new Int32Array(f.length); for (let i = 0; i < f.length; i++) edgeQfArr[i] = quantFieldValue(64 * f[i]); }
    return edgeQfArr;
  };
  const v6 = v6For(width, height), coreAt = quality => v6Options(prepared, quality), lib = {complete, photoXYBSteps, transformDCT8, dct8Basis, xyb: XYB_TABLES};
  const recipeOf = options => options?.recipe !== undefined ? options.recipe : defaultRecipe;
  const gabs = [], keyOf = (filter, quality) => {
    const mode = prepared.smallest ? ':smallest' : '';
    if (filter !== 'gaborish') return filter + mode;
    const gab = coreAt(quality).gaborish;
    let at = gabs.indexOf(gab);
    if (at < 0) at = gabs.push(gab) - 1;
    return 'gaborish:' + at + mode;
  };
  const retarget = (source, quality, options) => {
    const filter = options.filter ?? 'gaborish', base = source.base, {stride, rows} = base.components[0], recipe = recipeOf(options);
    const probe = complete(photoXYBSteps(DUMMY_8X8, Math.min(width, 24), Math.min(height, 24), quality, {...(filter === 'plain' ? {...v6, ...color} : coreAt(quality)), ...(options.lowScale !== undefined && {lowScale: options.lowScale}), ...(recipe && {recipe}), noLevels: true, metaOnly: true}));
    const components = probe.components.map(c => ({h: 1, v: 1, stride, rows, quant: c.quant, coeffs: EMPTY_I16}));
    const useEdge = options.edgeQf === true && !options.fieldScale && getEdgeField();
    const fieldScale = options.fieldScale ?? (useEdge || undefined);
    const quantFields = options.fieldScale ? (options.fieldScale === edgeScale ? getEdgeQf() : new Int32Array(stride * rows)) : (useEdge && getEdgeQf());
    if (options.fieldScale && options.fieldScale !== edgeScale && quantFields) for (let i = 0; i < quantFields.length; i++) quantFields[i] = quantFieldValue(64 * fieldScale[i]);
    let out = {...base, deadzone: probe.deadzone, components, epf: quantFields ? probe.epf * 2 : probe.epf, highQEpf: probe.highQEpf, adaptiveLFSmoothing: probe.adaptiveLFSmoothing, ...(Math.min(width, height) < 57 && {smoothDc: probe.smoothDc}), rowsRecipe: source.rowsRecipe, ...((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && options.cfl && {cfl: options.cfl}),
      ...(quantFields ? {quantFields, quantFieldBase: 64, ...((useEdge || options.pooledField) && {pooledField: true})} : {quantFields: undefined, quantFieldBase: undefined}), sharpness: options.sharpness};
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && !fieldScale && (octile || options.octileQf === true))
      out = withOctileField(out, source.octileField());
    Object.defineProperty(out, 'planes', {get: source.getPlanes, enumerable: false, configurable: true});
    Object.defineProperty(out, 'sourceRgba', {value: rgba, enumerable: false, configurable: true});
    return Object.defineProperty(out, 'planeBound', {get: source.getBound, enumerable: false, configurable: true});
  };
  const journal = true && journaling();
  let onDevice = false;
  const sparseRows = () => prepared.whole || prepared.retain ? 'whole' : true;
  const makeSource = (key, image, filter, quality) => {
    {
      const stride = image.components[0].stride, rows = image.components[0].rows, W = stride * 8, H = rows * 8;
      const planes = image.planes ?? (filter === 'gaborish' ? prepared.pres?.get(coreAt(quality).gaborish) ?? null : null);
      const sourcePlaneRows = image.planeRows;
      let heldPlanes = planes, fallbackRows = null;
      const rowsOf = (from, to, x0, x1) => heldPlanes ? {planes: heldPlanes, top: 0, stride: W}
        : (fallbackRows ??= sourcePlaneRows ?? (filter === 'plain' ? plainRows(rgba, width, height, color) : gaborishRows(rgba, width, height, coreAt(quality), onDevice && sparseRows())))(from, to, x0, x1);
      const core = filter === 'gaborish' ? coreAt(quality) : null;
      const rowsRecipe = core && {gaborish: core.gaborish, ...(core.transform && {transform: core.transform})};
      const planeRows = (from, to, x0, x1) => ({stride: W, ...rowsOf(from, to, x0, x1)});
      const devicePlanes = {};
      if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && unsaturatedMask) devicePlanes.maskWeight = perceptualMaskField(null, stride, rows,
        by => planeRows(by * 8, by * 8 + 8), 0.006).weight;
      let bound = null;
      const getBound = () => {
        if (bound === null) {
          bound = 0;
          const needMask = filter === 'gaborish' && !devicePlanes.maskWeight, hf = needMask ? new Float64Array(stride * rows) : null;
          const needPairs = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && device && hostGPU(), staged = needPairs ? new Map() : null;
          if (hf || needPairs) {
            const step = !needPairs && smallHost() && !retainsWhole(width * height, ONE_PLANE_BYTES) ? 64 : ROWS;
            for (let from = 0; from < H; from += step) {
              check(signal);
              const to = Math.min(H, from + step), band = planeRows(from, to), start = (from - band.top) * W, end = start + (to - from) * W, count = end - start;
              if (hf) maskEnergy(band.planes, band.top, stride, from / 8, to / 8, hf);
              if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && needPairs) {
                const trio = [];
                for (let c = 0; c < 3; c++) {
                  const p = band.planes[c].arenaHandle ? band.planes[c].view() : band.planes[c], pairs = new Float32Array(count * 2);
                  let worst = 0;
                  for (let i = 0; i < count; i++) {
                    const value = p[start + i], hi = Math.fround(value), lo = Math.fround(value - hi);
                    if (!Number.isFinite(value) || !Number.isFinite(hi) || !Number.isFinite(lo))
                      throw fault('JXL_INTERNAL', 'photo-whole-search:ds');
                    const err = Math.abs(value - (hi + lo));
                    if (err > worst) worst = err;
                    pairs[i * 2] = hi; pairs[i * 2 + 1] = lo;
                  }
                  const b32 = new Float32Array([worst]);
                  if (b32[0] < worst) new Uint32Array(b32.buffer)[0]++;
                  if (!Number.isFinite(b32[0])) throw fault('JXL_INTERNAL', 'photo-whole-search:bound');
                  if (b32[0] > bound) bound = b32[0];
                  trio.push(pairs);
                }
                staged.set(from + ':' + to, trio);
              }
            }
            if (hf) devicePlanes.maskWeight = maskWeights(hf, stride, rows).weight;
            if (staged) devicePlanes.staged = staged;
          }
        }
        return bound;
      };
      const getPlanes = () => heldPlanes;
      const base = {...image, components: image.components.map(c => ({...c, coeffs: EMPTY_I16})), planeRows, devicePlanes, ...(!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && unsaturatedMask && {maskWeight: devicePlanes.maskWeight})};
      delete base.planes;
      Object.defineProperty(base, 'planes', {get: getPlanes, enumerable: false, configurable: true});
      Object.defineProperty(base, 'planeBound', {get: getBound, enumerable: false, configurable: true});
      const takePlanes = () => {
        const p = heldPlanes;
        if (!p) return null;
        heldPlanes = null;
        if (filter === 'gaborish') prepared.pres?.delete(coreAt(quality).gaborish);
        return p;
      };
      const setBound = (saved, mask) => { bound = saved; if (mask) devicePlanes.maskWeight = mask; };
      let octileScale;
      const source = {planeRows, getPlanes, getBound, setBound, takePlanes, devicePlanes, base, rowsRecipe,
        ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && {octileField() {
          return octileScale ??= octileField(null, stride, rows, by => planeRows(by * 8, by * 8 + 8)).weight;
        }})}; sources.set(key, source);
      return source;
    }
  };
  const canonical = (image, filter, quality, options = {}) => {
    const key = keyOf(filter, quality);
    const source = sources.get(key) ?? makeSource(key, image, filter, quality);
    let out = {...image, components: source.base.components, planeRows: source.planeRows, devicePlanes: source.devicePlanes, rowsRecipe: source.rowsRecipe, ...(!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && unsaturatedMask && {maskWeight: source.devicePlanes.maskWeight})};
    delete out.planes;
    const useEdge = options.edgeQf === true && !options.fieldScale && getEdgeField();
    if (useEdge) out = {...out, quantFields: getEdgeQf(), quantFieldBase: 64, epf: out.epf * 2, pooledField: true};
    else if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && !options.fieldScale && (octile || options.octileQf === true))
      out = withOctileField(out, source.octileField());
    Object.defineProperty(out, 'planes', {get: source.getPlanes, enumerable: false, configurable: true});
    Object.defineProperty(out, 'sourceRgba', {value: rgba, enumerable: false, configurable: true});
    return Object.defineProperty(out, 'planeBound', {get: source.getBound, enumerable: false, configurable: true});
  };
  const buildPhoneSource = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : (key, quality, state, fromGpu, gabCfg) => {
    const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), pw = Math.min(width, 24), ph = Math.min(height, 24);
    const probe = complete(photoXYBSteps(new Uint8Array(pw * ph * 4).fill(128), pw, ph, quality, {...coreAt(quality), ...(defaultRecipe && {recipe: defaultRecipe}), noLevels: true, metaOnly: true}));
    let alpha = null;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { alpha = rgba; break; }
    const components = probe.components.map(c => ({h: 1, v: 1, stride, rows, quant: c.quant, coeffs: EMPTY_I16}));
    let lazyRows = null;
    const planeRows = (from, to, x0, x1) => ({stride: stride * 8, ...(lazyRows ??= gaborishRows(rgba, width, height, coreAt(quality), true))(from, to, x0, x1)});
    const mwF64 = unsaturatedMask ? perceptualMaskField(null, stride, rows,
      by => planeRows(by * 8, by * 8 + 8), 0.006).weight : Float64Array.from(state.ipMw, w => w / 256);
    const ipMw = unsaturatedMask ? Uint16Array.from(mwF64, w => Math.round(w * 256)) : state.ipMw;
    const devicePlanes = {maskWeight: mwF64};
    const base = {...probe, width, height, alpha, components, cfl: state.cfl, maskWeight: mwF64, _ipMw: ipMw, _ipRgba: rgba, _ipGpu: !!fromGpu, _ipGab: gabCfg, ...(state.singlePlanes && {_ipPlanes: state.singlePlanes}), devicePlanes};
    Object.defineProperty(base, 'sourceRgba', {value: rgba, enumerable: false, configurable: true});
    Object.defineProperty(base, 'planeBound', {value: 0, enumerable: false, configurable: true});
    let octileScale;
    const source = {planeRows, getBound: () => 0, setBound: () => {}, takePlanes: () => null, devicePlanes, base, rowsRecipe: null,
      ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && {octileField() {
        return octileScale ??= octileField(null, stride, rows, by => planeRows(by * 8, by * 8 + 8)).weight;
      }})};
    sources.set(key, source);
    return source;
  };
  const sourceSteps = function* (quality) {
    const key = keyOf('gaborish', quality);
    if (sources.has(key)) return;
    if (phoneRoute) {
      const coreCfg = coreAt(quality);
      const ipGab = coreCfg.gaborish ?? false;
      const state = yield* unit('whole-phone-source', () => {
        const {cfl, ipMw} = ipForward(rgba, width, height, coreCfg.cflScale ?? 1, undefined, ipGab);
        return {cfl, ipMw};
      });
      buildPhoneSource(key, quality, state, false, ipGab);
      return;
    }
    const record = yield* unit('whole-source', () => {
      const {planeRows: _r, planes: _p, ...image} = still.base(quality, {keepPlanes: true, noLevels: true});
      return Object.fromEntries(Object.entries({...image, components: image.components.map(c => ({...c, coeffs: EMPTY_I16}))}).filter(([, v]) => v !== undefined));
    });
    const held = prepared.retain ? prepared.pres?.get(coreAt(quality).gaborish) : null;
    if (!sources.has(key)) makeSource(key, {...record, ...(held ? {planes: held} : {planeRows: gaborishRows(rgba, width, height, coreAt(quality))})}, 'gaborish', quality);
    const source = sources.get(key);
    const saved = yield* unit('whole-bound', () => ({bound: source.getBound(), mask: source.devicePlanes.maskWeight ?? null}));
    source.setBound(saved.bound, saved.mask);
  };
  const provider = {...still,
    edgeField: getEdgeField, edgeQf: getEdgeQf,
    onDevice: () => onDevice,
    blockOptions(base) { return {...still.blockOptions(base), model: 'simple'}; },
    base(quality, options = {}) {
      check(signal);
      const filter = options.filter ?? 'gaborish', key = keyOf(filter, quality);
      if (options.keepPlanes && sources.has(key)) return retarget(sources.get(key), quality, options);
      if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && phoneRoute && filter === 'gaborish') {
        const coreCfg = coreAt(quality), ipGab = coreCfg.gaborish ?? false;
        const source = sources.get(key) ?? buildPhoneSource(key, quality, ipForward(rgba, width, height, coreCfg.cflScale ?? 1, undefined, ipGab), false, ipGab);
        return retarget(source, quality, options);
      }
      const recipe = recipeOf(options);
      const image = still.base(quality, {...options, ...(recipe && {recipe}), ...(filter === 'plain' ? {keepPlanes: false, ...(options.keepPlanes && {noLevels: true})} : options.keepPlanes && {noLevels: true})});
      return options.keepPlanes ? canonical(image, filter, quality, options) : image;
    },
    *baseSteps(quality, options = {}) {
      const filter = options.filter ?? 'gaborish';
      if (true && journal && options.keepPlanes && filter === 'gaborish' && (prepared.retain || !prepared.pres?.get(coreAt(quality).gaborish))) {
        yield* sourceSteps(quality);
        check(signal);
        return retarget(sources.get(keyOf(filter, quality)), quality, options);
      }
      if (options.keepPlanes && sources.has(keyOf(filter, quality))) {
        check(signal);
        return retarget(sources.get(keyOf(filter, quality)), quality, options);
      }
      if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && phoneRoute && filter === 'gaborish') {
        const coreCfg = coreAt(quality), key = keyOf('gaborish', quality), cflScale = coreCfg.cflScale ?? 1, gaborish = coreCfg.gaborish ?? false;
        let state = null, fromGpu = false;
        if (device) {
          state = yield {gpu: {kind: 'phone-forward', rgba, width, height, cflScale, gaborish}};
          check(signal);
          if (state?.cfl && state.ipMw) fromGpu = true;
        }
        if (!state?.cfl || !state.ipMw) state = ipForward(rgba, width, height, cflScale, undefined, gaborish);
        return retarget(buildPhoneSource(key, quality, state, fromGpu, gaborish), quality, options);
      }
      const n = width * height, recipe = recipeOf(options);
      if (true && device && filter === 'gaborish' && coreAt(quality).gaborish && options.fieldScale === undefined && !leftDevice('core', n)) {
        check(signal);
        const request = {data: rgba, width, height, quality, options: {...coreAt(quality), ...(options.lowScale !== undefined && {lowScale: options.lowScale}), ...(recipe && {recipe}), ...(options.sharpness && {sharpness: options.sharpness}), ...(options.keepPlanes && {noLevels: true})}, lib, audit: made => made?.gpuAudit?.blocks > 0 ? made.gpuAudit.worst : Infinity};
        if (trialDue('core', n)) {
          const self = this;
          return yield* tryStage('core', n, {gpu: request}, function* () { return self.base(quality, options); });
        }
        const image = yield {gpu: request};
        check(signal);
        if (image && request.audit(image) <= 1) {
          onDevice = true;
          if (!options.keepPlanes) return image;
          if (!sources.has(keyOf('gaborish', quality)) && !prepared.pres?.get(coreAt(quality).gaborish)) image.planeRows = gaborishRows(rgba, width, height, coreAt(quality), sparseRows());
          return canonical(image, 'gaborish', quality, options);
        }
      }
      if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !journal && options.keepPlanes && filter === 'gaborish' && coreAt(quality).gaborish && !prepared.whole && !prepared.pres?.has(coreAt(quality).gaborish) && !color?.transform && options.fieldScale === undefined && options.sharpness === undefined && offloading('score-band') && offloadWorkers() >= 1) {
        const coreOpts = coreAt(quality);
        const lowScale = options.lowScale;
        const pw = Math.min(width, 24), ph = Math.min(height, 24);
        const probe = complete(photoXYBSteps(new Uint8Array(pw * ph * 4).fill(128), pw, ph, quality, {...coreOpts, ...(lowScale !== undefined && {lowScale}), ...(recipe && {recipe}), ...(options.calibrationRow ? {calibrationRow: options.calibrationRow} : {}), noLevels: true, metaOnly: true}));
        const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), W = stride * 8, H = rows * 8;
        const tileW = Math.ceil(stride / 8), tileRows = Math.ceil(rows / 8);
        const wantShared = prepared.retain && sharing('score-band');
        const sharedPlanes = wantShared ? takeBandPlanes(W * H) : null;
        const stepY = 256, bCount = Math.ceil(height / stepY), Wk = offloadWorkers(), pAhead = Math.min(bCount, Wk + 1);
        const inputBytes = Math.ceil((4 * width * Math.min(height, stepY + 16) + 1024) / 16) * 16;
        const free = Array.from({length: pAhead}, () => new ArrayBuffer(inputBytes)), look = {};
        const cfl = {width: tileW, x: new Int8Array(tileW * tileRows), b: new Int8Array(tileW * tileRows)};
        const hf = new Float64Array(stride * rows);
        const isUpload = !!prepared.upload, isSmallest = !!prepared.smallest;
        const flat = isUpload ? !!prepared.facts?.flat : false, grain = isUpload ? grainOf(prepared.facts?.grain) : false;
        const small = !isUpload && subSixPicture(width, height), smallDc = smallPictures() && singleGroup(width, height);
        const localPrepOpts = {...coreOpts, ...(lowScale !== undefined && {lowScale}), ...(recipe && {recipe}), ...(options.calibrationRow ? {calibrationRow: options.calibrationRow} : {}), noLevels: true, bandScratch: true, keepPlanes: true};
        const makePrep = k => {
          const y = k * stepY, h = Math.min(stepY, height - y), from = Math.max(0, y - 8), to = Math.min(height, y + h + 8);
          const input = free.pop(), rowsBuf = new Uint8Array(input, 0, (to - from) * width * 4);
          rowsBuf.set(rgba.subarray(from * width * 4, to * width * 4));
          return {kind: 'prep-band', look, input, inputBytes, rows: rowsBuf, width, h, y, from, quality, upload: isUpload, smallest: isSmallest, flat, grain, small, ...(smallDc && {smallDc: true}), ...(prepared.highQ && {highQ: prepared.highQ}), ...(lowScale !== undefined && {lowScale}), ...(recipe && {recipe}), ...(options.calibrationRow && {calibrationRow: options.calibrationRow}), sharedPlanes};
        };
        const runLocalPrep = k => {
          const y = k * stepY, h = Math.min(stepY, height - y), from = Math.max(0, y - 8), to = Math.min(height, y + h + 8);
          const made = photoXYBBand(rgba.subarray(from * width * 4, to * width * 4), width, h, quality, localPrepOpts, y - from);
          if (sharedPlanes) {
            const dstOff = y * W;
            for (let c = 0; c < 3; c++) sharedPlanes[c].set(made.planes[c].arenaHandle ? made.planes[c].view() : made.planes[c], dstOff);
          }
          cfl.x.set(made.cfl.x, (y >> 6) * tileW);
          cfl.b.set(made.cfl.b, (y >> 6) * tileW);
          maskEnergy(made.planes, 0, stride, 0, Math.ceil(h / 8), hf.subarray((y >> 3) * stride));
          if (made.alpha) allOpaque = false;
        };
        const inFlight = [];
        let nextK = 0, ok = true, allOpaque = true, callerAllowed = !callerIsSlow(), callerSum = 0, callerN = 0, helperSum = 0, helperN = 0;
        const refill = () => {
          const added = [];
          while (inFlight.length < pAhead && nextK < bCount) {
            const task = makePrep(nextK++);
            inFlight.push(task);
            added.push(task);
          }
          return added;
        };
        const finishOne = (idx, reply) => {
          const task = inFlight.splice(idx, 1)[0];
          if (reply?.hf instanceof Float64Array && reply.input instanceof ArrayBuffer && reply.input.byteLength === inputBytes) {
            free.push(reply.input);
            const y = task.y;
            cfl.x.set(reply.cflX, (y >> 6) * tileW);
            cfl.b.set(reply.cflB, (y >> 6) * tileW);
            hf.set(reply.hf, (y >> 3) * stride);
            if (!reply.opaque) allOpaque = false;
            if (reply.workMs > 0) { helperSum += reply.workMs; helperN++; }
            const more = refill();
            return more.length ? more : null;
          }
          ok = false;
          return null;
        };
        function* drainReady() {
          while (ok && inFlight.length > 0) {
            const hit = yield {offload: 'race', tasks: inFlight, poll: true};
            if (!hit) break;
            const more = finishOne(hit.idx, hit.result);
            if (more) yield {offload: 'prefetch', tasks: more};
          }
        }
        function* waitOne() {
          const hit = yield {offload: 'race', tasks: inFlight};
          let idx = 0, result;
          if (hit && typeof hit.idx === 'number') { idx = hit.idx; result = hit.result; }
          else result = yield {offload: 'run', task: inFlight[0]};
          const more = finishOne(idx, result);
          if (more) yield {offload: 'prefetch', tasks: more};
        }
        try {
          const init = refill();
          if (init.length) yield {offload: 'prefetch', tasks: init};
          while (ok && (inFlight.length > 0 || nextK < bCount)) {
            check(signal);
            yield* drainReady();
            if (!ok) break;
            if (callerAllowed && nextK < bCount && inFlight.length >= Wk) {
              yield {await: turn()};
              check(signal);
              yield* drainReady();
              if (!ok) break;
              if (callerAllowed && nextK < bCount && inFlight.length >= Wk) {
                const t0 = performance.now();
                runLocalPrep(nextK++);
                callerSum += performance.now() - t0; callerN++;
                if (helperN >= Wk && noteCallerPace(callerSum / callerN, helperSum / helperN)) callerAllowed = false;
              }
              yield {await: turn()};
              check(signal);
              yield* drainReady();
            } else if (inFlight.length > 0) {
              yield* waitOne();
              if (callerAllowed && callerN >= 1 && helperN >= Wk && noteCallerPace(callerSum / callerN, helperSum / helperN)) callerAllowed = false;
            } else {
              const more = refill();
              if (more.length) yield {offload: 'prefetch', tasks: more};
              else break;
            }
          }
        } finally { free.length = 0; inFlight.length = 0; }
        if (ok) {
          if (sharedPlanes) {
            for (const p of sharedPlanes) p.buffer.wholePlane = true;
            prepared.pres.set(coreOpts.gaborish, sharedPlanes);
            if (!prepared.pooledPlanes) prepared.pooledPlanes = sharedPlanes;
          }
          const image = {
            width, height,
            components: probe.components.map(c => ({h: 1, v: 1, stride, rows, quant: c.quant, coeffs: EMPTY_I16})),
            quantScale: probe.quantScale, cfl, epf: probe.epf, xyb: true, ycbcr: false, orientation: 1,
            alpha: allOpaque ? null : rgba, colorSpace: probe.colorSpace,
            ...(probe.deadzone != null && {deadzone: probe.deadzone}),
            ...(probe.gab && {gab: probe.gab}),
            ...(probe.adaptiveLFSmoothing && stride > 2 && rows > 2 && {adaptiveLFSmoothing: true}),
            ...(sharedPlanes && {planes: sharedPlanes}),
          };
          const out = canonical(image, 'gaborish', quality, options);
          const src = sources.get(keyOf('gaborish', quality));
          if (src && !unsaturatedMask && !(device && hostGPU())) src.setBound(0, maskWeights(hf, stride, rows).weight);
          return out;
        }
      }
      return this.base(quality, options);
    },
    *image(quality, options = {}) {
      if (true && journal) {
        if ((options.filter ?? 'gaborish') === 'gaborish' && (prepared.retain || !prepared.pres?.get(coreAt(quality).gaborish))) yield* sourceSteps(quality);
        const self = this;
        return {deferred: function* () { const base = yield* self.baseSteps(quality, {...options, keepPlanes: true}); return self.lazy(base, plainLayout(base), self.blockOptions(base)); }};
      }
      const base = yield* this.baseSteps(quality, {...options, keepPlanes: true});
      if ((banded || offloading('score-band')) && base.rowsRecipe) return yield* this.lazyLook(base, plainLayout(base), this.blockOptions(base));
      return yield* planeLayoutSteps(base, width, height, plainLayout(base), this.blockOptions(base), signal);
    },
    *write(image, effort, options) {
      const wb = image?.[WRITE_BOUND];
      while (image?.deferred) image = yield* image.deferred();
      if (true && image?.packed) image = image.packed;
      if (wb < Infinity && image && image[WRITE_BOUND] !== wb) image = {...image, [WRITE_BOUND]: wb};
      if (true && options?.seedOrders) {
        image = image.lazyStrategy && !image.lazyStrategy.held?.() && !offloading() ? packedPicture(image) : materialize(image);
        if (wb < Infinity && image && image[WRITE_BOUND] !== wb) image = {...image, [WRITE_BOUND]: wb};
        const orders = image.strategyData && learnedOrders(image);
        if (orders) return yield* strategyAnsSteps(image, effort, orders);
        if (options.raisedLf) return yield* spannedSteps(writeImageSteps(image, effort, undefined, undefined, raisedPlanLf()));
      }
      return yield* still.write(image, effort, options);
    },
    sourceSteps,
    lazy: (false) ? null : function lazy(base, layout, options, keep = true) {
      if (journal && base._ipMw) return complete(planeLayoutSteps(base, width, height, layout, options, signal));
      if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && (keep || !options.gpuDeadzone) && base.rowsRecipe && offloading('score-band'))
        return scoreBandPicture(base, width, height, layout, options, keep);
      return layoutPicture(base, width, height, layout, options, keep);
    },
    ...(true && {takePlanes(quality) { return sources.get(keyOf('gaborish', quality))?.takePlanes?.() ?? null; }}),
    dropPlanes() {
      const seen = new Set();
      for (const source of sources.values()) {
        const p = source.takePlanes?.();
        if (p && !journaling()) { seen.add(p); recycleBandPlanes?.(p); }
      }
      if (!journaling()) {
        if (prepared.pres) for (const p of prepared.pres.values()) if (!seen.has(p)) { seen.add(p); recycleBandPlanes?.(p); }
        if (prepared.pooledPlanes && !seen.has(prepared.pooledPlanes)) recycleBandPlanes?.(prepared.pooledPlanes);
        prepared.pooledPlanes = null;
        prepared.pres?.clear();
      }
    },
    ...(true && {*lazyLook(base, layout, options, keepAsked = true) {
      if ((false)) return null;
      const keep = keepAsked && !offloading('score-band');
      const picture = this.lazy(base, layout, options, keep);
      if (onDevice && (!options.deadzoneMap || options.gpuDeadzone)) {
        const exact = yield* planeLevelsSteps(base, width, height, layout, options, signal);
        if (exact) picture.lazyStrategy.hold(exact);
      }
      return picture;
    }}),
    *layout(base, layout, options) {
      const kept = (base.planeRows && base.devicePlanes) || base._ipMw ? base : canonical(base, 'gaborish', 75);
      if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !kept._ipMw && (banded || offloading('score-band')) && kept.rowsRecipe) return yield* this.lazyLook(kept, layout, options);
      return journal ? this.lazy(kept, layout, options) : yield* planeLayoutSteps(kept, width, height, layout, options, signal);
    },
  };
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && phoneRoute) {
    const mark = base => { if (base && typeof base === 'object') base._phoneCall = true; return base; };
    const base0 = provider.base, steps0 = provider.baseSteps;
    provider.base = function (...args) { return mark(base0.apply(this, args)); };
    provider.baseSteps = function* (...args) { return mark(yield* steps0.apply(this, args)); };
  }
  return {provider, prepared, release: () => {
    for (const source of sources.values()) source.devicePlanes.release?.();
    provider.dropPlanes();
    sources.clear();
  }};
}

export const LAZY_KEPT = /* @__PURE__ */ Symbol('lazy kept file');
export const sizeWalk = (list, all = list, targetScore = Infinity) => {
  const len = c => c.bytes.length, order = list.slice();
  const sort = () => order.sort((a, b) => len(a) - len(b) || all.indexOf(a) - all.indexOf(b));
  sort();
  return {order, *at(i) {
    for (;;) {
      const c = order[i];
      if (!c) return null;
      const lazy = true && (c.bytes[LAZY_KEPT] ? c : order.find((d, k) => k > i && d.bytes[LAZY_KEPT] && len(d) <= len(c)));
      if (!lazy) return c;
      const made = lazy.bytes[LAZY_KEPT];
      if (made.file) {
        lazy.bytes = made.file;
      } else if (Number.isFinite(targetScore)) {
        let cap = Infinity;
        for (let k = i; k < order.length; k++) {
          const u = order[k];
          if (u !== lazy && u.bytes instanceof Uint8Array && typeof u.score === 'number' && u.score >= targetScore && u.bytes.length + 1 < cap) cap = u.bytes.length + 1;
        }
        const out = cap < Infinity ? yield* made.make(cap) : yield* made.make();
        if (out instanceof Uint8Array || !(cap < Infinity)) {
          made.file = out;
          lazy.bytes = out;
        } else {
          lazy.bytes = {...lazy.bytes, length: Math.max(lazy.bytes.length, out?.length ?? cap)};
        }
      } else {
        made.file = yield* made.make();
        lazy.bytes = made.file;
      }
      sort();
    }
  }};
};
export function* boundPictureSteps(raw, effort = 7) {
  while (raw?.deferred) raw = yield* raw.deferred();
  if (!raw || raw.strategyData || raw.packed) return raw?.packed ?? raw;
  if (raw.lazyStrategy && !raw.lazyStrategy.held?.() && (effort >= 7 || !offloading()))
    return raw.packed = yield* packedPictureSteps(raw, bandRecipe);
  return materialize(raw);
};
export function plainLowerBoundBytes(raw, effort = 7, targetBytes = Infinity) {
  if (!raw || raw.progressive || raw.progression || raw.progressiveOrders || raw.alpha || raw.auxiliary || raw.extraChannels?.length || raw.width * raw.height <= 16384) return 0;
  const image = raw.strategyData ? raw : raw.packed ?? (raw.lazyStrategy ? (raw.packed = !raw.lazyStrategy.held?.() && !offloading() ? packedPicture(raw) : materialize(raw)) : raw);
  if (!image?.components?.[0]?.stride || !image.components[0].rows) return 0;
  if (!image.strategyData) {
    if (!image.xyb) return 0;
    const shared0 = dct8SharedOf(image, effort);
    const ord = effort >= 2 ? (shared0.learnedOrder ??= complete(coefficientOrderSteps(image.components, 8, effort <= 3))) : null;
    const orders = ord ? [null, ord] : [null];
    let minBits = Infinity;
    for (const o of orders) {
      const key = o ? 'boundBitsOrd' : 'boundBitsNat';
      minBits = Math.min(minBits, shared0[key] ??= complete(varDCTSteps(image, {bound: true, pooled: true, ...(o && {orders: o}), ...(effort <= 3 && {fast: true})}, shared0)));
    }
    const dcGroups = Math.ceil(Math.ceil(image.width / 8) / 256) * Math.ceil(Math.ceil(image.height / 8) / 256);
    const single = Math.ceil(image.width / 256) * Math.ceil(image.height / 256) === 1;
    return Math.floor((minBits + (single ? 24 : dcGroups * 32)) / 8);
  }
  const rich = effort >= 7, std = rich ? learnedOrders(image) : null;
  let minAc = Infinity, lf5;
  const asB = b => Math.floor(b / 8), with5 = () => asB((lf5 ??= strategyLfLowerBound(image, 5)) + minAc);
  if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
    const opt = effort >= 8 ? optimalLearnedOrders(image) : null;
    const orders = [...((effort === 7 ? std?.length : effort === 8 && std?.length && opt && !sameOrderPasses(std, opt)) && image.width * image.height > 65536 ? [] : [null]), ...(std ? [std] : []), ...(opt && !sameOrderPasses(std, opt) ? [opt] : [])];
    for (let i = 0; i < orders.length; i++) {
      const {img, shared} = strategyOrderEntry(image, orders[i]);
      minAc = Math.min(minAc, shared[rich ? 'bits' : 'low'] ??= complete(varDCTSteps(img, {bound: true, pooled: true, ...(rich && {richContexts: true})}, shared)));
      if (!i && orders.length > 1 && asB(minAc) <= targetBytes && with5() <= targetBytes) return with5();
    }
    return asB(minAc) > targetBytes ? asB(minAc) : effort >= 8 && targetBytes < Infinity && with5() <= targetBytes ? with5() : asB(strategyLfLowerBound(image, effort) + minAc);
  } else {
    const finite = targetBytes < Infinity, key = rich ? 'bits' : 'low';
    const evalOrder = ord => {
      const {img, shared} = strategyOrderEntry(image, ord);
      const bits = shared[key] ??= complete(varDCTSteps(img, {bound: true, pooled: true, ...(rich && {richContexts: true})}, shared));
      if (bits < minAc) minAc = bits;
      return finite && asB(minAc) <= targetBytes && with5() <= targetBytes;
    };
    if (std && evalOrder(std)) return with5();
    const opt = effort >= 8 ? optimalLearnedOrders(image) : null;
    const wantNatural = !((effort === 7 ? std?.length : effort === 8 && std?.length && opt && !sameOrderPasses(std, opt)) && image.width * image.height > 65536);
    if (wantNatural && evalOrder(null)) return with5();
    if (opt && !sameOrderPasses(std, opt) && evalOrder(opt)) return with5();
    if (asB(minAc) > targetBytes) return asB(minAc);
    if (effort >= 8 && finite) {
      if (with5() <= targetBytes) return with5();
      if (effort >= 9) {
        const lf8 = strategyLfLowerBound(image, 8);
        if (asB(lf8 + minAc) <= targetBytes) return asB(lf8 + minAc);
      }
    }
    return asB(strategyLfLowerBound(image, effort) + minAc);
  }
};

const WANT_S2 = {ssimulacra2: true, butteraugli: false};
const DESCENT = 2, DESCENT_MAX = 8, SCORE_SLOPE = 0.8, LAND_BISECT = 3, LAND_GAP = 1;
const SIX_LAND = /* @__PURE__ */ Object.freeze({aim: 0.05, band: 0.1});
const recipeOf = found => {
  const {candidate, decisions: d, quality} = found;
  if (candidate === 'gaborish') return {quality};
  if (candidate === 'field') return {quality, field: d.field, ...(d.sharpness && {sharpness: d.sharpness})};
  if (candidate === 'blocks' || candidate === 'closed') return {quality, field: d.field, layout: d.layout, transforms: d.transforms, ...(d.sharpness && {sharpness: d.sharpness})};
  return null;
};
const PROBE_WRITE = 5;
const DOWN_FROM = 1, DOWN_PROBES = [4, 4, 6], DOWN_LAST_AIM = 0.35, FLOOR_EFFORT = MEASURED_EFFORT - 1;
const LEAN_EFFORT = 7, LEAN_PROBES = 6;
const LEXER_PROBES = 3, LEXER_CLOSE = 0.3, LEXER_AIM = 0.1, LEXER_UNDER = 0.25;
const LEXER_BPP = 0.75;
const PLAN_PROBES = 5, PLAN_AIM = 0.2;
const SEED_PIXELS = 512 * 512;
const GATE_QUALITY = 90, PLAN_SHARE = 0.25;
const variableShare = (layout, width, height) => {
  let cells = 0;
  for (const b of layout ?? []) if (b.id) cells += (TRANSFORMS[b.id].width >> 3) * (TRANSFORMS[b.id].height >> 3);
  return cells / (Math.ceil(width / 8) * Math.ceil(height / 8));
};
export const planGate = (lexer, data, width, height, quality, readingIntent, effort, onLexerEvaluated) => {
  const share = (p, min) => !!p && variableShare(p.layout, width, height) >= min;
  const at = q => quality === q ? lexer.plan(data, width, height, q, readingIntent, effort, onLexerEvaluated) : lexer.plan(data, width, height, q, q / 100, effort, onLexerEvaluated);
  if (effort < 6) {
    const open = at(quality);
    return {plan: open?.layout ? open : null};
  }
  const plan = lexer.plan(data, width, height, quality, readingIntent, effort, onLexerEvaluated);
  if (!plan) return {plan: null};
  if (!plan.layout) return {plan: null, second: plan};
  return share(quality === GATE_QUALITY ? plan : lexer.plan(data, width, height, GATE_QUALITY, GATE_QUALITY / 100, effort, onLexerEvaluated), PLAN_SHARE) ? {plan} : {plan: null, second: plan};
};
const leanStart = quality => Math.max(1, quality - (quality < 85 ? 7 : 4));

const EXACT_BITS = 6;
function* reported(steps, from, to) {
  let step, reply, n = 0;
  try {
    while (!(step = steps.next(reply)).done) {
      reply = yield step.value;
      if (typeof step.value !== 'number' && ++n % 4 === 0) yield from + (to - from) * n / (n + 16);
    }
    return step.value;
  } finally { if (!step?.done) steps.return?.(); }
}
const floorPart = steps => spannedSteps(steps, 0, 0.1, true);
const spanned = (steps, from, to) => spannedSteps(steps, from, to);
const effortHighSteps = (false) ? null : function* (isNine, data, width, height, options) {
  const exact = new Set(), facts = new Map(), sink = {
    record(b, passed, measurements) { facts.set(b, {passed, measurements}); }};
  const retainFloor = options.retainFloor && function* (b, level, limit) { const f = yield* options.retainFloor(b, level, limit); if (!b && f) exact.add(f); return f; };
  const own = !options.ctx ? createCallContext() : null, ctx = options.ctx ?? own;
  const admitted = f => !!(f && (exact.has(f) || facts.get(f)?.passed === true && facts.get(f).measurements?.some(m => Number.isFinite(m.score))));
  const meets = f => admitted(f) && (exact.has(f) || !facts.get(f).measurements.some(m => m.floor !== undefined && m.score < m.floor));
  const lossy = f => !!(f && !exact.has(f) && meets(f));
  const pick = (a, b, len) => {
    if (!admitted(a)) return admitted(b) ? b : null;
    if (!admitted(b)) return a;
    if (meets(a) !== meets(b)) return meets(a) ? a : b;
    if (!meets(a)) {
      const sa = facts.get(a).measurements[0].score, sb = facts.get(b).measurements[0].score;
      if (sa !== sb) return sa > sb ? a : b;
    }
    const la = len(a), lb = len(b);
    return la !== lb ? (la < lb ? a : b) : exact.has(a) ? a : b;
  };
  const skipNine = isNine && e9EarnsOn() && !options.measureOutput && !options.fit && !options.alpha && e9SkipSmallHighQ(width, height, options.readingIntent);
  if (ctx) ctx.isNine = isNine && !skipNine;
  let failed = false;
  try {
    const viaEight = isNine && !skipNine;
    const eight = viaEight ? yield* spanned(effortHighSteps(false, data, width, height, {...options, effort: 8, retainFloor, photoAdmission: sink, ctx, _cpuPass: true}), 0, 0.3)
      : yield* spanned(wholeSteps(data, width, height, {...options, effort: 8, retainFloor, photoAdmission: sink, _sharedNine: ctx}), 0, 0.85);
    if (viaEight && ctx) ctx.isNine = true;
    const nine = viaEight ? yield* spanned(wholeSteps(data, width, height, {...options, retainFloor, photoAdmission: sink, _sharedNine: ctx, lexer: null}), 0.3, 1) : null;
    if (ctx) ctx.zone8 = null;
    const inc = isNine ? pick(eight, nine, f => f.length) : eight, L = ctx?.lean;
    const minLen7 = L ? Math.min(L.bytes instanceof Uint8Array ? L.bytes.length : L.lb ?? 0, L.earlierLb7 ?? Infinity) : 0;
    const skip7 = viaEight || !!(L?.pass7 && !ctx.quantProbed && (lossy(inc) || exact.has(inc)) && !journaling() && !options.measureOutput && !options.alpha && !progressiveWritten()
      && !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && typeof globalThis.__RAPIER_JXL_TEACH === 'function')
      && minLen7 >= inc.length);
    if (!skip7 && ctx && !options.measureOutput && !progressiveWritten() && inc instanceof Uint8Array && (lossy(inc) || exact.has(inc))) ctx.incBytes = inc.length;
    const seven = skip7 ? null : yield* spanned(wholeSteps(data, width, height, {...options, effort: 7, firstEffort: 7, retainFloor, photoAdmission: sink, _sharedNine: ctx, ...(viaEight && {_phoneRoute: true}), lexer: null}), 0.85, 1);
    own?.destroy(false);
    const answered = new Map();
    for (const f of [seven, eight, nine]) if (f && !answered.has(f)) { const n = yield* answeredLength(f, isNine ? 9 : 8); if (n !== null) answered.set(f, n); }
    const size = f => answered.get(f) ?? f.length;
    const s = pick(seven, eight, size);
    const kept = isNine ? pick(s, nine, size) : s;
    if (kept && exact.has(kept)) options.photoAdmission?.record(kept, true, []);
    else if (kept && facts.has(kept)) {
      const record = facts.get(kept);
      if (!record.passed || !record.measurements?.some(m => Number.isFinite(m.score)))
        throw fault('JXL_INTERNAL', 'photo-whole-search:measure');
      options.photoAdmission?.record(kept, true, record.measurements);
    }
    return kept;
  } catch (error) { failed = true; throw error; }
  finally { own?.destroy(failed); }
};
export const fitFinalWriter = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : (writerEffort, asked) => asked === 7 && writerEffort < 7 ? 7 : null;
export const fitLayoutLevels = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : (effort, asked) => asked === 7 ? [[7, undefined]]
  : [[6, [4]], [7, undefined]].filter(([level]) => effort >= level);
export const pruneLayout = lay => lay ? pruneRareTransforms(lay) : null;
const recipePicture = (provider, recipe, shape, {width, height, quality, journal, banded, signal, prepared, asMade = false}) => function* (p) {
  const {field, sharpness, transforms, epfScale = 1.0, pooledField, dctCache = null} = recipe;
  let base = yield* provider.baseSteps(p, {keepPlanes: true, ...(field && {fieldScale: field}), ...(pooledField && {pooledField: true}), ...(sharpness && {sharpness}),
    ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && recipe.octileQf && {octileQf: true}),
    ...(recipe.tableRecipe && {recipe: recipe.tableRecipe})});
  if (epfScale !== 1.0 && base.epf) base = {...base, epf: base.epf * epfScale};
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && dctCache && !journal && !provider.onDevice() && (prepared?.whole || prepared?.retain)) {
    const gab = base.rowsRecipe?.gaborish;
    if (!dctCache.pack) {
      const rawPlanes = provider.takePlanes(p);
      if (rawPlanes) { dctCache.pack = packLayoutDct(rawPlanes, base.components[0].stride, base.components[0].rows, shape); dctCache.gab = gab; }
    }
    if (dctCache.pack && gab === dctCache.gab) base = {...base, dctPack: dctCache.pack};
  }
  const rOpts = recipe.options ?? {};
  const o = {...(recipe.providerBlocks || !recipe.options ? provider.blockOptions(base) : {}), ...rOpts, ...(quality > 85 && !(asMade && recipe.options && !recipe.providerBlocks) && {gentleChromaDz: rOpts.gentleChromaDz !== undefined ? rOpts.gentleChromaDz : chromaDzMode(prepared?.facts?.grain, prepared?.facts?.flat)}), ...(transforms && {transforms})};
  return (journal || (banded || offloading()) && base.rowsRecipe) ? provider.lazy(base, shape, o, true) : yield* planeLayoutSteps(base, width, height, shape, o, signal);
};
export function* settleSteps({bound, bytes, closest, keep, retainFloor, readingIntent, asked, pixels, palette = false, lexer, own = () => 0}) {
  if (lexer) yield* lexer();
  yield* bound();
  const near = closest();
  if (!bytes() && near && Number.isFinite(near.score) && !(retainFloor && readingIntent > 0.92)) keep(near.bytes, near.score);
  if (!bytes() && retainFloor) { const exact = yield* retainFloor(null); if (exact) keep(exact, null); }
  else if (bytes() && retainFloor && (palette || Math.max(bytes().length, own()) * 8 >= EXACT_BITS * pixels)) {
    const exact = yield* retainFloor(null, asked, palette ? bytes().length + 1 : undefined);
    if (exact && exact.length <= bytes().length) keep(exact, null);
  }
}
const effortTenPhotoSteps = (typeof __RAPIER_JXL_EFFORT_TEN__ !== 'undefined' && __RAPIER_JXL_EFFORT_TEN__ !== true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function* effortTenPhotoSteps(data, width, height, options) {
  const exact = new Set(), facts = new Map(), byFile = new Map(), shapedSeen = [];
  const sink = {record(bytes, passed, measurements) { facts.set(bytes, {passed, measurements}); }};
  const retainFloor = options.retainFloor && function* (bytes, level, limit) { const file = yield* options.retainFloor(bytes, level, limit); if (!bytes && file) exact.add(file); return file; };
  const onRecipes = (file, recipe, leanShaped) => {
    if (file && recipe) byFile.set(file, recipe);
    if (leanShaped) shapedSeen.push(leanShaped);
  };
  const journal = journaling(), own = !options.ctx && !journal ? createCallContext() : null, ctx = !journal ? (options.ctx ?? own) : null;
  if (ctx) ctx.ten = true;
  let made = null, rebuilt = null, failed = false;
  try {
    if ((typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) &&
        !options._unifiedLook && options.quality < 100 && options.readingIntent !== undefined &&
        !options.measureOutput && !options.fit && unifiedWholeRange(width, height, options)) {
      check(options.signal);
      options = unifiedWholeOptions(options);
      yield {await: prepareMeter()};
      check(options.signal);
    }
    const holdSix = !subSixPicture(width, height) && !!options.smallHolds && (!journal || options._unifiedLook === true) && options.firstEffort <= MEASURED_EFFORT;
    const baseSteps = subSixPicture(width, height) ? wholeSteps : holdSix ? (d, w, h, o) => smallPhotoSteps(false, d, w, h, o) : (d, w, h, o) => effortHighSteps(true, d, w, h, o);
    const nine = yield* spanned(baseSteps(data, width, height, {...options, effort: 9, retainFloor, photoAdmission: sink, onRecipes, ctx, _sharedNine: ctx}), 0, 0.45);
    const pickOf = m => nine && (m.get(nine) ?? [...m.entries()].findLast(([k]) => k.length === nine.length)?.[1]);
    const nineRecord = pickOf(facts), m0 = nineRecord?.measurements?.[0];
    const finishTen = function* (c, rec) {
      if (c && retainFloor && (exact.has(c) || c.length * 8 >= EXACT_BITS * width * height || (options.palette ?? (yield* unit('whole-palette-10', () => Boolean(inspectPixels(data, width, height, {opacity: false}).palette)))))) {
        const f = yield* retainFloor(null, 10, c.length + 1);
        if (f && f.length <= c.length) { options.photoAdmission?.record(f, true, []); return f; }
      }
      if (c && exact.has(c)) options.photoAdmission?.record(c, true, []);
      else if (rec) {
        if (!rec.passed || !rec.measurements?.some(m => Number.isFinite(m.score)))
          throw fault('JXL_INTERNAL', 'photo-whole-search:measure');
        options.photoAdmission?.record(c, true, rec.measurements);
      }
      return c;
    };
    const keepNine = () => finishTen(nine, nineRecord);
    if (!nine || exact.has(nine) || !nineRecord?.passed || !m0 || !Number.isFinite(m0.score) || (m0.floor !== undefined && m0.score < m0.floor) || !options.deadzones) return yield* keepNine();
    const nineScore = m0.score, nineFloor = m0.floor, primary = pickOf(byFile), recipes = primary ? [primary] : [];
    for (const r of [...byFile.values(), ...shapedSeen]) if (r && !recipes.some(x => x.layout === r.layout && x.field === r.field)) recipes.push(r);
    if (!recipes.length) return yield* keepNine();
    facts.clear(); byFile.clear(); exact.clear(); shapedSeen.length = 0;
    if (ctx) { ctx.probed.clear(); ctx.lean = null; ctx.zone8 = null; }
    const signal = options.signal, colorSpace = options.colorSpace ?? 'srgb';
    let s2Data = ctx?.data ?? s2RGBA(journalFact(data, JOIN) ? data.subarray(0, data.length) : data, s2Dimensions(width, height), true);
    const smooth = colorSpace === 'srgb' ? (ctx?.hasSmooth ? ctx.smooth : yield* unit('low-smooth-10', () => smoothPhoto(s2Data, width, height))) : undefined;
    const {color} = lowWholePhoto(s2Data, width, height, {colorSpace, signal, smooth, v6: true});
    const isSrgb = !color?.transform && (color?.space ?? 'srgb') === 'srgb', upload = isSrgb && !subSixPicture(width, height);
    const basePlan = memoryPlan(width * height, {width, height, inputBytes: s2Data.buffer.byteLength});
    if (!s2Admitted(basePlan, width, height)) return yield* keepNine();
    const plan = {...basePlan, lean: true}, banded = plan.banded;
    made = ctx?.made ? (ctx.made.prepared.smallest = true, ctx.made) : wholeProvider(prepareV6(s2Data, width, height, color, {}, {banded: true, upload, smallest: true, effort: 10, highQ: upload ? highQMode(options.readingIntent, s2Data, width, height) : 0}), signal, isSrgb, banded);
    if (ctx?.rebuilt) { rebuilt = ctx.rebuilt; rebuilt.settle?.(); rebuilt.pin?.(null, true); }
    const provided = () => (rebuilt ??= options.imageMeasure(s2Data, width, height, color, signal, plan), ctx && (ctx.rebuilt ??= rebuilt), rebuilt);
    const resolve = function* (img) { while (img?.deferred) img = yield* img.deferred(); return img?.packed ?? img; };
    const scoreWith = (img, want) => (function* () {
      const p = provided(), target = journal ? yield* resolve(img) : img;
      const m = journal || typeof p.measureSteps === 'function' ? p.measureSteps(target, want) : p.measure(target, want);
      return (typeof m?.next === 'function' ? yield* m : m).ssimulacra2;
    })();
    const writeAt = (e, pre) => (img, tag, maxBytes = Infinity) => stage(`e10-${pre}-${tag}`, function* () {
      let m = yield* resolve(img);
      if (maxBytes < Infinity && !journal && !progressiveWritten() && !m?.progressive && !m?.progression && !m?.progressiveOrders && !offloading('score-band')) m = {...m, [WRITE_BOUND]: maxBytes};
      const out = yield* made.provider.write(m, e, {pass: true});
      return out instanceof Uint8Array ? shown(out, m) : out;
    });
    const trim = () => rebuilt?.trim?.(true);
    const prepareWinner = function* (img) {
      let m = yield* resolve(img);
      if (m?.lazyStrategy && !m.lazyStrategy.held?.()) m = m.packed ?? (yield* packedPictureSteps(m, bandRecipe));
      if (!journal) {
        made?.release?.(); if (ctx?.made === made) ctx.made = ctx.release = null; made = null;
        if (ctx?.routes) { for (const m of ctx.routes.values()) m.release?.(); ctx.routes = null; }
        rebuilt?.destroy(); if (ctx?.rebuilt === rebuilt) ctx.rebuilt = null; rebuilt = null;
        if (ctx) { if (ctx.s2Ref) { dropCellReference(ctx.s2Ref); ctx.s2Ref = null; } ctx.data = null; ctx.smooth = null; }
        s2Data = null;
        dropTransientPools();
        shrinkSharedKernels();
      }
      return m;
    };
    const writeWinner = (img, tag, maxBytes = Infinity) => stage(`e10-w10-${tag}`, function* () {
      let m = yield* resolve(img);
      if (maxBytes < Infinity && !journal && !progressiveWritten() && !m?.progressive && !m?.progression && !m?.progressiveOrders && !offloading('score-band')) m = {...m, [WRITE_BOUND]: maxBytes};
      const out = yield* (journal ? writeImageSteps(m, 10) : spannedSteps(writeImageSteps(m, 10)));
      return out instanceof Uint8Array ? shown(out, m) : out;
    });
    const madeFor = recipe => (recipe?.route !== undefined && recipe.route !== made.route && ctx?.routes?.get(recipe.route)) || made;
    const pass2 = yield* spanned(photoEffortTenPass2Steps({
      provider: made.provider, data: s2Data, width, height, quality: options.quality,
      nineBytes: nine, nineScore, nineFloor, recipes, s2Ref: ctx?.s2Ref ?? null,
      boundSteps: function* (img, e, cap) { const pic = yield* boundPictureSteps(img, e); return plainLowerBoundBytes(pic, e, cap - 1) >= cap; },
      pruneLayout, plainLayout, planeLayoutSteps, cellSums: options.deadzones.cellSums,
      cellsMap: options._unifiedLook ? (pic, at) => provided().cellsSteps(pic, {cells: true}, at?.norms ?? null) : null,
      facts: made.prepared?.facts ?? null,
      recipeAt: (recipe, shape) => { const m = madeFor(recipe); return recipePicture(m.provider, recipe, shape, {width, height, quality: options.quality, journal, banded, signal, prepared: m.prepared, asMade: true}); },
      recipeProvider: recipe => madeFor(recipe).provider,
      scoreExact: img => scoreWith(img, {...WANT_S2, exact: true}),
      writeAtNine: writeAt(9, 'w9'), writeAtTen: writeAt(10, 'w10'), trim, prepareWinner, writeWinner,
      journal, banded, offloading, signal,
    }), 0.45, 1);
    rebuilt?.settle?.();
    if (pass2?.bytes && pass2.bytes.length < nine.length && pass2.score >= Math.max(nineFloor ?? 0, nineScore))
      return yield* finishTen(pass2.bytes, {passed: true, measurements: wholePhotoMeasurements(pass2.score, nineFloor)});
    return yield* keepNine();
  } catch (error) { failed = true; throw error; }
  finally {
    let err;
    const end = fn => { try { fn?.(); } catch (e) { err ??= e; } };
    if (ctx?.made !== made) end(made?.release);
    if (ctx?.routes) { for (const m of ctx.routes.values()) end(m.release); ctx.routes = null; }
    if (ctx?.rebuilt !== rebuilt) end(() => rebuilt?.destroy());
    end(() => own?.destroy(0));
    if (!failed && err) throw err;
  }
};
const smallPhotoSteps = (false) ? null : function* (ladder, data, width, height, options) {
  const exact = new Set(), tried = {exact: false}, facts = new Map(), sink = {record(b, passed, measurements) { facts.set(b, {passed, measurements}); }};
  const retainFloor = options.retainFloor && function* (b, level, limit) { if (!b && level >= 6) tried.exact = true; const f = yield* options.retainFloor(b, level, limit); if (!b && f) exact.add(f); return f; };
  const own = !options.ctx && !journaling() ? createCallContext() : null, ctx = !journaling() ? (options.ctx ?? own) : null;
  const lossy = f => f && facts.has(f) && !exact.has(f);
  const recordOf = f => f && (facts.get(f) ?? [...facts.entries()].findLast(([k]) => k.length === f.length)?.[1]);
  let failed = false;
  try {
    if (ladder) {
      const top = options.effort, count = top - 5;
      let best = null, bestSize = Infinity;
      for (let e = 6; e <= top; e++) {
        const run = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && e === 10
          ? effortTenPhotoSteps(data, width, height, {...options, effort: 10, retainFloor, photoAdmission: sink, ctx})
          : wholeSteps(data, width, height, {...options, ...(e === 6 && options.sixQuality !== undefined && {quality: options.sixQuality}), effort: e, retainFloor, photoAdmission: sink, ctx});
        const f = yield* spanned(run, (e - 6) / count, (e - 5) / count);
        if (!f) continue;
        const n = (yield* answeredLength(f, e)) ?? f.length;
        if (!best || n < bestSize) { best = f; bestSize = n; }
      }
      const rec = recordOf(best);
      if (rec) options.photoAdmission?.record(best, rec.passed, rec.measurements);
      return best;
    }
    const base = options.effort >= 8
      ? effortHighSteps(options.effort === 9, data, width, height, {...options, retainFloor, photoAdmission: sink, ctx})
      : wholeSteps(data, width, height, {...options, retainFloor, photoAdmission: sink, ctx});
    const mine = yield* base, mineRec = recordOf(mine);
    const look = lossy(mine) ? mineRec?.measurements?.find(m => (m.metric === 'ssimulacra2' || m.metric === 'unified-look') && Number.isFinite(m.floor)) : null;
    if (look) {
      const six = yield* wholeSteps(data, width, height, {...options, ...(options.sixQuality !== undefined && {quality: options.sixQuality}), effort: 6, firstEffort: 6, retainFloor: tried.exact ? null : retainFloor, photoAdmission: sink, ctx, lexer: null, chooseFloorGroup: undefined,
        ...(options.effort >= 8 && {_cpuPass: true})});
      const sixExact = six && exact.has(six), sixRec = !sixExact && lossy(six) ? recordOf(six) : null;
      const sixLook = sixRec?.measurements?.find(m => (m.metric === 'ssimulacra2' || m.metric === 'unified-look') && Number.isFinite(m.score));
      if (sixExact || sixLook && sixLook.score >= look.floor) {
        const mineLen = (yield* answeredLength(mine, options.effort)) ?? mine.length, sixLen = (yield* answeredLength(six, 6)) ?? six.length;
        if (sixExact ? sixLen <= mineLen : sixLen < mineLen) {
          options.photoAdmission?.record(six, true, sixExact ? [] : mineRec.measurements.map(m => m === look ? {...m, score: sixLook.score} : m));
          return six;
        }
      }
    }
    if (mineRec) options.photoAdmission?.record(mine, mineRec.passed, mineRec.measurements);
    return mine;
  } catch (error) { failed = true; throw error; }
  finally { own?.destroy(failed); }
};
export function* wholePhotoSteps(data, width, height, options) {
  const ok = options.quality < 100 && options.readingIntent !== undefined && !options.measureOutput && !options.fit;
  if ((typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && ok && unifiedWholeRange(width, height, options)) {
    check(options.signal);
    options = unifiedWholeOptions(options);
    yield {await: prepareMeter()};
    check(options.signal);
  }
  const small = ok && subSixPicture(width, height) && options.effort >= 7 && options.firstEffort <= MEASURED_EFFORT;
  const hold = ok && !small && !!options.smallHolds && (!journaling() || options._unifiedLook === true) && options.effort >= 7 && options.effort <= 9 && options.firstEffort <= MEASURED_EFFORT;
  const ten = (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && ok && !small && options.effort === 10 && options.firstEffort < 9;
  const high = ok && !small && !hold && !subSixPicture(width, height) && (options.effort === 9 && options.firstEffort < 9 || options.effort === 8 && options.firstEffort < 8);
  const steps = timedSteps('whole-photo', small || hold ? smallPhotoSteps(small, data, width, height, options) : ten ? effortTenPhotoSteps(data, width, height, options) : high ? effortHighSteps(options.effort === 9, data, width, height, options) : wholeSteps(data, width, height, options)), signal = options.signal;
  let step, reply, failed = false;
  try {
    for (;;) {
      check(signal);
      step = steps.next(reply);
      if (step.done) return step.value;
      reply = yield step.value;
    }
  } catch (error) { failed = true; throw error; }
  finally { try { steps.return?.(); } catch (error) { if (!failed) throw error; } }
}

const CODER = [1, 99.9], CAP_PROBES = 5, CAP_OVER = 0.05, FOLLOW = 4, FOLLOW_AIM = .999, FOLLOW_ENOUGH = .997;
export const curveBytes = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function curveBytes(points, q) {
  if (points.length === 1) return points[0].bytes;
  const above = points.findIndex(row => row.quality >= q), k = above < 0 ? points.length - 1 : Math.max(above, 1);
  const a = points[k - 1], b = points[k];
  if (a.quality === b.quality) return b.bytes;
  return Math.exp(Math.log(a.bytes) + (Math.log(b.bytes) - Math.log(a.bytes)) * (q - a.quality) / (b.quality - a.quality));
};
function* follow(targetBytes, curve, minQuality, maxQuality) {
  const points = curve.slice().sort((a, b) => a.quality - b.quality), before = q => curveBytes(points, q);
  const fitted = points.filter(row => row.bytes <= targetBytes).reduce((a, b) => !a || b.quality > a.quality ? b : a, null);
  const tried = [], own = [];
  let q = fitted?.quality ?? points[0].quality, best = null, miss = null;
  for (let n = 0; n < FOLLOW && q >= minQuality && q <= maxQuality && !tried.includes(q); n++) {
    const {bytes} = yield q, length = bytes.byteLength, ratio = length / before(q);
    tried.push(q);
    if (length <= targetBytes) { if (!(best?.quality >= q)) best = {quality: q, bytes: length}; }
    else if (!(miss?.quality <= q)) miss = {quality: q, bytes: length};
    if (best?.bytes >= targetBytes * FOLLOW_ENOUGH) break;
    own.push({quality: q, bytes: length});
    let low = best?.quality ?? minQuality, high = miss?.quality ?? maxQuality;
    if (high - low < 1e-3) break;
    let lo = low, hi = high;
    const [a, b] = own.slice().sort((x, y) => Math.abs(Math.log(x.bytes / targetBytes)) - Math.abs(Math.log(y.bytes / targetBytes)));
    const at = b && a.quality !== b.quality && a.bytes !== b.bytes
      ? x => Math.exp(Math.log(a.bytes) + (Math.log(b.bytes) - Math.log(a.bytes)) * (x - a.quality) / (b.quality - a.quality))
      : x => before(x) * ratio;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (at(mid) <= targetBytes * FOLLOW_AIM) lo = mid; else hi = mid; }
    q = Math.round(lo * 100) / 100;
    if (!(q > low) && best) break;
    if (!(q < high)) q = Math.round((low + high) * 50) / 100;
  }
}

function* wholeSteps(data, width, height, {quality, lowFilteredQuality, lowFilteredOther, lowBoth = false, lowHighQ = false, screen, smooth: givenSmooth, observe = null, chooseLfGroup, route: lowRoute = null, colorSpace = 'srgb', effort, readingIntent, signal,
  firstEffort = effort, retainFloor = null, photoAdmission = null, photoSearch = null, maxPixels, measureOutput = null, imageMeasure = null, fit = null,
  deadzones = null, alpha = false, palette, _sharedNine: sharedNine = null, _phoneRoute: phoneParent = false, _cpuPass: cpuPass = false, ctx = null, onRecipes = null, lexer = null, onLexerEvaluated, chooseFloorGroup, noPhoneRoute = false, regionStill = false, _unifiedLook = false, _measureFive = false, _pictureBand: pictureBand = false}) {
  const _sharedNine = (false) ? null : sharedNine;
  const sharedCtx = (false) ? null : (sharedNine ?? (!journaling() ? ctx : null));
  if (quality >= 100) return null;
  const measuredCall = effort >= MEASURED_EFFORT || _measureFive && effort >= STILL_MEASURED_EFFORT;
  if (measuredCall) {
    if (maxPixels !== undefined) {
      if (!Number.isSafeInteger(maxPixels) || maxPixels < 1)
        throw fault('JXL_INPUT', 'maxPixels: positive integer');
      admitSize(width, height, {pixels: maxPixels, edge: EDGE});
    }
    if (journalFact(data, JOIN)) data = data.subarray(0, data.length);
    data = sharedCtx ? (sharedCtx.data ??= s2RGBA(data, s2Dimensions(width, height), true)) : s2RGBA(data, s2Dimensions(width, height), true);
  }
  const smooth = !measureOutput && colorSpace === 'srgb' ? (sharedCtx ? (sharedCtx.hasSmooth ? sharedCtx.smooth : (sharedCtx.hasSmooth = true, sharedCtx.smooth = smoothPhoto(data, width, height))) : yield* unit('low-smooth', () => smoothPhoto(data, width, height))) : undefined;
  const {color, steps: low} = lowWholePhoto(data, width, height, {colorSpace, signal, smooth: givenSmooth !== undefined ? givenSmooth : smooth, v6: !measureOutput, route: lowRoute});
  if (!measuredCall) return yield* low({quality, effort, ...(lowFilteredQuality !== undefined && {lowFilteredQuality}),
    ...(lowFilteredOther !== undefined && {lowFilteredOther}), ...(lowBoth && {lowBoth: true}), ...(lowHighQ && {lowHighQ: true}),
    ...(screen !== undefined && {screen}), ...(observe && {observe}), ...(chooseLfGroup && {chooseLfGroup})});
  const lean = effort >= LEAN_EFFORT && readingIntent !== undefined && !measureOutput && !fit && !subSixPicture(width, height), leanWrite = effort, leanOnly = lean && effort === LEAN_EFFORT;
  const e9Banded = ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && lossyE9Banded());
  const e9Earn = true && lean && effort === 9 && e9EarnsOn();
  const noFloor = lean && (effort <= (e9Banded ? 9 : 8) || e9Earn);
  const asked = effort;
  const maskExperiment = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !measureOutput && asked >= 6 && asked <= 9 && maskChroma();
  const octileExperiment = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !measureOutput && asked >= 6 && asked <= 9 && octileQf();
  const leanPart = lean && asked >= 8 ? (asked === 9 ? 0.25 : 0.45) : 1;
  const e8At = f => leanPart + (1 - leanPart) * f;
  let seedSlope = null, seedPlain = null;
  const lossLog = s => Math.log(Math.max(1e-3, 100 - s));
  const rampUnder = q => q > 85 && q < 89 ? (q - 85) * (89 - q) / 8 : 0;
  firstEffort = firstEffort >= effort ? measuredLevel(effort) : Math.min(firstEffort, 5);
  effort = measuredLevel(effort);
  const lexes = !!lexer && !measureOutput && !fit
    && readingIntent !== undefined && colorSpace === 'srgb' && !subSixPicture(width, height);
  let lexed = lexes && effort !== 4 ? lexer.plan(data, width, height, quality, readingIntent, asked, onLexerEvaluated) : null;
  if (effort === 4 && lexer && !lexes && measureOutput && readingIntent !== undefined && colorSpace === 'srgb' && !subSixPicture(width, height) && !lexer.seed) {
    lexer.plan(data, width, height, quality, readingIntent, asked, onLexerEvaluated);
  }
  const upload = true && !measureOutput && !color?.transform && (color?.space ?? 'srgb') === 'srgb' && !subSixPicture(width, height);
  const search = photoSearch ?? SHARED_SEARCH, measured = search.measured;
  const basePlan = true && !measureOutput ? memoryPlan(width * height, {width, height, inputBytes: data.buffer.byteLength}) : null;
  const tenLean = !!(sharedCtx?.ten && basePlan?.banded);
  const plan = tenLean ? {...basePlan, lean: true} : basePlan;
  const banded = !measureOutput && plan.banded && (tenLean || !(!plan.known && !journaling() && !offloading('score-band') && (!bandRetainCap() || width * height <= BAND_PIXELS) && retainsWhole(width * height, RETAINED_BYTES)));
  let rebuilt = null, made = null, writerEffort = Math.max(5, firstEffort);
  if (true && !measureOutput && typeof imageMeasure !== 'function') throw fault('JXL_INTERNAL', 'photo-whole-search:provider');
  const measure = ((false) || measureOutput) ? function* (image, want) {
    if (!made) throw fault('JXL_INTERNAL', 'photo-whole-search:writer');
    return yield* measureOutput(yield* made.provider.write(image, writerEffort, {pass: true}), want, image);
  } : Object.assign((image, want) => {
    const p = provided();
    return typeof p.measureSteps === 'function' ? p.measureSteps(image, want) : p.measure(image, want);
  }, {many: (images, want) => {
    const provider = provided();
    if (typeof provider.measureMany === 'function') return provider.measureMany(images, want);
    return (function* () {
      const list = [];
      for (const image of images) {
        const answer = typeof provider.measureSteps === 'function' ? provider.measureSteps(image, want) : provider.measure(image, want);
        list.push(typeof answer?.next === 'function' ? yield* answer : answer);
      }
      return list;
    })();
  }});
  const measureSteps = function* (image, want) {
    while (image?.deferred) image = yield* image.deferred();
    return yield* provided().measureSteps(image, want);
  };
  const shareRebuilt = !!(sharedCtx && !hostGPU() && !measureOutput);
  let settles = false;
  let wholeTarget = null;
  const targetLook = () => wholeTarget?.ssimulacra2 ?? -Infinity;
  if (shareRebuilt && sharedCtx.rebuilt) { rebuilt = sharedCtx.rebuilt; rebuilt.settle?.(); rebuilt.pin?.(null, true); rebuilt.target?.(targetLook); }
  const provided = () => {
    if (!rebuilt) {
      rebuilt = imageMeasure(data, width, height, color, signal, plan);
      rebuilt.target?.(targetLook);
      if (shareRebuilt) sharedCtx.rebuilt = rebuilt;
      if (settles) rebuilt.later?.();
    }
    return rebuilt;
  };
  const journal = true && !measureOutput && journaling();
  const defer = make => journal ? function* (q) { yield* made.provider.sourceSteps(q); return {deferred: () => make(q)}; } : make;
  const resolve = function* (image) { while (image?.deferred) image = yield* image.deferred(); return true && image?.packed ? image.packed : image; };
  const taught = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && true ? (typeof globalThis.__RAPIER_JXL_TEACH === 'function' ? globalThis.__RAPIER_JXL_TEACH : null) : null;
  const scoreFile = function* (file, image, want) {
    const scores = yield* stage('whole-score', function* () {
      const value = ((false) || measureOutput) ? yield* measureOutput(file, want, yield* resolve(image))
        : journal ? measureSteps(image, want) : measure(image, want);
      return typeof value?.next === 'function' ? yield* value : value;
    });
    check(signal);
    if (want?.ssimulacra2 && !Number.isFinite(scores?.ssimulacra2)) throw fault('JXL_INPUT', 'score: finite number');
    return scores;
  };
  let bytes = null, selectedScore = null, release = null, admittedFloor = null, failed = false, zoned = false, s2Ref = null;
  const exactKept = new Set(), shownImages = new WeakMap();
  const retainExact = retainFloor && function* (b, level) {
    const f = yield* retainFloor(b, level);
    if (!b && f) exactKept.add(f);
    return f;
  };
  const kept = [];
  const lazyKeep = asked >= 8 && !journal && !taught && !measureOutput && !lexed && !fit && width * height > 16384;
  let keptRecipe = null, leanShapedRecipe = null, boundRecipe = null;
  const keepBytes = (candidate, score, recipe = null, more = null) => {
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && octileExperiment && recipe && !recipe.field) recipe = {...recipe, octileQf: true};
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && taught && candidate) taught({decision: 'whole', effort, intent: readingIntent, width, height,
      quality: more?.quality ?? recipe?.quality ?? null, bytes: candidate.length, score: typeof score === 'number' ? score : null});
    if (candidate && more) kept.push({bytes: candidate, score, ...(!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && onRecipes && recipe && {recipe}), ...more});
    if (candidate && wholePhotoSmaller(bytes ? bytes.length : null, candidate.length)) { bytes = candidate; selectedScore = score; if (true) keptRecipe = recipe; }
  };
  let wholeDct = null;
  try {
    const lowFiles = new WeakMap();
    const lowRun = function* (q) {
      let image;
      const shiftedFiltered = lowFilteredQuality !== undefined ? Math.max(1, Math.min(99.9, Math.round((lowFilteredQuality + q - quality) * 100) / 100)) : undefined;
      const file = yield* floorPart(low({quality: q, ...(shiftedFiltered !== undefined && {lowFilteredQuality: shiftedFiltered}), ...(lowHighQ && {lowHighQ}), effort: FLOOR_EFFORT, observe: selected => { image = selected; },
        chooseLfGroup: chooseFloorGroup}));
      if (!image) throw fault('JXL_INTERNAL', 'photo-whole-search:low');
      const out = shown(file, image);
      lowFiles.set(image, out);
      if (readingIntent === undefined) shownImages.set(out, image);
      return image;
    };
    const lowAt = (true && journal) ? function* (q) { return {lowQuality: q}; } : lowRun;
    const scoredLow = function* (image, want) {
      if ((false) || !journal) { const file = lowFiles.get(image); return {file, scores: yield* scoreFile(file, image, want)}; }
      const {laid, ...probe} = yield* stage('low-probe', function* () {
        const made = yield* lowRun(image.lowQuality), file = lowFiles.get(made);
        return {file, scores: yield* scoreFile(file, made, want), laid: yield* passesKept(file, effort)};
      }, undefined, width * height <= 1024);
      keptPasses(probe.file, laid);
      return probe;
    };
    const lowRedo = function* (q) {
      const image = yield* lowAt(q), {file, scores} = yield* scoredLow(image, {...WANT_S2, exact: true});
      return {bytes: file, score: scores.ssimulacra2, quality: q};
    };
    const lowMore = q => ({quality: q, redo: lowRedo});
    const exactOf = (picture, file = null) => Object.assign(function* () { return (yield* scoreFile(file, yield* picture(), WANT_S2)).ssimulacra2; },
      {...(true && {begin: function* () { if (!journal && !measureOutput) yield* provided().begin(yield* picture(), WANT_S2); }})});
    const lowExact = (file, q, image) => (true && journal) ? function* () { return (yield* scoredLow(yield* lowAt(q), WANT_S2)).scores.ssimulacra2; }
      : function* () { return (yield* scoreFile(file, image ?? (yield* lowAt(q)), WANT_S2)).ssimulacra2; };
    if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && fit) return yield* (function* fitSteps() {
      const families = [() => [lowRun, image => lowFiles.get(image)]];
      if (effort > 4) {
        let provider;
        const write = function* (image) { return shown(yield* provider.write(image, writerEffort, {pass: true}), image); };
        families.push(() => {
          const prepared = prepareV6(data, width, height, color, {}, {banded: true, upload, smallest: asked >= 8, effort: asked, fine: readingIntent > 0.93 + 1e-9, highQ: upload ? highQMode(readingIntent, data, width, height) : 0});
          if (quantWeightsOn() && asked >= 8 && _sharedNine?.quantFamily !== undefined)
            prepared.quantFamily = _sharedNine.quantFamily;
          made = wholeProvider(prepared, signal, false, false, maskExperiment, octileExperiment); release = made.release; provider = made.provider;
          writerEffort = effort;
          return [q => provider.image(q, {filter: 'gaborish'}), write];
        });
        const fitCompact = smallPictures() && singleGroup(width, height);
        for (const [, ids] of fitLayoutLevels(effort, asked)) families.push(function* (at) {
          const options = {...search.options(data, width, height, v6Options(made.prepared, quality).deadzone), ...(fitCompact && {compactDct8: true, tableBands: 6, dct8Bands: 8, pruneRare: true}), ...(ids && {ids})};
          const layout = yield* stage('fit-layout', function* () { return (yield* search.blocks(provider.base(at, {keepPlanes: true}), width, height, options, signal)).layout; });
          return [q => planeLayoutSteps(provider.base(q, {keepPlanes: true}), width, height, layout, options, signal), write];
        });
      }
      const rates = [];
      let held = null;
      const searchOf = function* (at, write) {
        const before = rates.splice(0), candidates = before.length ? follow(fit.maxBytes, before, ...CODER) : fit.candidates({data, width, height}, CODER);
        let next = candidates.next(), kept = null, smallest = null;
        try {
          while (!next.done) {
            check(signal);
            const q = next.value;
            held = null;
            const file = yield* stage('fit-probe', function* () {
              const image = yield* at(q), made = write(image), file = made instanceof Uint8Array ? made : yield* made;
              held = {file, image};
              return file;
            });
            if (file.length <= fit.maxBytes && !(kept?.quality >= q)) kept = {quality: q, file};
            if (!(smallest?.file.length <= file.length)) smallest = {quality: q, file};
            rates.push({quality: q, bytes: file.length});
            next = candidates.next({bytes: file});
          }
        } finally { candidates.return(); }
        return {kept, smallest};
      };
      const look = q => wholePhotoTarget(0, q / 100, !!measureOutput, smallPicture(width, height), Math.min(width, height) < 57 && Math.sqrt(width * height)), {minQuality, maxQuality} = fit;
      const cap = readingIntent === undefined ? Infinity : look(maxQuality);
      let chosen = null, scores = null, last = quality, capped = false, chosenAt = null;
      for (let k = 0; k < families.length; k++) {
        const made = families[k](last), [at, write] = Array.isArray(made) ? made : yield* made;
        if (capped && k < families.length - 1) continue;
        if (capped) { yield* toCap(at, write); break; }
        const {kept, smallest} = yield* searchOf(at, write), found = kept ?? smallest;
        const score = yield* stage('fit-score', function* () {
          const image = held?.file === found.file ? held.image : yield* at(found.quality);
          held = null;
          return yield* scoreFile(found.file, image, WANT_S2);
        });
        const fits = found.file.length <= fit.maxBytes;
        last = found.quality;
        if (!chosen || (fits && !chosen.fits) || (fits === chosen.fits && (fits ? score.ssimulacra2 > scores.ssimulacra2 : found.file.length < chosen.file.length)))
          chosen = {...found, fits}, scores = score, chosenAt = k > 0 ? [at, write] : null;
        if (chosen.fits && scores.ssimulacra2 >= cap) {
          capped = true;
          if (k === families.length - 1) yield* toCap(at, write);
        }
      }
      function* toCap(at, write) {
        const aim = cap + CAP_OVER, tried = [{quality: chosen.quality, score: scores.ssimulacra2}];
        let q = Math.max(CODER[0], chosen.quality - (scores.ssimulacra2 - cap - CAP_OVER)), met = tried[0], missed = null;
        for (let n = 0; n < CAP_PROBES; n++) {
          const probe = yield* stage('fit-cap', function* () {
            const image = yield* at(q), made = write(image), file = made instanceof Uint8Array ? made : yield* made;
            return {file, scores: yield* scoreFile(file, image, WANT_S2)};
          });
          const now = {quality: q, score: probe.scores.ssimulacra2};
          tried.push(now);
          if (now.score >= cap) { if (now.quality < met.quality) met = now; } else if (!missed || now.quality > missed.quality) missed = now;
          if (probe.scores.ssimulacra2 >= cap && probe.file.length < chosen.file.length)
            chosen = {...chosen, quality: q, file: probe.file}, scores = probe.scores;
          if (scores.ssimulacra2 - cap < CAP_OVER * 2) break;
          const [a, b] = tried.slice().sort((x, y) => Math.abs(x.score - aim) - Math.abs(y.score - aim));
          let next = a.score === b.score ? q - 1 : a.quality + (aim - a.score) * (b.quality - a.quality) / (b.score - a.score);
          if (missed) next = Math.max(next, missed.quality + 0.01);
          next = Math.min(next, met.quality - 0.01);
          if (!(Math.abs(next - q) > 0.01) || missed && !(met.quality - missed.quality > 0.02)) break;
          q = Math.min(CODER[1], Math.max(next, CODER[0]));
        }
      }
      const finalWriter = !capped && chosenAt && fitFinalWriter(writerEffort, asked);
      if (finalWriter) {
        const image = yield* chosenAt[0](chosen.quality), probesWriter = writerEffort;
        writerEffort = finalWriter;
        let file;
        try { const made = chosenAt[1](image); file = made instanceof Uint8Array ? made : yield* made; } finally { writerEffort = probesWriter; }
        if (file.length < chosen.file.length) chosen = {...chosen, file, fits: file.length <= fit.maxBytes};
      }
      if (retainExact && readingIntent > 0.92 && !capped && (!chosen.fits || scores.ssimulacra2 < cap)) {
        const whole = yield* retainExact(null);
        if (whole && whole.length <= fit.maxBytes) {
          photoAdmission?.record(whole, true, []);
          fit.found?.({quality: maxQuality, fits: true});
          return whole;
        }
      }
      let reported = chosen.quality;
      if (readingIntent !== undefined && chosen.fits) {
        if (capped) reported = maxQuality;
        else if (scores.ssimulacra2 < look(minQuality)) chosen = {...chosen, fits: false};
        else {
          let low = minQuality, high = maxQuality;
          for (let i = 0; i < 40; i++) { const mid = (low + high) / 2; if (look(mid) <= scores.ssimulacra2) low = mid; else high = mid; }
          reported = low;
        }
      }
      photoAdmission?.record(chosen.file, true, wholePhotoMeasurements(scores.ssimulacra2, undefined, measureOutput ? 'decoded-output' : undefined));
      fit.found?.({quality: reported, fits: chosen.fits});
      return chosen.file;
    })();
    settles = true;
    const e8EarnActive = true
      && e8Earn() && asked === 8 && lean && noFloor && !measureOutput && !fit && !alpha
      && !lexed && !color?.transform && (color?.space ?? 'srgb') === 'srgb'
      && width * height > 65536 && quality >= 70;
    let e8Gate = e8EarnActive;
    const isFive = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) && asked === STILL_MEASURED_EFFORT;
    let secondPlan = null;
    if (true && lexes && effort === 4 && !(isFive && lexer?.seed && (alpha || width * height > 400000))) {
      if (!(isFive && lexer?.seed && !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_LOW_SHAPES === false))) {
        ({plan: lexed, second: secondPlan = null} = planGate(lexer, data, width, height, quality, readingIntent, asked, onLexerEvaluated));
        if (width * height > 2097152) { dropTransientPools(); shrinkSharedKernels(); }
        if (!lexed && secondPlan && !(lexer.seed && width * height > SEED_PIXELS)) lexed = secondPlan;
      }
    }
    const planFirst = effort === 4 && readingIntent !== undefined && !measureOutput && !fit && upload;
    const smoothSubSix = smallPictures() && subSixPicture(width, height) && smooth && width >= 32 && height >= 32 && !measureOutput && readingIntent !== undefined;
    const smoothTiny = smoothSubSix && Math.min(width, height) <= 64;
    const requested = {ssimulacra2: noFloor || planFirst || smoothTiny ? wholePhotoTarget(0, readingIntent, false, smallPicture(width, height), Math.min(width, height) < 57 && (regionStill ? 'region' : Math.sqrt(width * height))) : 0};
    wholeTarget = requested;
    const admit = function* () {
      rebuilt?.settle?.();
      if (bytes?.[LAZY_KEPT]) {
        const made = bytes[LAZY_KEPT];
        bytes = made.file ??= yield* made.make();
      }
      if (!bytes) return;
      if (exactKept.has(bytes)) {
        photoAdmission?.record(bytes, true, []);
        return;
      }
      if (typeof selectedScore === 'function') selectedScore = yield* selectedScore();
      if (!Number.isFinite(selectedScore)) {
        const image = shownImages.get(bytes);
        if (!image) throw fault('JXL_INTERNAL', 'photo-whole-search:measure');
        selectedScore = (yield* scoreFile(bytes, image, {...WANT_S2, exact: true})).ssimulacra2;
      }
      photoAdmission?.record(bytes, true, wholePhotoMeasurements(selectedScore, admittedFloor, measureOutput ? 'decoded-output' : undefined));
      if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && octileExperiment && leanShapedRecipe && !leanShapedRecipe.field) leanShapedRecipe = {...leanShapedRecipe, octileQf: true};
      if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && onRecipes && bytes) {
        const routed = r => r && {...r, route: made.route};
        onRecipes(bytes, routed(keptRecipe), routed(leanShapedRecipe));
      }
    };
    let closest = null;
    const readEntry = (false) ? null : function* (c) {
      if (typeof c.score === 'function' && c.score.begin) yield* c.score.begin();
      if (typeof c.score === 'function') c.score = yield* c.score();
      return c;
    };
    const bounded = function* () {
      if (readingIntent === undefined || !kept.length) return;
      const t = requested.ssimulacra2;
      const chosen = progressiveKept(yield* stage('whole-bound', progressiveCarried(function* () {
        const walk = sizeWalk(kept, kept, lazyKeep ? t : Infinity), order = walk.order;
        const read = c => readEntry ? readEntry(c) : (function* () {
          if (typeof c.score === 'function') c.score = yield* c.score();
          return c;
        })();
        let pick = null;
        for (let i = 0, c; (c = yield* walk.at(i)); i++) {
          yield* read(c);
          if (c.score >= t) { pick = c; break; }
        }
        if (!pick) return null;
        const descend = function* (pick, list, probes, failed, finalCap = Infinity) {
          for (const c of list) if (c.redo && typeof c.score === 'function' && c.quality < pick.quality) c.score = yield* c.score();
          const below = list.filter(c => c.redo && typeof c.score === 'number' && c.quality < pick.quality && !(c.score >= t));
          const known = below.reduce((m, c) => Math.max(m, c.quality), -Infinity);
          const up = below.reduce((m, c) => Math.max(m, c.quality + Math.max(0.1, (t - c.score) / SCORE_SLOPE)), -Infinity);
          for (let i = 0; pick.redo && i < probes; i++) {
            const step = pick.quality - Math.max(0.1, (pick.score - t) / SCORE_SLOPE);
            const first = up < pick.quality - 0.05 ? Math.max(step, up) : step > known ? step : (pick.quality + known) / 2;
            const q = Math.round((failed !== null ? (pick.quality + failed) / 2 : first) * 100) / 100;
            if (q < 1 || q > pick.quality - 0.05) break;
            const stepCap = i + 1 === probes ? Math.min(pick.bytes.length, finalCap) : pick.bytes.length;
            const next = yield* pick.redo(q, false, stepCap);
            if (next.score >= t && next.bytes instanceof Uint8Array && next.bytes.length < pick.bytes.length) pick = {...next, ...((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && onRecipes && pick.recipe && {recipe: {...pick.recipe, quality: q}}), redo: pick.redo};
            else failed = q;
          }
          return pick;
        };
        const under = pick.score - t < 0.1 * SCORE_SLOPE;
        const probes = smoothTiny ? 0 : asked >= 9 ? DESCENT_MAX : asked === 8 ? ((e8Gate && zoned) || under ? 0 : DESCENT_MAX) : asked < 7 || asked === 7 && zoned || under ? 0 : DESCENT;
        pick = yield* descend(pick, order, probes, null);
        if (true && asked === 8 && !e8Gate) {
          const leanEntries = order.filter(c => c.lean);
          const L = _sharedNine?.lean;
          if (leanEntries.length === 1 && leanEntries[0] !== pick && leanEntries[0].bytes?.[LAZY_KEPT]) {
            const c = leanEntries[0], cap = pick.bytes.length;
            yield* read(c);
            const noOwnDescend = c.score >= t && c.score - t < 0.1 * SCORE_SLOPE;
            if (L && (c.bytes === L.bytes || L.lazyEntry === c)) {
              L.score = c.score;
              L.lb = Math.max(L.lb ?? 0, c.bytes.length);
              if (L.ok7 && c.score >= t && (L.zoned || noOwnDescend)) L.pass7 = true;
            }
            if (c.score >= t && !noOwnDescend && c.probeRedo) {
              const q0d = Math.round((c.quality - Math.max(0.1, (c.score - t) / SCORE_SLOPE)) * 100) / 100;
              if (q0d >= 1 && q0d <= c.quality - 0.05) {
                const p0 = yield* c.probeRedo(q0d, cap, false);
                if (!p0.pass) {
                  const q1f = Math.round(((c.quality + q0d) / 2) * 100) / 100;
                  if (q1f >= 1 && q1f <= c.quality - 0.05) {
                    const next1 = yield* c.redo(q1f, false, cap);
                    if (next1.score >= t && next1.bytes instanceof Uint8Array && next1.bytes.length < pick.bytes.length) pick = {...next1, redo: c.redo};
                  }
                } else {
                  const q1p = Math.round((q0d - Math.max(0.1, (p0.score - t) / SCORE_SLOPE)) * 100) / 100;
                  const q1f = Math.round(((c.quality + q0d) / 2) * 100) / 100;
                  const validP = q1p >= 1 && q1p <= q0d - 0.05;
                  const validF = q1f >= 1 && q1f <= c.quality - 0.05;
                  let canP = false, canF = false;
                  if (validP) {
                    if (q1p < 70 && !prepared.usedSmallest) canP = true;
                    else { const pp = yield* c.probeRedo(q1p, cap, false); canP = pp.pass && pp.lb < cap; }
                  }
                  if (validF) {
                    const pf = yield* c.probeRedo(q1f, cap, true);
                    canF = pf.pass && pf.lb < cap;
                  }
                  if (!canP && !canF) {
                    if (p0.lb < cap) {
                      const b0 = yield* c.writeEvaluated(p0.pic, q0d, cap);
                      if (b0 instanceof Uint8Array && b0.length < pick.bytes.length) pick = {bytes: b0, score: p0.score, quality: q0d, redo: c.redo};
                    }
                  } else {
                    const made = c.bytes[LAZY_KEPT];
                    if (!made.file) made.file = yield* made.make();
                    c.bytes = made.file;
                    if (L && L.lazyEntry === c) L.bytes = made.file;
                    const b0 = yield* c.writeEvaluated(p0.pic, q0d, Infinity);
                    const took0 = b0 instanceof Uint8Array && b0.length < c.bytes.length;
                    let cur = took0 ? {bytes: b0, score: p0.score, quality: q0d, redo: c.redo} : c;
                    const q1 = took0 ? q1p : q1f;
                    if (q1 >= 1 && q1 <= cur.quality - 0.05 && (took0 ? canP : canF)) {
                      const next1 = yield* c.redo(q1, false, Math.min(cur.bytes.length, cap));
                      if (next1.score >= t && next1.bytes instanceof Uint8Array && next1.bytes.length < cur.bytes.length) cur = {...next1, redo: c.redo};
                    }
                    if (cur.bytes instanceof Uint8Array && cur.bytes.length < pick.bytes.length) pick = cur;
                  }
                }
              }
            }
          } else {
            const ownWalk = sizeWalk(leanEntries, kept), own = ownWalk.order;
            let start = null;
            for (let i = 0, c; (c = yield* ownWalk.at(i)); i++) {
              yield* read(c);
              if (L && (c.bytes === L.bytes || L.lazyEntry === c)) {
                if (c.bytes instanceof Uint8Array) L.bytes = c.bytes;
                L.score = c.score;
                if (L.ok7 && c.score >= t && (L.zoned || c.score - t < 0.1 * SCORE_SLOPE)) L.pass7 = true;
              }
              if (c.score >= t) { start = c; break; }
            }
            if (start && start !== pick) {
              const low = yield* descend(start, own, start.score - t < 0.1 * SCORE_SLOPE ? 0 : DESCENT, null, pick.bytes.length);
              if (low.bytes instanceof Uint8Array && low.bytes.length < pick.bytes.length) pick = low;
            }
          }
        }
        if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && onRecipes && pick.recipe) boundRecipe = {bytes: pick.bytes, recipe: {...pick.recipe, quality: pick.quality ?? pick.recipe.quality}};
        return {bytes: pick.bytes, score: pick.score};
      })));
      if (!chosen) return;
      bytes = chosen.bytes; selectedScore = chosen.score;
      if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && boundRecipe?.bytes === chosen.bytes) keptRecipe = boundRecipe.recipe;
    };
    let lexerTurn = null, lexerDone = null;
    const settle = function* () {
      if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && taught) taught({decision: 'settle', effort: asked});
      const turn = lexerTurn;
      lexerTurn = null;
      try {
        const hasPalette = retainExact ? (palette !== undefined ? Boolean(palette)
          : (yield* unit('whole-palette', () => Boolean(inspectPixels(data, width, height, {opacity: false}).palette)))) : false;
        yield* settleSteps({bound: () => timedSteps('bound', bounded()), bytes: () => bytes, closest: () => closest, keep: keepBytes, retainFloor: retainExact,
          readingIntent, asked, pixels: width * height, palette: hasPalette, lexer: turn,
          own: () => kept.some(c => c.lexer && c.bytes === bytes) ? kept.reduce((m, c) => c.lexer ? m : Math.max(m, c.bytes?.length ?? 0), 0) : 0});
      } finally { lexerDone?.(); lexerDone = null; if (!measureOutput && !onRecipes) rebuilt?.dropRef?.(); }
    };
    let ownFloor = null;
    if (noFloor || planFirst || smoothTiny) admittedFloor = requested.ssimulacra2;
    if (!noFloor) {
    const floorSteps = function* () {
    let floorImage = yield* lowAt(quality);
    const bounded = true && readingIntent !== undefined && !measureOutput;
    let {file: floorFile, scores: floorScores} = yield* scoredLow(floorImage, bounded ? {...WANT_S2, doubt: true} : WANT_S2);
    requested.ssimulacra2 = wholePhotoTarget(floorScores.ssimulacra2, readingIntent, !!measureOutput, smallPicture(width, height), Math.min(width, height) < 57 && (regionStill ? 'region' : Math.sqrt(width * height)));
    const floorDoubt = floorScores.doubt?.ssimulacra2 ?? 0, floorGap = floorScores.ssimulacra2 - requested.ssimulacra2;
    if (floorDoubt && (floorGap <= floorDoubt || Math.abs(floorGap - DOWN_FROM) <= floorDoubt))
      floorScores = journal ? (yield* scoredLow(floorImage, WANT_S2)).scores : yield* scoreFile(floorFile, floorImage, WANT_S2);
    admittedFloor = wholePhotoFloor(floorScores.ssimulacra2, readingIntent, requested.ssimulacra2);
    if (readingIntent === undefined || floorScores.ssimulacra2 >= requested.ssimulacra2)
      keepBytes(floorFile, floorScores.doubt ? lowExact(floorFile, quality) : floorScores.ssimulacra2,
        null, lowMore(quality, floorFile));
    const needCorrection = readingIntent !== undefined && !bytes;
    closest = needCorrection ? {bytes: floorFile, score: floorScores.ssimulacra2} : null;
    const over = readingIntent !== undefined && bytes && floorScores.ssimulacra2 - requested.ssimulacra2 >= DOWN_FROM;
    if (needCorrection || over) {
      const checkedLow = function* (image, want, at = {}) {
        const t = requested.ssimulacra2;
        let {file, scores} = yield* scoredLow(image, (false) || want.exact || measureOutput ? want : {...want, doubt: true});
        const d = scores.doubt?.ssimulacra2 ?? 0;
        if (d && (Math.abs(scores.ssimulacra2 - t) <= d || closest && scores.ssimulacra2 < t && scores.ssimulacra2 + d >= closest.score))
          scores = yield* scoreFile(file, image, {...want, exact: true, doubt: false});
        if (scores.ssimulacra2 >= t) keepBytes(file, scores.doubt ? (at.quality === undefined ? exactOf(function* () { return image; }, file) : lowExact(file, at.quality, image)) : scores.ssimulacra2,
          null, at.quality === undefined ? null : lowMore(at.quality, file));
        else if (closest && scores.ssimulacra2 > closest.score) closest = {bytes: file, score: scores.ssimulacra2};
        return {scores, output: {bytes: file, effort: FLOOR_EFFORT}};
      };
      const correctLow = (start, low, high, down, initial) => measured(qualitySteps(lowAt, requested, {start, low, high,
        lastAim: down && effort === 4 ? DOWN_LAST_AIM : undefined, probes: down ? DOWN_PROBES[Math.min(effort, 6) - 4] : 2,
        settle: down ? DOWN_FROM : Infinity, initial, measureSteps: checkedLow}), journal ? measureSteps : measure, signal);
      const corrected = yield* correctLow(quality, over ? 1 : quality, 99.99, over, {quality, image: floorImage, scores: floorScores, output: {bytes: floorFile, effort: FLOOR_EFFORT}});
      if (!over && corrected?.quality > quality && corrected.scores?.ssimulacra2 - requested.ssimulacra2 >= DOWN_FROM)
        yield* correctLow(corrected.quality, quality, corrected.quality, true, {quality: corrected.quality, image: null, scores: corrected.scores, output: corrected.output});
    }
    floorImage = null;
    };
    const journaledFloor = (false) ? null : function* () {
      const before = kept.length;
      const floor = yield* stage('whole-floor', function* () {
        yield* floorSteps();
        const score = c => typeof c.score === 'number' ? c.score : null;
        const files = [];
        for (const c of kept.slice(before)) files.push({bytes: c.bytes, score: score(c), quality: c.quality, laid: yield* passesKept(c.bytes, effort)});
        const at = kept.findIndex(c => c.bytes === bytes);
        if (at < 0 && typeof selectedScore === 'function') selectedScore = yield* selectedScore();
        return {target: requested.ssimulacra2, admittedFloor, bytes, closest, selected: at >= before ? at - before : -1, earlier: at >= 0 && at < before ? at : -1,
          selectedScore: typeof selectedScore === 'number' ? selectedScore : null, kept: files};
      });
      ({admittedFloor, bytes, closest} = floor);
      requested.ssimulacra2 = floor.target;
      kept.length = before;
      for (const {laid, ...c} of floor.kept) { keptPasses(c.bytes, laid); kept.push({...c, score: c.score ?? lowExact(c.bytes, c.quality), ...lowMore(c.quality)}); }
      selectedScore = floor.selected >= 0 ? kept[before + floor.selected].score : floor.earlier >= 0 ? kept[floor.earlier].score : floor.selectedScore;
      if (floor.selected >= 0) bytes = kept[before + floor.selected].bytes;
      else if (floor.earlier >= 0) bytes = kept[floor.earlier].bytes;
    };
    if (true && (planFirst || smoothTiny)) ownFloor = journal ? journaledFloor : floorSteps;
    else if (true && journal) yield* journaledFloor();
    else yield* floorSteps();
    const maxSecondBpp = width * height > 2000000 ? Math.min(lexer?.bpp ?? LEXER_BPP, 0.35) : (lexer?.bpp ?? LEXER_BPP);
    if (true && secondPlan && !(lexer.seed && width * height > SEED_PIXELS) && bytes && bytes.length * 8 < maxSecondBpp * width * height) lexed = secondPlan;
    if (effort === 4 && !lexed && !smoothSubSix && ((false) || measureOutput || subSixPicture(width, height) || !upload)) { yield* settle(); yield* admit(); return bytes; }
    }

    const wantSmallest = true && asked >= 8;
    const recipe = true && !measureOutput && lean ? recipeKnobs() : null;
    const usePhoneRoute = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !noPhoneRoute && phoneGpuOn() && !measureOutput && !color?.transform && (color?.space ?? 'srgb') === 'srgb' && !smallPicture(width, height) && (asked >= 9 || !!_sharedNine?.isNine || phoneParent);
    const quickEdgeHetero = (rgba, w, h) => {
      if (w * h <= 524288) return true;
      const {flatShare, curvature, sharpShare} = grainSample(rgba, w, h);
      if (flatShare >= 0.45 || sharpShare < 0.01 || curvature < 0.60) return false;
      const bw = w >> 3, bh = h >> 3, sy = Math.max(1, bh >> 5), sx = Math.max(1, bw >> 5);
      let tot = 0, calm = 0, busy = 0;
      for (let by = 0; by < bh; by += sy) {
        const y0 = by << 3;
        for (let bx = 0; bx < bw; bx += sx) {
          const x0 = bx << 3;
          let grad = 0;
          for (let dy = 0; dy < 8; dy += 2) {
            const p = ((y0 + dy) * w + x0) * 4;
            let prev = rgba[p] + (rgba[p + 1] << 1) + rgba[p + 2];
            for (let dx = 2; dx < 8; dx += 2) {
              const q = p + dx * 4, cur = rgba[q] + (rgba[q + 1] << 1) + rgba[q + 2];
              const d = cur - prev; grad += d < 0 ? -d : d; prev = cur;
            }
          }
          tot++;
          if (grad < 180) calm++;
          else if (grad > 650) busy++;
        }
      }
      return calm * 100 >= tot * 55 && busy * 100 >= tot * 5 && busy * 100 <= tot * 30;
    };
    const edgeQf = !alpha && !isFive && asked >= 6 && asked <= 8 && width * height <= 2500000 && typeof deadzones?.edgeQf === 'function' && quickEdgeHetero(data, width, height) ? () => deadzones.edgeQf(data, width, height, asked, rebuilt?.edgeMasks?.() ?? null) : null;
    const route = (usePhoneRoute ? 1 : 0) | (cpuPass ? 2 : 0) | (lean ? 4 : 0);
    if (sharedCtx?.made && sharedCtx.made.route === route) {
      if (edgeQf && !sharedCtx.made.prepared.edgeQf) sharedCtx.made.prepared.edgeQf = edgeQf;
      if (sharedCtx.made.prepared.smallest === wantSmallest) made = sharedCtx.made;
      else {
        const basePrepared = sharedCtx.made.prepared, prevSmallest = basePrepared.smallest, prevUsed = basePrepared.usedSmallest, prevFamily = basePrepared.quantFamily;
        basePrepared.smallest = wantSmallest;
        basePrepared.usedSmallest = false;
        basePrepared.quantFamily = undefined;
        made = sharedCtx.made;
        release = () => { basePrepared.smallest = prevSmallest; basePrepared.usedSmallest = prevUsed; basePrepared.quantFamily = prevFamily; };
      }
    } else {
      const prepared = prepareV6(data, width, height, color, {}, {banded: true, upload, smallest: wantSmallest, effort: isFive ? 6 : asked, fine: readingIntent > 0.93 + 1e-9, highQ: upload ? highQMode(readingIntent, data, width, height) : 0});
      if (edgeQf) prepared.edgeQf = edgeQf;
      made = wholeProvider(prepared, signal, !cpuPass && !measureOutput && !color?.transform && (color?.space ?? 'srgb') === 'srgb', banded, maskExperiment, octileExperiment, usePhoneRoute, recipe);
      made.route = route;
      if (cpuPass) {
        const mark = base => { if (base && typeof base === 'object') base._phoneCall = true; return base; }, p = made.provider, base0 = p.base, steps0 = p.baseSteps;
        p.base = function (...args) { return mark(base0.apply(this, args)); };
        p.baseSteps = function* (...args) { return mark(yield* steps0.apply(this, args)); };
      }
      if (sharedCtx && !sharedCtx.made) { sharedCtx.made = made; sharedCtx.release = made.release; }
      else if (sharedCtx?.ten && onRecipes) { const routes = sharedCtx.routes ??= new Map(); routes.get(route)?.release?.(); routes.set(route, made); }
      else release = made.release;
    }
    const prepared = made.prepared, provider = made.provider;
    const pubEffort = Math.max(effort, leanWrite);
    const exactGrayPhoto = upload && !!v6Options(prepared, quality).exactGray;
    const e9FastDz = e9Earn && readingIntent >= 0.85;
    const highDz = lean && ((quality > 85 && (readingIntent ?? 1) >= 0.85 - 1e-9) || e9FastDz);
    const singleCompact = smallPictures() && singleGroup(width, height);
    const e9Large = e9Earn && width * height >= E9_MIN_PIXELS;
    const e7ShapeBase = !measureOutput && !e9Large && shapePrice() && width * height >= SMALL_PIXELS && readingIntent !== undefined && readingIntent <= 0.95 && !prepared.facts?.flat && (s => s.curvature < 0.95 && s.sharpShare < 0.04)(grainSample(data, width, height));
    const e8SmoothSkip = e7ShapeBase && asked === 8 && blockSmoothShare(data, width, height) >= 0.70;
    const e7Shape = e7ShapeBase && !e8SmoothSkip;
    const zeroPrice = !measureOutput && (e7Shape || e9Large);
    const effectiveIds = ids => ids ?? (e9Large ? E9_SHAPE_IDS : undefined);
    const qwExtras = () => quantWeightsOn() && wantSmallest && prepared.quantFamily !== undefined
      ? quantWeightBlockExtras(prepared.quantFamily) : null;
    const addHighQSmall = highQSmallBlocks() && prepared.highQ >= 2;
    const activeColorEdges = () => {
      if (!upload || !edgeColorOn() || !(quality > 85 || (readingIntent ?? 0) > 0.80 || highDz)) return null;
      if (!prepared.facts) v6Options(prepared, quality);
      const f = prepared.facts;
      if (!f) return null;
      if (f.colorEdges === undefined) {
        const ok = !prepared.color?.transform && (prepared.color?.space ?? 'srgb') === 'srgb' && (data instanceof Uint8Array || data instanceof Uint8ClampedArray) && data.length === width * height * 4;
        f.colorEdges = ok ? measureColorEdges(data, width, height) : null;
      }
      return f.colorEdges;
    };
    const activeCanopy = ce => ce && !ce.graphic && ((readingIntent ?? 0) > 0.95 || ce.canopy && addHighQSmall) ? null : ce;
    const clampColorEdgeDz = map => {
      const ce = activeCanopy(activeColorEdges());
      if (!ce || !map) return map;
      const m = ce.mask, lim = ce.graphic ? 0.44 : 0.48;
      for (let i = 0; i < m.length && i < map.length; i++) if (m[i] && map[i] > lim) map[i] = lim;
      return map;
    };
    const gCalm = !measureOutput && !e9Earn && shapePrice() && calmDct32() && !prepared.facts?.flat
      ? grainSample(data, width, height) : null;
    const calmActive = gCalm !== null && !(gCalm.flatShare >= 0.50 && gCalm.curvature >= 0.95);
    const e7CalmShape = calmActive && !e7Shape && width * height < SMALL_PIXELS && readingIntent !== undefined && readingIntent <= 0.95 &&
      gCalm.curvature < 0.95 && gCalm.sharpShare < 0.15;
    const blockOptions = (ids, forE8 = false) => {
      const base = search.options(data, width, height, v6Options(prepared, quality).deadzone);
      const ce = activeCanopy(activeColorEdges());
      let effIds = effectiveIds(ids) ?? (!forE8 && e7Shape ? E9_SHAPE_IDS : undefined);
      if (addHighQSmall) {
        const list = effIds ?? base.ids;
        if (list.includes(3) && !list.includes(2)) effIds = [...list, 2, 1];
      }
      const sub98Dct2 = !addHighQSmall && (readingIntent ?? 0) <= 0.95;
      if (ce) {
        const wantIds = ce.canopy ? [2] : sub98Dct2 ? [12, 13, 2] : [12, 13];
        const list = effIds ?? base.ids, need = wantIds.filter(x => !list.includes(x));
        if (need.length) effIds = [...list, ...need];
      }
      const shapeExtras = !forE8 && e7Shape ? {zeroRate: E7_SHAPE_ZERO_BITS, inhom32: 0.24}
        : !forE8 && e7CalmShape ? {zeroRate: E7_SHAPE_ZERO_BITS, inhom32: 0.24, sizeScale: 0.94, calm32: 1}
        : zeroPrice ? {zeroRate: SHAPE_ZERO_BITS}
        : calmActive ? {calm32: 2} : {};
      return {...base, ...(ce && {edgeMask: ce.mask, smallChroma: ce.canopy ? CANOPY_EDGE_CHROMA : ce.graphic ? (sub98Dct2 ? SUB98_GRAPHIC_CHROMA : GRAPHIC_EDGE_CHROMA) : (sub98Dct2 ? SUB98_EDGE_CHROMA : SMALL_EDGE_CHROMA)}), ...(((lean || effort >= 6) && (quality <= 85 || highDz) || singleCompact) && {compactDct8: true, tableBands: 6, dct8Bands: 8, pruneRare: true}), ...(qwExtras() ?? {}), ...(maskExperiment && {maskChroma: true}), ...shapeExtras, ...(effIds && {ids: effIds, ...(e9Large && {inhom32: 0.04})})};
    };
    const qualify = function* (image, want) {
      if (true && !measureOutput) return {scores: yield* scoreFile(null, image, want), output: {effort: writerEffort}};
      const file = shown(yield* provider.write(image, writerEffort, {pass: true}), image);
      const scores = yield* scoreFile(file, image, want);
      return {scores, output: {bytes: file, effort: writerEffort}};
    };
    const probeQualify = function* (image, want) {
      const file = shown(yield* provider.write(image, PROBE_WRITE, {pass: true}), image);
      return {scores: yield* scoreFile(file, image, want), output: {bytes: file, effort: PROBE_WRITE}};
    };
    let bestQ = Infinity;
    const useTwoQ = !((false) || measureOutput) && _unifiedLook && twoQuality() && !(pubEffort >= 9 && readingIntent <= 0.85);
    const scoreOnly = ((false) || measureOutput) ? qualify : function* (image, want, at = {}) {
      const req = want.exact ? (useTwoQ ? {...want, twoQuality: true} : want) : {...want, doubt: true, ...(useTwoQ && {twoQuality: true})};
      const scores = yield* scoreFile(null, image, req);
      if (!journal && scores.ssimulacra2 >= requested.ssimulacra2 && !(at.quality >= bestQ)) { bestQ = at.quality ?? bestQ; rebuilt?.pin?.(image, true); }
      return {scores};
    };
    const scorePair = useTwoQ
      ? function* (imageA, imageB, want) {
        const pair = yield* stage('whole-score-pair', function* () {
          const m = provided();
          const a = journal ? yield* resolve(imageA) : imageA, b = journal ? yield* resolve(imageB) : imageB;
          const value = journal || typeof m.measurePairSteps === 'function' ? m.measurePairSteps(a, b, want) : m.measurePair(a, b, want);
          return typeof value?.next === 'function' ? yield* value : value;
        });
        check(signal);
        for (const scores of pair) if (want?.ssimulacra2 && !Number.isFinite(scores?.ssimulacra2)) throw fault('JXL_INPUT', 'score: finite number');
        return pair.map(scores => ({scores}));
      } : null;
    let written = null, verifiedLimit = Infinity, minLeanQ = (false) ? 0 : leanStart(quality);
    const touchQ = q => { if (true && q < minLeanQ) minLeanQ = q; };
    const sameWriteEffort = (a, b) => a === b || (true && !measureOutput && a <= 6 && b <= 6);
    const keepWinningMemo = !journal && (banded || width * height <= 2621440);
    if (true && deadzones) s2Ref = sharedCtx ? (sharedCtx.s2Ref ??= zoneReference(data, width, height, color)) : zoneReference(data, width, height, color);
    const memoAt = (fn, q0 = NaN, img0 = null, maxHeld = 1) => {
      const held = new Map(), tags = (false) ? null : new Map(), tag = q => tags.get(q) ?? tags.set(q, {}).get(q);
      if (img0) { if (tags) img0.lookTag = tag(q0); held.set(q0, img0); }
      const at = function* (q) {
        const hit = held.get(q);
        if (hit) { held.delete(q); held.set(q, hit); return hit; }
        while (held.size >= maxHeld) held.delete(held.keys().next().value);
        const img = yield* fn(q);
        if (tags && img) img.lookTag = tag(q);
        held.set(q, img);
        return img;
      };
      at.peek = q => held.get(q) ?? null;
      at.put = (q, img) => { if (img) { held.clear(); held.set(q, img); } };
      at.keepOnly = (...qs) => { for (const k of [...held.keys()]) if (!qs.includes(k)) held.delete(k); };
      at.dropPlanes = () => { for (const img of held.values()) if (img?.recipe?.base) delete img.recipe.base.planes; };
      at.clear = () => held.clear();
      if (tags) at.tag = tag;
      return at;
    };
    const first = ((false) || measureOutput) ? WANT_S2 : {...WANT_S2, doubt: true};
    const exactAt = (at, q) => exactOf(function* () { return yield* at(q); });
    const writeImage = function* (image, effort, raised = false, maxBytes = Infinity, lowDesigns = undefined) {
      return progressiveKept(yield* stage('whole-keep', () => timedSteps('entropy-write', (function* () {
        if (!journal) rebuilt?.beforeWrite?.();
        let m = yield* resolve(image);
        const canCap = maxBytes < Infinity && lazyKeep && !progressiveWritten() && !m?.progressive && !m?.progression && !m?.progressiveOrders && !offloading('score-band');
        if (canCap && m) m = {...m, [WRITE_BOUND]: maxBytes};
        const compare = raised && planFirst && width <= 2048 && height <= 2048 && chooseFloorGroup?.() === 0;
        const seedOrders = planFirst && !(isFive && alpha);
        const write = lowDesigns ? (journaling() ? writeImageSteps(m, effort, undefined, lowDesigns) : spannedSteps(writeImageSteps(m, effort, undefined, lowDesigns)))
          : compare && !seedOrders ? spannedSteps(writeImageSteps(m, effort, undefined, undefined, raisedPlanLf()))
          : provider.write(m, effort, {pass: true, seedOrders, raisedLf: compare});
        const rawOut = yield* write;
        if (!(rawOut instanceof Uint8Array)) return rawOut;
        const out = yield* progressiveTwin(shown(rawOut, m), effort);
        if (readingIntent === undefined && out instanceof Uint8Array && m) shownImages.set(out, m);
        return out;
      })())));
    };
    const writtenNow = function* (imageAt, found, effort) {
      if (!(found.scores.ssimulacra2 >= requested.ssimulacra2) || found.output?.bytes && sameWriteEffort(found.output.effort, effort)) return found;
      return {...found, output: {bytes: yield* writeImage(yield* imageAt(found.quality), effort), effort, unannounced: true}};
    };
    const keep = function* (imageAt, found, effort, lazy = false) {
      if (!(found.scores.ssimulacra2 >= requested.ssimulacra2)) return found;
      const selected = bytes;
      if (found.output?.unannounced) {
        const {unannounced: _u, ...output} = found.output;
        found = {...found, output};
        written = {imageAt, quality: found.quality, effort: output.effort, bytes: output.bytes};
      }
      if (!found.output?.bytes || !sameWriteEffort(found.output.effort, effort)) {
        const same = written?.imageAt === imageAt && written.quality === found.quality && sameWriteEffort(written.effort, effort);
        let bytes = same ? written.bytes : null;
        if (same && written.lazy && lazy) {
          keepBytes(written.lazy, found.scores.doubt ? exactAt(imageAt, found.quality) : found.scores.ssimulacra2, imageAt.recipe && {...imageAt.recipe, quality: found.quality},
            keptMore(imageAt, found.quality, null, effort));
          return {...found, output: {effort}};
        }
        if (same && written.lazy) {
          const made = written.lazy[LAZY_KEPT];
          if (!made.file) made.file = yield* made.make();
          bytes = made.file;
        }
        if (!bytes && lazy && lazyKeep && selected instanceof Uint8Array) {
          const picture = yield* boundPictureSteps(yield* imageAt(found.quality), effort);
          const lb = plainLowerBoundBytes(picture, effort, selected.length);
          const quality = found.quality;
          const makeLazy = len => ({length: len, [LAZY_KEPT]: {file: null, *make(cap = Infinity) { return yield* writeImage(yield* imageAt(quality), effort, false, cap); }}});
          if (lb > selected.length) {
            const placeholder = makeLazy(lb);
            written = {imageAt, quality, effort, bytes: null, lazy: placeholder};
            keepBytes(placeholder, found.scores.doubt ? exactAt(imageAt, quality) : found.scores.ssimulacra2, imageAt.recipe && {...imageAt.recipe, quality},
              keptMore(imageAt, quality, null, effort));
            return {...found, output: {effort}};
          }
          const tried = yield* writeImage(picture, effort, false, selected.length + 1);
          if (!(tried instanceof Uint8Array)) {
            const placeholder = makeLazy(Math.max(tried?.length ?? 0, selected.length + 1));
            written = {imageAt, quality, effort, bytes: null, lazy: placeholder};
            keepBytes(placeholder, found.scores.doubt ? exactAt(imageAt, quality) : found.scores.ssimulacra2, imageAt.recipe && {...imageAt.recipe, quality},
              keptMore(imageAt, quality, null, effort));
            return {...found, output: {effort}};
          }
          bytes = tried;
        }
        if (!bytes && !found.scores.doubt && !kept.some(c => typeof c.score === 'function')) rebuilt?.pin?.(null, true);
        if (!bytes) bytes = yield* writeImage(yield* imageAt(found.quality), effort);
        written = {imageAt, quality: found.quality, effort, bytes};
        found = {...found, output: {bytes, effort}};
      }
      if (found.scores.ssimulacra2 >= requested.ssimulacra2)
        keepBytes(found.output.bytes, found.scores.doubt ? exactAt(imageAt, found.quality) : found.scores.ssimulacra2, true && imageAt.recipe && {...imageAt.recipe, quality: found.quality},
          keptMore(imageAt, found.quality, found.output.bytes, effort));
      return found;
    };
    const candidateBound = lazyKeep ? function* (image, effort, size) {
      const picture = yield* boundPictureSteps(image, effort);
      return plainLowerBoundBytes(picture, effort, size - 1) >= size;
    } : null;
    const loopMore = found => found.held ? {quality: found.quality} : null;
    const keptMore = (imageAt, quality, file, effort) => {
      const probeRedo = lazyKeep ? function* (q, cap = Infinity, boundFirst = false) {
        const image = yield* resolve(yield* imageAt(q));
        if (boundFirst && cap < Infinity) {
          const pic = yield* boundPictureSteps(image, effort);
          const lb = plainLowerBoundBytes(pic, effort, cap - 1);
          if (lb >= cap) return {pass: true, score: NaN, lb, pic};
          const score = (yield* scoreFile(null, image, {...WANT_S2, exact: true, minScore: requested.ssimulacra2})).ssimulacra2;
          return {pass: score >= requested.ssimulacra2, score, lb, pic};
        }
        const score = (yield* scoreFile(null, image, {...WANT_S2, exact: true, minScore: requested.ssimulacra2})).ssimulacra2;
        if (!(score >= requested.ssimulacra2)) return {pass: false, score, lb: Infinity, pic: null};
        if (!(cap < Infinity)) return {pass: true, score, lb: 0, pic: image};
        const pic = yield* boundPictureSteps(image, effort);
        const lb = plainLowerBoundBytes(pic, effort, cap - 1);
        return {pass: true, score, lb, pic};
      } : null;
      const writeEvaluated = lazyKeep ? function* (pic, q, cap = Infinity) {
        return yield* writeImage(pic ?? (yield* resolve(yield* imageAt(q))), effort, q > quality, cap);
      } : null;
      const redo = function* (q, needBytes = true, maxBytes = Infinity) {
        const image = yield* resolve(yield* imageAt(q)), write = (pic, cap = Infinity) => writeImage(pic ?? image, effort, q > quality, cap);
        let bytes = ((false) || measureOutput) ? yield* write() : null;
        const score = (yield* scoreFile(bytes, image, {...WANT_S2, exact: true, ...(!needBytes && {minScore: requested.ssimulacra2})})).ssimulacra2;
        if (!(score >= requested.ssimulacra2)) return {bytes, score, quality: q};
        if (!bytes && lazyKeep && maxBytes < Infinity) {
          const pic = yield* boundPictureSteps(image, effort);
          const lb = plainLowerBoundBytes(pic, effort, maxBytes - 1);
          if (lb >= maxBytes) return {bytes: {length: lb}, score, quality: q};
          bytes = yield* write(pic, maxBytes);
        }
        bytes ??= yield* write();
        return {bytes, score, quality: q};
      };
      return {quality, redo, ...(probeRedo && {probeRedo, writeEvaluated}), ...(imageAt.lean && {lean: true})};
    };
    const taken = box => { const value = box.v; box.v = null; return value; };
    const gapOf = start => start?.scores?.unifiedPackLook !== undefined && !start.scores.unifiedUpperBound
      ? Math.max(0, start.scores.unifiedPackLook - start.scores.ssimulacra2) : null;
    const probe = (imageAt, start, probes, initial = null, seen = null, extra = null) => (bestQ = initial?.scores?.ssimulacra2 >= requested.ssimulacra2 ? (rebuilt?.pin?.(initial.image, true), initial.quality) : Infinity,
      measured(qualitySteps(imageAt, requested, {start, low: 1, high: 99.9, probes, ...extra, initial, measureSteps: scoreOnly, ...(scorePair && {measurePairSteps: scorePair, ...(gapOf(initial) !== null && {nativeGap: gapOf(initial)})}), seen}), journal ? measureSteps : measure, signal));
    if (exactGrayPhoto && readingIntent !== undefined && readingIntent >= 0.85 && !measureOutput) {
      if (sharedCtx && sharedCtx.plainGray !== undefined) prepared.plainGray = sharedCtx.plainGray;
      else {
        const plainWins = yield* stage('whole-gray-filter', function* () {
          const qTest = Math.max(85, Math.min(98, leanStart(quality)));
          prepared.plainGray = false;
          const sGab = (yield* scoreOnly(yield* provider.image(qTest, {filter: 'gaborish'}), {...WANT_S2, exact: true})).scores.ssimulacra2;
          prepared.plainGray = 'probe';
          const sPlain = (yield* scoreOnly(yield* provider.image(qTest, {filter: 'gaborish'}), {...WANT_S2, exact: true})).scores.ssimulacra2;
          return sPlain > sGab;
        });
        prepared.plainGray = plainWins;
        if (sharedCtx) sharedCtx.plainGray = plainWins;
        if (prepared.pres) {
          if (plainWins) { for (const k of [...prepared.pres.keys()]) if (k) prepared.pres.delete(k); }
          else prepared.pres.delete(null);
        }
      }
    }
    const imageAt = memoAt(defer(q => provider.image(q, {filter: 'gaborish'})), NaN, null, keepWinningMemo ? 2 : 1);
    if (true) imageAt.recipe = {};
    imageAt.lean = lean;
    let probed = (!e9Earn && _sharedNine?.probed) ? _sharedNine.probed : new Map();
    const seen = {get: q => { touchQ(q); if (true && _sharedNine && asked < 8 && q < 70) return undefined; const o = probed?.get(q); return o && {scores: o.scores, ...(o.output && sameWriteEffort(o.output.effort, writerEffort) && {output: o.output})}; },
      set: (q, o) => { touchQ(q); if (!(_sharedNine && asked < 8 && q < 70)) probed?.set(q, o); }};
    const sameLayoutDct = (a, b) => {
      if (a === b) return true;
      if (!a || !b || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i].id !== b[i].id || a[i].bx !== b[i].bx || a[i].by !== b[i].by) return false;
      return true;
    };
    const isDctSrc = pl => pl && pl.length === 3 && (pl[0] instanceof Float64Array || (pl[0]?.arenaHandle && pl[0].T === Float64Array)) &&
      (pl[1] instanceof Float64Array || (pl[1]?.arenaHandle && pl[1].T === Float64Array)) &&
      (pl[2] instanceof Float64Array || (pl[2]?.arenaHandle && pl[2].T === Float64Array));
    const withWholeDct = (typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? null : (b, lay, o) => {
      if (b.dctPack || o?.transforms || provider.onDevice() || width * height > 2500000 || !lay?.length) return b;
      const pl = b.planes;
      if (!isDctSrc(pl)) return b;
      if (!wholeDct || wholeDct.p0 !== pl[0] || wholeDct.p1 !== pl[1] || wholeDct.p2 !== pl[2] || !sameLayoutDct(wholeDct.layout, lay)) {
        const st = b.components[0].stride, rw = b.components[0].rows, len = st * 8 * rw * 8;
        const pack = packLayoutDct(pl, st, rw, lay, [new Float64Array(len), new Float64Array(len), new Float64Array(len)]);
        if (!pack) return b;
        wholeDct = {p0: pl[0], p1: pl[1], p2: pl[2], layout: lay, pack};
      }
      const out = {...b, dctPack: wholeDct.pack};
      Object.defineProperty(out, 'planes', {value: pl, enumerable: false, configurable: true});
      return out;
    };
    const makeLook = function* (b, lay, o, look = true, keep = true, wrap = null) {
      if (journal) return provider.lazy(b, lay, o, keep);
      if ((banded || offloading('score-band')) && b.rowsRecipe)
        return look ? yield* provider.lazyLook(b, lay, o, keep) : wrap ? wrap(provider.lazy(b, lay, o, keep)) : provider.lazy(b, lay, o, keep);
      return yield* planeLayoutSteps((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? b : withWholeDct(b, lay, o), width, height, lay, o, signal);
    };
    let leanRecipe = null;
    const shapes = function* (q, options, inPlaceDct = false) {
      const base = yield* timedSteps('xyb-gaborish', provider.baseSteps(q, {keepPlanes: true, ...(leanRecipe && {recipe: leanRecipe})})), lazy = (journal || (banded || offloading('score-band')) && !!base.rowsRecipe);
      const searched = lazy ? {layout: unpackLayout(yield* stage('whole-shapes', () => timedSteps('block-search', function* () {
        return packLayout(base._ipMw ? (yield* planeSearchSteps(base, width, height, options, signal, true)).layout
          : search.blocks !== planeSearchSteps ? (yield* search.blocks(base, width, height, options, signal)).layout
          : true && !journal && provider.onDevice() ? (yield* planeSearchSteps(base, width, height, options, signal, true)).layout
          : yield* planeSearchLayoutSteps(base, width, height, options, signal));
      }())))} : yield* timedSteps('block-search', search.blocks(base, width, height, options, signal));
      const layout = searched.layout, dctGab = base.rowsRecipe?.gaborish;
      let dctPack = null;
      if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && (inPlaceDct || options?.inPlaceSix) && !journal && !provider.onDevice() && (prepared.whole || prepared.retain)) {
        const rawPlanes = provider.takePlanes(q);
        if (rawPlanes) dctPack = packLayoutDct(rawPlanes, base.components[0].stride, base.components[0].rows, layout);
      }
      const initImage = searched.image;
      const at = memoAt(defer(function* (p) {
        const b = yield* provider.baseSteps(p, {keepPlanes: true, ...(leanRecipe && {recipe: leanRecipe})});
        return yield* makeLook(dctPack && b.rowsRecipe?.gaborish === dctGab ? {...b, dctPack} : b, layout, options);
      }), q, initImage);
      const origClear = at.clear;
      at.dropDct = () => { if (dctPack?.planes) recycleBandPlanes?.(dctPack.planes); dctPack = null; origClear(); };
      if (true) at.recipe = {layout, options};
      return {at, image: lazy ? yield* at(q) : initImage};
    };
    const layoutVarShare = (false) ? null : lay => variableShare(lay, width, height);
    const splitEdgeLayout = (layout, eqf) => {
      const st = Math.ceil(width / 8), rw = Math.ceil(height / 8), split = [];
      let moved = false;
      for (const b of layout) {
        const tr = TRANSFORMS[b.id], bw = Math.max(1, tr.width >> 3), bh = Math.max(1, tr.height >> 3);
        if ((bw === 1 && bh === 1) || compatiblePooledMerge(eqf, st, b.bx, b.by, bw, bh)) { split.push(b); continue; }
        moved = true;
        if (bw >= 2 && bh >= 2 && (bw & 1) === 0 && (bh & 1) === 0 && (bw > 2 || bh > 2)) {
          for (let qy = 0; qy < bh; qy += 2) for (let qx = 0; qx < bw; qx += 2) {
            const x = b.bx + qx, y = b.by + qy;
            if (x >= st || y >= rw) continue;
            if (x + 2 <= st && y + 2 <= rw && compatiblePooledMerge(eqf, st, x, y, 2, 2)) split.push({id: 4, bx: x, by: y});
            else for (let dy = 0; dy < 2 && y + dy < rw; dy++) for (let dx = 0; dx < 2 && x + dx < st; dx++) split.push({id: 0, bx: x + dx, by: y + dy});
          }
        } else for (let dy = 0; dy < bh && b.by + dy < rw; dy++) for (let dx = 0; dx < bw && b.bx + dx < st; dx++) split.push({id: 0, bx: b.bx + dx, by: b.by + dy});
      }
      return moved ? pruneLayout(split.sort((a, c) => (a.by - c.by) || (a.bx - c.bx))) : layout;
    };
    const edgeFieldCoarse = ef => {
      if (!ef) return 0;
      let coarse = 0, fine = 0;
      for (let i = 0; i < ef.length; i++) {
        const v = ef[i];
        if (v < 1) coarse++;
        else if (v > 1) fine++;
      }
      return coarse * 100 >= ef.length * 4 && fine * 100 <= ef.length * 3 && (coarse - 3 * fine) * 1000 >= ef.length * 15 ? coarse / ef.length : 0;
    };
    const acBits = (img, all = false) => {
      const rows = img?.components?.[0]?.rows;
      if (!rows) return 0;
      const h = all ? 32 : 1, step = all ? h : Math.max(h, Math.floor(rows / 12));
      let bits = 0;
      const addBlocks = (blocks, by0, by1) => {
        for (const b of blocks) {
          if (b.by < by0 || b.by >= by1) continue;
          for (let c = 0; c < 3; c++) {
            const q = b.coeffs[c], len = q.length;
            for (let k = b.area; k < len; k++) { const v = q[k]; if (v) bits += 33 - Math.clz32(v < 0 ? -v : v); }
          }
        }
      };
      if (img.lazyStrategy) {
        if (all) {
          const pAll = packedPicture?.acBits ? packedPicture.acBits(img, 0, rows) : -1;
          if (pAll >= 0) return pAll;
        }
        for (let by0 = 0; by0 < rows; by0 += step) {
          const by1 = Math.min(rows, by0 + h);
          const pBits = packedPicture?.acBits ? packedPicture.acBits(img, by0, by1) : -1;
          if (pBits >= 0) bits += pBits;
          else addBlocks(img.lazyStrategy.rows(by0, by1).strategyData.blocks, by0, by1);
        }
      } else if (img.strategyData?.blocks?.[0]?.coeffs) {
        if (all) addBlocks(img.strategyData.blocks, 0, rows);
        else for (let by0 = 0; by0 < rows; by0 += step) addBlocks(img.strategyData.blocks, by0, Math.min(rows, by0 + h));
      }
      return bits;
    };
    const acOf = function* (img, all = false) {
      const resolved = yield* resolve(img);
      return journal ? yield* unit(all ? 'edge-ac-all' : 'edge-ac', () => acBits(resolved, all)) : acBits(resolved, all);
    };
    const competeEdgeQf = function* (edgeAt, q0, uniformImg, uniformFile, writeEff, slope = 0.8, aim = 0.04, coarseShare = 0, uniformScore = NaN) {
      const t = requested.ssimulacra2;
      const fastGate = width * height > 524288 && !progressiveWritten();
      const acLim = writeEff === 6 ? 980 : 985;
      const incCap = _sharedNine?.incBytes ?? Infinity;
      if (uniformFile && incCap < uniformFile.length && (uniformFile.length - incCap) > uniformFile.length * Math.max(0.02, coarseShare * 0.25)) return null;
      const acCap = uniformFile && incCap < uniformFile.length
        ? Math.min(acLim, Math.floor(1000 * (1 - (1 - incCap / uniformFile.length) / 0.85)))
        : acLim;
      const sl = Math.max(0.25, Math.min(2.2, slope));
      let acU = null;
      const getAcU = function* () { return acU ??= yield* acOf(uniformImg); };
      const evalAt = function* (q) {
        const img = yield* resolve(yield* edgeAt(q));
        const s = (yield* scoreFile(null, img, {...WANT_S2, exact: true})).ssimulacra2;
        return {img, s, q};
      };
      let qStart = q0;
      if (fastGate && coarseShare > 0 && Number.isFinite(uniformScore)) {
        const need = (t + aim) - (uniformScore - 0.82 * coarseShare);
        if (need > 0.01) qStart = Math.min(99.9, Math.round((q0 + need / sl) * 100) / 100);
      }
      const img0 = yield* resolve(yield* edgeAt(qStart));
      if (fastGate) {
        const au = yield* getAcU(), a0 = yield* acOf(img0);
        if (au > 0 && a0 > 0 && a0 * 1000 >= au * acCap) return null;
      }
      const s0 = (yield* scoreFile(null, img0, {...WANT_S2, exact: true})).ssimulacra2;
      let best = {img: img0, s: s0, q: qStart};
      if (best.s < t && (!fastGate || t - s0 <= 0.25)) {
        const q1 = Math.min(99.9, Math.round((qStart + (t - s0 + aim) / sl) * 100) / 100);
        if (q1 > qStart) {
          const img1 = yield* resolve(yield* edgeAt(q1));
          if (fastGate) {
            const au = yield* getAcU(), a1 = yield* acOf(img1);
            if (au > 0 && a1 > 0 && a1 * 1000 >= au * acCap) return null;
          }
          const s1 = (yield* scoreFile(null, img1, {...WANT_S2, exact: true})).ssimulacra2;
          const p1 = {img: img1, s: s1, q: q1};
          if (p1.s >= t) {
            best = p1;
            if (!fastGate && p1.s - t > 0.08 && p1.q - qStart >= 0.06 && p1.s > s0 + 0.01) {
              const sec = Math.max(0.25, Math.min(2.2, (p1.s - s0) / (p1.q - qStart)));
              const qm = Math.round((qStart + (t - s0 + aim) / sec) * 100) / 100;
              if (qm > qStart && qm < p1.q) { const pm = yield* evalAt(qm); if (pm.s >= t) best = pm; }
            }
          } else if (!fastGate && p1.s > s0 + 0.01) {
            const sec = Math.max(0.25, Math.min(2.2, (p1.s - s0) / (p1.q - qStart)));
            const q2 = Math.min(99.9, Math.round((p1.q + (t - p1.s + aim) / sec) * 100) / 100);
            if (q2 > p1.q) {
              const p2 = yield* evalAt(q2);
              if (p2.s >= t) best = p2;
            }
          }
        }
      }
      if (best.s < t) return null;
      const capImg = (img, cap) => cap < Infinity && img && !journal && !progressiveWritten() && !img.progressive && !img.progression && !img.progressiveOrders && !offloading('score-band')
        ? {...img, [WRITE_BOUND]: cap} : img;
      if (!uniformFile && fastGate) {
        const fileE = yield* writeImage(capImg(best.img, incCap), writeEff, false, incCap);
        if (fileE instanceof Uint8Array && fileE.length < incCap) {
          const fullU = yield* acOf(uniformImg, true), fullE = yield* acOf(best.img, true);
          if (fullU > 0 && fullE > 0 && fullE * 1000 <= fullU * 980 && fullU - fullE >= 3000)
            return {file: fileE, score: best.s, quality: best.q};
          const uImg = yield* resolve(uniformImg);
          const fileU = yield* writeImage(capImg(uImg, fileE.length + 1), writeEff, false, fileE.length + 1);
          return !(fileU instanceof Uint8Array) || fileE.length < fileU.length
            ? {file: fileE, score: best.s, quality: best.q} : {uniformFile: fileU};
        }
        return null;
      }
      const fileU = uniformFile ?? (yield* writeImage(uniformImg, writeEff));
      const cap = Math.min((yield* answeredLength(fileU, writeEff)) ?? fileU.length, incCap);
      const file = yield* writeImage(capImg(best.img, cap), writeEff, false, cap);
      if (!(file instanceof Uint8Array)) return uniformFile ? null : {uniformFile: fileU};
      const len = (yield* answeredLength(file, writeEff)) ?? file.length;
      return len < cap ? {file, score: best.s, quality: best.q} : (uniformFile ? null : {uniformFile: fileU});
    };
    const dzMode = () => {
      if (prepared.upload && !prepared.facts) v6Options(prepared, quality);
      return chromaDzMode(prepared.facts?.grain, prepared.facts?.flat, readingIntent);
    };
    const gpuDz = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && asked >= 8 && !e8EarnActive && provider.onDevice();
    if (true && lexed) {
      lexerTurn = function* () {
        if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && taught) taught({decision: 'lexer-start', effort: asked});
        const own = planFirst ? undefined : kept.find(c => c.bytes === bytes)?.quality ?? keptRecipe?.quality;
        const start = Math.max(1, Math.min(99.9, own !== undefined ? own - LEXER_UNDER : lexed.quality ?? leanStart(quality)));
        const lexAt = memoAt(defer(recipePicture(provider, lexed, pruneLayout(lexed.layout) ?? plainLayout(yield* provider.baseSteps(start, {keepPlanes: true})),
          {width, height, quality, journal, banded, signal, prepared})), NaN, null, keepWinningMemo ? 2 : 1);
        lexerDone = () => lexAt.clear();
        const slope = lexed.slope ?? SCORE_SLOPE, t = requested.ssimulacra2;
        let found = yield* probe(lexAt, start, planFirst ? PLAN_PROBES : LEXER_PROBES, null, null, {close: LEXER_CLOSE, aim: LEXER_AIM, slope, noRaise: !planFirst});
        let file = found.scores.ssimulacra2 >= t ? yield* writeImage(yield* lexAt(found.quality), asked) : null;
        if (planFirst && file) {
          if (found.scores.doubt) found = {...found, scores: {...found.scores, ssimulacra2: yield* exactAt(lexAt, found.quality)(), doubt: undefined}};
          if (!(found.scores.ssimulacra2 >= t)) file = null;
        }
        if (file) {
          const smallest = kept.reduce((m, c) => Math.min(m, c.bytes?.length ?? Infinity), Math.min(bytes ? bytes.length : Infinity, closest?.bytes?.length ?? Infinity));
          if (file.length < smallest) {
            const at = found.quality;
            if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && taught) taught({decision: 'whole', effort, intent: readingIntent, width, height, quality: at, bytes: file.length, score: found.scores.ssimulacra2});
            kept.push({bytes: file, score: found.scores.doubt ? exactAt(lexAt, at) : found.scores.ssimulacra2, quality: at, lexer: true,
              ...(planFirst && {redo: keptMore(lexAt, at, file, asked).redo}),
              ...(true && onRecipes && {recipe: {...lexed, quality: at}})});
          }
        }
        if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && taught) taught({decision: 'lexer-end', effort: asked});
      };
    }
    if (smoothSubSix) {
      const smOut = yield* stage('whole-smooth', function* () {
        const minSmoothQ = 12, sLay = smoothTileLayout(width, height);
        const sOpts = {...search.options(data, width, height, v6Options(prepared, quality).deadzone), compactDct8: true, tableBands: 6, dct8Bands: 8};
        const sAt = memoAt(defer(function* (p) {
          const b = yield* provider.baseSteps(p, {keepPlanes: true, filter: 'plain'});
          return yield* makeLook(b, sLay, sOpts);
        }));
        const sProbed = yield* probe(sAt, Math.max(minSmoothQ, leanStart(quality)), 5, null, null, {low: minSmoothQ});
        if (!(sProbed.scores.ssimulacra2 >= requested.ssimulacra2)) { sAt.clear(); return null; }
        const wEff = isFive ? 5 : Math.max(6, asked);
        const file = sProbed.output?.bytes && sameWriteEffort(sProbed.output.effort, wEff)
          ? sProbed.output.bytes
          : yield* writeImage(yield* sAt(sProbed.quality), wEff);
        const score = sProbed.scores.doubt ? yield* exactAt(sAt, sProbed.quality)() : sProbed.scores.ssimulacra2;
        sAt.clear();
        return score >= requested.ssimulacra2 ? {bytes: file, score, quality: sProbed.quality} : null;
      });
      if (smOut) keepBytes(smOut.bytes, smOut.score, null, {quality: smOut.quality});
      if (smoothTiny && bytes) { yield* settle(); yield* admit(); return bytes; }
      if (smoothTiny && ownFloor) { yield* ownFloor(); ownFloor = null; }
      if (smoothTiny && effort === 4) { yield* settle(); yield* admit(); return bytes; }
    }
    if (effort === 4) {
      if (true && !measureOutput && (upload || smoothSubSix) && (bytes || planFirst)) {
        let sixRecipe = null;
        const outerLexer = lexer;
        const keptFloorAt = kept.reduce((a, b, i) => a < 0 || b.bytes.length < kept[a].bytes.length ? i : a, -1);
        const six = yield* stage('whole-six', function* () {
        const t = requested.ssimulacra2;
        const keptFloor = keptFloorAt >= 0 ? kept[keptFloorAt] : null;
        const floorScore = keptFloor && typeof keptFloor.score === 'function' ? yield* keptFloor.score() : undefined;
        const fQ = keptFloor?.quality ?? quality;
        const rawQ = (lowFilteredQuality !== undefined ? lowFilteredQuality + fQ - quality : (fQ >= 85 ? fQ - 0.5 : fQ)) - (keptFloor ? 0 : (lexed ? 0.45 : 0.65));
        const baseQ = Math.max(1, Math.min(99.9, Math.round(rawQ * 100) / 100));
        const meterSix = (typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && _unifiedLook;
        let deferSixWrite = false;
        const landSix = function* (makeAt, q0, maxUp = 3) {
          const alphaFive = isFive && alpha;
          const tight = meterSix && !alphaFive;
          const evalS2 = function* (qTry) {
            const img = yield* resolve(yield* makeAt(qTry));
            const s = (yield* scoreFile(null, img, {...WANT_S2, exact: true})).ssimulacra2;
            return {img, s, q: qTry};
          };
          let cur = yield* evalS2(q0), prev = null, under = null;
          if (cur.s < t) {
            for (let u = 0; cur.s < t && u < maxUp; u++) {
              const slope = prev && cur.q > prev.q && cur.s > prev.s + 0.02
                ? Math.max(0.25, Math.min(2.2, (cur.s - prev.s) / (cur.q - prev.q)))
                : (alphaFive ? (cur.q > 90 ? 0.85 : cur.q > 86 ? (t - cur.s > 2.2 ? 1.75 : 1.38) : 1.10) : (cur.q > 90 ? 0.50 : 0.70));
              const qUp = Math.min(99.9, Math.round((cur.q + (t - cur.s + 0.10) / slope) * 100) / 100);
              if (!(qUp > cur.q + 0.04)) break;
              prev = cur; under = cur;
              cur = yield* evalS2(qUp);
            }
          } else if (singleCompact && cur.s - t > 0.28) {
            let hi = null;
            for (let d = 0; d < 4 && cur.s - t > 0.28; d++) {
              const slope = hi && hi.q > cur.q ? Math.max(0.08, Math.min(2.0, (hi.s - cur.s) / (hi.q - cur.q))) : (cur.q > 90 ? 0.65 : 0.88);
              const qDn = Math.max(under ? under.q + 0.05 : 1, Math.round((cur.q - (cur.s - t - 0.18) / slope) * 100) / 100);
              if (!(qDn < cur.q - 0.04)) break;
              const dn = yield* evalS2(qDn);
              if (dn.s >= t) { hi = cur; cur = dn; }
              else {
                under = dn;
                const secSlope = Math.max(0.08, Math.min(2.0, (cur.s - dn.s) / (cur.q - dn.q)));
                const qMid = Math.round((dn.q + (t + 0.14 - dn.s) / secSlope) * 100) / 100;
                if (qMid > dn.q + 0.04 && qMid < cur.q - 0.04) {
                  const mid = yield* evalS2(qMid);
                  if (mid.s >= t) cur = mid; else under = mid;
                }
                break;
              }
            }
          } else {
            const over = tight ? SIX_LAND.band : lexed && !(width * height <= 400000 && lexerQuantOn()) ? 0.55 : (alphaFive ? 0.42 : 0.22);
            const nextOver = alphaFive ? 0.45 : (meterSix ? SIX_LAND.band : (lexed ? 0.55 : 0.30));
            const aim = tight ? SIX_LAND.aim : meterSix ? 0.14 : (lexed ? 0.26 : 0.14);
            const maxDown = alphaFive ? 2 : (meterSix ? 3 : 2);
            let hi = null;
            for (let d = 0; d < maxDown && cur.s - t > (d ? nextOver : over); d++) {
              const slope = hi && hi.q > cur.q && hi.s > cur.s + 0.02
                ? Math.max(0.25, Math.min(2.0, (hi.s - cur.s) / (hi.q - cur.q)))
                : (cur.q > 90 ? 0.65 : 0.88);
              const qDn = Math.max(under ? under.q + 0.05 : 1, Math.round((cur.q - (cur.s - t - (alphaFive ? 0.24 : tight ? aim : (d === 0 ? 0.18 : aim))) / slope) * 100) / 100);
              if (!(qDn < cur.q - 0.04)) break;
              const dn = yield* evalS2(qDn);
              if (dn.s >= t) { hi = cur; cur = dn; }
              else {
                under = dn;
                if (alphaFive && cur.s - t <= 0.45) break;
                const secSlope = Math.max(0.30, Math.min(2.0, (cur.s - dn.s) / (cur.q - dn.q)));
                const qMid = Math.round((dn.q + (t + (alphaFive ? 0.20 : aim) - dn.s) / secSlope) * 100) / 100;
                if (qMid > dn.q + 0.04 && qMid < cur.q - 0.04) {
                  const mid = yield* evalS2(qMid);
                  if (mid.s >= t) { hi = cur; cur = mid; }
                  else under = mid;
                }
                break;
              }
            }
          }
          if (cur.s < t) return null;
          const landOver = lexed && width * height > 400000 ? 0.55 : 0.22;
          const maxBisect = meterSix ? LAND_BISECT + 2 : LAND_BISECT;
          for (let i = 0; under && i < maxBisect && (alphaFive ? cur.s - t > 0.35 && cur.q - under.q > 0.25
            : meterSix ? (cur.s - t > SIX_LAND.band || cur.q - under.q > LAND_GAP) && cur.q - under.q > 0.1
            : (cur.s - t > landOver || cur.q - under.q > LAND_GAP) && cur.q - under.q > 0.20); i++) {
            const gap = cur.q - under.q, rise = (cur.s - under.s) / gap;
            const q = meterSix && rise > 0.05 ? Math.max(under.q + gap / 4, Math.min(cur.q - gap / 4, under.q + (t + (alphaFive ? 0.22 : SIX_LAND.aim) - under.s) / rise)) : (under.q + cur.q) / 2;
            const mid = yield* evalS2(Math.round(q * 100) / 100);
            if (mid.s >= t) cur = mid; else under = mid;
          }
          if (cur.s < t) return null;
          if (deferSixWrite) return {img: cur.img, s: cur.s, q: cur.q};
          const e5Designs = alphaFive ? (cur.q >= 90 ? ['standard:0', 'dcBuckets:wanted'] : ['standard:0']) : undefined;
          const file = yield* writeImage(cur.img, isFive ? 5 : 6, false, Infinity, e5Designs);
          return !bytes || file.length < bytes.length ? {file, s: cur.s, q: cur.q} : null;
        };
        let varShare = 1, hit = null, lexer = false, winLayout = null, winOpts = null, uniformQ;
        const canEdgeSix = !!(edgeQf && !isFive);
        const finishSix = function* (rawHit, isLex) {
          if (!rawHit) return null;
          uniformQ = rawHit.q;
          if (rawHit.file) return rawHit;
          let uniformFile = null;
          if (canEdgeSix && winLayout && !(isLex && lexed?.field)) {
            const ef = provider.edgeField(), cs = edgeFieldCoarse(ef);
            if (cs) {
              const edgeLay = splitEdgeLayout(winLayout, provider.edgeQf());
              const edgeAt = isLex
                ? memoAt(defer(recipePicture(provider, {...lexed, field: ef, pooledField: true}, edgeLay, {width, height, quality, journal: false, banded, signal, prepared})), NaN, null, 1)
                : memoAt(defer(function* (p) {
                  const b = yield* provider.baseSteps(p, {keepPlanes: true, edgeQf: true});
                  const eo = {...winOpts, pooledField: true};
                  return width * height > 524288 && !progressiveWritten() ? provider.lazy(b, edgeLay, eo, true) : yield* makeLook(b, edgeLay, eo);
                }), NaN, null, 1);
              try {
                const res = yield* timedSteps('edge-qf', competeEdgeQf(edgeAt, rawHit.q, rawHit.img, null, 6, rawHit.q > 90 ? 0.65 : 0.88, 0.04, cs, rawHit.s));
                if (res?.file) {
                  if (isLex) { sixRecipe = {...lexed, layout: edgeLay, field: ef, pooledField: true}; lexer = false; }
                  else sixRecipe = {layout: edgeLay, options: {...winOpts, pooledField: true}, field: ef, pooledField: true};
                  return !bytes || res.file.length < bytes.length ? {file: res.file, s: res.score, q: res.quality} : null;
                }
                if (res?.uniformFile) uniformFile = res.uniformFile;
              } finally { edgeAt.clear(); }
            }
          }
          const file = uniformFile ?? (yield* writeImage(rawHit.img, 6));
          return !bytes || file.length < bytes.length ? {file, s: rawHit.s, q: rawHit.q} : null;
        };
        const e6Quant = lexerQuantOn();
        const e6Guide = e6Quant ? (lexed?.guide ?? (typeof outerLexer?.guide === 'function' ? outerLexer.guide(data, width, height, quality, readingIntent) : null)) : null;
        const lowShapesActive = !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_LOW_SHAPES === false);
        const gs6 = lowShapesActive && !singleCompact && upload ? grainSample(data, width, height) : null;
        const allowInPlaceSix = lowShapesActive && (isFive || !(canEdgeSix && width * height <= 524288));
        if (lexed?.layout && width * height > 400000) {
          let rawLay = lexed.layout;
          if (lowShapesActive && !alpha && upload && gs6 && gs6.flatShare >= 0.20 && gs6.curvature >= 0.35 && (e6Guide || outerLexer?.C)) {
            const g6 = e6Guide ?? shapeGuideWasm(outerLexer.packet, data, width, height, readingIntent, quality);
            if (g6?.hints && g6?.maskHf) {
              const grid = makeEdgeGrid(data, width * 4), st = Math.ceil(width / 8), rw = Math.ceil(height / 8);
              const txN = st >> 2, tyN = rw >> 2;
              if (txN > 0 && tyN > 0) {
                const tb = Array.from({length: txN * tyN}, () => []), outL = [];
                for (const b of rawLay) {
                  const tx = b.bx >> 2, ty = b.by >> 2;
                  if (tx < txN && ty < tyN && tx * 32 + 32 <= width && ty * 32 + 32 <= height) tb[ty * txN + tx].push(b);
                  else outL.push(b);
                }
                for (let ty = 0; ty < tyN; ty++) for (let tx = 0; tx < txN; tx++) {
                  const list = tb[ty * txN + tx], bx = tx * 4, by = ty * 4, left = bx * 8, top = by * 8;
                  if (list.length === 1 && list[0].id === 5) { outL.push(list[0]); continue; }
                  let mc = 0;
                  for (const b of list) if (b.id !== 0) mc += b.id === 5 ? 16 : b.id === 4 ? 4 : 2;
                  if (mc >= 12) {
                    let minH = Infinity, maxH = 0, sharp = false;
                    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
                      const idx = (by + dy) * st + bx + dx;
                      if ((g6.hints[idx] & 192) !== 0) { sharp = true; break; }
                      const v = g6.maskHf[idx];
                      if (v < minH) minH = v;
                      if (v > maxH) maxH = v;
                    }
                    if (!sharp && maxH <= 1.65 && (maxH - minH) <= 0.90 && !grid.edge(left, top, 32, 32)) {
                      outL.push({id: 5, bx, by});
                      continue;
                    }
                  }
                  for (const b of list) outL.push(b);
                }
                outL.sort((a, b) => a.by - b.by || a.bx - b.bx);
                rawLay = outL;
              }
            }
          }
          const lShape = pruneLayout(rawLay);
          const lVar = lShape && layoutVarShare ? layoutVarShare(lShape) : 1;
          if (lShape) {
            varShare = lVar;
            const dctCache = allowInPlaceSix ? {pack: null, gab: null} : null;
            const lexAt = memoAt(defer(recipePicture(provider, dctCache ? {...lexed, dctCache} : lexed, lShape, {width, height, quality, journal: false, banded, signal, prepared})), NaN, null, 1);
            const start6 = ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && width * height <= 400000 && e6Quant) ? lexerQuantQuality(e6Guide, readingIntent, 6, quality) : (lexed.quality ?? baseQ);
            try {
              deferSixWrite = canEdgeSix && !lexed.field;
              hit = yield* timedSteps('land-probes', landSix(lexAt, start6, isFive ? 2 : 3));
              deferSixWrite = false;
              lexer = !!hit;
              if (hit) { winLayout = lShape; hit = yield* finishSix(hit, true); if (!hit) lexer = false; }
            } finally { deferSixWrite = false; if (dctCache?.pack?.planes) recycleBandPlanes?.(dctCache.pack.planes); if (dctCache) dctCache.pack = null; lexAt.clear(); }
          }
        }
        if (!kept.length && !hit) {
          const q6 = ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && e6Quant && width * height <= 400000) ? lexerQuantQuality(e6Guide, readingIntent, 6, baseQ) : baseQ;
          const ce6 = activeColorEdges();
          const sub1MpIds = gs6?.flatShare >= 0.12 ? [4, 5, 6, 7] : isFive || (readingIntent ?? 0) <= 0.85 ? [4] : (gs6?.flatShare >= 0.035 || (readingIntent ?? 0) <= 0.96) ? [4, 6, 7] : [4];
          const sixShapeIds = singleCompact ? [4, 5] : !lowShapesActive || !upload ? [4]
            : width * height < SMALL_PIXELS ? sub1MpIds
            : isFive ? [4, 5, 6, 7] : (gs6?.sharpShare >= 0.006 && gs6?.flatShare < 0.12 ? [4] : [4, 5, 6, 7, 10, 11]);
          const cOpts = {...search.options(data, width, height, v6Options(prepared, quality).deadzone), ids: [...sixShapeIds, ...(ce6?.graphic ? [12, 13] : [])], ...(ce6?.graphic && {edgeMask: ce6.mask, smallChroma: GRAPHIC_EDGE_CHROMA}), ...(lowShapesActive && upload && !singleCompact && sixShapeIds.length > 1 && {zeroRate: SHAPE_ZERO_BITS, inhom32: 0.24, calm32: isFive || width * height < SMALL_PIXELS || gs6?.flatShare < 0.12 ? 1 : 2}), ...(allowInPlaceSix && {inPlaceSix: true}), compactDct8: true, tableBands: 6, dct8Bands: 8, pruneRare: true, ...((readingIntent > 0.85 || q6 > 85) && {gentleChromaDz: dzMode()})};
          const shaped = yield* shapes(q6, cOpts, isFive);
          varShare = layoutVarShare ? layoutVarShare(shaped.at.recipe?.layout) : 1;
          try {
            deferSixWrite = canEdgeSix;
            hit = yield* timedSteps('land-probes', landSix(shaped.at, q6, 3));
            deferSixWrite = false;
            if (hit) { sixRecipe = shaped.at.recipe; winLayout = shaped.at.recipe?.layout ?? null; winOpts = cOpts; hit = yield* finishSix(hit, false); }
          } finally { deferSixWrite = false; shaped.at.dropDct(); }
        }
        if (isFive && smallPictures() && singleGroup(width, height) && !subSixPicture(width, height) && !alpha && smooth && readingIntent >= 0.75 - 1e-9 && hit) {
          const smProv = stillPhotoProvider(prepared), sLay = smoothTileLayout(width, height);
          const smImg = (p, epf0 = false) => {
            const b = smProv.base(Math.max(8, p), {keepPlanes: true, filter: 'plain'});
            const base = epf0 ? {...b, epf: 0} : b;
            return fixedStrategyImage(base, width, height, {...smProv.blockOptions(base), compactDct8: true, tableBands: 6, dct8Bands: 8, layout: sLay}).image;
          };
          const smAt = memoAt(defer(function* (p) { return smImg(p); }), NaN, null, 1);
          try {
            let smHit = yield* timedSteps('land-probes', landSix(smAt, Math.max(8, Math.min(quality, hit.q)), 3));
            if (smHit && smHit.q <= 25) {
              for (const q0 of [8, 10]) {
                const img0 = smImg(q0, true), s0 = (yield* scoreFile(null, img0, {...WANT_S2, exact: true})).ssimulacra2;
                if (s0 >= t) {
                  const f0 = yield* writeImage(img0, 5);
                  if (f0.length < smHit.file.length) smHit = {file: f0, s: s0, q: q0};
                  break;
                }
              }
            }
            if (smHit && smHit.file.length < hit.file.length) { hit = smHit; sixRecipe = null; }
          } finally { smAt.clear(); }
        }
        return {floorScore, hit, lexer, varShare, uniformQ};
        }, undefined, !((typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && _unifiedLook));
        if (six.floorScore !== undefined) kept[keptFloorAt].score = six.floorScore;
        if (isFive || lexed?.layout && (width * height > 400000 || (bytes && bytes.length * 8 >= (lexer?.bpp ?? LEXER_BPP) * width * height))) lexerTurn = null;
        const {hit} = six;
        if (hit) {
          if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && taught && six.lexer) taught({decision: 'lexer-start', effort: asked});
          keepBytes(hit.file, hit.s, six.lexer ? {...lexed, quality: hit.q} : sixRecipe && {...sixRecipe, quality: hit.q},
            {quality: hit.q, ...(six.lexer && {lexer: true})});
          if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && taught && six.lexer) taught({decision: 'lexer-end', effort: asked});
        }
        if (planFirst && ownFloor && edgeQf && six.uniformQ > quality + 0.04) { yield* ownFloor(); ownFloor = null; }
        if (planFirst && ownFloor && (!kept.length || !(isFive && alpha) && hit && hit.q > quality + 0.04)) yield* ownFloor();
      }
      yield* settle(); yield* admit(); return bytes;
    }
    if (true && lean) {
      writerEffort = leanWrite;
      yield 0.05 * leanPart;
      const useFastDz = true && deadzones && lean && (quality <= 85 || highDz) && !measureOutput && s2Admitted(plan, width, height);
      const canDeferPlain = true && !measureOutput && !journal && leanOnly && !alpha && !useFastDz && !_sharedNine?.lean && width * height > 16384;
      let plain = null, plainImg = null, plainPacked = null, qSeed = leanStart(quality), shapedAt = null, edgeWin = null;
      const tryLeanEdge = function* (lay, opts, q0, writeEff, slope, baseOpts = {}, uniformImg = null, uniformScore = NaN) {
        if (!edgeQf || q0 === undefined || !lay || (!uniformImg && !bytes)) return null;
        const ef = provider.edgeField(), cs = edgeFieldCoarse(ef);
        if (!cs) return null;
        const uniformFile = !uniformImg && !bytes[LAZY_KEPT] ? bytes : null;
        const edgeLay = splitEdgeLayout(lay, provider.edgeQf());
        const edgeOpts = {...opts, pooledField: true};
        const edgeAt = memoAt(defer(function* (p) {
          const wantG = opts.deadzoneMap && highDz && p >= 85 ? dzMode() : false;
          const oAt = opts.deadzoneMap && wantG !== (edgeOpts.gentleChromaDz || false)
            ? {...edgeOpts, gentleChromaDz: wantG} : edgeOpts;
          const b = yield* provider.baseSteps(p, {keepPlanes: true, ...baseOpts, edgeQf: true});
          return width * height > 524288 && !progressiveWritten() && !gpuDz ? provider.lazy(b, edgeLay, oAt, true) : yield* makeLook(b, edgeLay, oAt, gpuDz);
        }), NaN, null, 1);
        edgeAt.recipe = {field: ef, pooledField: true, layout: edgeLay, options: edgeOpts, ...(baseOpts.recipe && {tableRecipe: baseOpts.recipe})};
        edgeAt.lean = true;
        try {
          const res = yield* timedSteps('edge-qf', competeEdgeQf(edgeAt, q0, uniformImg ?? (yield* shapedAt(q0)), uniformFile, writeEff, slope, highDz ? 0.025 : 0.035, cs, uniformScore));
          if (!res?.file) {
            edgeAt.clear();
            if (res?.uniformFile && bytes?.[LAZY_KEPT]) {
              const realized = res.uniformFile;
              bytes[LAZY_KEPT].file = realized;
              const entry = kept.find(c => c.bytes === bytes);
              if (entry) entry.bytes = realized;
              bytes = realized;
            }
            return res?.uniformFile ? {uniformFile: res.uniformFile} : null;
          }
          if (bytes?.[LAZY_KEPT]) bytes.length = Math.max(bytes.length, res.file.length + 1);
          const rec = {...edgeAt.recipe, quality: res.quality};
          keepBytes(res.file, res.score, rec, keptMore(edgeAt, res.quality, res.file, writeEff));
          if ((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && onRecipes) leanShapedRecipe = rec;
          return {at: edgeAt, quality: res.quality, score: res.score, file: res.file};
        } catch (err) { edgeAt.clear(); throw err; }
      };
      const savedLean = !e9Earn && _sharedNine?.lean && (!leanOnly || (!_sharedNine.lean.usedSmallest && !_sharedNine.lean.seedDiff7 && !_sharedNine.quantProbed && (!hostGPU() || usePhoneRoute))) ? _sharedNine.lean : null;
      if (savedLean && (!savedLean.useFastDz || savedLean.oZoned && savedLean.layout) && savedLean.useFastDz === !!useFastDz) {
        if (savedLean.useFastDz) {
          qSeed = savedLean.q0;
          if (!noFloor && (!leanOnly || alpha)) plain = leanOnly ? (yield* writtenNow(imageAt, yield* probe(imageAt, leanStart(quality), LEAN_PROBES, null, seen), leanWrite)) : (yield* probe(imageAt, leanStart(quality), LEAN_PROBES, null, seen));
          yield 0.3 * leanPart;
          imageAt.clear();
          const {q0, layout, options, dzMap, oZoned} = savedLean;
          const oBase = leanOnly && oZoned.gpuDeadzone ? {...oZoned, gpuDeadzone: false} : oZoned;
          const seedZonedImg = leanOnly && oZoned.gpuDeadzone && offloading('score-band') ? null : savedLean.zonedImg ?? null;
          savedLean.zonedImg = null;
          let baseQ0 = yield* provider.baseSteps(q0, {keepPlanes: true, ...(savedLean.recipe && {recipe: savedLean.recipe})});
          zoned = !(readingIntent <= deadzones.threeScalesTo);
          shapedAt = memoAt(defer(function* (p) {
            const wantGentle = highDz && p >= 85 ? dzMode() : false;
            const oAt = wantGentle !== (oBase.gentleChromaDz || false)
              ? {...options, rated: false, deadzoneMap: dzMap, ...(gpuDz && {gpuDeadzone: true}), ...(wantGentle && {gentleChromaDz: wantGentle})}
              : oBase;
            return yield* makeLook(p === q0 && baseQ0 ? baseQ0 : yield* provider.baseSteps(p, {keepPlanes: true, ...(savedLean.recipe && {recipe: savedLean.recipe})}), layout, oAt, gpuDz);
          }), seedZonedImg ? savedLean.zProbed.quality : NaN, seedZonedImg);
          if (true) shapedAt.recipe = {layout, options: oBase, ...(savedLean.recipe && {tableRecipe: savedLean.recipe})};
          shapedAt.lean = true;
          yield 0.5 * leanPart;
          const k0 = kept.length;
          yield* keep(shapedAt, {...savedLean.zProbed}, leanWrite, true);
          if (kept.length > k0) {
            const e = kept[kept.length - 1];
            const read7 = Number.isFinite(savedLean.score);
            if (read7) e.score = savedLean.score;
            if (asked >= 8 && read7 && e.bytes instanceof Uint8Array && e.score >= requested.ssimulacra2 && e.bytes.length < verifiedLimit) verifiedLimit = e.bytes.length;
          }
          const zSavedImg = shapedAt.peek(savedLean.zProbed?.quality);
          let winSavedQ = savedLean.zProbed?.quality;
          if (savedLean.zProbed.earlier && bytes) {
            const eRaw = yield* shapedAt(savedLean.zProbed.earlier.quality);
            const ePic = lazyKeep ? yield* boundPictureSteps(eRaw, leanWrite) : null;
            const eLb = ePic ? plainLowerBoundBytes(ePic, leanWrite, bytes.length - 1) : 0;
            if (eLb < bytes.length) {
              const eFile = yield* writeImage(ePic ?? eRaw, leanWrite, false, bytes.length);
              if (eFile instanceof Uint8Array && eFile.length < bytes.length) {
                yield* keep(shapedAt, {...savedLean.zProbed.earlier, output: {bytes: eFile, effort: leanWrite, unannounced: true}}, leanWrite);
                winSavedQ = savedLean.zProbed.earlier.quality;
              }
            }
          }
          const winSavedScore = winSavedQ === savedLean.zProbed?.earlier?.quality ? savedLean.zProbed.earlier.scores?.ssimulacra2 : savedLean.zProbed?.scores?.ssimulacra2;
          edgeWin = yield* tryLeanEdge(layout, oBase, winSavedQ, leanWrite, savedLean.zSlope ?? 0.8, savedLean.recipe ? {recipe: savedLean.recipe} : {}, null, winSavedScore);
          const zonedBytes = bytes;
          if (winSavedQ === savedLean.zProbed?.quality && zSavedImg) shapedAt.put(winSavedQ, zSavedImg);
          else shapedAt.keepOnly(winSavedQ);
          baseQ0 = null;
          yield 0.8 * leanPart;
          if (leanOnly) {
            let keepPlain = savedLean.baseKeepPlain;
            if (highDz && zonedBytes && zonedBytes.length * 8 < 0.15 * width * height) keepPlain = true;
            const keepSmaller = function* (found) {
              const before = kept.length, held = bytes;
              yield* keep(imageAt, found, leanWrite, true);
              if (bytes === held && kept.length > before) kept.length = before;
            };
            if (keepPlain && !plain) {
              yield* keepSmaller(yield* probe(imageAt, leanStart(quality), LEAN_PROBES, null, seen));
              if (bytes !== zonedBytes) zoned = false;
            } else if (keepPlain && plain) yield* keepSmaller(plain);
            else if (!bytes) yield* keep(imageAt, yield* probe(imageAt, leanStart(quality), LEAN_PROBES), leanWrite);
          } else if (plain) yield* keep(imageAt, plain, leanWrite, true);
          else if (savedLean.keepPlain) yield* keep(imageAt, yield* probe(imageAt, leanStart(quality), LEAN_PROBES, null, seen), leanWrite, true);
          else if (!bytes) yield* keep(imageAt, yield* probe(imageAt, leanStart(quality), LEAN_PROBES, null, seen), leanWrite);
        } else {
          if (savedLean.plainImg) { const seedPlain = memoAt(defer(q => provider.image(q, {filter: 'gaborish'})), savedLean.plainFound.quality, savedLean.plainImg); savedLean.plainImg = null; plain = yield* writtenNow(seedPlain, {...savedLean.plainFound}, leanWrite); seedPlain.clear(); }
          else plain = yield* writtenNow(imageAt, {...savedLean.plainFound}, leanWrite);
          qSeed = plain.quality;
          yield 0.3 * leanPart;
          imageAt.clear();
          const {layout, options} = savedLean, seedShapedImg = savedLean.zonedImg ?? null;
          savedLean.zonedImg = null;
          shapedAt = memoAt(defer(function* (p) {
            return yield* makeLook(yield* provider.baseSteps(p, {keepPlanes: true}), layout, options);
          }), seedShapedImg ? savedLean.shapedFound.quality : NaN, seedShapedImg);
          if (true) shapedAt.recipe = {layout, options};
          shapedAt.lean = true;
          yield 0.5 * leanPart;
          yield* keep(shapedAt, {...savedLean.shapedFound}, leanWrite, true);
          edgeWin = yield* tryLeanEdge(layout, options, savedLean.shapedFound?.quality, leanWrite, 0.8, {}, null, savedLean.shapedFound?.scores?.ssimulacra2);
          shapedAt.keepOnly(savedLean.shapedFound?.quality);
          yield 0.8 * leanPart;
          yield* keep(imageAt, plain, leanWrite, true);
        }
      } else {
        const lexBlocks = leanOnly && lexerBlocksOn();
        const lexQuant = lexerQuantOn();
        const e7Guide = lexQuant && leanOnly && lexes && typeof lexer?.guide === 'function' && data.length === width * height * 4
          ? lexer.guide(data, width, height, quality, readingIntent) : null;
        const e7BlockExtras = lexBlocks ? {boundSmall: true} : {};
        let seedDiff7 = e8SmoothSkip || !leanOnly && lexQuant && lexes && typeof lexer?.guide === 'function' && data.length === width * height * 4 && !!lexer.guide(data, width, height, quality, readingIntent);
        const savedLeanBase = leanOnly && !e9Earn && useFastDz && noFloor && !alpha && !e7Guide && _sharedNine?.leanBase && (!hostGPU() || usePhoneRoute) ? _sharedNine.leanBase : null;
        let searched = null;
        if (!savedLeanBase) {
          if (useFastDz) {
            if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && e7Guide && lexQuant) {
              qSeed = lexerQuantQuality(e7Guide, readingIntent, 7, quality);
              touchQ(qSeed);
              if (!noFloor && (!leanOnly || alpha)) plain = yield* writtenNow(imageAt, yield* probe(imageAt, leanStart(quality), LEAN_PROBES, null, seen), leanWrite);
            } else {
              const seedNext = m => {
                const dSlope = highDz ? (readingIntent >= 0.92 && m < 0 ? 0.68 : 0.88) : quality >= 70 ? 1.15 : 0.82;
                const seedAim = highDz ? -0.04 : 0.02, qHigh = qSeed + (seedAim - m) / dSlope;
                const qNext = highDz && m > 1.5 && qHigh < 84.5
                  ? Math.min(qSeed, 85) + (seedAim - (m - Math.max(0, qSeed - 85) * 0.88)) / 0.60
                  : !highDz && m < -1.5 && qSeed < 85 && qHigh > 85
                    ? 85 + (seedAim - (m + (85 - qSeed) * dSlope)) / 2.2
                  : qHigh;
                return Math.max(1, Math.min(99, Math.round(qNext * 100) / 100));
              };
              const rawCachedSeed = !journal && !measureOutput && prepared.quantFamily === undefined && (highDz || !e9Earn) ? seen.get(qSeed) : null;
              const cachedSeed = rawCachedSeed && !(rawCachedSeed.scores?.doubt?.ssimulacra2 > 0) ? rawCachedSeed : null;
              let pObs = cachedSeed ?? (yield* timedSteps('seed-probe', measured((function* () { return yield* scoreOnly(yield* imageAt(qSeed), first); })(), journal ? measureSteps : measure, signal)));
              const seedDoubt = pObs.scores.doubt?.ssimulacra2 ?? 0, mRaw = pObs.scores.ssimulacra2 - requested.ssimulacra2;
              if (seedDoubt > 0 && (seedNext(mRaw - seedDoubt) !== seedNext(mRaw + seedDoubt)
                  || (highDz && ((mRaw - seedDoubt < 0 && mRaw + seedDoubt >= 0) || (mRaw - seedDoubt <= 1.5 && mRaw + seedDoubt > 1.5)))
                  || (!highDz && qSeed < 85 && mRaw - seedDoubt < -1.5 && mRaw + seedDoubt >= -1.5))) {
                pObs = yield* measured((function* () { return yield* scoreOnly(yield* imageAt(qSeed), {...WANT_S2, exact: true}); })(), journal ? measureSteps : measure, signal);
              }
              if (highDz || !journal) seen.set(qSeed, pObs);
              const qProbe = qSeed;
              qSeed = seedNext(pObs.scores.ssimulacra2 - requested.ssimulacra2);
              const wantMeasuredSeed = highDz && !pictureBand && pObs.scores.ssimulacra2 < requested.ssimulacra2;
              const measuredSeed = wantMeasuredSeed && (asked === 7 || (asked === 8 && readingIntent >= 0.90 - 1e-9));
              if (!measuredSeed && wantMeasuredSeed && qSeed !== qProbe) seedDiff7 = true;
              if (measuredSeed && qSeed !== qProbe) seedPlain = {q: qProbe, score: pObs.scores.ssimulacra2};
              if (measuredSeed && qSeed - qProbe > 5) {
                const q2 = qSeed;
                const rawCached2 = !journal && !measureOutput && prepared.quantFamily === undefined ? seen.get(q2) : null;
                const cached2 = rawCached2 && !(rawCached2.scores?.doubt?.ssimulacra2 > 0) ? rawCached2 : null;
                const o2 = cached2 ?? (yield* timedSteps('seed-probe', measured((function* () { return yield* scoreOnly(yield* imageAt(q2), first); })(), journal ? measureSteps : measure, signal)));
                if (!cached2) seen.set(q2, o2);
                const s1 = pObs.scores.ssimulacra2, s2 = o2.scores.ssimulacra2, slope = (s2 - s1) / (q2 - qProbe);
                const kLog = (lossLog(s1) - lossLog(s2)) / (q2 - qProbe);
                if (slope > 0.2 && kLog > 0.005) {
                  seedSlope = Math.min(kLog * Math.max(1, 100 - requested.ssimulacra2), 3);
                  if (Math.abs(s2 - requested.ssimulacra2) > 1) {
                    const qEst = q2 + (lossLog(s2) - lossLog(requested.ssimulacra2 - 0.04)) / kLog;
                    qSeed = Math.max(1, Math.min(99, Math.round((qEst - rampUnder(qEst)) * 100) / 100));
                  }
                }
              }
              if (!recipe && recipeAuto(asked) && pObs.scores.unifiedBands) {
                leanRecipe = pickAutoRecipe(pObs.scores.unifiedBands, readingIntent);
                if (leanRecipe && leanRecipe.tilt64 < 0) {
                  const dist = qSeed >= 99 ? 0.19 - 0.16 * (qSeed - 99) : qSeed >= 30 ? 0.1 + (100 - qSeed) * 0.09 : 1;
                  const dq = (dist / 0.09) * 0.18 * (-leanRecipe.tilt64 / 64);
                  qSeed = Math.max(1, Math.min(99, Math.round((qSeed - dq) * 100) / 100));
                }
              }
              touchQ(qSeed);
              if (!noFloor && (!leanOnly || alpha)) plain = yield* writtenNow(imageAt, yield* probe(imageAt, leanStart(quality), LEAN_PROBES, null, seen), leanWrite);
            }
          } else if (true && canDeferPlain) {
            plain = yield* probe(imageAt, qSeed, LEAN_PROBES, null, noFloor ? null : seen);
            qSeed = plain.quality;
            if (plain.scores.ssimulacra2 >= requested.ssimulacra2 && banded) {
              const pImg = yield* resolve(yield* imageAt(plain.quality));
              const pPacked = pImg?.lazyStrategy?.packed, fullPacked = pPacked?.length === Math.ceil(pImg.components[0].rows / 32) && pPacked.every(Boolean);
              if (prepared.retain && !fullPacked) plainPacked = pImg?.lazyStrategy ? packedPicture(pImg) : materialize(pImg);
              else if (!offloading('score-band')) plainImg = pImg;
            }
          } else {
            plain = yield* writtenNow(imageAt, yield* probe(imageAt, qSeed, LEAN_PROBES, null, (!noFloor || _sharedNine) ? seen : null), leanWrite);
            qSeed = plain.quality;
          }
          yield 0.3 * leanPart;
          imageAt.clear();
          searched = yield* shapes(qSeed, {...blockOptions(), ...e7BlockExtras, ...(highDz && qSeed >= 85 && {gentleChromaDz: dzMode()}), ...(useFastDz && {rated: true})}, Boolean(canDeferPlain && (plainPacked || plainImg || !(plain?.scores.ssimulacra2 >= requested.ssimulacra2))));
          shapedAt = searched.at;
          shapedAt.lean = true;
        }
        let e7BaseOpts = {keepPlanes: true, ...(leanRecipe && {recipe: leanRecipe})};
        if (true && useFastDz && (savedLeanBase || shapedAt.recipe)) {
          let q0, layout, options, cleanOpts, dzMap, oZoned, zSlope, qStart, baseQ0, keepPlain, retryDz = false;
          const graphicCe = !!activeColorEdges()?.graphic;
          const retryLim = 0.5;
          let pickedQuantFamily = false, qwInit = null, qwOptions;
          if (savedLeanBase) {
            ({q0, layout, options, cleanOpts, dzMap, zSlope, qStart, baseKeepPlain: keepPlain, zoned} = savedLeanBase);
            leanRecipe = savedLeanBase.recipe ?? null;
            e7BaseOpts = {keepPlanes: true, ...(leanRecipe && {recipe: leanRecipe})};
            oZoned = savedLeanBase.oZoned.gpuDeadzone ? {...savedLeanBase.oZoned, gpuDeadzone: false} : savedLeanBase.oZoned;
            qwOptions = options;
            touchQ(q0);
            baseQ0 = yield* provider.baseSteps(q0, e7BaseOpts);
          } else {
            let rawLayout, basePic;
            ({layout: rawLayout, options} = shapedAt.recipe); q0 = qSeed; basePic = searched.image;
            layout = highDz ? pruneLayout(rawLayout) : rawLayout;
            baseQ0 = yield* provider.baseSteps(q0, e7BaseOpts);
            keepPlain = highDz && !graphicCe && (layoutVarShare(layout) < 0.08 || !!prepared.plainGray);
            searched = null; shapedAt.clear(); if (layout !== rawLayout) basePic = null;
            retryDz = highDz || q0 >= 85;
            const underOnly = !retryDz;
            let retried = false;
            let zones = null, prevQ = 0, prevOver = 0;
            for (let pass = 0; ; pass++) {
              const zoned = picture => {
                const measure = picture.recipe && provided();
                if (typeof measure?.zoneSteps === 'function') {
                  picture.zoneSteps = yOnly => measure.zoneSteps(picture, yOnly);
                  if (typeof measure.zoneSteps.multi === 'function') picture.multiZoneSteps = (pics, yOnly) => measure.zoneSteps.multi(pics, yOnly);
                }
                return picture;
              };
              const zonedAt = function* (map) {
                const o = {...options, deadzoneMap: map, rated: true, ...(gpuDz && {gpuDeadzone: true})};
                return yield* makeLook(baseQ0, layout, o, gpuDz, false, zoned);
              };
              const firstMade = yield* stage('whole-zones-first', () => timedSteps('zones-first', (function* () {
                const made = yield* deadzones(zonedAt, s2Ref, width, height, signal, 7, layout === rawLayout && basePic ? zoned(basePic) : null, readingIntent, q0, null, true, (typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && _unifiedLook ? provided() : null);
                return {...made, layout: packLayout(made.layout)};
              })()));
              yield 0.37 * leanPart;
              const first = firstMade && {...firstMade, layout: unpackLayout(firstMade.layout)};
              if (first) basePic = null;
              const over = first ? first.score - requested.ssimulacra2 : 0;
              const retryLo = seedSlope !== null ? Math.max(retryLim, 0.85 * seedSlope) : retryLim;
              if ((over > retryLim && !underOnly || over < -retryLo) && pass < 2 && !(pass === 1 && Math.sign(over) === Math.sign(prevOver))) {
                let kRetry = null;
                if (!pass && seedSlope === null && seedPlain && q0 - seedPlain.q >= 2.5 && first.score - seedPlain.score >= 5) {
                  const kLog = (lossLog(seedPlain.score) - lossLog(first.score)) / (q0 - seedPlain.q);
                  const slope = kLog * Math.max(1, 100 - requested.ssimulacra2);
                  if (slope > 0.75 && Math.abs(over) * (slope / 0.75 - 1) > retryLim) {
                    seedSlope = Math.min(slope, 3);
                    kRetry = kLog;
                  }
                }
                let qNext;
                if (pass) qNext = prevQ + (q0 - prevQ) * prevOver / (prevOver - over);
                else if (kRetry !== null && over > 0) {
                  qNext = q0 - over / ((first.score - seedPlain.score) / (q0 - seedPlain.q));
                } else if (seedSlope !== null && over > 0) {
                  const k = seedSlope / Math.max(1, 100 - requested.ssimulacra2);
                  const qEst = q0 + (lossLog(first.score) - lossLog(requested.ssimulacra2)) / k;
                  qNext = qEst - rampUnder(qEst);
                } else qNext = q0 - over / (seedSlope ?? (highDz ? 0.75 : underOnly ? (quality >= 70 ? 1.15 : 0.82) : 2.0));
                prevQ = q0; prevOver = over; basePic = null; retried = true;
                q0 = Math.max(1, Math.min(99, Math.round(qNext * 100) / 100));
                touchQ(q0);
                searched = yield* timedSteps('block-search-retry', shapes(q0, {...blockOptions(), ...e7BlockExtras, ...(highDz && q0 >= 85 && {gentleChromaDz: dzMode()}), rated: true}));
                ({layout: rawLayout, options} = searched.at.recipe);
                basePic = searched.image; searched.at.clear(); searched = null;
                layout = highDz ? pruneLayout(rawLayout) : rawLayout; keepPlain = highDz && !graphicCe && (layoutVarShare(layout) < 0.08 || !!prepared.plainGray);
                baseQ0 = yield* provider.baseSteps(q0, e7BaseOpts);
                continue;
              }
              zones = yield* stage('whole-zones', () => timedSteps('zones-scales', (function* () {
                const made = yield* deadzones(zonedAt, s2Ref, width, height, signal, e9Earn ? 9 : 7, first ? null : layout === rawLayout && basePic ? zoned(basePic) : null, readingIntent, q0, first, false, (typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && _unifiedLook ? provided() : null);
                return {map: made, qShift: made.qShift, scoreZoned: made.scoreZoned, slope: made.slope};
              })()));
              yield 0.44 * leanPart;
              basePic = null;
              break;
            }
            basePic = rawLayout = null;
            dzMap = clampColorEdgeDz(zones.map);
            if (leanOnly) {
              if (!sharedCtx) deadzones.dropRef?.(s2Ref);
              delete dzMap.cells0; delete dzMap.rates0; delete dzMap.norms0; delete dzMap.layout0;
            }
            if (!highDz && (zones.qShift ?? 0) > 0.1) keepPlain = true;
            zoned = !(readingIntent <= deadzones.threeScalesTo);
            const {boundSmall: _bs, maskWeight: _lmw, ...baseCleanOpts} = options;
            cleanOpts = baseCleanOpts;
            oZoned = {...cleanOpts, rated: false, deadzoneMap: dzMap, ...(highDz && q0 >= 85 && {gentleChromaDz: dzMode()}), ...(gpuDz && {gpuDeadzone: true})};
            zSlope = zones.slope ?? 0.8;
            qStart = (retryDz || retried) && Number.isFinite(zones.scoreZoned)
              ? Math.max(1, Math.min(99.5, Math.round((q0 + (0.028 - (zones.scoreZoned - requested.ssimulacra2)) / zSlope) * 100) / 100))
              : Math.max(1, Math.min(99.5, Math.round((q0 + (zones.qShift ?? 0.15)) * 100) / 100));
            qwOptions = options;
            const preSmallest = !!prepared.usedSmallest;
            if (true && quantWeightsOn() && highDz && asked === 8 && !measureOutput && !prepared.facts?.flat && Number.isFinite(zones.scoreZoned)) {
              const oBaseStart = (qStart >= 85) !== !!oZoned.gentleChromaDz
                ? {...cleanOpts, rated: false, deadzoneMap: dzMap, ...(gpuDz && {gpuDeadzone: true}), ...(qStart >= 85 && {gentleChromaDz: dzMode()})}
                : oZoned;
              const baseEst = provider.estimate(yield* makeLook(qStart === q0 && baseQ0 ? baseQ0 : yield* provider.baseSteps(qStart, e7BaseOpts), layout, oBaseStart, gpuDz));
              const {flatShare} = grainSample(data, width, height);
              const fam = flatShare < 0.08 ? 2 : width * height < LUMA_LOW_MIN_PIXELS ? 0 : 1;
              const fExtra = quantWeightBlockExtras(fam);
              const qShiftFam = fam === 2 ? (qStart < 90 ? -3.4 : -2.1) : fam === 0 ? -1.0 : -0.15;
              const qCand = Math.max(70, Math.min(99.5, Math.round((qStart + qShiftFam) * 100) / 100));
              touchQ(qCand);
              prepared.quantFamily = fam;
              const oFamZoned = {...oZoned, ...(fExtra ?? {})};
              const oFamCand = (qCand >= 85) !== !!oFamZoned.gentleChromaDz
                ? {...cleanOpts, ...(fExtra ?? {}), rated: false, deadzoneMap: dzMap, ...(gpuDz && {gpuDeadzone: true}), ...(qCand >= 85 && {gentleChromaDz: dzMode()})}
                : oFamZoned;
              const famCandImg = yield* makeLook(yield* provider.baseSteps(qCand, e7BaseOpts), layout, oFamCand, gpuDz);
              const famCandOut = yield* scoreOnly(famCandImg, first, {quality: qCand});
              const famScore = famCandOut.scores.ssimulacra2;
              const qFamStart = Math.max(70, Math.min(99.5, Math.round((qCand + (0.028 - (famScore - requested.ssimulacra2)) / zSlope) * 100) / 100));
              let famEst = provider.estimate(famCandImg);
              if (Math.abs(qFamStart - qCand) >= 0.12) {
                const oFamStart = (qFamStart >= 85) !== !!oFamZoned.gentleChromaDz
                  ? {...cleanOpts, ...(fExtra ?? {}), rated: false, deadzoneMap: dzMap, ...(gpuDz && {gpuDeadzone: true}), ...(qFamStart >= 85 && {gentleChromaDz: dzMode()})}
                  : oFamZoned;
                famEst = provider.estimate(yield* makeLook(yield* provider.baseSteps(qFamStart, e7BaseOpts), layout, oFamStart, gpuDz));
              }
              if (famEst - (fam === 2 ? 480 : 0) < baseEst) {
                if (_sharedNine && !seedDiff7 && !preSmallest && !journal && !measureOutput && !e9Earn && noFloor && !alpha && (!hostGPU() || usePhoneRoute)) {
                  _sharedNine.leanBase = {q0, layout, options, cleanOpts, dzMap, oZoned, zSlope, qStart, baseKeepPlain: keepPlain, zoned, ...(leanRecipe && {recipe: leanRecipe})};
                }
                pickedQuantFamily = true;
                if (_sharedNine) _sharedNine.quantProbed = true;
                if (_sharedNine) _sharedNine.quantFamily = fam;
                if (fExtra) { cleanOpts = {...cleanOpts, ...fExtra}; qwOptions = {...options, ...fExtra}; }
                oZoned = oFamZoned;
                baseQ0 = null;
                if (Math.abs(qFamStart - qCand) <= 0.04 || (famScore >= requested.ssimulacra2 && famScore - requested.ssimulacra2 <= 0.08)) {
                  qStart = qCand;
                  qwInit = {v: {quality: qCand, image: famCandImg, ...famCandOut}};
                } else qStart = qFamStart;
              } else delete prepared.quantFamily;
            }
          }
          shapedAt = memoAt(defer(function* (p) {
            touchQ(p);
            const wantGentle = highDz && p >= 85 ? dzMode() : false;
            const oAt = wantGentle !== (oZoned.gentleChromaDz || false)
              ? {...cleanOpts, rated: false, deadzoneMap: dzMap, ...(gpuDz && {gpuDeadzone: true}), ...(wantGentle && {gentleChromaDz: wantGentle})}
              : oZoned;
            return yield* makeLook(p === q0 && baseQ0 ? baseQ0 : yield* provider.baseSteps(p, e7BaseOpts), layout, oAt, gpuDz);
          }), qwInit ? qwInit.v.quality : NaN, qwInit ? qwInit.v.image : null);
          if (true) shapedAt.recipe = {layout, options: oZoned, ...(leanRecipe && {tableRecipe: leanRecipe})};
          shapedAt.lean = true;
          yield 0.5 * leanPart;
          touchQ(qStart);
          const zOpts = e9Earn ? {aim: 0.014, lastAim: 0.026, close: 0.032, slope: zSlope} : e7Guide && lexQuant
            ? (highDz ? {aim: 0.026, lastAim: 0.042, close: 0.075, slope: zSlope} : {aim: 0.035, close: 0.08})
            : (highDz ? {aim: 0.022, lastAim: 0.04, close: 0.055, slope: zSlope} : {aim: 0.035, close: 0.08});
          const zProbed = yield* timedSteps('land-probes', probe(shapedAt, qStart, (pickedQuantFamily || (e7Guide && lexQuant)) ? 3 : 4, qwInit ? taken(qwInit) : null, null, zOpts));
          if (zProbed?.quality !== undefined) touchQ(zProbed.quality);
          yield 0.65 * leanPart;
          if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && onRecipes && shapedAt.recipe && zProbed?.quality !== undefined) leanShapedRecipe = {...shapedAt.recipe, quality: zProbed.quality};
          const baseWrite = e8EarnActive ? 7 : leanWrite;
          const kBefore = kept.length;
          let zDeferredLb = 0;
          const canDeferZProbed = !e8EarnActive && lazyKeep && !bytes && asked === 8 && !_sharedNine?.isNine && !onRecipes && deadzones && s2Admitted(plan, width, height) && !alpha && !zProbed.earlier && !keepPlain && !plain && zProbed?.scores?.ssimulacra2 >= requested.ssimulacra2 && !zProbed.scores.doubt;
          const preEdge = edgeQf && !(_sharedNine?.incBytes < Infinity) && !canDeferZProbed && !zProbed.earlier && !bytes && zProbed?.scores?.ssimulacra2 >= requested.ssimulacra2;
          let zPreFile = null;
          if (preEdge) {
            const zImg0 = shapedAt.peek(zProbed.quality) ?? (yield* shapedAt(zProbed.quality));
            const preRes = yield* tryLeanEdge(layout, oZoned, zProbed.quality, baseWrite, zSlope, leanRecipe ? {recipe: leanRecipe} : {}, zImg0, zProbed.scores?.ssimulacra2);
            if (preRes?.file) edgeWin = preRes;
            else if (preRes?.uniformFile) zPreFile = preRes.uniformFile;
          }
          if (canDeferZProbed) {
            const zPic = yield* boundPictureSteps(yield* shapedAt(zProbed.quality), leanWrite);
            zDeferredLb = plainLowerBoundBytes(zPic, leanWrite);
            if (zDeferredLb * 8 >= 0.15 * width * height) {
              const zQ = zProbed.quality;
              const placeholder = {length: zDeferredLb, [LAZY_KEPT]: {file: null, *make(cap = Infinity) { return yield* writeImage(yield* shapedAt(zQ), leanWrite, false, cap); }}};
              written = {imageAt: shapedAt, quality: zQ, effort: leanWrite, bytes: null, lazy: placeholder};
              keepBytes(placeholder, zProbed.scores.doubt ? exactAt(shapedAt, zQ) : zProbed.scores.ssimulacra2,
                shapedAt.recipe && {...shapedAt.recipe, quality: zQ}, keptMore(shapedAt, zQ, null, leanWrite));
            } else zDeferredLb = 0;
          }
          if (!zDeferredLb && !edgeWin) yield* keep(shapedAt, zPreFile ? {...zProbed, output: {bytes: zPreFile, effort: baseWrite, unannounced: true}} : zProbed, baseWrite, !e8EarnActive);
          const zKeptEntry = kept.length > kBefore ? kept[kept.length - 1] : null;
          const zBytes = zKeptEntry?.bytes instanceof Uint8Array ? zKeptEntry.bytes : null;
          const zWinImg = shapedAt.peek(zProbed?.quality);
          let winShapedQ = zProbed?.quality, earlierLb7 = Infinity;
          if (zProbed.earlier && bytes) {
            const eRaw = yield* shapedAt(zProbed.earlier.quality);
            const ePic = lazyKeep ? yield* boundPictureSteps(eRaw, baseWrite) : null;
            const eLb = ePic ? plainLowerBoundBytes(ePic, baseWrite, bytes.length - 1) : 0;
            if (ePic && zoned) earlierLb7 = plainLowerBoundBytes(ePic, 7);
            if (eLb < bytes.length) {
              const eFile = yield* writeImage(ePic ?? eRaw, baseWrite, false, bytes.length);
              if (eFile instanceof Uint8Array && eFile.length < bytes.length) {
                yield* keep(shapedAt, {...zProbed.earlier, output: {bytes: eFile, effort: baseWrite, unannounced: true}}, baseWrite);
                winShapedQ = zProbed.earlier.quality;
              }
            }
          }
          const winShapedScore = winShapedQ === zProbed?.earlier?.quality ? zProbed.earlier.scores?.ssimulacra2 : zProbed?.scores?.ssimulacra2;
          if (!preEdge) edgeWin = yield* tryLeanEdge(layout, oZoned, winShapedQ, baseWrite, zSlope, leanRecipe ? {recipe: leanRecipe} : {}, null, winShapedScore);
          const zonedBytes = bytes, zonedImg = keepWinningMemo && !e8EarnActive ? (zWinImg ?? shapedAt.peek(zProbed.quality)) : null, baseKeepPlain = keepPlain;
          baseQ0 = null;
          if (winShapedQ === zProbed?.quality && zWinImg) shapedAt.put(winShapedQ, zWinImg);
          else shapedAt.keepOnly(winShapedQ);
          yield 0.8 * leanPart;
          if (highDz && !graphicCe && zonedBytes instanceof Uint8Array && zonedBytes.length * 8 < 0.15 * width * height) keepPlain = true;
          const zMinLen = zBytes ? zBytes.length : zDeferredLb;
          const earlierOk7 = !zProbed.earlier || (zoned && winShapedQ === zProbed?.quality && Number.isFinite(earlierLb7) && earlierLb7 * 8 >= 0.15 * width * height);
          if (true && !e9Earn && _sharedNine && wantSmallest) _sharedNine.lean = {
            useFastDz: true, usedSmallest: !!prepared.usedSmallest || pickedQuantFamily, q0, layout, options: qwOptions, dzMap, oZoned, zSlope, baseKeepPlain, keepPlain, zoned, bytes: zBytes, lb: zMinLen,
            lazyEntry: zBytes ? null : zKeptEntry, ...(zProbed.earlier && {earlierLb7}),
            ...(leanRecipe && {recipe: leanRecipe}),
            seedDiff7, ok7: !edgeWin && !seedDiff7 && !provider.onDevice() && !prepared.usedSmallest && noFloor && minLeanQ >= 70 && earlierOk7 && !keepPlain && zMinLen * 8 >= 0.15 * width * height,
            zProbed: {quality: zProbed.quality, scores: zProbed.quality !== undefined ? zProbed.scores : null, bestObserved: zProbed.bestObserved,
              ...(zProbed.earlier && {earlier: {quality: zProbed.earlier.quality, scores: zProbed.earlier.scores, bestObserved: zProbed.earlier.bestObserved}})},
            zonedImg,
          };
          const keepSmaller = function* (found) {
            const before = kept.length, held = bytes;
            yield* keep(imageAt, found, baseWrite, !e8EarnActive);
            if (bytes === held && kept.length > before) kept.length = before;
          };
          if (keepPlain && !plain) {
            yield* keepSmaller(yield* probe(imageAt, leanStart(quality), LEAN_PROBES, null, seen));
            if (bytes !== zonedBytes) zoned = false;
          }
          else if ((!leanOnly && !e8EarnActive || keepPlain) && plain) yield* ((leanOnly || e8EarnActive) ? keepSmaller(plain) : keep(imageAt, plain, baseWrite, true));
          else if (!bytes) yield* keep(imageAt, yield* probe(imageAt, leanStart(quality), LEAN_PROBES), baseWrite);
          if (e8EarnActive) {
            const e7Bytes = bytes;
            const e7Entry = e7Bytes instanceof Uint8Array ? kept.find(c => c.bytes === e7Bytes) : null;
            if (e7Entry && typeof e7Entry.score === 'function') e7Entry.score = yield* e7Entry.score();
            const e7Passed = !!(e7Entry && typeof e7Entry.score === 'number' && e7Entry.score >= requested.ssimulacra2);
            const e7Same = !seedDiff7 && !provider.onDevice() && !prepared.usedSmallest && !pickedQuantFamily && noFloor && minLeanQ >= 70 && earlierOk7 && !keepPlain && zMinLen * 8 >= 0.15 * width * height;
            const e7UsedSmallest = !!prepared.usedSmallest || pickedQuantFamily;
            const totalCells = Math.ceil(width / 8) * Math.ceil(height / 8);
            const large7 = largeCellShare(layout, totalCells);
            const smoothShare = blockSmoothShare(data, width, height);
            const headroom = smoothShare - large7;
            const tryE8Search = e7Passed && headroom >= E8_HEADROOM_MIN;
            if (e7Passed && (e7Shape || e7CalmShape) && (tryE8Search || prepared.quantFamily !== undefined) && winShapedQ !== undefined) {
              const len7 = (yield* answeredLength(e7Bytes, 7)) ?? e7Bytes.length;
              const leanWinAt = edgeWin && e7Bytes === edgeWin.file ? edgeWin.at : shapedAt;
              const leanWinQ = edgeWin && e7Bytes === edgeWin.file ? edgeWin.quality : winShapedQ;
              const imgLean8 = yield* leanWinAt(leanWinQ);
              let toWriteLean8 = imgLean8, tryLean8 = true;
              if (!offloading()) {
                const mL8 = yield* resolve(imgLean8);
                const pL8 = mL8?.lazyStrategy && !mL8.lazyStrategy.held?.() ? packedPicture(mL8) : materialize(mL8);
                if (plainLowerBoundBytes(pL8, 8, len7 - 1) >= len7) tryLean8 = false;
                else toWriteLean8 = pL8;
              }
              if (tryLean8) {
                const fileL8 = yield* writeImage(toWriteLean8, 8);
                const lenL8 = (yield* answeredLength(fileL8, 8)) ?? fileL8.length;
                if (lenL8 < len7) keepBytes(fileL8, e7Entry.score, leanWinAt.recipe && {...leanWinAt.recipe, quality: leanWinQ}, {quality: leanWinQ});
              }
            }
            if (tryE8Search) {
              const len7 = (yield* answeredLength(e7Bytes, 7)) ?? e7Bytes.length;
              const maxE8 = e7Shape ? len7 - 1 : Math.floor(len7 * E8_EARN_NUM / E8_EARN_DEN);
              const e8Ids = width * height >= LUMA_LOW_MIN_PIXELS ? E9_SHAPE_IDS : undefined;
              const makeE8Opts = qAt => ({...blockOptions(e8Ids, true), zeroRate: SHAPE_ZERO_BITS, ...(highDz && qAt >= 85 && {gentleChromaDz: true}), rated: true});
              shapedAt.dropDct ? shapedAt.dropDct() : shapedAt.clear();
              let q8 = q0, s8 = yield* timedSteps('e8-block-search', shapes(q8, makeE8Opts(q8)));
              yield e8At(0.25);
              let rawLay8 = s8.at.recipe.layout, opts8 = s8.at.recipe.options, pic8 = s8.image;
              let lay8 = highDz ? pruneLayout(rawLay8) : rawLay8;
              s8.at.clear(); s8 = null; if (lay8 !== rawLay8) pic8 = null;
              if (largeCellShare(lay8, totalCells) - large7 >= (e7Shape ? 0.025 : 0.05)) {
                let baseQ8 = yield* provider.baseSteps(q8, e7BaseOpts);
                let zones8 = null, prevQ8 = 0, prevOver8 = 0;
                for (let pass8 = 0; ; pass8++) {
                  const zoned8 = picture => {
                    const m = picture.recipe && provided();
                    if (typeof m?.zoneSteps === 'function') {
                      picture.zoneSteps = yOnly => m.zoneSteps(picture, yOnly);
                      if (typeof m.zoneSteps.multi === 'function') picture.multiZoneSteps = (pics, yOnly) => m.zoneSteps.multi(pics, yOnly);
                    }
                    return picture;
                  };
                  const zonedAt8 = function* (map) {
                    return yield* makeLook(baseQ8, lay8, {...opts8, deadzoneMap: map, rated: true}, false, false, zoned8);
                  };
                  const first8Made = retryDz ? yield* timedSteps('e8-zones-first', (function* () {
                    const m8 = yield* deadzones(zonedAt8, s2Ref, width, height, signal, 7, lay8 === rawLay8 && pic8 ? zoned8(pic8) : null, readingIntent, q8, null, true, (typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && _unifiedLook ? provided() : null);
                    return {...m8, layout: packLayout(m8.layout)};
                  })()) : null;
                  const first8 = first8Made && {...first8Made, layout: unpackLayout(first8Made.layout)};
                  yield e8At(0.4);
                  if (first8) pic8 = null;
                  const over8 = first8 ? first8.score - requested.ssimulacra2 : 0;
                  if (retryDz && Math.abs(over8) > retryLim && pass8 < 2 && !(pass8 === 1 && Math.sign(over8) === Math.sign(prevOver8))) {
                    const qNext8 = pass8 ? prevQ8 + (q8 - prevQ8) * prevOver8 / (prevOver8 - over8) : q8 - over8 / (seedSlope ?? (highDz ? 0.75 : 2.0));
                    prevQ8 = q8; prevOver8 = over8; pic8 = null;
                    q8 = Math.max(1, Math.min(99, Math.round(qNext8 * 100) / 100));
                    touchQ(q8);
                    s8 = yield* timedSteps('e8-block-retry', shapes(q8, makeE8Opts(q8)));
                    ({layout: rawLay8, options: opts8} = s8.at.recipe);
                    pic8 = s8.image; s8.at.clear(); s8 = null;
                    lay8 = highDz ? pruneLayout(rawLay8) : rawLay8;
                    baseQ8 = yield* provider.baseSteps(q8, e7BaseOpts);
                    continue;
                  }
                  zones8 = yield* timedSteps('e8-zones-scales', (function* () {
                    const m8 = yield* deadzones(zonedAt8, s2Ref, width, height, signal, 7, first8 ? null : lay8 === rawLay8 && pic8 ? zoned8(pic8) : null, readingIntent, q8, first8, false, (typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && _unifiedLook ? provided() : null);
                    return {map: m8, qShift: m8.qShift, scoreZoned: m8.scoreZoned, slope: m8.slope};
                  })());
                  pic8 = null;
                  break;
                }
                yield e8At(0.6);
                rawLay8 = null;
                const dzMap8 = clampColorEdgeDz(zones8.map);
                delete dzMap8.cells0; delete dzMap8.rates0; delete dzMap8.norms0; delete dzMap8.layout0;
                const {boundSmall: _bs8, maskWeight: _mw8, ...cleanOpts8} = opts8;
                const oZoned8 = {...cleanOpts8, rated: false, deadzoneMap: dzMap8, ...(highDz && q8 >= 85 && {gentleChromaDz: true})};
                const shapedAt8 = memoAt(defer(function* (p) {
                  touchQ(p);
                  const wantG = highDz && p >= 85;
                  const oAt8 = wantG !== !!oZoned8.gentleChromaDz
                    ? {...cleanOpts8, rated: false, deadzoneMap: dzMap8, ...(wantG && {gentleChromaDz: true})}
                    : oZoned8;
                  return yield* makeLook(p === q8 && baseQ8 ? baseQ8 : yield* provider.baseSteps(p, e7BaseOpts), lay8, oAt8, false);
                }));
                if (true) shapedAt8.recipe = {layout: lay8, options: oZoned8};
                const zSlope8 = zones8.slope ?? 0.8;
                const qStart8 = retryDz && Number.isFinite(zones8.scoreZoned)
                  ? Math.max(1, Math.min(99.5, Math.round((q8 + (0.028 - (zones8.scoreZoned - requested.ssimulacra2)) / zSlope8) * 100) / 100))
                  : Math.max(1, Math.min(99.5, Math.round((q8 + (zones8.qShift ?? 0.15)) * 100) / 100));
                touchQ(qStart8);
                const zProbed8 = yield* timedSteps('e8-land-probes', probe(shapedAt8, qStart8, 4, null, null, highDz ? {aim: 0.022, lastAim: 0.04, close: 0.055, slope: zSlope8} : {aim: 0.035, close: 0.08}));
                baseQ8 = null;
                yield e8At(0.75);
                if (zProbed8?.scores?.ssimulacra2 >= requested.ssimulacra2) {
                  const candQs = [zProbed8.quality, ...(zProbed8.earlier?.scores?.ssimulacra2 >= requested.ssimulacra2 ? [zProbed8.earlier.quality] : [])];
                  for (const cq of candQs) {
                    const img8 = yield* shapedAt8(cq);
                    let toWrite8 = img8;
                    if (!offloading()) {
                      const m8 = yield* resolve(img8);
                      const packed8 = m8?.lazyStrategy && !m8.lazyStrategy.held?.() ? packedPicture(m8) : materialize(m8);
                      if (plainLowerBoundBytes(packed8, 8, maxE8) > maxE8) continue;
                      toWrite8 = packed8;
                    }
                    const file8 = yield* writeImage(toWrite8, 8);
                    yield e8At(0.8);
                    const len8 = (yield* answeredLength(file8, 8)) ?? file8.length;
                    if (len8 <= maxE8) {
                      const sc8 = cq === zProbed8.quality ? zProbed8.scores : zProbed8.earlier.scores;
                      keepBytes(file8, sc8.doubt ? exactAt(shapedAt8, cq) : sc8.ssimulacra2, shapedAt8.recipe && {...shapedAt8.recipe, quality: cq}, {quality: cq});
                    }
                  }
                }
                shapedAt8.clear();
              }
              yield e8At(0.85);
            }
            const e7Now = e7Passed && !tryE8Search && prepared.quantFamily === undefined;
            if (!tryE8Search && !e7Now) {
              e8Gate = false;
            }
            else {
              if (!sharedCtx?.isNine) deadzones.dropRef?.(s2Ref);
              if (_sharedNine) _sharedNine.lean = {..._sharedNine.lean, useFastDz: true, usedSmallest: e7UsedSmallest, pass7: e7Same, ok7: e7Same && !edgeWin, seedDiff7, bytes: e7Bytes, score: e7Entry.score};
              const singleSettle = zoned && kept.length === 1 && !sharedCtx;
              if (singleSettle) { provider.dropPlanes?.(); shapedAt?.dropPlanes?.(); imageAt.clear(); }
              rebuilt?.prepareSettle?.(singleSettle);
              written = null;
              yield* reported(settle(), e8At(0.85), e8At(0.98));
              edgeWin?.at?.clear();
              shapedAt.dropDct ? shapedAt.dropDct() : shapedAt.clear();
              yield* admit();
              return bytes;
            }
          }
        } else {
          const initial = {v: {quality: plain.quality, image: searched.image, ...yield* qualify(searched.image, first)}};
          searched = null;
          yield 0.5 * leanPart;
          const keptBeforeShaped = kept.length;
          const sProbed = yield* probe(shapedAt, plain.quality, LEAN_PROBES, taken(initial));
          if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && onRecipes && shapedAt.recipe && sProbed?.quality !== undefined) leanShapedRecipe = {...shapedAt.recipe, quality: sProbed.quality};
          yield* keep(shapedAt, sProbed, leanWrite);
          edgeWin = yield* tryLeanEdge(shapedAt.recipe?.layout, shapedAt.recipe?.options, sProbed?.quality, leanWrite, 0.8, {}, null, sProbed?.scores?.ssimulacra2);
          if (true && _sharedNine && shapedAt.recipe) _sharedNine.lean = {useFastDz: false, usedSmallest: !!prepared.usedSmallest, plainFound: {quality: plain.quality, scores: plain.scores, bestObserved: plain.bestObserved}, layout: shapedAt.recipe.layout, options: shapedAt.recipe.options, shapedFound: {quality: sProbed.quality, scores: sProbed.scores, bestObserved: sProbed.bestObserved}, zonedImg: keepWinningMemo ? shapedAt.peek(sProbed.quality) : null};
          shapedAt.keepOnly(sProbed?.quality);
          yield 0.8 * leanPart;
          let skipPlainWrite = false;
          if (canDeferPlain && plain.scores.ssimulacra2 >= requested.ssimulacra2 && kept.length === keptBeforeShaped + 1 && bytes) {
            const sEntry = yield* readEntry(kept[kept.length - 1]);
            if (sEntry.score >= requested.ssimulacra2) {
              if (!plainPacked) {
                const pImg = plainImg ?? (yield* resolve(yield* imageAt(plain.quality)));
                plainPacked = pImg?.lazyStrategy ? packedPicture(pImg) : materialize(pImg);
              }
              plainImg = null;
              imageAt.clear();
              const lb = plainLowerBoundBytes(plainPacked, leanWrite, sEntry.bytes.length);
              if (lb > sEntry.bytes.length) {
                plainPacked = null;
                kept.push({bytes: {length: lb}, score: plain.scores.doubt ? exactAt(imageAt, plain.quality) : plain.scores.ssimulacra2,
                  ...keptMore(imageAt, plain.quality, null, leanWrite)});
                skipPlainWrite = true;
              }
            }
          }
          plainImg = null;
          if (!skipPlainWrite) {
            if (true && canDeferPlain) {
              plain = plainPacked ? {...plain, output: {bytes: yield* writeImage(plainPacked, leanWrite), effort: leanWrite, unannounced: true}}
                : yield* writtenNow(imageAt, plain, leanWrite);
              plainPacked = null;
            }
            yield* keep(imageAt, plain, leanWrite);
            imageAt.clear();
          }
        }
        plainPacked = null;
      }
      if (alpha || regionStill && asked >= 8) {
        const unfilteredAt = memoAt(defer(q => provider.image(q, {filter: 'plain'})));
        if (true) unfilteredAt.recipe = {};
        const aProbed = savedLean?.alphaFound ? {...savedLean.alphaFound} : yield* probe(unfilteredAt, plain?.quality ?? qSeed, LEAN_PROBES);
        if (true && _sharedNine && !savedLean?.alphaFound) (_sharedNine.lean ??= {}).alphaFound = {quality: aProbed.quality, scores: aProbed.scores, bestObserved: aProbed.bestObserved};
        yield* keep(unfilteredAt, aProbed, regionStill && asked >= 8 ? asked : leanWrite);
        unfilteredAt.clear();
      }
      check(signal);
      if (leanOnly) {
        const singleSettle = !lexerTurn && zoned && kept.length === 1 && !sharedCtx;
        if (singleSettle) { provider.dropPlanes?.(); shapedAt?.dropPlanes?.(); imageAt.clear(); }
        rebuilt?.prepareSettle?.(singleSettle);
        written = null;
        yield* settle();
        edgeWin?.at?.clear();
        shapedAt.dropDct ? shapedAt.dropDct() : shapedAt.clear();
        yield* admit();
        return bytes;
      }
      edgeWin?.at?.clear();
      shapedAt.dropDct?.();
      leanRecipe = null;
    }
    const fromLean = lean && (e9Banded ? asked >= 8 : asked === 8);
    const rung0 = Math.max(5, firstEffort), nineLean = !e9Banded && lean && asked === 9;
    const rungAt = (rung, f) => nineLean ? 0.25 + 0.4 * (rung - rung0 + f) / (effort - rung0 + 1) : f;
    const late = nineLean ? {zones: [0.65, 0.85], settle: [0.85, 0.98]} : fromLean ? (asked === 9 ? {zones: [0.25, 0.80], settle: [0.80, 0.98]} : {zones: [0.45, 0.75], settle: [0.75, 0.98]}) : null;
    let coarse = fromLean ? null : yield* probe(imageAt, quality, 6, null, seen);
    const shapeProbe = function* (q, ids, probes) {
      let searched = yield* shapes(q, blockOptions(ids));
      const at = searched.at, initial = {v: {quality: q, image: searched.image, ...yield* qualify(searched.image, first)}};
      searched = null;
      return [at, yield* probe(at, q, probes, taken(initial))];
    };
    let fine = null, block = null, blockAt = null, block16 = null, block16At = null;
    const knownField = true && !journal && !measureOutput ? {} : null;
    for (let rung = Math.max(5, firstEffort); !fromLean && rung <= effort; rung++) {
      writerEffort = rung;
      coarse = yield* keep(imageAt, coarse, rung, true);
      let best = coarse;
      if (rung >= 6) {
        fine ??= yield* probe(imageAt, quality, 12, null, seen);
        fine = yield* keep(imageAt, fine, rung, true);
        if (rung === effort) imageAt.clear();
        else if (keepWinningMemo) imageAt.keepOnly(coarse?.quality, fine?.quality);
        best = fine;
        if (!block16) {
          if (!keepWinningMemo) imageAt.clear();
          [block16At, block16] = yield* shapeProbe(best.quality, [4], 6);
        }
        block16 = yield* keep(block16At, block16, rung, true);
        if (rung === effort) block16At.clear();
        else if (keepWinningMemo) block16At.keepOnly(block16?.quality);
      }
      yield rungAt(rung, 0.3);
      if (rung >= 7) {
        if (!block) {
          if (!keepWinningMemo) { imageAt.clear(); block16At?.clear(); }
          [blockAt, block] = yield* shapeProbe(best.quality, undefined, 12);
        }
        block = yield* keep(blockAt, block, rung, true);
        if (rung === effort) blockAt.clear();
        else if (keepWinningMemo) blockAt.keepOnly(block?.quality);
        yield rungAt(rung, 0.6);
      }
      const rungQualify = (false) || measureOutput ? probeQualify : function* (image, want) {
        return {scores: yield* scoreFile(null, image, want.exact ? want : {...want, doubt: true}), output: {effort: writerEffort}};
      };
      for (const [lv, cands, a0, a1] of [[8, ['field'], 0.6, 0.75], [9, search.candidates, 0.75, 1]]) if (rung >= lv) {
        const gabInit = lv === 9 && !journal && !measureOutput && fine
          ? {quality: fine.quality, scores: fine.scores, ...(fine.output?.effort === rung && fine.output.bytes && {output: fine.output, effort: rung, bytes: fine.output.bytes})}
          : null;
        const found = yield* reported(measured(search.score(provider, requested, {candidates: cands, effort: rung,
          start: best.quality, initial: gabInit, seen: !journal && !measureOutput ? seen : null, knownField,
          aq: search.aq, exactSize: true, measureSteps: rungQualify, lowerBound: candidateBound,
          ...(verifiedLimit < Infinity && {incumbent: verifiedLimit})}), journal ? measureSteps : measure, signal), rungAt(rung, a0), rungAt(rung, a1));
        if (found?.pass) keepBytes(found.bytes, found.doubt ? exactOf(() => candidateImageSteps(provider, found.candidate, found.quality, found.decisions), found.bytes) : found.ssimulacra2,
          (false) ? null : recipeOf(found), loopMore(found));
      }
    }
    if (knownField) knownField.fieldImage = null;
    imageAt.clear(); block16At?.clear(); blockAt?.clear();
    if (!_sharedNine) probed = null;
    const sameZoneRecipe = (a, b) => !!(a && b && a.quality === b.quality && a.field === b.field && a.sharpness === b.sharpness && a.layout === b.layout && a.options === b.options && a.transforms === b.transforms && a.tableRecipe === b.tableRecipe);
    const zoneRung = function* () {
    if (true && deadzones && pubEffort >= 8 && keptRecipe && !measureOutput && s2Admitted(plan, width, height)) {
      const zoneRecipe = keptRecipe;
      let dz8 = null;
      for (const zoneEffort of pubEffort >= 9 ? [8, 9] : [8]) {
        const {quality: q0, field, pooledField, sharpness, layout: rawLayout, options, transforms} = zoneRecipe;
        if (zoneEffort === 8 && pubEffort === 8 && !e9Banded && pooledField && options?.deadzoneMap) continue;
        const layout = pruneLayout(rawLayout);
        const gentleChromaDz = quality > 85;
        let epfScale = 1.0;
        const attachZone = picture => {
          if (picture?.recipe) {
            const m = provided();
            if (typeof m?.zoneSteps === 'function') {
              picture.zoneSteps = yOnly => m.zoneSteps(picture, yOnly);
              if (typeof m.zoneSteps.multi === 'function') picture.multiZoneSteps = (pics, yOnly) => m.zoneSteps.multi(pics, yOnly);
            }
          }
          return picture;
        };
        const qwe = qwExtras();
        const make = (extra, keepBand = true, epfMul = 1.0, shapeOverride = null, baseOpts = options, fieldOverride = field) => function* (p) {
          let base = yield* provider.baseSteps(p, {keepPlanes: true, ...(fieldOverride && {fieldScale: fieldOverride}), ...(pooledField && fieldOverride === field && {pooledField: true}), ...(sharpness && {sharpness}), ...(zoneRecipe.tableRecipe && {recipe: zoneRecipe.tableRecipe})});
          if (epfMul !== 1.0 && base.epf) base = {...base, epf: base.epf * epfMul};
          const useGpuDz = e9Banded ? gpuDz && !!(extra?.deadzoneMap ?? baseOpts?.deadzoneMap) : gpuDz;
          const o = {...(baseOpts ?? provider.blockOptions(base)), ...((zoneEffort === 8 && quality <= 85 || singleCompact) && {compactDct8: true, tableBands: 6, dct8Bands: 8}), ...(qwe ?? {}), ...(gentleChromaDz && {gentleChromaDz: dzMode()}), ...(transforms && {transforms}), ...(useGpuDz && {gpuDeadzone: true}), ...extra};
          const shape = shapeOverride ?? layout ?? plainLayout(base);
          const wantLazy = (banded || offloading() || offloading('score-band'));
          const pic = journal ? provider.lazy(base, shape, o, keepBand) : wantLazy && base.rowsRecipe ? yield* provider.lazyLook(base, shape, o, keepBand) : yield* planeLayoutSteps((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? base : withWholeDct(base, shape, o), width, height, shape, o, signal);
          return extra?.rated ? attachZone(pic) : pic;
        };
        if (zoneEffort === 8 && !journal && sameZoneRecipe(_sharedNine?.zone8?.recipe, zoneRecipe) && !!_sharedNine?.zone8?.recipe?.pooledField === !!pooledField) {
          const cached8 = _sharedNine.zone8;
          dz8 = cached8.deadzoneMap;
          const zonedAt = memoAt(defer(make({deadzoneMap: dz8}, true, 1.0)));
          zonedAt.recipe = {field, ...(pooledField && {pooledField: true}), ...(sharpness && {sharpness}), layout, ...(zoneRecipe.tableRecipe && {tableRecipe: zoneRecipe.tableRecipe}), ...((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && {transforms, epfScale: 1.0, providerBlocks: !options}), options: {...(options ?? {}), ...((zoneEffort === 8 && quality <= 85 || singleCompact) && {compactDct8: true, tableBands: 6, dct8Bands: 8}), ...(qwe ?? {}), ...(gentleChromaDz && {gentleChromaDz: dzMode()}), deadzoneMap: dz8}};
          yield* keep(zonedAt, {...cached8.found}, e9Banded ? pubEffort : 8, true);
          zonedAt.clear();
          continue;
        }
        if (e9Banded && zoneEffort >= 9 && readingIntent > 0.85 && width * height <= 2500000 && !field && layout && typeof deadzones.aqField === 'function') {
          const {deadzoneMap: _adz, gpuDeadzone: _agdz, ...aqRest} = options ?? {};
          const aqOpts = {...aqRest, compactDct8: true, tableBands: 6, dct8Bands: 8, ...(qwe ?? {}), gentleChromaDz: dzMode()};
          const aqStage = yield* stage('whole-aq-s2', function* () {
            return yield* deadzones.aqField(function* (fScale) {
              return yield* make({rated: true}, false, 1.0, layout, aqOpts, fScale)(q0);
            }, s2Ref, width, height, signal);
          });
          if (aqStage?.field) {
            const aqField = aqStage.field;
            const aqDz = yield* stage('whole-aq-zones', function* () {
              return yield* deadzones(function* (map) {
                return yield* make({deadzoneMap: map, rated: true}, false, 1.0, layout, aqOpts, aqField)(q0);
              }, s2Ref, width, height, signal, 8);
            });
            const zSlope = dz8?.slope || 0.75, aqTight = {aim: 0.018, lastAim: 0.032, close: 0.045, slope: zSlope};
            const aqStart = Math.max(1, Math.min(99.5, Math.round((q0 - 0.75) * 100) / 100));
            const aqRunOpts = aqDz ? {...aqOpts, deadzoneMap: aqDz} : aqOpts;
            const aqAt = memoAt(defer(make(aqDz ? {deadzoneMap: aqDz} : {}, true, 1.0, layout, aqOpts, aqField)));
            aqAt.recipe = {field: aqField, ...(sharpness && {sharpness}), layout, ...(zoneRecipe.tableRecipe && {tableRecipe: zoneRecipe.tableRecipe}), ...((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && {transforms, epfScale: 1.0, providerBlocks: false}), options: aqRunOpts};
            yield* keep(aqAt, yield* probe(aqAt, aqStart, 8, null, null, aqTight), zoneEffort, true);
            aqAt.clear();
          }
        }
        if (e9Banded && zoneEffort >= 9 && readingIntent > 0.95 && !field && typeof deadzones.closedLayout === 'function') {
          const zSlope = dz8?.slope || 0.75, zHigh = {aim: 0.018, lastAim: 0.032, close: 0.045, slope: zSlope};
          let uQuality = null;
          if (layout && options?.deadzoneMap) {
            const {deadzoneMap: _dz, gpuDeadzone: _gdz, ...unzonedOpts} = options;
            const uStart = Number.isFinite(dz8?.score0)
              ? Math.max(1, Math.min(99.5, Math.round((q0 + (0.025 - (dz8.score0 - requested.ssimulacra2)) / zSlope) * 100) / 100))
              : Math.max(1, Math.min(99.5, Math.round(((_sharedNine?.lean?.q0 ?? q0 - 0.55)) * 100) / 100));
            const unzonedAt = memoAt(defer(make({}, true, 1.0, layout, unzonedOpts)));
            unzonedAt.recipe = {field, ...(sharpness && {sharpness}), layout, ...(zoneRecipe.tableRecipe && {tableRecipe: zoneRecipe.tableRecipe}), ...((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && {transforms, epfScale: 1.0, providerBlocks: false}), options: unzonedOpts};
            const uFound = yield* keep(unzonedAt, yield* probe(unzonedAt, uStart, 5, null, null, zHigh), zoneEffort, true);
            if (uFound?.scores?.ssimulacra2 >= requested.ssimulacra2) uQuality = uFound.quality;
            unzonedAt.clear();
          }
          const cSeed = uQuality ?? Math.max(1, Math.min(99.5, Math.round(((_sharedNine?.lean?.q0 ?? q0)) * 100) / 100));
          const baseClosed = yield* provider.baseSteps(cSeed, {keepPlanes: true, ...(zoneRecipe.tableRecipe && {recipe: zoneRecipe.tableRecipe})});
          const closedBaseOpts = provider.blockOptions(baseClosed);
          const closedStage = yield* stage('whole-closed-s2', function* () {
            const chosen = yield* deadzones.closedLayout(baseClosed, function* (fl) {
              return yield* make({rated: true}, false, 1.0, fl, closedBaseOpts)(cSeed);
            }, s2Ref, width, height, signal, closedBaseOpts);
            return {packed: packLayout(chosen.layout), scoreClosed: chosen.scoreClosed};
          });
          const closedLayout = pruneLayout(unpackLayout(closedStage.packed));
          const cStart = Number.isFinite(closedStage.scoreClosed)
            ? Math.max(1, Math.min(99.5, Math.round((cSeed + (0.025 - (closedStage.scoreClosed - requested.ssimulacra2)) / zSlope) * 100) / 100))
            : cSeed;
          const closedOpts = {...closedBaseOpts, compactDct8: true, tableBands: 6, dct8Bands: 8, ...(qwe ?? {}), ...(gentleChromaDz && {gentleChromaDz: dzMode()})};
          const closedAt = memoAt(defer(make({}, true, 1.0, closedLayout, closedOpts)));
          closedAt.recipe = {field, ...(sharpness && {sharpness}), layout: closedLayout, ...(zoneRecipe.tableRecipe && {tableRecipe: zoneRecipe.tableRecipe}), ...((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && {transforms, epfScale: 1.0, providerBlocks: false}), options: closedOpts};
          yield* keep(closedAt, yield* probe(closedAt, cStart, 6, null, null, zHigh), zoneEffort, true);
          closedAt.clear();
          continue;
        }
        const alreadyCompact = !!(options?.compactDct8 === true && options?.tableBands === 6 && options?.dct8Bands === 8);
        const reuseScale0 = zoneEffort >= 9 && !journal && dz8?.cells0 && (quality > 85 || alreadyCompact)
          ? {cells: dz8.cells0, rate: dz8.rates0, score: dz8.score0, norms: dz8.norms0, layout: dz8.layout0}
          : null;
        const deadzoneMap = clampColorEdgeDz(yield* stage('whole-zones', function* () {
          return yield* deadzones(function* (map) { return yield* make({deadzoneMap: map, rated: true}, false)(q0); }, s2Ref, width, height, signal, zoneEffort, null, 0, 0, reuseScale0, false, (typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && _unifiedLook ? provided() : null);
        }));
        if (zoneEffort === 8) {
          dz8 = deadzoneMap;
          if (pubEffort < 9 && !_sharedNine?.isNine) dz8.cells0 = dz8.rates0 = dz8.norms0 = dz8.layout0 = null;
        } else if (dz8) dz8.cells0 = dz8.rates0 = dz8.norms0 = dz8.layout0 = null;
        const zTight = zoneEffort >= 9 ? (quality > 85 ? {aim: 0.018, lastAim: 0.032, close: 0.045} : {aim: 0.012, lastAim: 0.024, close: 0.028}) : {aim: 0.018, lastAim: 0.032, close: 0.042};
        let initPic = null, initObs = null;
        if (zoneEffort >= 9) {
          let bestEpfS2 = -Infinity, basePic1 = null;
          for (const em of [1.0, 0.74, 1.24]) {
            const ePic = true && !journal && !measureOutput && basePic1 && !basePic1.lazyStrategy && !basePic1.recipe
              ? {...basePic1, epf: basePic1.epf ? basePic1.epf * em : basePic1.epf, lookTag: undefined}
              : yield* make({deadzoneMap}, true, em)(q0);
            if (em === 1.0) basePic1 = ePic;
            const eObs = yield* measured((function* () { return yield* scoreOnly(ePic, em === 1.0 ? {...WANT_S2, exact: true} : {...WANT_S2, exact: true, minScore: bestEpfS2 + 0.020000000001}); })(), journal ? measureSteps : measure, signal);
            if (eObs.scores.ssimulacra2 > bestEpfS2 + (em === 1.0 ? 0 : 0.02)) {
              bestEpfS2 = eObs.scores.ssimulacra2; epfScale = em; initPic = ePic; initObs = eObs;
            }
          }
        }
        const zonedAt = memoAt(defer(make({deadzoneMap}, true, epfScale)), !journal && !measureOutput && initPic ? q0 : NaN, !journal && !measureOutput ? initPic : null);
        zonedAt.recipe = {field, ...(pooledField && {pooledField: true}), ...(sharpness && {sharpness}), layout, ...(zoneRecipe.tableRecipe && {tableRecipe: zoneRecipe.tableRecipe}), ...((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && {transforms, epfScale, providerBlocks: !options}), options: {...(options ?? {}), ...((zoneEffort === 8 && quality <= 85 || singleCompact) && {compactDct8: true, tableBands: 6, dct8Bands: 8}), ...(qwe ?? {}), ...(gentleChromaDz && {gentleChromaDz: dzMode()}), deadzoneMap}};
        const zonedMap = true && !journal && !measureOutput && zoneEffort >= 9 && quality <= 85 && alreadyCompact ? new Map() : null;
        const zonedSeen = zonedMap && {get: q => { const o = zonedMap.get(q); return o && {scores: o.scores}; }, set: (q, o) => zonedMap.set(q, o)};
        const pairZone = zoneEffort < 9 && !!scorePair && !zonedMap && quality <= 96;
        let image = pairZone ? null : yield* zonedAt(q0);
        initPic = null;
        const firstZoned = pairZone ? null : true && !journal && !measureOutput && initObs && !initObs.scores.doubt
          ? {scores: initObs.scores, output: {effort: writerEffort}}
          : yield* qualify(image, first);
        initObs = null;
        const zonedInit = firstZoned ? {v: {quality: q0, image, ...firstZoned}} : null;
        image = null;
        if (zonedMap) zonedMap.set(q0, firstZoned);
        if (zoneEffort === (pubEffort >= 9 ? 9 : 8) && !onRecipes && (!sharedCtx || (!sharedCtx.isNine && asked === 8) || asked >= 9) && !prepared.usedSmallest) dropCellReference(s2Ref);
        const zProbeOpts = pairZone ? {...zTight, pairDelta: -Math.max(0.2, Math.min(0.45, Math.round((100 - q0) * 3.5) / 100))} : zTight;
        let zFound = yield* keep(zonedAt, yield* probe(zonedAt, q0, zoneEffort >= 9 ? 10 : 6, zonedInit ? taken(zonedInit) : null, zonedSeen, zProbeOpts), zoneEffort, zoneEffort < 9 || quality > 85);
        if (zoneEffort === 8 && _sharedNine && !journal) _sharedNine.zone8 = {recipe: zoneRecipe, deadzoneMap, found: zFound};
        if (zoneEffort >= 9 && quality <= 85 && zonedMap && zFound?.output?.bytes && zFound.scores.doubt?.ssimulacra2 > 0) {
          const zGap = zFound.scores.ssimulacra2 - requested.ssimulacra2, zDoubt = zFound.scores.doubt.ssimulacra2;
          if (Math.abs(zGap - zTight.close) <= zDoubt || Math.abs(zGap) <= zDoubt) {
            const exactZ = yield* scoreFile(null, yield* zonedAt(zFound.quality), {...WANT_S2, exact: true});
            zFound = {...zFound, scores: exactZ};
            zonedMap.set(zFound.quality, {scores: exactZ, output: zFound.output});
          }
        }
        zonedAt.clear();
        if (zoneEffort >= 9 && quality <= 85) {
          const cStart = zFound?.quality ?? q0;
          const skipCompact = zonedMap && zFound?.scores.ssimulacra2 >= requested.ssimulacra2 && zFound.scores.ssimulacra2 - requested.ssimulacra2 < zTight.close && zFound.output?.bytes;
          if (!skipCompact) {
            const compactAt = memoAt(defer(make({deadzoneMap, compactDct8: true, tableBands: 6, dct8Bands: 8}, true, epfScale)));
            compactAt.recipe = {field, ...(pooledField && {pooledField: true}), ...(sharpness && {sharpness}), layout, ...(zoneRecipe.tableRecipe && {tableRecipe: zoneRecipe.tableRecipe}), ...((typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) && {transforms, epfScale, providerBlocks: !options}), options: {...(options ?? {}), ...(qwe ?? {}), ...(gentleChromaDz && {gentleChromaDz: dzMode()}), deadzoneMap, compactDct8: true, tableBands: 6, dct8Bands: 8}};
            let cProbed = yield* probe(compactAt, cStart, 7, null, zonedSeen, zTight);
            if (zonedMap && cProbed.quality === zFound?.quality && zFound?.output?.effort === zoneEffort && zFound.output.bytes)
              cProbed = {...cProbed, output: zFound.output};
            yield* keep(compactAt, cProbed, zoneEffort, true);
            compactAt.clear();
          }
        }
      }
    }
    };
    yield* late ? reported(zoneRung(), ...late.zones) : zoneRung();
    if (true && s2Ref && !onRecipes && (!sharedCtx || (!sharedCtx.isNine && asked === 8) || asked === 7 || asked >= 9) && !prepared.usedSmallest) dropCellReference(s2Ref);
    rebuilt?.trim?.(false);
    if (late) yield late.zones[1];
    written = null;
    check(signal);
    yield* late ? reported(settle(), ...late.settle) : settle();
    yield* admit();
    return bytes;
  } catch (error) { failed = true; throw error; }
  finally {
    wholeDct = null;
    let cleanupFailed = false, cleanupError;
    if (!sharedCtx && s2Ref) deadzones?.dropRef?.(s2Ref);
    try { release?.(); } catch (error) { cleanupFailed = true; cleanupError = error; }
    try { if (sharedCtx?.rebuilt !== rebuilt) rebuilt?.destroy(); } catch (error) { if (!cleanupFailed) { cleanupFailed = true; cleanupError = error; } }
    if (!failed && cleanupFailed) throw cleanupError;
  }
}

export const lowPlanPictureSteps = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !(typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)) ? null : function* (prepared, plan, quality, signal) {
  const shape = pruneLayout(plan.layout);
  if (!shape) return null;
  const {provider, release} = wholeProvider(prepared, signal, false, true), {width, height} = prepared;
  return {image: yield* recipePicture(provider, plan, shape, {width, height, quality, journal: false, banded: true, signal, prepared})(quality), release};
};

export const createCallContext = (false) ? null : () => ({
  probed: new Map(),
  destroy(failed) {
    let err;
    if (this.s2Ref) { dropCellReference(this.s2Ref); this.s2Ref = null; }
    if (this.lean) this.lean.zonedImg = this.lean.plainImg = null;
    try { this.release?.(); this.release = null; this.made = null; } catch (e) { err = e; }
    try { this.rebuilt?.destroy(); this.rebuilt = null; } catch (e) { err ??= e; }
    if (err && !failed) throw err;
  },
});
