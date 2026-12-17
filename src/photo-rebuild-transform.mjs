// SPDX-License-Identifier: MIT
import {OPSIN, inverse, times, SRGB_CURVE} from './color-transform.mjs';
import {wideLevels} from './color-bytes.mjs';

const TRANSFORM_SPECS = new WeakMap();
const isSrgbTable = t => t === SRGB_CURVE || t?.length === 256 && t.every((v, i) => v === SRGB_CURVE[i]);
function prepareTransformSpec(transform) {
  if (!transform?.lms || transform.tables?.length !== 3) return null;
  let spec = TRANSFORM_SPECS.get(transform);
  if (spec !== undefined) return spec;
  const mat = inverse(times(inverse(OPSIN), transform.lms));
  const srgb = transform.tables.every(isSrgbTable) ? 1 : 0;
  const bytes = new Uint8Array(srgb ? 80016 : 30848), f64 = new Float64Array(bytes.buffer, 0, 780);
  f64.set(mat, 0);
  let mode = srgb;
  if (srgb) {
    const lv = wideLevels();
    f64.set(lv, 9); f64[9 + 256] = Infinity;
    const first = bytes.subarray(6272, 6272 + 8192);
    let k = 0;
    for (let b = 0; b < 8192; b++) {
      while (k < 256 && b / 8192 >= f64[9 + k + 1]) k++;
      first[b] = k;
    }
    const u16 = new Uint16Array(bytes.buffer, 14464, 32769);
    u16[0] = 0; u16[32768] = 255;
    let kk = 0;
    for (let b = 1; b < 32768; b++) {
      const lo = b / 32768, hi = (b + 1) / 32768;
      while (kk < 255 && f64[9 + kk + 1] <= lo) kk++;
      u16[b] = lo - f64[9 + kk] > 2e-11 && f64[9 + kk + 1] - hi > 2e-11 ? kk : 256;
    }
  } else {
    let oneStep = true;
    for (let c = 0; c < 3; c++) {
      const tbl = transform.tables[c], mBase = 9 + c * 258;
      if (tbl?.length !== 256) { TRANSFORM_SPECS.set(transform, null); return null; }
      for (let k = 0; k < 255; k++) {
        const m = (tbl[k] + tbl[k + 1]) * 0.5;
        if (!(m >= 0 && m < 1) || (k > 0 && m < f64[mBase + k - 1])) { TRANSFORM_SPECS.set(transform, null); return null; }
        f64[mBase + k] = m;
      }
      f64[mBase + 255] = Infinity;
      const first = bytes.subarray(6272 + c * 8192, 6272 + (c + 1) * 8192);
      let k = 0;
      for (let b = 0; b < 8192; b++) {
        while (k < 255 && f64[mBase + k] < b / 8192) k++;
        first[b] = k;
      }
      for (let b = 0; b < 8192; b++) if ((b < 8191 ? first[b + 1] : 255) - first[b] > 1) oneStep = false;
    }
    if (oneStep) mode = 2;
  }
  spec = {bytes, mode};
  TRANSFORM_SPECS.set(transform, spec);
  return spec;
}

export function rebuildTransform(transform, transformOut) {
  return (kernels, planes, constants, sc, trSkip) => {
    const trSpec = kernels.xybTransform ? prepareTransformSpec(transform) : null;
    if (!trSpec) return false;
    const trLen = trSpec.bytes.length;
    const p0Off = planes[0].byteOffset, p1Off = planes[1].byteOffset, p2Off = planes[2].byteOffset;
    const [constAt, trAt, outAt] = kernels.reserve([64, trLen, sc * 4], Math.max(p0Off, p1Off, p2Off) + planes[0].byteLength);
    constants.packed ??= new Float32Array([...constants.root, ...constants.bias, ...constants.m]);
    new Float32Array(kernels.buffer, constAt, 15).set(constants.packed);
    new Uint8Array(kernels.buffer, trAt, trLen).set(trSpec.bytes);
    kernels.xybTransform(sc, p0Off + trSkip * 4, p1Off + trSkip * 4, p2Off + trSkip * 4,
      constAt, trAt, trSpec.mode, outAt);
    transformOut.set(new Uint8Array(kernels.buffer, outAt, sc * 4));
    return true;
  };
}
