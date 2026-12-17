import './engines.mjs';
import {serveMeter} from '../photo-look-strip-serve.mjs';
import {smallExactBeside, exactCandidate} from './exact-cap.mjs';
import {resultOperation, resultReference, resultFacts, RESULT_REFERENCE} from './result-operation.mjs';
import {JOURNAL, JOURNAL_FILE, journaled, journalFact, JOIN} from '../step-journal.mjs';
import {verbSteps, STEPS, journalPixels} from './verb-steps.mjs';
import {effortJob} from '../effort-job.mjs';
import {readPNG16} from '../source.mjs';
import {journalPNG} from './journal-png.mjs';
import {withRenderingIntent} from './header-intent.mjs';
import {namedPicture} from './result-reference.mjs';
import {orientSamples} from '../sample-transforms.mjs';
import {coreSteps} from './instant.mjs';
import {HDR} from '../photo-hdr.mjs';
import {check, fail, declared, callers, progressOf, dimensions, isBlob} from './primitives.mjs';
import {drainPlain as drain} from './drain.mjs';
import {callOptions} from './encode-options.mjs';
import {uploadOptions} from './upload-options.mjs';
import {ordinaryStillReader, predictedFacts} from './ordinary-still-policy.mjs';
import {remember} from '../call-memo.mjs';
import {lowPhotoSteps, lowPhotoRoute, encodeLowSplit, makeLowUpload, finishLowUpload, closeLowUpload, smoothPhoto, smoothDecides} from './low-photo.mjs';
import {lowIntentFacts, knownIntentFacts, settledFacts, settledWideFacts, lowIntentEligible, lowIntentWideEligible} from './low-intent-quality.mjs';
import {settleScans} from './settle-scans.mjs';
import {preparationUpload} from './preparation-upload.mjs';
import {withVariantsHelpers} from './preparation-with.mjs';
import {fitOptions, variantsOptions} from './preparation-options.mjs';
import {DRIVE} from './drive.mjs';
import {image, pixels} from './input.mjs';
import {jpegPixels} from './jpeg-pixels.mjs';
import {JPEG_SOURCE, jpegSource, chooseJpeg} from './jpeg-choice.mjs';
import {inspectPhone} from './phone-container.mjs';
import {own, measure, HANDED, DEFAULT_INPUT_BYTES} from './ownership.mjs';
import {arenaLeased, withArenaLease} from '../call-scope.mjs';
import {CAPTURE_PROTECTION} from '../capture-protection.mjs';
import {encodeBands, WHOLE} from './bands.mjs';
import {recodeBand} from './band-recode.mjs';
import {isRowSource, admitRows, readBand} from './rows.mjs';
import {kernelHooks} from '../kernel-hooks.mjs';
import {admitOptions, admitPixels, admitStillFrames} from '../admit.mjs';
import {admitSampleFormat} from '../admit-samples.mjs';
import {exactSignal, signalSpace} from '../color-signal.mjs';
import {isFastLosslessPhoto, encodeFastLossless} from '../fast-lossless.mjs';
import {headerOf} from '../icc-write.mjs';
import {kernelsSupported} from '../kernel-runtime.mjs';
import {hasWasmModule} from '../wasm-modules.mjs';
import {admitSmallHost} from '../memory-device.mjs';
import {admitPhotoFilter} from '../photo-job.mjs';
import {inspectPixels} from '../lossless.mjs';
import {preferXYB} from '../photo-xyb.mjs';
import {screenLike} from '../screen.mjs';
import {takesLowScreen, lowScreenPicture, takesSmallPhoto, lowSmallPhoto} from './kept-look.mjs';
import {photoSplitBands, splitSteps, splitEnd, splitHasAlpha, splitRoute, encodeSplit, moveFloorStrips} from '../photo-split.mjs';
import {v6Trace, singleGroup, smallPictures} from '../photo-v6-settings.mjs';
import {traced, tracing} from '../stage-trace.mjs';
import {isPlainRecord} from './records.mjs';
import {isDecoded, fromDecoded} from './describe.mjs';
import {kernelsReady} from './kernels-ready.mjs';
import {captureWith} from './capture-core.mjs';
import {imageResult} from './result.mjs';
import {admitCapturePhoto, captureRectangles} from './capture-photo-options.mjs';
import {lowCaptureRunner, prepareCapturePhoto} from './capture-photo-runner.mjs';
import {pagePicture, pageFile, exactCodec, unletteredFile, letteredSteps, letteredFound, lettersRead} from './page-route.mjs';
import {captureExact} from '../capture-codec.mjs';
import {textFloorEligible, textFloorSteps} from '../text-floor.mjs';
import {withProgressive} from '../coefficient-ans.mjs';
import {CAPTURE_UPLOAD, carriedBy} from './capture-levels.mjs';
const carried = carriedBy('rapier-jxl/upload', CAPTURE_UPLOAD);
const runCapture = lowCaptureRunner();
const capture = captureWith(null,{admit:options => admitCapturePhoto(options,carried),rectangles:captureRectangles,run:runCapture},imageResult), prepareCapture = () => prepareCapturePhoto().catch(error => { throw declared(error); });
import {compileCaptureKernels} from '../capture-codec.mjs';
export {wasmOnlySupported as supported} from './capture-support.mjs';
export {setDecoder as configureDecoder} from '../decoder-setting.mjs';

const FULL = 'jpegxl/rapier';

const WARM_UPLOADS = 8;
let prepared;
function warmUpload() {
  const width = 256, height = 192, data = new Uint8Array(width * height * 4);
  for (let i = 0, state = 1; i < width * height; i++) {
    state = Math.imul(state, 1664525) + 1013904223 | 0;
    const x = i % width, y = i / width | 0, v = 90 + (x + 2 * y >> 3) + (state >>> 28);
    data[4 * i] = v + (x >> 3); data[4 * i + 1] = v; data[4 * i + 2] = v - (y >> 3); data[4 * i + 3] = 255;
  }
  return encodeHere({data, width, height}, {fidelity: {quality: 82}, effort: 3});
}
function prepare(operation = 'encode') {
  if (operation === 'capture') return prepareCapture();
  if (operation !== 'encode') return Promise.reject(fail('JXL_OPTIONS', 'operation: encode or capture'));
  return prepared ||= (async () => { await kernelsReady(); await compileCaptureKernels(); if (typeof document === 'undefined') for (let i = 0; i < WARM_UPLOADS; i++) await warmUpload(); })()
    .catch(error => { prepared = undefined; throw declared(error); });
}
prepare.operations = ['encode', 'capture'];

const encodeBytes = (input, options) => encodeHere(input, options).catch(error => { throw declared(error); });
encodeBytes[DRIVE] = (input, options, helpers) => encodeHere(input, options, helpers).catch(error => { throw declared(error); });
const encode = resultOperation(encodeBytes);
const {fit, variants} = preparationUpload(encodeBytes, {jpegPixels, deep: async () => ({readSource: readPNG16, orient: orientSamples})});
const TAKEN = ['fidelity', 'effort', 'progressive', 'jpeg', 'gainMap', 'readAs', 'maxPixels'];
Object.defineProperty(encode, STEPS, {value: verbSteps('encode:rapier-jxl/upload', encode, {taken: TAKEN, admit: options => { uploadOptions(options); }, rows: true, files: true})});
Object.defineProperty(fit, STEPS, {value: verbSteps('fit:rapier-jxl/upload', fit, {taken: ['maxBytes', ...TAKEN], admit: options => { fitOptions(options, uploadOptions); }, rows: true, files: true})});
Object.defineProperty(variants, STEPS, {value: verbSteps('variants:rapier-jxl/upload', variants, {taken: ['outputs', ...TAKEN], admit: options => { variantsOptions(options, uploadOptions); }})});
async function encodeHere(input, given = {}, helpers = null) {
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw fail('JXL_OPTIONS', 'options: object');
  const journal = given[JOURNAL], original = given[JPEG_SOURCE];
  const options = journal === undefined && original === undefined ? given : (({[JOURNAL]: _journal, [JPEG_SOURCE]: _jpeg, ...rest}) => rest)(given);
  const {codec, hooks: {webgpu: _webgpu, maxPixels}} = callOptions(uploadOptions(options));
  const reader = ordinaryStillReader({signal: options.signal, maxPixels, isPage: pagePicture});
  const intended = {};
  const run = async (settings = options, jpeg) => withRenderingIntent(await encodeOwned(input, settings, helpers,
    codec, maxPixels, reader, journal, intended,
    original?.preserve === false || settings.readAs !== undefined ? undefined : jpeg), intended.intent, journal?.join);
  const source = jpegSource(input, original);
  try { return await (source ? chooseJpeg(source, codec, options,
    {signal: options.signal, maxPixels, journal, preserve: !codec.progressive && original?.preserve !== false,
      readsSource: original?.bytes === undefined}, run) : run()); }
  finally { reader.destroy(); }
}

async function encodeOwned(input, options, helpers, codec, maxPixels, reader, journal, intended = {}, jpeg) {
  const readAs = options.readAs;
  check(options.signal);
  if (journal !== undefined) { await kernelsReady(); check(options.signal); }
  let decoded = null;
  if (journal !== undefined && input?.[JOURNAL_FILE] !== undefined) {
    const file = input[JOURNAL_FILE];
    decoded = await withArenaLease(options.signal, () => journalPNG(file, readAs, maxPixels, journal));
    if (!decoded) input = new Blob([file.subarray(0, file.length)]);
  }
  if (isPlainRecord(input) && isDecoded(input)) input = fromDecoded(input);
  admitStillFrames(input);
  if (isRowSource(input)) {
    if (readAs !== undefined) throw fail('JXL_OPTIONS', 'readAs: not with row source');
    const source = admitRows(input, maxPixels), report = options.onProgress;
    if (typeof __RAPIER_JXL_SMALL_HOST__ === 'undefined' || __RAPIER_JXL_SMALL_HOST__ === true) admitSmallHost(source.width, source.height, codec.effort);
    source.description = own(source.description, maxPixels);
    resultReference(options, source);
    const hooks = {signal: options.signal ?? new AbortController().signal, maxPixels, onProgress: progressOf(report, options.signal), journal};
    const run = fn => withArenaLease(options.signal, fn);
    await kernelsReady();
    let exact = true;
    const settle = async band => {
      const settled = reader.read(codec, band) ?? await reader.project(codec, band);
      exact &&= settled.quality === 100; return settled;
    };
    const bytes = await encodeBands({width: source.width, height: source.height, read: (y, rows) => readBand(source, y, rows, hooks.signal)},
      async (band, bandHooks) => encodePicture(band, await settle(band), bandHooks, helpers), async function* (band, shared) {
        return yield* recodeBand(band, await settle(band), shared, HDR);
      }, drain, hooks, run);
    if (exact) resultFacts(options, {kept: 'pixels', measurements: []});
    return bytes;
  }
  if (isPlainRecord(input) && input.texture !== undefined && input.device !== undefined) throw fail('JXL_UNSUPPORTED', 'texture: use jpegxl/max');
  const blob = decoded !== null || isBlob(input);
  let borrowed = blob ? null : journal ? admitPicture(journalPixels(input, maxPixels)) : admitPicture(pixels(input, {readAs}, maxPixels, true));
  if (borrowed) {
    [borrowed, intended.intent] = namedPicture(options, borrowed, codec.quality < 100);
    if (typeof __RAPIER_JXL_SMALL_HOST__ === 'undefined' || __RAPIER_JXL_SMALL_HOST__ === true) admitSmallHost(borrowed.width, borrowed.height, codec.effort, !journal && (() => measure(borrowed, maxPixels, undefined, Math.max(DEFAULT_INPUT_BYTES, maxPixels * 16))));
  }
  if (!blob && !journal && codec.quality === 100 && codec.effort === 1 && codec.qualityIntent === undefined &&
      !codec.progressive && !arenaLeased() && !options[CAPTURE_PROTECTION] &&
      borrowed && (borrowed.data instanceof Uint8Array || borrowed.data instanceof Uint8ClampedArray) && !HANDED.has(borrowed.data) &&
      borrowed.width * borrowed.height <= WHOLE && kernelsSupported() &&
      (typeof document === 'undefined' || hasWasmModule('kernels'))) {
    const budget = Math.max(DEFAULT_INPUT_BYTES, maxPixels * 16);
    const need = measure(borrowed, maxPixels, undefined, budget);
    if (need <= budget && isFastLosslessPhoto(borrowed.data, borrowed.width, borrowed.height)) {
      const samples = admitSampleFormat(borrowed.data, {...borrowed, ...codec, fastICC: true});
      if (samples.bitDepth === 8 && !samples.exponentBits && samples.sampleFormat === 'uint' && (!samples.iccData || samples.iccSpace) &&
          (samples.native8 || exactSignal(samples) || samples.iccSpace || samples.colorData !== undefined)) {
        const space = samples.iccSpace ? samples.iccSpace : samples.native8 ? borrowed.colorSpace : signalSpace(samples);
        const headerBase = samples.colorData && !samples.iccSpace
          ? {colorData: samples.colorData, transferFunction: samples.transferFunction, intensityTarget: samples.intensityTarget, alphaPremultiplied: samples.alphaPremultiplied}
          : null;
        const fastBytes = await withArenaLease(options.signal, async () => encodeFastLossless(borrowed.data, borrowed.width, borrowed.height, {colorSpace: space, profileHeader: samples.iccSpace ? headerOf : undefined, headerBase}));
        if (fastBytes instanceof Uint8Array) {
          resultReference(options, borrowed);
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
  if (borrowed && !journal && arenaLeased()) borrowed = own(borrowed, maxPixels, Math.max(DEFAULT_INPUT_BYTES, maxPixels * 16));
  return withArenaLease(options.signal, async () => {
  const read = blob || journal ? null : {input: borrowed, codec: kernelHooks.opaque || kernelHooks.ensure?.() ? reader.read(codec, borrowed, {jpeg}) : null};
  const direct = read?.codec && !(codec.qualityIntent !== undefined && kernelHooks.acGroup &&
    pagePicture(read.input.data, read.input.width, read.input.height, {...read.input, ...read.codec})) ? directRoute(read, maxPixels, codec) : null;
  if (direct) {
    check(options.signal);
    if (options[RESULT_REFERENCE]) resultReference(options, read.input);
  }
  if (direct && helpers?.split) return splitHere(read, direct, helpers, options, maxPixels);
  const low = direct?.lowIntent !== undefined && makeLowUpload(read.input.data, read.input.width, read.input.height, direct.quality, direct.effort,
    smoothDecides(direct) && smoothPhoto(read.input.data, read.input.width, read.input.height), direct.lowFilteredQuality, direct.lowFilteredOther, direct.lowBoth,
    direct.lowHighQ || false);
  const split = low ? low.split : direct && photoSplitBands(read.input.data, read.input.width, read.input.height, direct.quality, {gaborish: direct.gaborish});
  if (split && splitHasAlpha(split)) splitEnd(split);
  else if (split || low?.incumbent) {
    try {
      v6Trace('upload: bands made, no copy');
      const report = options.onProgress, hooks = {signal: options.signal ?? new AbortController().signal, maxPixels, journal,
        onProgress: progressOf(report, options.signal)};
      await kernelsReady();
      check(hooks.signal);
      return await drain(low ? finishLowUpload(low, direct.effort) : splitSteps(split), hooks);
    } finally { if (low) closeLowUpload(low); else splitEnd(split); }
  }
  const budget = Math.max(DEFAULT_INPUT_BYTES, maxPixels * 16);
  let captured = blob ? null : journal ? {input: borrowed, ...own({codec}, maxPixels, budget)} : own(read, maxPixels, budget);
  if (captured) resultReference(options, captured.input);
  const report = options.onProgress, onProgress = progressOf(report, options.signal);
  const hooks = {signal: options.signal ?? new AbortController().signal, onProgress, maxPixels, journal};
  if (captured && journal) {
    if (lowIntentEligible(captured.input))
      settledFacts.set(captured.input.data, await journal.tools.settleFacts(journal, settleScans, captured.input.data, captured.input.width, captured.input.height));
    captured.codec = await journaled(journal, 'settle', async () => reader.read(codec, captured.input, {jpeg}) ?? await reader.project(codec, captured.input, {jpeg}));
  } else if (captured) {
    if (captured.codec === null) {
      await kernelsReady();
      check(hooks.signal);
    }
    if (codec.qualityIntent !== undefined) {
      if (lowIntentEligible(captured.input)) settledFacts.set(captured.input.data, lowIntentFacts(captured.input));
      else if (lowIntentWideEligible(captured.input)) settledWideFacts.set(captured.input.data, lowIntentFacts(captured.input, {wide: true}));
    }
    if (captured.codec === null) captured.codec = await reader.project(codec, captured.input, {jpeg});
  }
  if (blob) {
    let picture = decoded;
    if (!picture) {
      const t0 = tracing() ? performance.now() : 0;
      picture = await journaled(journal, 'decode', () => image(input, {readAs, exact: !(codec.quality < 100)}, {...hooks, ...((typeof __RAPIER_JXL_SMALL_HOST__ === 'undefined' || __RAPIER_JXL_SMALL_HOST__ === true) && {admitDimensions: (w, h) => admitSmallHost(w, h, codec.effort)}), phone: inspectPhone, jpegPixels, deep: async () => ({readSource: readPNG16, orient: orientSamples})}));
      if (t0) traced('jpeg-read', performance.now() - t0);
    }
    if (typeof __RAPIER_JXL_SMALL_HOST__ === 'undefined' || __RAPIER_JXL_SMALL_HOST__ === true) admitSmallHost(picture.width, picture.height, codec.effort);
    [picture, intended.intent] = namedPicture(options, picture, codec.quality < 100);
    captured = decoded ? {input: admitPicture(picture), ...own({codec}, maxPixels, budget)} : own({input: admitPicture(picture), codec}, maxPixels, budget);
    picture = null;
    resultReference(options, captured.input, input);
    input = null;
    if (decoded && lowIntentEligible(captured.input))
      settledFacts.set(captured.input.data, await journal.tools.settleFacts(journal, settleScans, captured.input.data, captured.input.width, captured.input.height));
    else if (!journal && codec.qualityIntent !== undefined) {
      if (!kernelHooks.opaque) {
        await kernelsReady();
        check(hooks.signal);
      }
      if (lowIntentEligible(captured.input)) settledFacts.set(captured.input.data, lowIntentFacts(captured.input));
      else if (lowIntentWideEligible(captured.input)) settledWideFacts.set(captured.input.data, lowIntentFacts(captured.input, {wide: true}));
    }
    {
      const t0 = tracing() ? performance.now() : 0;
      captured.codec = await journaled(journal, 'settle', async () => reader.read(codec, captured.input, {jpeg}) ?? await reader.project(codec, captured.input, {jpeg}));
      if (t0) traced('scorer', performance.now() - t0);
    }
  }
  const {data, width, height, ...source} = captured.input;
  if (captured.codec.quality === 100) resultFacts(options, {kept: 'pixels', measurements: []});
  else if (predictedFacts(captured.codec)) resultFacts(options, predictedFacts(captured.codec));
  check(hooks.signal);
  await kernelsReady();
  check(hooks.signal);
  if (width * height > WHOLE) return encodeBands({width, height, read: (y, rows) => ({...source, data: data.subarray(y * width * 4, (y + rows) * width * 4), width, height: rows})},
    (band, bandHooks) => encodePicture(band, captured.codec, bandHooks, helpers), (band, target) => recodeBand(band, captured.codec, target, HDR), drain, hooks);
  const forget = !journal ? remember(data) : null;
  try {
    const route = {page: false};
    const bytes = await encodePicture(captured.input, captured.codec, hooks, helpers, codec.qualityIntent, facts => resultFacts(options, facts), route);
    if (!(codec.qualityIntent !== undefined && codec.quality < 100)) return bytes;
    const exact = captured.codec.quality < 100 && await smallExactBeside(bytes, captured.input, captured.codec.effort,
      exactCandidate(captured.input, runCapture, effort => encodePicture(captured.input, exactCodec({...captured.codec, effort}), hooks, helpers), hooks));
    if (exact) { resultFacts(options, {kept: 'pixels', measurements: []}); return exact; }
    if (!(captured.codec.quality === 100 || captureExact(bytes) || route.page)) return bytes;
    if (captured.codec.quality < 100 && captureExact(bytes)) resultFacts(options, {kept: 'pixels', measurements: []});
    if (captured.codec.quality < 100 && captureExact(bytes) && captured.codec.lowIntent !== undefined) return bytes;
    const picture = captured.input;
    const answer = await unletteredFile(picture, bytes, async () =>
      route.page && !captured.codec.settled && captured.codec.quality < 100 ? captured.codec
        : (route.page ? reader.read(codec, picture, {jpeg, forPhotoRetry: true}) ?? await reader.project(codec, picture, {jpeg}) : null) ??
          reader.read(codec, picture, {jpeg, exactAllowed: false, forPhotoRetry: true}) ?? await reader.project(codec, picture, {jpeg}),
      async lossy => {
        const {data: _data, width: _width, height: _height, ...description} = picture;
        let facts = predictedFacts({...description, ...lossy});
        const other = await encodePicture(picture, lossy, hooks, helpers, undefined, selected => { facts = selected; }, null, codec.qualityIntent);
        return {bytes: other, facts};
      });
    if (!answer) return bytes;
    resultFacts(options, answer.facts ?? {kept: 'lossy', measurements: []});
    return answer.bytes;
  } finally { if (forget) forget(); }
  });
}



function admitPicture(picture) {
  if (picture.orientation !== undefined || picture.extraChannels !== undefined)
    throw fail('JXL_UNSUPPORTED', 'orientation or extraChannels: use jpegxl/rapier');
  return picture;
}

function encodePicture(picture, codec, hooks, helpers, intent, selected, route = null, look = intent) {
  const run = (coding, runHooks, report, pool = helpers) => encodeRoute(picture, coding, runHooks, pool, intent, report, route);
  return takesLowScreen(picture, codec, hooks, look) ? lowScreenPicture(picture, codec, hooks, helpers, look, selected, run)
    : takesSmallPhoto(picture, codec, hooks, look) ? lowSmallPhoto(picture, codec, hooks, helpers, look, selected, run) : run(codec, hooks, selected);
}
async function encodeRoute({data, width, height, ...source}, codec, hooks, helpers, intent, selected, route = null) {
  const settings = {...source, ...codec};
  if (settings.quality < 100 && (data instanceof Float32Array || settings.sampleFormat === 'float16')) throw fail('JXL_UNSUPPORTED', `lossy float: use ${FULL}`);
  if (intent !== undefined && await journaled(hooks.journal, 'page-route', () => pagePicture(data, width, height, settings))) {
    if (route) route.page = true;
    return pageFile(runCapture, {data, width, height}, {qualityIntent: intent}, settings.effort, hooks, selected, undefined,
      () => encodePicture({data, width, height, ...source}, exactCodec(codec), hooks, helpers));
  }
  const hdr = selected ? {...HDR, report: selected} : HDR;
  const lettered = intent !== undefined && await lettersRead(hooks.journal, {data, width, height, ...source}, settings) ? letteredSteps({data, width, height, ...source}, settings, intent,
    () => settings.effort === 1 ? coreSteps(data, width, height, exactCodec(settings), HDR)
      : effortJob(data, width, height, exactCodec(settings), false, undefined, undefined, undefined, null, HDR), selected) : null;
  const low = lettered ? null : lowPhotoSteps(data, width, height, settings, await journaled(hooks.journal, 'low-route', () => lowPhotoRoute(data, width, height, settings, settledFacts.get(data))));
  const coded = lettered ?? low ?? (settings.effort === 1 ? coreSteps(data, width, height, settings, hdr) : effortJob(data, width, height, settings, false, undefined, undefined, undefined, null, hdr));
  const floored = settings.quality < 100 && await journaled(hooks.journal, 'text-floor', () => textFloorEligible(data, width, height, settings, settledFacts.get(data)));
  const baseSteps = floored ? textFloorSteps(coded, data, width, height, settings.colorSpace) : coded;
  const steps = settings.progressive ? withProgressive(true, baseSteps, settings.effort) : baseSteps;
  return helpers && !lettered && (low || settings.effort !== 1 || splitRoute(width, height)) ? drain(steps, helpers?.split ? {...hooks, split: helpers.split} : hooks) : drain(steps, hooks);
}

function borrowUploadShared(data) {
  if (typeof SharedArrayBuffer !== 'function' || globalThis.crossOriginIsolated === false) return null;
  let copy;
  try { copy = new Uint8Array(new SharedArrayBuffer(data.length)); } catch { return null; }
  copy.set(data);
  return copy;
}

async function splitHere(read, direct, helpers, options, maxPixels) {
  const {data, width, height} = read.input;
  const copy = !helpers.owned ? borrowUploadShared(data) : null;
  const captured = helpers.owned ? read : copy ? own({...read, input: {...read.input, data: new Uint8Array(0)}}, maxPixels) : own(read, maxPixels);
  if (copy) captured.input.data = copy;
  moveFloorStrips(data, captured.input.data);
  const report = options.onProgress, hooks = {signal: options.signal ?? new AbortController().signal, maxPixels,
    onProgress: progressOf(report, options.signal)};
  await kernelsReady();
  check(hooks.signal);
  v6Trace('upload: split at once');
  const bytes = await drain(splitAsk(captured.input.data, width, height, direct), {...hooks, split: helpers.split});
  if (bytes) return bytes;
  check(hooks.signal);
  v6Trace('upload: no split, the full route');
  if (copy) {
    const plain = new Uint8Array(copy.length);
    plain.set(copy);
    moveFloorStrips(copy, plain);
    captured.input = {...captured.input, data: plain};
  }
  return encodePicture(captured.input, captured.codec, hooks, helpers);
}
function* splitAsk(data, width, height, {quality, gaborish, lowIntent, effort, lowFilteredQuality, lowFilteredOther, lowBoth, lowHighQ}) {
  if (lowIntent !== undefined) return (yield {split: {pixels: width * height,
    run: (helpers, options) => encodeLowSplit(data, width, height, quality, effort, helpers, {...options, smooth: smoothDecides({effort, quality}) && smoothPhoto(data, width, height), lowFilteredQuality, lowFilteredOther, lowBoth, ...(lowHighQ && {lowHighQ})})}}) ?? null;
  return (yield {split: {pixels: width * height, run: (helpers, options) =>
    encodeSplit(data, width, height, quality, helpers, {...options, gaborish, screen: false, opaque: true})}}) ?? null;
}

function directRoute(read, maxPixels, rawCodec) {
  if (typeof document !== 'undefined' || !kernelHooks.gabBand || !kernelHooks.acGroup) return null;
  const {data, width, height, ...source} = read.input, settings = {...source, ...read.codec};
  if (settings.progressive || source.orientation !== undefined || source.extraChannels !== undefined || settings.photo === false || !(settings.effort >= 1 && settings.effort <= 3)) return null;
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || !splitRoute(width, height)) return null;
  if (rawCodec.qualityIntent !== undefined && width * height <= 16384) return null;
  if (settings.effort === 3 && smallPictures() && singleGroup(width, height) && width >= 32 && height >= 32) return null;
  let quality;
  try {
    const admitted = admitOptions(settings);
    if (admitted.quality >= 100 || admitted.colorSpace !== 'srgb') return null;
    admitPhotoFilter(settings); admitPixels(data, width, height);
    const samples = admitSampleFormat(data, settings);
    if (samples.iccSpace || !samples.native8) return null;
    quality = admitted.quality;
  } catch { return null; }
  if (!journalFact(data, JOIN) && measure(read, maxPixels) > DEFAULT_INPUT_BYTES) return null;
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

import {serveRole, ownFile, roleName} from './module-roles.mjs';
import {moduleRuntime} from './module-runtime.mjs';
import {install, workerPort} from './worker-runtime.mjs';
import {warmHelpers, closeHelpers, helperJob, splitOnIdle} from '../helper-pool-base.mjs';
const pool = {warmHelpers, closeHelpers, helperJob, splitOnIdle};
import {serveHelper} from '../helper-runtime.mjs';
import {WORKER_PROTOCOL} from './protocol.mjs';
import {serveSplit} from '../photo-split.mjs';
const NAME = 'rapier-jxl/upload', raw = {encode, fit, variants, capture, prepare}, selfUrl = () => new URL(import.meta.url);
serveRole(NAME, {
  meter: serveMeter,
  worker: () => {
    const file = ownFile(roleName(NAME, 'helper'));
    install(workerPort(), [], withVariantsHelpers(moduleRuntime(raw, {name: NAME, helpers: async () => pool, helper: file}), pool, NAME, file));
  },
  helper: () => {
    const runtime = moduleRuntime(raw, {name: NAME});
    serveHelper(() => ({name: NAME, protocol: WORKER_PROTOCOL, run: (...call) => runtime.run(...call), serveSplit}));
  }});

import {inPlace} from './module-roles.mjs';
const here = inPlace(NAME, raw, {pool, url: selfUrl, prepareOp: 'encode',
  runtime: ready => {
    const file = ownFile(roleName(NAME, 'helper'), selfUrl);
    return withVariantsHelpers(moduleRuntime(raw, {name: NAME, ready, helpers: async () => pool, helper: file}), pool, NAME, file, ready);
  }});
const encodeIn = here.wrap('encode'), fitIn = here.wrap('fit'), variantsIn = here.wrap('variants'), captureIn = here.wrap('capture'), prepareIn = here.wrap('prepare');
export {encodeIn as encode, fitIn as fit, variantsIn as variants, captureIn as capture, prepareIn as prepare};
export const {configure, close} = here;
