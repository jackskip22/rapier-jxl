import {checkField, BOOL_RULE, admitTable, SMALLER_TABLE} from './options-table.mjs';
import './engines.mjs';
import {decodeJpegPixels, JPEG_PIXELS_SYMBOL} from '../jpeg-scaled-decode.mjs';
import {resultOperationWith, resultReference, resultFacts} from './result-operation.mjs';
import {exactResult} from './result-record.mjs';
import {ansTranscodeSteps} from '../jpeg-ans-effort.mjs';
import {restoreJPEG} from '../jpeg-reconstruction.mjs';
import {longTail} from '../jpeg-tail.mjs';
import {promotedGainMap} from '../gain-map-xmp.mjs';
import {brotliDictionary, prepareBrotliDictionary} from '../brotli-dictionary.mjs';
import {ensureKernels, prepareKernels} from '../kernels.mjs';
import {kernelHooks} from '../kernel-hooks.mjs';
import {wasmRequired} from '../capture-wasm-error.mjs';
import {jpegDimensions, jpegBlobDimensions} from './input.mjs';
import {LIMITS} from '../limits.mjs';
import {copyBytes, encodedByteLength, viewBytes, admitSignature, arrayBufferBytes, typedName} from './bytes.mjs';
import {bytes, check, callers, fail, declared, snapshotOptions, dimensions, pixelLimit, NO_JPEG, admitKeys, callHooks, blobBytes, preparedAlone, isBlob} from './primitives.mjs';
import {pictureSize} from './jpeg-size.mjs';
import {recompressSteps, restoreSteps, STEPS, jpegSettings} from './jpeg-steps.mjs';
import {withArenaLease} from '../call-scope.mjs';
import './preparation-jpeg.mjs';
import {smallerJPEG} from '../jpeg-smaller.mjs';

const pixelBound = pixelLimit;
const settle = run => run.catch(error => { throw declared(error); });
async function kernels() {
  if (!await prepareKernels() || !ensureKernels() || !kernelHooks.acGroup) throw wasmRequired();
}
const prepare = preparedAlone(async () => {
  try {
    await kernels();
    const dict = prepareBrotliDictionary();
    if (dict) await dict;
  } catch (error) { throw declared(error); }
});
export async function supported(feature) {
  if (feature === 'webgpu') return false;
  if (feature !== undefined) throw fail('JXL_OPTIONS', "supported(): no argument or 'webgpu'");
  try { await kernels(); return true; } catch { return false; }
}

async function drain(steps, {signal, progress}) {
  let told = 0, turn = performance.now(), failed = false;
  try {
    for (;;) {
      check(signal);
      const step = steps.next();
      if (step.done) { progress(1); await progress.finish?.(); check(signal); return step.value ?? steps.bytes; }
      if (typeof step.value === 'number' && step.value > told && step.value < 1) { told = step.value; progress(told); check(signal); }
      if (performance.now() - turn >= 8) { await new Promise(resolve => setTimeout(resolve, 0)); turn = performance.now(); }
    }
  } catch (error) { failed = true; throw error; }
  finally { try { steps.return?.(); } catch (error) { if (!failed) throw error; } }
}
async function owned(input, signal, admit, maxPixels) {
  if (isBlob(input)) {
    if (maxPixels !== undefined) await jpegBlobDimensions(input, maxPixels, signal, LIMITS.edge);
    const read = await blobBytes(input, signal); admit(bytes(read)); return read;
  }
  encodedByteLength(input);
  admit(viewBytes(input));
  return copyBytes(input);
}

const recompress = resultOperationWith(exactResult, (input, options) => settle(recompressHere(input, options)), {fidelity: 'exact', kept: 'jpeg-bytes'});
Object.defineProperty(recompress, STEPS, {value: recompressSteps(kernels)});
function recompressHere(input, options) {
  try {
    const settings = snapshotOptions(options);
    admitKeys(settings, ['effort', 'maxPixels', 'gainMap', 'signal', 'onProgress']);
    checkField('gainMap', settings.gainMap, BOOL_RULE);
    const {signal} = settings, run = callHooks(settings), effort = jpegSettings(settings), maxPixels = pixelBound(settings.maxPixels);
    let otherDecoders;
    const coding = {effort, maxPixels, ...(settings.gainMap !== false && {gainMap: promotedGainMap}), tails: longTail, outside: missing => { otherDecoders = {missing, reason: 'past-jbrd'}; }};
    check(signal);
    const pending = owned(input, signal, view => jpegDimensions(view, maxPixels, LIMITS.edge), maxPixels);
    return (async () => {
      const jpeg = await pending;
      resultReference(settings, jpeg);
      jpegDimensions(jpeg, maxPixels, LIMITS.edge);
      const file = await withArenaLease(signal, async () => {
        await kernels();
        check(signal);
        return drain(ansTranscodeSteps(jpeg, coding), run);
      });
      if (otherDecoders) resultFacts(settings, {otherDecoders});
      return file;
    })();
  } catch (error) { return Promise.reject(error); }
}

const restore = resultOperationWith(exactResult, (input, options) => settle(restoreHere(input, options)), {format: 'jpeg', fidelity: 'exact', kept: 'jpeg-bytes'});
Object.defineProperty(restore, STEPS, {value: restoreSteps});
Object.defineProperty(restore, Symbol.for('rapier-jxl.verify.source'), {value: recompress[STEPS]});
Object.defineProperty(recompress, JPEG_PIXELS_SYMBOL, {value: decodeJpegPixels});
async function restoreHere(input, options) {
  const settings = snapshotOptions(options);
  admitKeys(settings, ['maxPixels', 'signal', 'onProgress']);
  const {signal} = settings, run = callHooks(settings), maxPixels = pixelBound(settings.maxPixels);
  check(signal);
  input = await owned(input, signal, view => {
    admitSignature(view, 'JXL_INPUT');
    const size = pictureSize(view);
    if (size) dimensions(size.width, size.height, maxPixels);
    if (view[0] === 255 && view[1] === 10) throw fail('JXL_RECONSTRUCTION', NO_JPEG);
  });
  resultReference(settings, input);
  const dict = prepareBrotliDictionary();
  if (dict) { await dict; check(signal); }
  const result = await withArenaLease(signal, () => restoreJPEG(input, brotliDictionary, {maxPixels}));
  if (!result) throw fail('JXL_RECONSTRUCTION', NO_JPEG);
  check(signal); run.progress(1); await run.progress.finish?.(); check(signal);
  return result;
}

const smaller = (input, options) => settle(smallerHere(input, options));
async function smallerHere(input, options) {
  const settings = admitTable(snapshotOptions(options), SMALLER_TABLE, key => fail('JXL_OPTIONS', 'unknown option: ' + key));
  const {signal} = settings, run = callHooks(settings), maxPixels = pixelBound(settings.maxPixels);
  check(signal);
  if (isBlob(input) || ArrayBuffer.isView(input) || arrayBufferBytes(input) !== null) {
    input = await owned(input, signal, view => jpegDimensions(view, maxPixels, LIMITS.edge), maxPixels);
  } else {
    if (settings.method === 'rewrite') throw fail('JXL_INPUT', 'rewrite: JPEG bytes');
    if (!input || typeof input !== 'object') throw fail('JXL_INPUT', 'input: JPEG bytes or {data: RGBA, width, height}');
    let keys, data, width, height, colorSpace;
    try { keys = Object.keys(input); ({data, width, height, colorSpace} = input); }
    catch (error) { throw callers(error); }
    const kind = data && typeof data === 'object' ? typedName.call(data) : undefined;
    if (keys.some(key => !['data', 'width', 'height', 'colorSpace'].includes(key)) ||
        kind !== 'Uint8Array' && kind !== 'Uint8ClampedArray' || colorSpace !== undefined && colorSpace !== 'srgb')
      throw fail('JXL_INPUT', 'input: JPEG bytes or {data: RGBA, width, height}');
    dimensions(width, height, maxPixels, 65535);
    const copied = copyBytes(data, true);
    if (copied.length !== width * height * 4) throw fail('JXL_INPUT', 'data: width x height RGBA');
    for (let i = 3; i < copied.length; i += 4) if (copied[i] !== 255) throw fail('JXL_INPUT', 'pixels: opaque, a JPEG has no alpha');
    input = {data: copied, width, height};
  }
  const result = await withArenaLease(signal, () => smallerJPEG(input, {...settings, maxPixels, check: () => check(signal)}));
  run.progress(1); await run.progress.finish?.(); check(signal);
  return result;
}

import {serveRole} from './module-role.mjs';
import {simpleRuntime, inPlaceSimple} from './decode-runtime.mjs';
import {install, workerPort} from './worker-runtime.mjs';
const raw = {recompress, restore, smaller, prepare};
serveRole('rapier-jxl/jpeg', {worker: () => install(workerPort(), [], simpleRuntime(raw, 'rapier-jxl/jpeg'))});

const here = inPlaceSimple('rapier-jxl/jpeg', raw);
const recompressIn = here.wrap('recompress'), restoreIn = here.wrap('restore'), smallerIn = here.wrap('smaller'), prepareIn = here.wrap('prepare');
export {recompressIn as recompress, restoreIn as restore, smallerIn as smaller, prepareIn as prepare};
export const {configure, close} = here;
