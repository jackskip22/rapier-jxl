import {isSignal} from './color-signal.mjs';
import {EDGE, PIXELS, LIMITS} from './limits.mjs';

import {fault, outOfMemory, hostWords} from './fault.mjs';

export {fault, EDGE, PIXELS, LIMITS};
export const FRAMES = Number.MAX_SAFE_INTEGER;
export const INPUT_BYTES = Number.MAX_SAFE_INTEGER;

export const checkInteger = (value, min, max, name) => {
  if (!Number.isInteger(value) || value < min || value > max) throw fault('JXL_INPUT', name + ': integer ' + min + '-' + max);
  return value;
};

export function admitOptions(options = {}, quality = 100) {
  if (options === null || typeof options !== 'object') throw fault('JXL_INPUT', 'options: object');
  if (options.quality !== undefined) quality = options.quality;
  if (typeof quality !== 'number' || !Number.isFinite(quality) || quality < 1 || quality > 100) throw fault('JXL_INPUT', 'quality: number 1-100');
  const colorSpace = options.colorSpace === undefined ? 'srgb' : options.colorSpace;
  if (colorSpace !== 'srgb' && colorSpace !== 'display-p3' && colorSpace !== 'rec2020' && !isSignal(colorSpace)) throw fault('JXL_INPUT', 'colorSpace: srgb, display-p3 or rec2020');
  return {quality, colorSpace};
}

const shownCount = n => n.toLocaleString('en-US');

export function admitEdge(side, edge = EDGE, invalidCode = 'JXL_DIMENSIONS') {
  if (!Number.isSafeInteger(side) || side < 1) throw fault(invalidCode, 'side: integer 1-' + edge);
  if (side > edge) throw fault('JXL_DIMENSIONS', 'side: integer 1-' + edge);
}

export function admitSize(width, height, limits = LIMITS, invalidCode = 'JXL_INPUT', what) {
  if (typeof limits === 'number') limits = {edge: EDGE, pixels: limits};
  const edge = limits?.edge ?? EDGE, pixels = limits?.pixels ?? PIXELS;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1)
    throw fault(invalidCode, `sides: integer 1-${edge}${edge === EDGE ? ', JPEG XL size field' : ''}`);
  if (width > edge || height > edge)
    throw fault('JXL_DIMENSIONS', what ? `${what} ${shownCount(width)} x ${shownCount(height)}: over maxDimension ${shownCount(edge)}`
      : `sides: integer 1-${edge}${edge === EDGE ? ', JPEG XL size field' : ''}`);
  if (pixels !== Infinity && width > Math.floor(pixels / height))
    throw fault('JXL_DIMENSIONS', what ? `${what} ${shownCount(width)} x ${shownCount(height)}: over maxPixels ${shownCount(pixels)}`
      : `${width * height} pixels: maxPixels ${pixels} exceeded`);
}

export function admitStillFrames(input) {
  if (Array.isArray(input?.frames)) throw fault('JXL_UNSUPPORTED', 'animated input: use jpegxl/animation');
}

export function admitFrameCount(count, maxFrames = FRAMES) {
  if (count > maxFrames) throw fault('JXL_LIMIT', 'frames: over maxFrames');
}

export function admitInputBytes(byteLength, maxInputBytes = INPUT_BYTES) {
  if (byteLength > maxInputBytes) throw fault('JXL_LIMIT', 'maxInputBytes: exceeded');
}

export function admitPixels(data, width, height, limits) {
  admitSize(width, height, limits);
  const float16 = typeof Float16Array === 'function' && data instanceof Float16Array;
  if (!(data instanceof Uint8Array) && !(data instanceof Uint8ClampedArray) && !(data instanceof Uint16Array) && !(data instanceof Float32Array) && !float16) throw fault('JXL_INPUT', 'data: Uint8Array, Uint8ClampedArray, Uint16Array, Float16Array or Float32Array');
  if (data.length !== width * height * 4) throw fault('JXL_INPUT', 'data: width * height * 4 RGBA samples');
}

export function admitOutputSize(length) {
  if (!Number.isSafeInteger(length) || length < 0) throw fault('JXL_MEMORY', 'output: too large');
}

export function answer(bytes) {
  admitOutputSize(bytes.length);
  return bytes;
}

export function guard(work) {
  try { return work(); }
  catch (error) { if (outOfMemory(error)) throw Object.assign(fault('JXL_MEMORY', `out of memory${hostWords(error)}`), {cause: error}); throw error; }
}

export function job(steps, captures = false) {
  const it = (function* () {
    let step, last, reply;
    try { while (!(step = guard(() => steps.next(reply))).done) {
      if (captures && step.value?.capture) { reply = yield step.value; continue; }
      if (step.value?.capture || step.value?.split || step.value?.gpu) { reply = undefined; continue; }
      if (step.value?.unit !== undefined || step.value?.unitDone !== undefined || step.value?.unitFailed !== undefined) { reply = yield step.value; continue; }
      yield last = step.value; reply = it.hurry;
    } } finally { if (!step?.done) steps.return?.(); }
    if (last < 1) yield 1;
    return it.bytes = answer(step.value);
  })();
  it.bytes = null; it.hurry = false;
  return it;
}

export function admitPhotoFilter(options) {
  if (options?.photo !== undefined && typeof options.photo !== 'boolean') throw fault('JXL_INPUT', 'photo: boolean');
  const filter = options?.filter;
  if (filter !== undefined && filter !== 'auto' && filter !== 'off') throw fault('JXL_INPUT', 'filter: auto or off');
  return filter;
}
