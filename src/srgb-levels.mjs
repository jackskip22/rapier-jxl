// SPDX-License-Identifier: MIT
import {captureLinearPlanes} from './capture-kernels.mjs';
import {linearFromTransform} from './color-bytes.mjs';

let levels;
export const srgbLevels = () => levels ??= captureLinearPlanes([Float64Array.from({length: 256}, (_, i) => i / 255)])[0];

let SRGB_TRANSFORM = null;
export function linearFromRGBA(rgba, pixels) {
  if (pixels === 0) return [new Float64Array(0), new Float64Array(0), new Float64Array(0)];
  const levels = srgbLevels();
  return linearFromTransform(new Uint8Array(rgba.buffer, rgba.byteOffset, pixels * 4), pixels, SRGB_TRANSFORM ??= {lms: null, tables: [levels, levels, levels]});
}
