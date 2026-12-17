import {HELPER_PIXELS} from '../e8-allcores.mjs';
import {useWholeHelpers, warmWholeHelpers} from '../photo-look-helpers.mjs';
import {MEASURED_EFFORT, STILL_MEASURED_EFFORT} from '../effort-level.mjs';
import {screenPhotoRegions} from '../screen-photo-regions.mjs';
import {smallExactBeside, exactCandidate} from './exact-cap.mjs';
import {resultOperation, resultReference, resultFacts} from './result-operation.mjs';
import {FIT_BYTES, namedPicture, DEVICE_RAN} from './result-reference.mjs';
import {seedLexer, lexerQuantOn} from '../visual-lexer-plan.mjs';
import {lowLexer} from '../look-table.mjs';
import {withRenderingIntent} from './header-intent.mjs';
import {effortJob, exactAnswer} from '../effort-job.mjs';
import {EXACT_LADDER as DEEP} from '../exact-ladder.mjs';
import {photoAnsSteps} from '../photo-v6-blocks.mjs';
import {searchV6} from '../photo-v6-search.mjs';
import {encodePhotoSteps, admitFeatures} from '../photo-advanced.mjs';
import {encodeStillPhotoSteps} from '../photo-still-extras.mjs';
import {inspectICC} from '../icc-profile.mjs';
import {measuredFeatures} from './feature-photo.mjs';
import {upsampledSamples} from './upsampling.mjs';
import {scoreTarget} from './score-target.mjs';
import {measuredFileSearch, withAnnounced} from './measured-search.mjs';
import {watchedSteps} from '../photo-shown.mjs';
import {ssimulacra2} from '../ssimulacra2.mjs';
import {wholeRebuildMeasure} from '../photo-whole-rebuild.mjs';
import {memoryPlan} from '../memory-plan.mjs';
import {explicitShownMargin} from '../photo-whole-policy.mjs';
import {readPNG16} from '../source.mjs';
import {orientSamples} from '../sample-transforms.mjs';
import {compileCaptureKernels, captureExact} from '../capture-codec.mjs';
import {prepareMeter} from '../unified-meter.mjs';
import {prepareRebuildKernels} from '../rebuild-kernels.mjs';
import {compileJpegKernels} from '../jpeg-kernels.mjs';
import {coreSteps} from './instant.mjs';
import {check, fail, declared, callers, progressOf, dimensions, preparedAlone, isBlob, abortable} from './primitives.mjs';
import {drain, driveSteps, encodeOptions, callOptions, targetSource} from './common.mjs';
import {FULL_MODULE_WORDS} from './options-table.mjs';
import {spannedSteps} from '../photo-measured-steps.mjs';
import {publicVocabulary} from './encode-options.mjs';
import {parallelJob} from '../parallel-drive.mjs';
import {scoreBandBytes} from '../photo-band-score.mjs';
import {scoreBandGeometry} from '../band-geometry.mjs';
import {DRIVE} from './drive.mjs';
import {takeFirstRegion, orderRegion, admitRegion} from './first-region.mjs';
import {image, pixels} from './input.mjs';
import {inspectPhone} from './phone-container.mjs';
import {own, measure, HANDED, DEFAULT_INPUT_BYTES} from './ownership.mjs';
import {arenaLeased, withArenaLease, dropTransientPools} from '../call-scope.mjs';
import {CAPTURE_PROTECTION} from '../capture-protection.mjs';
import {exactSignal, signalSpace} from '../color-signal.mjs';
import {isFastLosslessPhoto, encodeFastLossless} from '../fast-lossless.mjs';
import {headerOf} from '../icc-write.mjs';
import {kernelsSupported, shrinkSharedKernels} from '../kernel-runtime.mjs';
import {admitSmallHost} from '../memory-device.mjs';
import {hasWasmModule} from '../wasm-modules.mjs';
import {jpegPixels} from './jpeg-pixels.mjs';
import {encodeBands, WHOLE} from './bands.mjs';
import {needsBands, bandRows} from './band-size.mjs';
import {recodeBand} from './band-recode.mjs';
import {createStillWholeLowReader as ordinaryStillReader, stillWholeLowPredictedFacts as predictedFacts, stillWholeLowRoute} from './still-whole-low.mjs';
import {lowPhotoSteps, lowPhotoRoute, encodeLowSplit, makeLowUpload, finishLowUpload, closeLowUpload, smoothPhoto, smoothDecides} from './low-photo.mjs';
import {photoSplitBands, splitSteps, splitEnd, splitHasAlpha, splitRoute, encodeSplit, moveFloorStrips} from '../photo-split.mjs';
import {kernelHooks} from '../kernel-hooks.mjs';
import {kernelsReady} from './kernels-ready.mjs';
import {admitOptions, admitPixels, admitStillFrames} from '../admit.mjs';
import {admitPhotoFilter} from '../photo-job.mjs';
import {inspectPixels} from '../lossless.mjs';
import {preferXYB} from '../photo-xyb.mjs';
import {v6Trace, singleGroup, smallPictures} from '../photo-v6-settings.mjs';
import {namedColour, textFloorEligible, textFloorSteps} from '../text-floor.mjs';
import {lowIntentFacts, knownIntentFacts, settledFacts, lowIntentEligible, LOW_INTENT_CALIBRATION} from './low-intent-quality.mjs';
import {settleScans} from './settle-scans.mjs';
import {stillPhotoTargetSteps, LOW_MEASURED_PIXELS, SMALL_LADDER} from './still-photo-target.mjs';
import {planGate} from '../photo-whole-search.mjs';
import {e9EarnsOn, e9SkipSmallHighQ} from '../photo-effort-nine.mjs';
import {keptFloor, keptShown, keptLook, keptLookSteps, keptMetric, smallestShown, takesLowScreen, lowScreenPicture, takesSmallPhoto, lowSmallPhoto, takesAlphaPhoto, lowAlphaPhoto} from './kept-look.mjs';
import {declineSampledSeed} from '../photo-seed-sample.mjs';
import {HDR} from '../photo-hdr.mjs';
import {isRowSource, admitRows, readBand} from './rows.mjs';
import {isTexture, readTexture} from './texture.mjs';
import {isPlainRecord} from './records.mjs';
import {isDecoded, fromDecoded} from './describe.mjs';
import {acceleration, describedRoute, deviceAgain} from './acceleration.mjs';
import {requireWebGPU, EXACT_GPU_EFFORT} from './webgpu.mjs';
import {JOURNAL, JOURNAL_FILE, journaled} from '../step-journal.mjs';
import {journalPNG} from './journal-png.mjs';
import {JPEG_SOURCE, jpegSource, chooseJpeg} from './jpeg-choice.mjs';
import {verbSteps, STEPS, journalPixels} from './verb-steps.mjs';
import {pagePicture, pageFile, exactCodec, unletteredFile, letteredSteps, letteredFound, lettersRead, cutoutPage, lettersFound} from './page-route.mjs';
import {landedLetteredSteps} from './lettered-landed.mjs';
import {screenLike, flatSamples, screenFlatShortCircuit} from '../screen.mjs';
import {readStill} from '../framing.mjs';
import {softPicture} from './intent-quality.mjs';
import {runCaptureComplete} from './capture-complete-run.mjs';
import {configuredDecoder, DECODER_SNAPSHOT} from '../decoder-setting.mjs';
import {remember, capture as memoCapture} from '../call-memo.mjs';
import {withProgressive} from '../coefficient-ans.mjs';
import {admitSampleFormat} from '../admit-samples.mjs';
export {supported} from './capture-support.mjs';

const FEATURED = 'orientation, extraChannels, features: 8-bit lossy only';
const EXTRA_EXACT = "exact extraChannels: use format({kind: 'channels'}) from jpegxl/format";
const EFFORT_TEN_HELPERS = 65536;
const deviceSetting = (codec, webgpu) => codec.quality < 100 || codec.effort === EXACT_GPU_EFFORT ? webgpu : false;

let prepared;
export const prepare = preparedAlone(() => prepared ||= (async () => {
  await acceleration(false, 0, 0);
  await compileCaptureKernels();
  if ((typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true))
    await prepareMeter();
})().catch(error => { prepared = undefined; throw declared(error); }));

export function stillEncoder(ten = false, rapier = false, stepped = true) {
  const isRapier = !ten && (rapier || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true));
  const run = (input, options, helpers, region) => encodeHere(input, options, helpers, region, ten, undefined, isRapier);
  const wrap = isRapier ? (fn, input, options, helpers) => {
    if (options && typeof options === 'object' && 'firstRegion' in options && options.firstRegion !== undefined)
      return Promise.reject(fail('JXL_UNSUPPORTED', 'firstRegion: use ' + FULL_MODULE_WORDS));
    return fn(input, options, helpers, undefined);
  } : regioned;
  const encodeBytes = (input, options) => wrap(run, input, options).catch(error => { throw declared(error); });
  encodeBytes[DRIVE] = (input, options, helpers) => wrap(run, input, options, helpers).catch(error => { throw declared(error); });
  const encode = resultOperation(encodeBytes, {device: true});
  const admit = ({maxBytes, outputs, ...rest}) => { encodeOptions(publicVocabulary(rest), ten, true, isRapier); };
  if (stepped && !isRapier && !(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true)) Object.defineProperty(encode, STEPS, {value: verbSteps(ten ? 'encode:rapier-jxl/max' : 'encode:rapier-jxl', encode, {taken: ['fidelity', 'effort', 'progressive', 'jpeg', 'gainMap', 'readAs', 'maxPixels', 'firstRegion', 'webgpu'], admit, rows: true, files: true})});
  return encode;
}
export const encode = /* @__PURE__ */ stillEncoder();
async function encodeHere(input, given = {}, helpers = null, region, ten = false, acquired, rapier = false) {
  const isRapier = !ten && (rapier || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true));
  const journal = (typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) ? undefined : given?.[JOURNAL], fit = given?.[FIT_BYTES];
  const original = given?.[JPEG_SOURCE];
  const options = journal === undefined && fit === undefined && original === undefined ? given : (({[JOURNAL]: _journal, [FIT_BYTES]: _fit, [JPEG_SOURCE]: _jpeg, ...rest}) => rest)(given);
  const {codec: {target, ...codec}, hooks: {webgpu, maxPixels}} = callOptions(encodeOptions(options, ten, true, isRapier));
  const lexerFast = lexerQuantOn();
  const seeded = codec.effort >= 4 && codec.effort <= (lexerFast ? 7 : 6) && fit === undefined
    && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)
    && !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true);
  const lexer = seeded ? seedLexer(input?.width ?? Infinity, input?.height ?? Infinity, codec.effort) : null;
  const reader = ordinaryStillReader({signal: options.signal, maxPixels, isPage: pagePicture});
  let source = !(typeof __RAPIER_JXL_RAPIER__ === 'undefined' ? isRapier : __RAPIER_JXL_RAPIER__ === true) ? jpegSource(input, original) : null;
  const owned = source ? {features: own(options.features, maxPixels, Math.max(DEFAULT_INPUT_BYTES, maxPixels * 16))} : undefined;
  if (source && webgpu === 'required') await abortable(requireWebGPU('required', codec.quality < 100 || target !== undefined, codec.quality < 100 || target !== undefined ? codec.effort : 0), options.signal);
  const carried = {};
  const run = async (settings = options, jpeg) => {
    let v = held;
    held = null;
    const pending = encodeOwned(v, settings, helpers,
      {codec, target, webgpu, maxPixels, journal, fit, lexer, carried, isRapier,
        jpeg: original?.preserve === false || settings.readAs !== undefined ? undefined : jpeg, owned}, reader, region);
    v = null;
    return withRenderingIntent(await pending, carried.intent, journal?.join);
  };
  let held = input;
  input = null;
  const wholeWas = useWholeHelpers(codec.effort < MEASURED_EFFORT && codec.quality < 100 && codec.qualityIntent !== undefined && target === undefined ? (helpers?.count ?? 0) : 0, helpers?.meterFile ?? null);
  try {
    return await (!(typeof __RAPIER_JXL_RAPIER__ === 'undefined' ? isRapier : __RAPIER_JXL_RAPIER__ === true) && source ? (() => { const s = source; source = null; return chooseJpeg(s, codec, options,
      {signal: options.signal, maxPixels, journal, preserve: !region && !codec.progressive && original?.preserve !== false,
        readsSource: original?.bytes === undefined}, run); })() : run());
  }
  finally { reader.destroy(); useWholeHelpers(wholeWas); }
}

async function encodeOwned(input, options, helpers, {codec, target, webgpu, maxPixels, journal, fit, lexer, carried = {}, isRapier = false, jpeg, owned}, reader, region) {
  const rapierOnly = isRapier || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true);
  const readAs = options.readAs;
  check(options.signal);
  if (isPlainRecord(input) && isDecoded(input)) input = fromDecoded(input);
  admitStillFrames(input);
  if (rapierOnly && isRowSource(input)) throw fail('JXL_UNSUPPORTED', 'row source: use ' + FULL_MODULE_WORDS);
  if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) && isRowSource(input)) {
    if (readAs !== undefined) throw fail('JXL_OPTIONS', 'readAs: not with row source');
    if (options.features !== undefined) throw fail('JXL_UNSUPPORTED', 'features: not with row source');
    const source = admitRows(input, maxPixels), report = options.onProgress;
    if (typeof __RAPIER_JXL_SMALL_HOST__ === 'undefined' || __RAPIER_JXL_SMALL_HOST__ === true) admitSmallHost(source.width, source.height, codec.effort);
    source.description = own(source.description, maxPixels);
    resultReference(options, source);
    const hooks = {signal: options.signal ?? new AbortController().signal, maxPixels, onProgress: progressOf(report, options.signal), journal, ran: options[DEVICE_RAN], ...(rapierOnly && {rapier: true})};
    const run = fn => withArenaLease(options.signal, fn);
    if (webgpu === 'required') await run(async () => {
      await abortable(requireWebGPU('required', codec.quality < 100 || target !== undefined, codec.effort), options.signal);
      if (target !== undefined) {
        targetSource(new Uint8Array(0), source.description, codec);
        await acceleration('required', 0, 0, codec.effort, 'a measured fidelity', undefined, options.signal);
      } else if (codec.quality < 100)
        await acceleration('required', source.width, source.height, codec.effort, describedRoute(null, {...source.description, ...codec}), undefined, options.signal);
    });
    let exact = true;
    const settle = async band => {
      const settled = reader.read(codec, band) ?? await reader.project(codec, band);
      exact &&= settled.quality === 100; return settled;
    };
    const book = bandBook(codec, codec.effort >= STILL_MEASURED_EFFORT ? codec.qualityIntent : undefined, source);
    const recode = async function* (band, shared) {
      const settled = await settle(band);
      return yield* book.recode(band, shared, (quality, exact) => recodeBand(band, {...settled, quality}, {...shared, exact}, HDR, ...bandCoders(settled)), hooks.signal);
    };
    const read = book.read((y, rows) => readBand(source, y, rows, hooks.signal));
    if (target !== undefined) return bandedScore({width: source.width, height: source.height, read}, settle, target, hooks, webgpu, options, run);
    const exactTenRows = codec.effort >= 10 && codec.quality === 100 && source.width * source.height > WHOLE
      ? Math.max(bandRows(source.width), Math.min(1024, Math.floor(8388608 / source.width / 64) * 64 || 1024)) : undefined;
    const bytes = await encodeBands({width: source.width, height: source.height, read, ...(exactTenRows && {bandRows: exactTenRows})},
      async (band, bandHooks) => { const s = await settle(band); return encodePicture(band, exactTenRows ? {...s, largeBand: true} : s, {...bandHooks, banded: true}, helpers, deviceSetting(s, webgpu), book.intent, book.intent === undefined ? undefined : book.selected(band), null); }, recode, drain, hooks, run);
    const record = book.record();
    if (record) resultFacts(options, record);
    else if (exact) resultFacts(options, {kept: 'pixels', measurements: []});
    return bytes;
  }
  const budget = Math.max(DEFAULT_INPUT_BYTES, maxPixels * 16);
  const features = owned ? owned.features : own(options.features, maxPixels, budget);
  if ((typeof __RAPIER_JXL_STILL__ !== 'undefined' && __RAPIER_JXL_STILL__ === true) && features !== undefined) throw fail('JXL_OPTIONS', 'unknown option: features');
  const settle = async (picture, floorLater = false) => {
    if (codec.effort >= 3 && codec.quality < 100 && !(picture?.data && pagePicture(picture.data, picture.width, picture.height, codec))) {
      await warmWholeHelpers((picture?.width ?? 0) * (picture?.height ?? 0));
    }
    if (picture.extraChannels !== undefined && codec.qualityIntent === undefined && codec.quality === 100)
      throw fail('JXL_UNSUPPORTED', EXTRA_EXACT);
    return reader.read(codec, picture, {jpeg, floorLater, exactAllowed: features === undefined && target === undefined &&
      picture.extraChannels === undefined}) ?? reader.project(codec, picture, {jpeg, floorLater});
  };
  if (rapierOnly && isTexture(input)) throw fail('JXL_UNSUPPORTED', 'texture: use ' + FULL_MODULE_WORDS);
  if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) && isTexture(input)) input = await abortable(readTexture(input, maxPixels), options.signal);
  let decoded = null;
  if (!(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) && journal !== undefined && input?.[JOURNAL_FILE] !== undefined) {
    const file = input[JOURNAL_FILE];
    decoded = await withArenaLease(options.signal, () => journalPNG(file, readAs, maxPixels, journal));
    if (decoded) [decoded, carried.intent] = namedPicture(options, decoded, codec.quality < 100);
    input = decoded ?? new Blob([file.subarray(0, file.length)]);
  }
  const blob = isBlob(input);
  let ownedEarly = null;
  let read = blob ? null : !(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) && journal ? decoded ?? journalPixels(input, maxPixels) : pixels(input, {readAs}, maxPixels, true);
  if (read && !decoded) [read, carried.intent] = namedPicture(options, read, codec.quality < 100);
  if (region && read) admitRegion(region, read);
  if (read?.icc !== undefined) inspectICC(read.icc, features?.level, read.colorSpace);
  if (features !== undefined && codec.quality === 100) throw fail('JXL_UNSUPPORTED', FEATURED);
  if (!(typeof __RAPIER_JXL_STILL__ !== 'undefined' && __RAPIER_JXL_STILL__ === true) && features !== undefined && read && codec.quality < 100) { const {data: _samples, ...description} = read; admitFeatures({...description, ...features}, read.width, read.height, codec.quality); }
  if ((typeof __RAPIER_JXL_SMALL_HOST__ === 'undefined' || __RAPIER_JXL_SMALL_HOST__ === true) && read) admitSmallHost(read.width, read.height, codec.effort, !journal && (() => measure(read, maxPixels, undefined, budget)));
  if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) && !rapierOnly && !blob && !journal && !owned && !region && codec.quality === 100 && codec.effort === 1 &&
      codec.qualityIntent === undefined && !codec.progressive && target === undefined && features === undefined &&
      webgpu !== 'required' && !options[CAPTURE_PROTECTION] &&
      read && (read.data instanceof Uint8Array || read.data instanceof Uint8ClampedArray) && !HANDED.has(read.data) &&
      (read.orientation === undefined || read.orientation === 1) && read.extraChannels === undefined &&
      read.width * read.height <= WHOLE && !arenaLeased() && kernelsSupported() &&
      (typeof document === 'undefined' || hasWasmModule('kernels'))) {
    const need = measure(read, maxPixels, undefined, budget);
    if (need <= budget && isFastLosslessPhoto(read.data, read.width, read.height)) {
      const samples = admitSampleFormat(read.data, {...read, ...codec, fastICC: true});
      if (samples.bitDepth === 8 && !samples.exponentBits && samples.sampleFormat === 'uint' && (!samples.iccData || samples.iccSpace) &&
          (samples.native8 || exactSignal(samples) || samples.iccSpace || samples.colorData !== undefined)) {
        const space = samples.iccSpace ? samples.iccSpace : samples.native8 ? read.colorSpace : signalSpace(samples);
        const headerBase = samples.colorData && !samples.iccSpace
          ? {colorData: samples.colorData, transferFunction: samples.transferFunction, intensityTarget: samples.intensityTarget, alphaPremultiplied: samples.alphaPremultiplied}
          : null;
        const fastBytes = await withArenaLease(options.signal, async () => encodeFastLossless(read.data, read.width, read.height, {colorSpace: space, profileHeader: samples.iccSpace ? headerOf : undefined, headerBase}));
        if (fastBytes instanceof Uint8Array) {
          resultReference(options, read);
          resultFacts(options, {kept: 'pixels', measurements: []});
          if (options.onProgress !== undefined) {
            const hooks = {signal: options.signal ?? new AbortController().signal, onProgress: progressOf(options.onProgress, options.signal)};
            return drain((function* () { yield 0.5; return fastBytes; })(), hooks);
          }
          return fastBytes;
        }
      }
    }
  }
  if (!blob && !journal && !owned && !region && !fit && codec.effort >= 1 && codec.effort <= 3 && !(codec.effort === 3 && smallPictures() && read && singleGroup(read.width, read.height) && read.width >= 32 && read.height >= 32) &&
      codec.quality < 100 && !codec.progressive && target === undefined && features === undefined &&
      webgpu !== 'required' && !options[CAPTURE_PROTECTION] && typeof document === 'undefined' && !arenaLeased() &&
      read && (read.data instanceof Uint8Array || read.data instanceof Uint8ClampedArray) && !HANDED.has(read.data) &&
      (read.orientation === undefined || read.orientation === 1) && read.extraChannels === undefined &&
      read.width * read.height <= WHOLE && !needsBands(read.width, read.height, {...read, ...codec}, read.data) &&
      measure({input: read, codec}, maxPixels, undefined, budget) <= budget) {
    const plainRead = read.orientation === 1 ? (({orientation: _o, ...rest}) => rest)(read) : read;
    const directCodec = kernelHooks.opaque || kernelHooks.ensure?.() ? reader.read(codec, plainRead, {jpeg}) : null;
    const direct = directCodec && (directCodec.lowIntent !== undefined || directCodec.effort >= 2) &&
      !(codec.qualityIntent !== undefined && kernelHooks.acGroup &&
        pagePicture(plainRead.data, plainRead.width, plainRead.height, {...plainRead, ...directCodec}))
      ? stillDirectRoute({input: plainRead, codec: directCodec}, codec, maxPixels) : null;
    if (direct) {
      check(options.signal);
      if (helpers?.split && plainRead.width * plainRead.height >= HELPER_PIXELS) {
        const splitOut = await withArenaLease(options.signal, () => stillSplitHere(read, plainRead, direct, directCodec, codec, helpers, options, maxPixels, budget));
        if (splitOut.bytes) return splitOut.bytes;
        owned = splitOut.owned;
        read = owned.input;
      } else {
        const ownNow = () => own({input: read, codec, features, target}, maxPixels, budget);
        const directOut = await withArenaLease(options.signal, async () => {
          const low = direct.lowIntent !== undefined && makeLowUpload(plainRead.data, plainRead.width, plainRead.height, direct.quality, direct.effort,
            smoothDecides(direct) && smoothPhoto(plainRead.data, plainRead.width, plainRead.height), direct.lowFilteredQuality, direct.lowFilteredOther, direct.lowBoth,
            direct.lowHighQ || false);
          const split = low ? low.split : photoSplitBands(plainRead.data, plainRead.width, plainRead.height, direct.quality, {gaborish: direct.gaborish});
          if (split && splitHasAlpha(split)) { splitEnd(split); ownedEarly = ownNow(); return null; }
          if (!(split || low?.incumbent)) { ownedEarly = ownNow(); return null; }
          try {
            v6Trace('still: bands made, no copy');
            resultReference(options, read);
            if (predictedFacts(directCodec)) resultFacts(options, predictedFacts(directCodec));
            const directHooks = {signal: options.signal ?? new AbortController().signal, maxPixels, onProgress: progressOf(options.onProgress, options.signal)};
            const retiring = helpers?.stage?.(plainRead.width * plainRead.height, undefined, undefined);
            if (retiring) await retiring;
            await kernelsReady();
            check(directHooks.signal);
            return await drain(low ? finishLowUpload(low, direct.effort) : splitSteps(split), directHooks);
          } finally { if (low) closeLowUpload(low); else splitEnd(split); }
        });
        if (directOut) return directOut;
      }
    }
  }
  let captured = blob ? null : journal ? {input: read, ...own({codec, features, target}, maxPixels, budget)}
    : ownedEarly ?? own({input: read, codec, features, target}, maxPixels, budget);
  if (captured) resultReference(options, captured.input);
  if (!blob) { input = null; read = null; ownedEarly = null; }
  const report = options.onProgress, onProgress = progressOf(report, options.signal);
  const hooks = {signal: options.signal ?? new AbortController().signal, onProgress, maxPixels, journal, ran: options[DEVICE_RAN], ...(rapierOnly && {rapier: true}),
    ...(lexer && {lexer, onLexerEvaluated: id => resultFacts(options, {lexer: id})})};
  return withArenaLease(options.signal, async () => {
  if (webgpu === 'required') await abortable(requireWebGPU('required', codec.quality < 100 || target !== undefined, codec.effort), options.signal);
  if (!(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true) && captured && journal && lowIntentEligible(captured.input))
    settledFacts.set(captured.input.data, await journal.tools.settleFacts(journal, settleScans, captured.input.data, captured.input.width, captured.input.height));
  else if (captured && codec.qualityIntent !== undefined && features === undefined && target === undefined && lowIntentEligible(captured.input))
    settledFacts.set(captured.input.data, lowIntentFacts(captured.input));
  const asked = codec.qualityIntent !== undefined && codec.quality < 100 && codec.effort < MEASURED_EFFORT && features === undefined && target === undefined;
  const once = async (picture, run) => {
    const raw = picture.data;
    const plain = raw instanceof Uint8ClampedArray ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength) : null;
    const shared = journal ? null : new Map();
    const forgetRaw = journal ? null : remember(raw, shared);
    const forgetPlain = journal || !plain ? null : remember(plain, shared);
    try { return await run(plain); } finally { forgetPlain?.(); forgetRaw?.(); }
  };
  const pageAsked = codec.qualityIntent !== undefined && codec.quality < 100 && features === undefined && target === undefined;
  const unlettered = async (picture, bytes, paged = false, coded = null) => {
    const measuredPolicy = coded?.quality === 100 && codec.effort >= STILL_MEASURED_EFFORT &&
      Math.min(picture.width, picture.height) >= LOW_INTENT_CALIBRATION.smallestScored &&
      lowIntentFacts(picture, {wide: picture.colorSpace === 'display-p3'}).eligible;
    if (!(paged ? pageAsked : asked || pageAsked && measuredPolicy)) return bytes;
    if (screenFlatShortCircuit() && codec.qualityIntent >= 0.9 && codec.effort >= STILL_MEASURED_EFFORT &&
        (picture.colorSpace ?? 'srgb') === 'srgb' && namedColour(picture) && picture.extraChannels === undefined &&
        screenLike(picture.data, picture.width, picture.height) &&
        !screenPhotoRegions(picture.data, picture.width, picture.height).length &&
        !softPicture(picture.data, picture.width, picture.height)) {
      const shape = inspectPixels(picture.data, picture.width, picture.height), pixels = picture.width * picture.height;
      if ((!shape.alpha || pixels <= 262144) &&
          (Boolean(shape.palette) && bytes.length * 8 <= 2 * pixels || bytes.length * 8 <= 0.4 * pixels)) return bytes;
    }
    const exact = bytes;
    const answer = await unletteredFile(picture, bytes, async () => {
      const settled = paged ? (reader.read(codec, picture, {jpeg, exactAllowed: features === undefined && target === undefined && picture.extraChannels === undefined, forPhotoRetry: true}) ?? await reader.project(codec, picture, {jpeg})) : null;
      return settled?.quality < 100 ? settled : reader.read(codec, picture, {jpeg, exactAllowed: false, forPhotoRetry: true}) ?? await reader.project(codec, picture, {jpeg});
    },
      async lossy => {
        if (measuredPolicy) lossy = {...lossy, lowIntent: codec.qualityIntent};
        if (coded && coded.quality < 100 && coded.effort === lossy.effort && coded.quality <= lossy.quality) return {bytes: exact};
        const {data: _data, width: _width, height: _height, ...description} = picture;
        let facts = predictedFacts({...description, ...lossy});
        const bytes = await encodePicture(picture, lossy, hooks, helpers, webgpu, codec.qualityIntent, selected => { facts = selected; });
        return {bytes, facts};
      });
    if (!answer) return bytes;
    resultFacts(options, answer.facts ?? {kept: 'lossy', measurements: []});
    return answer.bytes;
  };
  const page = async ({data, width, height, ...source}, settled) => settled.quality < 100 && codec.qualityIntent !== undefined &&
    features === undefined && target === undefined && width * height <= WHOLE &&
    await journaled(journal, 'page-route', () => pagePicture(data, width, height, {...source, ...settled})) &&
    (settled.effort <= 5 && cutoutPage(data, width, height) ? once({data}, async () => {
      const bytes = await encodePicture({data, width, height, ...source}, (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && settled.effort > 1 ? {...exactCodec({...settled, effort: 1}), cutoutFloor: true} : exactCodec({...settled, effort: 1}), hooks, helpers, false);
      resultFacts(options, {kept: 'pixels', measurements: []});
      return unlettered({data, width, height, ...source}, bytes, true);
    }) :
    once({data}, plain => pageFile(runCaptureComplete, {data: plain ?? data, width, height}, {qualityIntent: codec.qualityIntent, [DECODER_SNAPSHOT]: configuredDecoder()},
      (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? Math.min(settled.effort, 9) : settled.effort, hooks, facts => resultFacts(options, facts), webgpu,
      () => encodePicture({data, width, height, ...source}, exactCodec(settled), hooks, helpers, false))
      .then(bytes => unlettered({data, width, height, ...source}, bytes, true))));
  const screenFirst = picture => codec.effort >= STILL_MEASURED_EFFORT && codec.qualityIntent < 1 && screenLike(picture.data, picture.width, picture.height);
  const normalizeCaptured = async (state, activeCodec) => {
    if (!state || state.features !== undefined || state.target !== undefined) return;
    if (Array.isArray(state.input.extraChannels) && !state.input.extraChannels.length) {
      const {extraChannels: _extra, ...rest} = state.input;
      state.input = rest;
    }
    if (state.input.orientation === 1) {
      const {orientation: _ori, ...rest} = state.input;
      state.input = rest;
    }
    if (state.input.orientation !== undefined && state.input.extraChannels === undefined) {
      const {data: d, width: _w, height: _h, ...desc} = state.input;
      if (activeCodec.quality === 100 || activeCodec.effort >= STILL_MEASURED_EFFORT || !admitSampleFormat(d, {...desc, ...activeCodec}).native8) {
        const {orientation: _ori, ...shown} = await orientSamples(state.input, {signal: hooks.signal});
        state.input = shown;
      }
    }
  };
  await normalizeCaptured(captured, codec);
  const admitRequiredStill = async picture => {
    if (webgpu === 'required' && codec.quality < 100 && captured.features === undefined && captured.target === undefined) {
      const {data: d, width: w, height: h, ...desc} = picture;
      await acceleration('required', w, h, codec.effort, describedRoute(d, {...desc, ...codec}), undefined, hooks.signal);
    }
  };
  if (captured) {
    await admitRequiredStill(captured.input);
    const early = screenFirst(captured.input), paged = early && await page(captured.input, codec);
    if (paged) return paged;
    const settled = await journaled(journal, 'settle', async () => {
      const coded = await settle(captured.input, journal !== undefined), floor = reader.deferredFloor();
      return floor ? {coded, floor} : {coded};
    });
    captured.codec = settled.floor ? await journaled(journal, 'floor', () => reader.floor(codec, captured.input, settled.floor)) : settled.coded;
    const late = !early && await page(captured.input, captured.codec);
    if (late) return late;
  }
  if (blob) {
    let picture = await journaled(journal, 'decode', () => image(input, {readAs, exact: !(codec.quality < 100)}, {...hooks, ...((typeof __RAPIER_JXL_SMALL_HOST__ === 'undefined' || __RAPIER_JXL_SMALL_HOST__ === true) && {admitDimensions: (w, h) => admitSmallHost(w, h, codec.effort)}), ...(typeof __RAPIER_JXL_RAPIER__ === 'undefined' && isRapier ? {noJpeg: true} : {}), phone: inspectPhone, jpegPixels: (typeof __RAPIER_JXL_RAPIER__ === 'undefined' ? isRapier : __RAPIER_JXL_RAPIER__ === true) ? undefined : jpegPixels, deep: async () => ({readSource: readPNG16, orient: orientSamples})}));
    if (typeof __RAPIER_JXL_SMALL_HOST__ === 'undefined' || __RAPIER_JXL_SMALL_HOST__ === true) admitSmallHost(picture.width, picture.height, codec.effort);
    [picture, carried.intent] = namedPicture(options, picture, codec.quality < 100);
    captured = own({input: picture, codec, features, target}, maxPixels, budget);
    picture = null;
    resultReference(options, captured.input, input);
    input = null;
    if (typeof document !== 'undefined' && captured.input?.data?.byteLength > (4 << 20)) await new Promise(r => setTimeout(r, 0));
    await normalizeCaptured(captured, codec);
    if (!journal && codec.qualityIntent !== undefined && features === undefined && target === undefined && lowIntentEligible(captured.input))
      settledFacts.set(captured.input.data, lowIntentFacts(captured.input));
    await admitRequiredStill(captured.input);
    const early = screenFirst(captured.input), paged = early && await page(captured.input, codec);
    if (paged) return paged;
    captured.codec = await settle(captured.input);
    const late = !early && await page(captured.input, captured.codec);
    if (late) return late;
  }
  await normalizeCaptured(captured, captured.codec);
  const {data, width, height, ...source} = captured.input;
  check(hooks.signal);
  let settings = {...source, ...captured.codec};
  if (settings.quality === 100) resultFacts(options, {kept: 'pixels', measurements: []});
  else if (predictedFacts(settings)) resultFacts(options, predictedFacts(settings));
  const featured = captured.features !== undefined || source.orientation !== undefined || source.extraChannels !== undefined;
  const holdsSix = codec.effort > MEASURED_EFFORT && codec.effort <= 10 && width * height < SMALL_LADDER &&
    !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
    !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true);
  if ((codec.effort === MEASURED_EFFORT || holdsSix) && settings.quality < 100 && codec.qualityIntent >= 0.95 && fit === undefined && !featured &&
      captured.target === undefined) {
    const fifth = await journaled(journal, 'fifth-start', async () => {
      const fifthCodec = {...codec, effort: MEASURED_EFFORT - 1};
      const readFifth = reader.read(fifthCodec, captured.input, {jpeg, floorLater: true, fifthStart: true});
      return (readFifth ?? (reader.pending() ? await reader.project(fifthCodec, captured.input, {jpeg, floorLater: true}) : null))?.quality ?? null;
    });
    if (fifth !== null && fifth < settings.quality) {
      if (codec.effort === MEASURED_EFFORT) { captured.codec = {...captured.codec, quality: fifth}; settings = {...settings, quality: fifth}; }
      else { captured.codec = {...captured.codec, sixQuality: fifth}; settings = {...settings, sixQuality: fifth}; }
    }
  }
  if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) && captured.target !== undefined) {
    if (featured)
      throw fail('JXL_INPUT', 'measured fidelity: no orientation, extraChannels or features');
    if (width * height > WHOLE) return bandedScore({width, height, read: (y, rows) => ({...source, data: data.subarray(y * width * 4, (y + rows) * width * 4), width, height: rows})},
      () => captured.codec, captured.target, hooks, webgpu, options);
    if (!hooks.journal && width * height <= WHOLE &&
        pagePicture(data, width, height, {...source, ...settings, quality: 90}) && !screenPhotoRegions(data, width, height, true).length) {
      const bytes = await encodePicture({data, width, height, ...source}, exactCodec(settings), {signal: hooks.signal}, helpers, webgpu);
      resultFacts(options, {kept: 'pixels', measurements: []});
      return bytes;
    }
    const answer = await scoreTarget(data, width, height, source, settings, captured.target, hooks, webgpu);
    resultFacts(options, answer.facts);
    return answer.bytes;
  }
  if (featured) {
    if (settings.quality === 100 || !(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) throw fail('JXL_UNSUPPORTED', FEATURED);
    await acceleration(webgpu, 0, 0, settings.effort, 'codestream features');
    const coded = (typeof __RAPIER_JXL_STILL__ !== 'undefined' && __RAPIER_JXL_STILL__ === true) ? data : await upsampledSamples(captured.input, captured.features, hooks);
    const measured = (typeof __RAPIER_JXL_STILL__ !== 'undefined' && __RAPIER_JXL_STILL__ === true) ? null : await measuredFeatures(captured.input, captured.features, settings, codec.qualityIntent, hooks, coded);
    if (measured) { resultFacts(options, {kept: 'lossy', measurements: measured.measurements}); return measured.bytes; }
    const rawSteps = (typeof __RAPIER_JXL_STILL__ !== 'undefined' && __RAPIER_JXL_STILL__ === true)
      ? encodeStillPhotoSteps(coded, width, height, settings)
      : encodePhotoSteps(coded, width, height, {...settings, ...captured.features});
    const steps = settings.progressive && !captured.features?.progressive ? withProgressive(true, rawSteps, settings.effort) : rawSteps;
    return drain(steps, hooks);
  }
  if (needsBands(width, height, settings, data)) {
    const book = bandBook(captured.codec, codec.qualityIntent, {width, height});
    const exactTenRows = settings.effort >= 10 && settings.quality === 100 && width * height > WHOLE
      ? Math.max(bandRows(width), Math.min(1024, Math.floor(8388608 / width / 64) * 64 || 1024)) : undefined;
    const bandCodec = exactTenRows ? {...captured.codec, largeBand: true} : captured.codec;
    const bytes = await encodeBands({width, height, ...(exactTenRows && {bandRows: exactTenRows}), read: book.read((y, rows) => ({...source, data: data.subarray(y * width * 4, (y + rows) * width * 4), width, height: rows}))},
      (band, bandHooks) => encodePicture(band, bandCodec, {...bandHooks, banded: true}, helpers, deviceSetting(captured.codec, webgpu), book.intent, book.selected(band)),
      (band, target) => book.recode(band, target, (quality, exact) => recodeBand(band, {...captured.codec, quality}, {...target, exact}, HDR, ...bandCoders(captured.codec)), hooks.signal), drain, hooks);
    const record = book.record();
    if (record) resultFacts(options, record);
    return bytes;
  }
  const small = (codec.effort === MEASURED_EFFORT || codec.effort === STILL_MEASURED_EFFORT) && width * height <= LOW_MEASURED_PIXELS;
  const seedShips = !(small && hooks.lexer);
  const routed = seedShips ? hooks : {...hooks, lexer: null, onLexerEvaluated: undefined};
  let sampledDecline = false;
  if (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
      !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) &&
      codec.effort === MEASURED_EFFORT && width * height > LOW_MEASURED_PIXELS && seedShips && hooks.lexer && fit === undefined &&
      !featured && captured.target === undefined && settings.quality < 100 && codec.qualityIntent !== undefined &&
      (source.space ?? 'srgb') === 'srgb' && !source.transform && data instanceof Uint8Array && data.length === width * height * 4) {
    sampledDecline = await journaled(journal, 'sampled-decline', () =>
      declineSampledSeed(data, width, height, settings.quality,
        planGate(hooks.lexer, data, width, height, settings.quality, codec.qualityIntent, MEASURED_EFFORT).plan));
    if (width * height > 2097152) { dropTransientPools(); shrinkSharedKernels(); }
  }
  return once(captured.input, () => codedPicture(captured, settings, sampledDecline ? {...hooks, lexer: null} : routed, fit, helpers, webgpu, codec, options, unlettered));
  });
}

const BAND_MARGIN = [[50, 0.3], [70, 0.1], [80, 0.05], [90, 0]];
function bandTarget({ssimulacra2: score}) {
  const i = BAND_MARGIN.findIndex(([at]) => at >= score);
  const margin = i === 0 ? BAND_MARGIN[0][1] : i < 0 ? BAND_MARGIN[BAND_MARGIN.length - 1][1]
    : BAND_MARGIN[i - 1][1] + (BAND_MARGIN[i][1] - BAND_MARGIN[i - 1][1]) * (score - BAND_MARGIN[i - 1][0]) / (BAND_MARGIN[i][0] - BAND_MARGIN[i - 1][0]);
  return {ssimulacra2: Math.min(100, score + margin)};
}
async function bandedScore({width, height, read}, settings, target, hooks, webgpu, options, run) {
  const positions = new WeakMap(), facts = new Map(), aim = bandTarget(target);
  const source = {width, height, read: async (y, rows) => {
    const band = await read(y, rows); positions.set(band, y); return band;
  }};
  const replacementHooks = {...hooks, onProgress: undefined};
  const code = (band, coded, shared, quality, bandHooks = replacementHooks) =>
    drain(recodeBand(band, {...coded, quality}, shared, HDR, ...bandCoders(coded)), bandHooks);
  const exactBand = async (band, shared, bandHooks = replacementHooks) => {
    const bytes = await code(band, await settings(band), {...shared, xyb: false, exact: true}, 100, bandHooks);
    facts.set(positions.get(band), {kept: 'pixels', measurements: []}); return bytes;
  };
  const restart = {}, needExact = shared => { exactShape = {...shared, xyb: false, exact: true}; throw restart; };
  let exactShape;
  const recode = async function* (band, shared) {
    if (shared.exact || aim.ssimulacra2 === 100 || facts.get(positions.get(band))?.kept === 'pixels') {
      if (shared.xyb) needExact(shared);
      return await exactBand(band, shared);
    }
    const {data, width: w, height: h} = band, coded = await settings(band);
    const samples = data.subarray(0, data.length);
    const plan = memoryPlan(w * h, {width: w, height: h, inputBytes: data.buffer.byteLength});
    let metric = wholeRebuildMeasure(samples, w, h, {space: 'srgb'}, hooks.signal, plan), failed = false;
    const close = () => { const held = metric; metric = null; held?.destroy(); };
    const exact = async onProgress => {
      close();
      if (shared.xyb) needExact(shared);
      return code(band, coded, {...shared, exact: true}, 100, {...replacementHooks, onProgress});
    };
    const probe = async (quality, onProgress) => {
      const seen = new WeakMap();
      const bytes = await withAnnounced(() => code(band, coded, shared, quality, {...replacementHooks, onProgress}),
        (file, picture) => { seen.set(file, picture); });
      const picture = seen.get(bytes);
      if (!picture) throw fail('JXL_INTERNAL', 'banded-score:result');
      let scores = metric.measure(picture, {ssimulacra2: true, butteraugli: false});
      if (typeof scores?.next === 'function') scores = await drain(scores, {signal: hooks.signal});
      return {quality, bytes, scores: {ssimulacra2: scores.ssimulacra2 - explicitShownMargin(scores.ssimulacra2, w, h)}};
    };
    try {
      const answer = await measuredFileSearch(aim, probe, null, {...replacementHooks, exact, domain: 'encoder-reconstruction'});
      facts.set(positions.get(band), {kept: answer.exact ? 'pixels' : 'lossy', measurements: answer.measurements});
      return answer.bytes;
    } catch (error) { failed = true; throw error; }
    finally { try { close(); } catch (error) { if (!failed) throw error; } }
  };
  let bytes;
  try {
    bytes = await encodeBands(source, async (band, bandHooks) => {
      const {data, width: w, height: h, ...description} = band, coded = await settings(band);
      const answer = await scoreTarget(data, w, h, description, {...description, ...coded}, aim, bandHooks, webgpu);
      facts.set(positions.get(band), answer.facts); return answer.bytes;
    }, recode, drain, hooks, run);
  } catch (error) {
    if (error !== restart) throw error;
    facts.clear();
    bytes = await encodeBands(source, (band, bandHooks) => exactBand(band, exactShape, bandHooks),
      async function* (band, shared) { return await exactBand(band, shared); }, drain, hooks, run);
  }
  const kept = [...facts.values()];
  resultFacts(options, {kept: kept.every(fact => fact.kept === 'pixels') ? 'pixels' : 'lossy', measurements: kept.flatMap(fact => fact.measurements)});
  return bytes;
}

async function codedPicture(captured, settings, hooks, fit, helpers, webgpu, codec, options, unlettered) {
  if (screenFlatShortCircuit() && settings.quality < 100 && settings.effort >= MEASURED_EFFORT && !fit &&
      codec.qualityIntent >= 0.9 && settings.lowIntent === undefined &&
      (settings.colorSpace ?? 'srgb') === 'srgb' && namedColour(settings) &&
      captured.input.extraChannels === undefined && captured.input.orientation === undefined) {
    const {data, width, height} = captured.input, pixels = width * height;
    if ((screenLike(data, width, height) || Math.min(width, height) < 32 && lettersFound(data, width, height)) &&
        !screenPhotoRegions(data, width, height).length && !softPicture(data, width, height)) {
      const isScr = screenLike(data, width, height), shape = inspectPixels(data, width, height);
      if (shape.palette && (isScr || flatSamples(data, width, height) >= 64) && (!shape.alpha || pixels <= 262144)) {
        const exact = await encodePicture(captured.input, exactCodec(captured.codec), hooks, helpers, false);
        resultFacts(options, {kept: 'pixels', measurements: []});
        return exact;
      }
      if (!shape.alpha && (pixels <= 262144 || flatSamples(data, width, height) >= 192)) {
        const cap = await runCaptureComplete({data, width, height, colorSpace: 'srgb'}, {fidelity: 'exact', effort: 3}, {signal: hooks.signal});
        if (cap.length * 8 <= pixels * 0.4) {
          const exact = await encodePicture(captured.input, exactCodec(captured.codec), hooks, helpers, false);
          resultFacts(options, {kept: 'pixels', measurements: []});
          return exact.length < cap.length ? exact : cap;
        }
      }
    }
  }
  const bytes = await encodePicture(captured.input, captured.codec, {...hooks, fit}, helpers, deviceSetting(captured.codec, webgpu), codec.qualityIntent,
    facts => resultFacts(options, facts));
  if (settings.quality < 100 && (screenFlatShortCircuit() ? exactAnswer(bytes) : captureExact(bytes))) {
    resultFacts(options, {kept: 'pixels', measurements: []});
    if (settings.effort >= MEASURED_EFFORT) {
      const exactEffort = settings.effort === 9 && e9EarnsOn() && !fit && captured.input.extraChannels === undefined &&
        e9SkipSmallHighQ(captured.input.width, captured.input.height, codec.qualityIntent) &&
        !inspectPixels(captured.input.data, captured.input.width, captured.input.height).alpha ? 8 : settings.effort;
      const exactCfg = exactEffort === captured.codec.effort ? captured.codec : {...captured.codec, effort: exactEffort};
      const exact = await encodePicture(captured.input, exactCodec(exactCfg), hooks, helpers, false);
      if (exact.length < bytes.length) return unlettered(captured.input, exact, false, exactCfg);
    }
    return settings.lowIntent !== undefined ? bytes : unlettered(captured.input, bytes, false, captured.codec);
  }
  if (settings.quality === 100) return unlettered(captured.input, bytes, false, captured.codec);
  const exact = await smallExactBeside(bytes, captured.input, settings.effort, exactCandidate(captured.input, runCaptureComplete,
    effort => encodePicture(captured.input, exactCodec({...captured.codec, effort}), hooks, helpers, false), hooks));
  if (exact) { resultFacts(options, {kept: 'pixels', measurements: []}); return exact; }
  return bytes;
}



const bandCoders = codec => [codec.effort >= 6 ? photoAnsSteps : undefined, codec.effort >= 8 ? searchV6 : undefined];

function bandBook(settings, intent, picture) {
  const rows = new WeakMap(), facts = new Map(), recoded = new Map();
  const measuring = settings.effort >= STILL_MEASURED_EFFORT && settings.quality < 100 && intent !== undefined;
  const floor = measuring ? keptFloor(intent, picture) : undefined;
  const tag = y => band => { rows.set(band, y); return band; };
  return {
    intent,
    read: read => (y, count) => { const band = read(y, count); return typeof band?.then === 'function' ? band.then(tag(y)) : tag(y)(band); },
    selected: band => fact => { facts.set(rows.get(band), fact); },
    *recode(band, target, codeAt, signal) {
      const y = rows.get(band);
      if (!measuring || target.exact || settings.quality >= 100) {
        recoded.set(y, measuring && target.exact ? [] : null);
        return yield* codeAt(settings.quality, target.exact);
      }
      const q = settings.quality;
      for (const quality of [q, q + (100 - q) / 2, q + (100 - q) * 0.8, 99.99]) {
        const shown = smallestShown(), bytes = yield* watchedSteps(codeAt(quality, false), shown.seen, shown.composed), image = shown.of(bytes);
        const look = image ? yield* keptLookSteps(band, image, signal) : null;
        if (look === null) { recoded.set(y, null); return bytes; }
        if (look >= floor) { recoded.set(y, [{...keptMetric(band), score: look, floor, domain: 'encoder-reconstruction'}]); return bytes; }
        if (quality === 99.99) {
          if (!target.xyb) { recoded.set(y, []); return yield* codeAt(settings.quality, true); }
          recoded.set(y, [{...keptMetric(band), score: look, domain: 'encoder-reconstruction'}]); return bytes;
        }
      }
    },
    record() {
      if (!facts.size) return null;
      const read = [...facts.values()].flatMap(fact => fact.measurements ?? []), stated = read.find(m => m.floor !== undefined)?.floor ?? floor;
      const shown = [...facts].flatMap(([y, fact]) => !recoded.has(y) ? fact.measurements ?? [] : recoded.get(y)
        ?? (settings.quality < 100 && stated !== undefined ? [{metric: 'ssimulacra2', domain: 'predicted', floor: stated}] : []));
      const exactAgain = y => !recoded.has(y) || settings.quality >= 100 || measuring && recoded.get(y)?.length === 0;
      return {kept: [...facts].every(([y, fact]) => fact.kept === 'pixels' && exactAgain(y)) ? 'pixels' : 'lossy', measurements: shown};
    },
  };
}

async function encodePicture(picture, codec, hooks, helpers, webgpu, intent, selected, route = intent) {
  const run = (coding, runHooks, report, pool = helpers, asked = route ?? undefined, shown = null) =>
    deviceAgain(webgpu, gpu => encodeWith(picture, coding, runHooks, pool, gpu, asked, report, shown));
  const eightBit = picture.data instanceof Uint8Array || picture.data instanceof Uint8ClampedArray;
  const measuring = (codec.effort >= MEASURED_EFFORT || codec.effort >= STILL_MEASURED_EFFORT && eightBit) && codec.quality < 100 && intent !== undefined && !hooks.fit && !hooks.measureScreen;
  if (!measuring) return takesLowScreen(picture, codec, hooks, intent) ? lowScreenPicture(picture, codec, hooks, helpers, intent, selected, run)
    : takesSmallPhoto(picture, codec, hooks, intent) ? lowSmallPhoto(picture, codec, hooks, helpers, intent, selected, run)
    : takesAlphaPhoto(picture, codec, hooks, intent) ? lowAlphaPhoto(picture, codec, hooks, helpers, intent, selected, run) : run(codec, hooks, selected);
  let facts = null;
  const read = bytes => facts ? facts.kept !== 'lossy' || facts.measurements?.some(m => (m.metric === 'ssimulacra2' ||
    (typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && (m.metric === 'unified-jod' || m.metric === 'unified-look')) && Number.isFinite(m.score)) : exactAnswer(bytes);
  const onSelected = route === null ? undefined : found => { facts = found; };
  let bytes, image = null;
  if (helpers) ({bytes, image} = await keptShown(pool => run(codec, hooks, onSelected, pool), helpers, read));
  else {
    const shown = smallestShown();
    bytes = await run(codec, hooks, onSelected, null, undefined, shown);
    image = read(bytes) ? (shown.of(null), null) : shown.of(bytes);
  }
  if (read(bytes)) { selected?.(facts ?? {kept: 'pixels', measurements: []}); return bytes; }
  if (route === null) {
    const {image: own, frames} = readStill(bytes);
    if (!own.xyb && frames.length > 1) { selected?.({kept: 'pixels', measurements: []}); return bytes; }
  }
  const floor = keptFloor(intent, picture);
  const look = image ? await keptLook(picture, image, hooks.signal) : null;
  if (look !== null && look >= floor) {
    selected?.({...facts, kept: 'lossy', measurements: [{...keptMetric(picture), score: look, floor, domain: 'encoder-reconstruction'}]});
    return bytes;
  }
  let reached = 0;
  const report = hooks.onProgress, onProgress = report && (fraction => { if (fraction > reached) report(reached = fraction); });
  return run({...codec, quality: intent * 100, lowIntent: intent}, {...hooks, measureScreen: true, ...(report && {onProgress})}, selected, helpers, intent);
}

async function encodeWith({data, width, height, ...source}, codec, hooks, helpers, webgpu, intent, selected, shown = null) {
  shown?.of(null);
  const settings = {...source, ...codec}, lossy = settings.quality < 100;
  check(hooks.signal);
  const target = stillPhotoTargetSteps(data, width, height, settings, {intent, signal: hooks.signal, selected, maxPixels: hooks.maxPixels, fit: hooks.fit, screen: hooks.measureScreen, banded: hooks.banded === true, rapier: hooks.rapier === true,
    lexer: hooks.lexer, onLexerEvaluated: hooks.onLexerEvaluated,
    exact: (effort = 5, limit) => effortJob(data, width, height, {...settings, quality: 100, effort}, false,
      undefined, undefined, undefined, limit > 0 ? {...DEEP, limit} : DEEP, HDR)});
  const bandBytes = target ? scoreBandBytes(width, height) : undefined, geometry = target ? scoreBandGeometry(width, height) : undefined;
  const helperFloor = !lossy && settings.effort === 10 ? EFFORT_TEN_HELPERS : undefined;
  const retiring = helpers?.stage?.(width * height, bandBytes, geometry, helperFloor);
  if (retiring) await retiring;
  const exactTen = !lossy && settings.effort === EXACT_GPU_EFFORT, eight = data instanceof Uint8Array || data instanceof Uint8ClampedArray;
  let cellsRoute = false;
  const gpu = await acceleration(webgpu, width, height, lossy || exactTen ? settings.effort : 0, exactTen && eight ? 'still' : describedRoute(data, settings), hooks.ran, hooks.signal, exactTen, () => cellsRoute);
  check(hooks.signal);
  const read = lossy && intent !== undefined && !hooks.fit;
  const found5 = read && settings.effort === STILL_MEASURED_EFFORT && !target?.measured &&
    !(Number.isFinite(settings.measuredScore) && settings.measuredScore >= settings.measuredFloor) ? letteredFound({data, width, height, ...source}, settings) : null;
  const measured = !!target && (settings.effort >= MEASURED_EFFORT || target.measured === true) || !!found5;
  const found = found5 ?? (read && measured ? letteredFound({data, width, height, ...source}, settings) : null);
  cellsRoute = !found && !!target && lossy && !hooks.fit && settings.effort >= 7 && (settings.colorSpace ?? 'srgb') === 'srgb' && width >= 8 && height >= 8;
  const lowRoute = !measured ? await stillWholeLowRoute({data, width, height, ...source}, settings, {intent, target, read, lossy, hooks, selected,
    exact: () => settings.effort === 1 ? coreSteps(data, width, height, exactCodec(settings), HDR)
      : effortJob(data, width, height, exactCodec(settings), false, undefined, undefined, undefined, DEEP, HDR)}) : null;
  const lettered = found ? (function* () {
    if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) && settings.effort === STILL_MEASURED_EFFORT) {
      const e5Shown = smallestShown();
      const e5Bytes = yield* watchedSteps((function* () {
        const s = letteredSteps({data, width, height, ...source}, settings, intent, () => (function* () { return null; })(), null);
        return s ? yield* s : null;
      })(), e5Shown.seen, e5Shown.composed);
      const e5Img = e5Bytes ? e5Shown.of(e5Bytes) : (e5Shown.of(null), null);
      if (e5Img) {
        const floor = keptFloor(intent, {width, height}), look = yield* keptLookSteps({data, width, height, ...source}, e5Img, hooks.signal);
        if (look !== null && look >= floor && e5Bytes.length * 8 <= 4 * width * height) {
          selected?.({kept: 'lossy', measurements: [{...keptMetric({data}), score: look, floor, domain: 'encoder-reconstruction'}]});
          return e5Bytes;
        }
      }
    }
    const landed = yield* spannedSteps(landedLetteredSteps({data, width, height}, found, settings, intent, hooks.signal), 0, 0.85);
    const ownDeep = landed && settings.effort === STILL_MEASURED_EFFORT ? {...DEEP, limit: landed.bytes.length + 1} : DEEP;
    const own = yield* spannedSteps(effortJob(data, width, height, {...settings, quality: 100, effort: 5}, false, undefined, undefined, undefined, ownDeep, HDR), 0.85, 1, true);
    if (!landed || own && own.length <= landed.bytes.length) { selected?.({kept: 'pixels', measurements: []}); return own; }
    selected?.({kept: 'lossy', measurements: landed.measurements});
    return landed.bytes;
  })() : lowRoute?.lettered ?? null;
  const low = lettered ? null : target ?? lowRoute?.low ?? null;
  const coded = lettered ?? low ?? (settings.effort === 1 ? coreSteps(data, width, height, settings, selected ? {...HDR, report: selected} : HDR)
    : effortJob(data, width, height, settings, !!gpu, undefined, lossy && settings.effort >= 8 ? searchV6 : undefined,
        lossy && settings.effort >= 6 ? photoAnsSteps : undefined, DEEP, selected ? {...HDR, report: selected} : HDR));
  const baseSteps = lowRoute ? lowRoute.wrap(coded) : coded;
  const rawSteps = settings.progressive ? withProgressive(true, baseSteps, settings.effort) : baseSteps;
  const steps = shown && !(selected && measured) ? watchedSteps(rawSteps, shown.seen, shown.composed) : rawSteps;
  if (helpers?.pool && !lettered && (low || settings.effort !== 1) && width * height >= (helperFloor ?? HELPER_PIXELS)) {
    if (target) await Promise.all([prepareRebuildKernels(), compileJpegKernels(), ...((typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) ? [prepareMeter()] : [])]);
    else if (exactTen && eight) await compileJpegKernels();
  }
  return helpers && !lettered && (low || settings.effort !== 1) ? driveSteps(steps, hooks, gpu, width * height, helpers,
    low && !target ? null : parallelJob, target ? 'score-band' : null, bandBytes, geometry, helperFloor) : drain(steps, hooks, gpu);
}

function borrowStillShared(data) {
  if (typeof SharedArrayBuffer !== 'function' || globalThis.crossOriginIsolated === false) return null;
  let copy;
  try { copy = new Uint8Array(new SharedArrayBuffer(data.length)); } catch { return null; }
  copy.set(data);
  return copy;
}

async function stillSplitHere(rawRead, plainRead, direct, directCodec, codec, helpers, options, maxPixels, budget) {
  const {data, width, height} = plainRead;
  const copy = !helpers.owned ? borrowStillShared(data) : null;
  const snap = helpers.owned ? {input: rawRead, codec} : copy
    ? own({input: {...rawRead, data: new Uint8Array(0)}, codec}, maxPixels, budget)
    : own({input: rawRead, codec}, maxPixels, budget);
  if (copy) snap.input.data = copy;
  moveFloorStrips(data, snap.input.data);
  resultReference(options, snap.input);
  const directHooks = {signal: options.signal ?? new AbortController().signal, maxPixels, onProgress: progressOf(options.onProgress, options.signal)};
  const retiring = helpers?.stage?.(width * height, undefined, undefined);
  if (retiring) await retiring;
  await Promise.all([kernelsReady(), compileJpegKernels()]);
  check(directHooks.signal);
  v6Trace('still: split at once');
  const bytes = await drain(stillSplitAsk(snap.input.data, width, height, direct), {...directHooks, split: helpers.split});
  if (bytes) {
    if (predictedFacts(directCodec)) resultFacts(options, predictedFacts(directCodec));
    return {bytes};
  }
  check(directHooks.signal);
  v6Trace('still: no split, the full route');
  if (copy) {
    const plainBuf = new Uint8Array(copy.length);
    plainBuf.set(copy);
    moveFloorStrips(copy, plainBuf);
    snap.input = {...snap.input, data: plainBuf};
  }
  return {bytes: null, owned: {input: snap.input, features: undefined}};
}
function* stillSplitAsk(data, width, height, {quality, gaborish, lowIntent, effort, lowFilteredQuality, lowFilteredOther, lowBoth, lowHighQ}) {
  if (lowIntent !== undefined) return (yield {split: {pixels: width * height,
    run: (helpers, options) => encodeLowSplit(data, width, height, quality, effort, helpers, {...options, smooth: smoothDecides({effort, quality}) && smoothPhoto(data, width, height), lowFilteredQuality, lowFilteredOther, lowBoth, ...(lowHighQ && {lowHighQ})})}}) ?? null;
  return (yield {split: {pixels: width * height, run: (helpers, options) =>
    encodeSplit(data, width, height, quality, helpers, {...options, gaborish, screen: false, opaque: true})}}) ?? null;
}
function stillDirectRoute(read, rawCodec, maxPixels) {
  if (typeof document !== 'undefined' || !kernelHooks.gabBand || !kernelHooks.acGroup) return null;
  const {data, width, height, ...source} = read.input, settings = {...source, ...read.codec};
  if (settings.progressive || source.orientation !== undefined || source.extraChannels !== undefined || settings.photo === false || !(settings.effort >= 1 && settings.effort <= 3)) return null;
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || !splitRoute(width, height)) return null;
  if (rawCodec.qualityIntent !== undefined && width * height <= 16384) return null;
  let quality;
  try {
    const admitted = admitOptions(settings);
    if (admitted.quality >= 100 || admitted.colorSpace !== 'srgb') return null;
    admitPhotoFilter(settings); admitPixels(data, width, height);
    const samples = admitSampleFormat(data, settings);
    if (samples.iccSpace || !samples.native8) return null;
    quality = admitted.quality;
  } catch { return null; }
  if (measure(read, maxPixels) > DEFAULT_INPUT_BYTES) return null;
  for (let p = 0, step = Math.max(1, Math.floor(width * height / 16384)); p < width * height; p += step) if (data[p * 4 + 3] !== 255) return null;
  const known = knownIntentFacts(data, width, height);
  if (known && !known.alpha) {
    if (known.paletteSlots !== null || !(known.shorterSide >= 128 ? known.preferXYB : preferXYB(data, width, height)) || known.screenLike) return null;
  } else {
    const shape = inspectPixels(data, width, height, {opacity: false});
    if (shape.palette || shape.alpha || !preferXYB(data, width, height) || screenLike(data, width, height)) return null;
  }
  if (textFloorEligible(data, width, height, settings, {screenLike: false})) return null;
  if (rawCodec.qualityIntent !== undefined && letteredFound(read.input, settings)) return null;
  return {quality, gaborish: settings.effort === 3, effort: settings.effort, lowIntent: settings.lowIntent, lowFilteredQuality: settings.lowFilteredQuality, lowFilteredOther: settings.lowFilteredOther, lowBoth: settings.lowBoth, ...(settings.lowHighQ && {lowHighQ: settings.lowHighQ})};
}

async function regioned(run, input, options, helpers) {
  const {region, options: rest} = takeFirstRegion(options);
  let v = input; input = null;
  const pending = run(v, rest, helpers, region);
  v = null;
  return orderRegion(await pending, region);
}
