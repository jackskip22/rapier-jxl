// SPDX-License-Identifier: MIT
import {complete} from './bits.mjs';
import {dropTransientPools} from './call-scope.mjs';
import {shrinkSharedKernels} from './kernel-runtime.mjs';
import {photoXYBSteps, FAST_RANGE} from './photo-xyb.mjs';
import {offloading, offloadWorkers, sharing, shareable} from './offload.mjs';
import {journaling, unit} from './step-journal.mjs';
import {opaquePixels} from './lossless.mjs';

const CAPTURE_PHOTO = typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true;

export const PHOTO_BAND_MARGIN = 8;

export function photoFastImage(data, width, height, quality, options, {color, fastBand, fallback = true} = {}) {
  try { return complete(photoXYBSteps(data, width, height, quality, {...options, fast: true, ...(fastBand === undefined ? {} : {fastBand}), ...color})); }
  catch (error) { if (error !== FAST_RANGE) throw error; }
  return fallback ? complete(photoXYBSteps(data, width, height, quality, {...options, ...color})) : null;
}

export function photoXYBBand(data, width, height, quality, options, top = 0, only = false) {
  return complete(photoXYBSteps(data.subarray(top * width * 4, (top + height) * width * 4), width, height, quality, {...options, band: {data, top, only}}));
}

export function appendPhotoBand(image, result, width, height, y, data, colorSpace = result.colorSpace, target = null, noLevels = false) {
  if (!image) {
    if (y === 0 && result.height === height && !target) return {...result, colorSpace, alpha: result.alpha ? data : null};
    const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8);
    image = {...result, width, height, colorSpace, alpha: null, nonZero: target?.nonZero ?? null, placed: undefined,
      ...(result.sharpness && {sharpness: new Int16Array(stride * rows).fill(7)}),
      components: result.components.map((c, k) => ({...c, rows, coeffs: noLevels ? new Int16Array(0) : (target?.coeffs[k] ?? shareable(Int16Array, stride * rows * 64))}))};
    if (result.cfl) {
      const size = result.cfl.width * Math.ceil(height / 64);
      image.cfl = {width: result.cfl.width, x: target?.cfl.x ?? shareable(Int8Array, size), b: target?.cfl.b ?? shareable(Int8Array, size)};
    }
  }
  if (!result.placed) placeBand(image, result, width, y, noLevels);
  else if (result.sharpness) image.sharpness.set(result.sharpness, y / 8 * Math.ceil(width / 8));
  if (result.alpha) image.alpha = data;
  return image;
}
export function placeBand(image, result, width, y, noLevels = false) {
  if (!noLevels) result.components.forEach((c, k) => image.components[k].coeffs.set(c.coeffs, y / 8 * c.stride * 64));
  if (result.cfl) {
    const offset = y / 64 * result.cfl.width;
    image.cfl.x.set(result.cfl.x, offset); image.cfl.b.set(result.cfl.b, offset);
  }
  if (result.sharpness) {
    const stride = Math.ceil(width / 8);
    image.sharpness ||= new Int16Array(stride * Math.ceil(image.height / 8)).fill(7);
    image.sharpness.set(result.sharpness, y / 8 * stride);
  }
  if (result.nonZero) {
    image.nonZero ||= result.nonZero.map(() => shareable(Uint8Array, Math.ceil(width / 8) * Math.ceil(image.height / 8)));
    result.nonZero.forEach((n, c) => image.nonZero[c].set(n, y / 8 * Math.ceil(width / 8)));
  }
}
function bandTarget(width, height, nonZero) {
  if (!sharing()) return null;
  const blocks = Math.ceil(width / 8) * Math.ceil(height / 8), tiles = Math.ceil(width / 64) * Math.ceil(height / 64);
  return {coeffs: [0, 1, 2].map(() => shareable(Int16Array, blocks * 64)), cfl: {x: shareable(Int8Array, tiles), b: shareable(Int8Array, tiles)},
    nonZero: nonZero ? [0, 1, 2].map(() => shareable(Uint8Array, blocks)) : null};
}

export function* photoFastBands(data, width, height, quality, options) {
  const bandHeight = Math.max(64, Math.floor(262144 / width / 64) * 64), bands = [];
  const target = bandTarget(width, height, true);
  for (let y = 0; y < height; y += bandHeight) bands.push({kind: 'fast-band', data, width, h: Math.min(bandHeight, height - y), quality, y, target, small: !!options.smallFloor, ...(options.smallDc && {smallDc: true}), ...(options.smoothDc && {smoothDc: true})});
  yield {offload: 'prefetch', tasks: bands, at: done => done};
  let image;
  for (const band of bands) {
    const {h, y} = band, remote = yield {offload: 'run', task: band, at: () => y / height};
    const sharpness = options.sharpness?.subarray(y / 8 * Math.ceil(width / 8), Math.ceil((y + h) / 8) * Math.ceil(width / 8));
    const result = remote ? {...remote, colorSpace: 'srgb', ...(sharpness && {sharpness})}
      : complete(photoXYBSteps(data.subarray(y * width * 4, (y + h) * width * 4), width, h, quality, sharpness ? {...options, sharpness} : options));
    image = appendPhotoBand(image, result, width, height, y, data, undefined, target);
    yield (y + h) / height;
  }
  return image;
}

export function* photoXYBBands(data, width, height, quality, options, color) {
  if (width * height > 2097152) { dropTransientPools(); shrinkSharedKernels(); }
  color = (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && (!(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && offloading())) ? color : undefined;
  if ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || !color) {
    const whole = journaling() ? yield* unit('picture-whole', () => photoXYBBand(data, width, height, quality, options, 0, true))
      : photoXYBBand(data, width, height, quality, options, 0, true);
    if (whole) { yield 1; return whole; }
  }
  const serial = Math.max(64, Math.floor((journaling() ? 262144 : width * height > 2097152 ? 524288 : 1048576) / width / 64) * 64), rounds = Math.ceil(Math.ceil(height / serial) / offloadWorkers());
  const bandHeight = color ? Math.max(64, Math.ceil(height / (rounds * offloadWorkers()) / 64) * 64) : serial, bands = [], target = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && color && bandTarget(width, height, false);
  for (let y = 0; y < height; y += bandHeight) {
    const h = Math.min(bandHeight, height - y);
    bands.push((!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && color) ? {kind: 'band', data, width, h, quality, color, fast: !!options.fastGaborish, uploadProfile: options.calibrationRow === 'upload' && (options.tune?.busy ? 2 : true), uploadFlat: options.calibrationRow === false, uploadGrain: options.uploadGrain === 2 || options.uploadGrain === 3 || options.uploadGrain === 4 || options.uploadGrain === 5 ? options.uploadGrain : !!options.uploadGrain, small: !!options.smallFloor, ...(options.smallDc && {smallDc: true}), ...(options.smoothDc && {smoothDc: true}), from: Math.max(0, y - PHOTO_BAND_MARGIN), to: Math.min(height, y + h + PHOTO_BAND_MARGIN), y, target} : {h, from: Math.max(0, y - PHOTO_BAND_MARGIN), to: Math.min(height, y + h + PHOTO_BAND_MARGIN), y});
  }
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && color) yield {offload: 'prefetch', tasks: bands, at: done => done};
  const opaque = !target || opaquePixels(data);
  let image, counted = true;
  for (const band of bands) {
    const {h, from, to, y} = band, remote = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && color && (yield {offload: 'run', task: band, at: () => y / height});
    const sharpness = options.sharpness?.subarray(y / 8 * Math.ceil(width / 8), Math.ceil((y + h) / 8) * Math.ceil(width / 8));
    const made = () => photoXYBBand(data.subarray(from * width * 4, to * width * 4), width, h, quality, sharpness ? {...options, sharpness} : options, y - from);
    const result = remote ? {...remote, colorSpace: options.space ?? 'srgb', ...(sharpness && {sharpness})} : journaling() ? yield* unit('picture-band', made, undefined, false) : made();
    counted &&= !remote && !!result.nonZero;
    const first = !image;
    image = appendPhotoBand(image, result, width, height, y, data, undefined, target, !!options?.noLevels);
    if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && first && target && bands.length > 1) { image.alpha = opaque ? null : data; yield {offload: 'image', image, bands, at: () => (y + h) / height}; }
    yield (y + h) / height;
  }
  if (!counted) image.nonZero = null;
  return image;
}
