// SPDX-License-Identifier: MIT
import {kernelCall as call, bands, part, partOut, out, room, BAND} from './kernel-call.mjs';
import {OPSIN, inverse, times, SRGB_CURVE} from './color-transform.mjs';

const run = /* @__PURE__ */ bands(call, 65536), CONSTANTS = new WeakMap();
let LEVELS = null;
const levels = () => LEVELS ??= call(k => k.srgbLevels, [out(Float64Array, 257), out(Uint8Array, 8192)]).slice(1);
export const wideLevels = () => levels()[0].subarray(0, 256);
const isSrgb = t => t === SRGB_CURVE || t?.length === 256 && t.every((v, i) => v === SRGB_CURVE[i]);
function constants(transform) {
  let at = CONSTANTS.get(transform);
  if (!at) {
    const back = transform.lms ? times(inverse(OPSIN), transform.lms) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    at = new Float64Array(1043);
    at.set(transform.lms ? inverse(back) : back); at.set(back, 9); for (let c = 0; c < 3; c++) at.set(transform.tables[Math.min(c, transform.tables.length - 1)], 18 + c * 256);
    at.srgb = transform.tables.every(isSrgb) ? 1 : 0;
    at.leveled = false;
    CONSTANTS.set(transform, at);
  }
  return at;
}
const linear = pixels => [0, 1, 2].map(() => new Float64Array(pixels));
function coded(planes, pixels, transform, rgba, lin) {
  const isF32 = p => p instanceof Float32Array || p?.T === Float32Array;
  const at = constants(transform), {srgb} = at, T = planes.every(isF32) ? Float32Array : Float64Array;
  const OutT = isF32(lin?.[0]) ? Float32Array : Float64Array;
  if (srgb && !at.leveled) { at.set(levels()[0], 786); at.leveled = true; }
  const first = srgb ? levels()[1] : new Uint8Array(0);
  run(k => k.codedBytes, pixels, [...planes.map(p => part(T, p)), T === Float32Array ? 1 : 0, BAND, at, first, srgb,
    rgba ? partOut(Uint8Array, rgba, 4) : (at, n) => room(n * 4), ...lin ? lin.map(p => partOut(OutT, p)) : [0, 0, 0], OutT === Float32Array ? 1 : 0]);
  return rgba ?? lin;
}
export const codedBytesFromLinear = (planes, pixels, transform, into = new Uint8Array(pixels * 4)) => coded(planes, pixels, transform, into);
export const linearOfCodedBytes = (planes, pixels, transform, into = linear(pixels), rgba = null) => (coded(planes, pixels, transform, rgba, into), into);
export function linearFromTransform(rgba, pixels, transform, into = linear(pixels)) {
  const OutT = (into[0] instanceof Float32Array || into[0]?.T === Float32Array) ? Float32Array : Float64Array;
  run(k => k.linearBytes, pixels, [part(Uint8Array, rgba, 4), BAND, constants(transform), ...into.map(p => partOut(OutT, p)), OutT === Float32Array ? 1 : 0]);
  return into;
}
const SRGB_BYTES = {lms: null, tables: [SRGB_CURVE, SRGB_CURVE, SRGB_CURVE]}, VIEW_BAND = 65536;
export function srgbView(data, pixels, transform) {
  const view = new Uint8Array(pixels * 4), planes = [0, 1, 2].map(() => new Float32Array(Math.min(pixels, VIEW_BAND)));
  for (let at = 0; at < pixels; at += VIEW_BAND) {
    const m = Math.min(VIEW_BAND, pixels - at), lin = m === planes[0].length ? planes : planes.map(p => p.subarray(0, m));
    linearFromTransform(data.subarray(at * 4, (at + m) * 4), m, transform, lin);
    codedBytesFromLinear(lin, m, SRGB_BYTES, view.subarray(at * 4, (at + m) * 4));
  }
  for (let i = 3; i < view.length; i += 4) view[i] = data[i];
  return view;
}
export function srgbLinear(data, pixels, transform) {
  const into = [0, 1, 2].map(() => new Uint16Array(pixels));
  run(k => k.linearBytes, pixels, [part(Uint8Array, data, 4), BAND, constants(transform), ...into.map(p => partOut(Uint16Array, p)), 2]);
  return into;
}
