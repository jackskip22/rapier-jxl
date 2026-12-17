// SPDX-License-Identifier: MIT
import {reconstructYCbCr} from './reconstruct.mjs';
import {captureLinearRGBA as toRGBA} from './capture-kernels.mjs';
import {bandedRGBA, subImage} from './photo-reconstruct-bands.mjs';
import {rebuildable} from './photo-rebuild.mjs';
import {linearFromTransformPlanes} from './color-transform.mjs';
import {nativeRGBA, nativeGammaRGBA} from './photo-output.mjs';
import {SCORE_BAND_ROWS as ROWS} from './photo-band-storage.mjs';

const check = signal => { if (signal?.aborted) throw signal.reason; };
const eachYCbCr = (image, signal, fn, from = 0, to = image.height) => {
  const {height, components: [{stride, rows}]} = image;
  for (let y = from; y < Math.min(height, to); y += ROWS) { check(signal); fn(y, subImage(image, 0, y / 8, stride, Math.min(rows, (y + ROWS) / 8))); }
};
export function selectedYCbCrRGBA(image, color, signal, native = false) {
  if (!native && !color.transform && rebuildable(image)) return bandedRGBA(image, ROWS);
  const out = new Uint8Array(image.width * image.height * 4);
  eachYCbCr(image, signal, (y, sub) => {
    const gamma = color.transform || native ? reconstructYCbCr(sub, {planes: true}) : null;
    out.set(color.transform ? (native ? nativeRGBA : toRGBA)(linearFromTransformPlanes(gamma, sub.width * sub.height, color.transform), sub.width, sub.height, {y})
      : native ? nativeGammaRGBA(gamma, sub.width, sub.height, {y}) : reconstructYCbCr(sub), y * image.width * 4);
  });
  return out;
}
export function selectedYCbCrLinear(image, color, signal) {
  const planes = [0, 1, 2].map(() => new Float64Array(image.width * image.height));
  eachYCbCr(image, signal, (y, sub) => {
    linearFromTransformPlanes(reconstructYCbCr(sub, {planes: true}), sub.width * sub.height, color.transform).forEach((p, c) => planes[c].set(p, y * image.width));
  });
  return planes;
}


export function selectedYCbCrOutputs(image, color, signal, sink, from = 0, to = image.height) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from || to > image.height ||
      from % ROWS || (to !== image.height && to % ROWS)) throw new RangeError('YCbCr output rows');
  const canonical = !color.transform && rebuildable(image);
  eachYCbCr(image, signal, (y, sub) => {
    check(signal);
    const end = Math.min(image.height, y + ROWS), count = sub.width * sub.height;
    let pack;
    if (canonical) pack = bandedRGBA(image, ROWS, undefined, y, end);
    else if (!color.transform) pack = reconstructYCbCr(sub);
    const gamma = reconstructYCbCr(sub, {planes: true});
    let native;
    if (color.transform) {
      const linear = linearFromTransformPlanes(gamma, count, color.transform);
      pack = toRGBA(linear, sub.width, sub.height, {y});
      native = nativeRGBA(linear, sub.width, sub.height, {y});
    } else native = nativeGammaRGBA(gamma, sub.width, sub.height, {y});
    sink(y, end - y, pack, native);
  }, from, to);
}
