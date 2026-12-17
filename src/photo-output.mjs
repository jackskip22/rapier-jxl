// SPDX-License-Identifier: BSD-3-Clause
/*!
 * Copyright (c) the JPEG XL Project Authors.
 * All rights reserved.
 * 
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 * 
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 * 
 * 3. Neither the name of the copyright holder nor the names of its
 *    contributors may be used to endorse or promote products derived from
 *    this software without specific prior written permission.
 * 
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

import {kernelCall, room} from './kernel-call.mjs';
import {kernelBuffer, markArena, allocArenaTo, releaseArena} from './kernel-runtime.mjs';
import {fault} from './fault.mjs';

import {ditherTable} from './dither-table.mjs';

const f = Math.fround;
const LOW = /* @__PURE__ */ f(0.0031308), SLOPE = /* @__PURE__ */ f(12.92);
const P0 = /* @__PURE__ */ f(-5.135152395e-4), P1 = /* @__PURE__ */ f(5.287254571e-3), P2 = /* @__PURE__ */ f(3.903842876e-1), P3 = /* @__PURE__ */ f(1.474205315), P4 = /* @__PURE__ */ f(7.352629620e-1);
const Q0 = /* @__PURE__ */ f(1.004519624e-2), Q1 = /* @__PURE__ */ f(3.036675394e-1), Q2 = /* @__PURE__ */ f(1.340816930), Q3 = /* @__PURE__ */ f(9.258482155e-1), Q4 = /* @__PURE__ */ f(2.424867759e-2);
const FAST_MARGIN = 2 ** -12, FAST_SHIFT = 13;
let fast = null, tableBytes = null;

function fastTable() {
  const word = new Uint32Array(1), single = new Float32Array(word.buffer);
  single[0] = LOW; const low = word[0]; single[0] = 1;
  const K = ((word[0] - low) >>> FAST_SHIFT) + 2, V = new Float64Array(K), R = new Float64Array(K), S = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    word[0] = low + (k << FAST_SHIFT); const v = V[k] = single[0], x = Math.sqrt(v);
    R[k] = ((((P4 * x + P3) * x + P2) * x + P1) * x + P0) / ((((Q4 * x + Q3) * x + Q2) * x + Q1) * x + Q0);
  }
  for (let k = 0; k + 1 < K; k++) S[k] = (R[k + 1] - R[k]) / (V[k + 1] - V[k]);
  return fast = {low, V, R, S};
}

function tablePack() {
  if (tableBytes) return tableBytes;
  const {low, V, R, S} = fast ?? fastTable(), count = V.length, dither = ditherTable();
  const buf = new ArrayBuffer(4704 + 8 * count);
  new Float64Array(buf, 0, 12).set([P0, P1, P2, P3, P4, Q0, Q1, Q2, Q3, Q4, LOW, SLOPE]);
  const pad = new Float32Array(buf, 96, 1152);
  for (let r = 0; r < 32; r++) {
    pad.set(dither.subarray(r * 32, r * 32 + 32), r * 36);
    pad.set(dither.subarray(r * 32, r * 32 + 4), r * 36 + 32);
  }
  const knots = new Float32Array(buf, 4704, 2 * count);
  for (let k = 0; k < count; k++) { knots[2 * k] = f(255 * R[k]); knots[2 * k + 1] = f(255 * S[k]); }
  return tableBytes = {bytes: new Uint8Array(buf), low, count};
}

export const nativeTables = () => ({dither: ditherTable(), fast: fast ?? fastTable(), margin: FAST_MARGIN, shift: FAST_SHIFT, low: LOW});
export const nativeByte = (v, d) => {
  const {bytes, low, count} = tablePack();
  return kernelCall(k => (tAt, inAt, outAt) => {
    const buf = k.memory.buffer;
    new Float32Array(buf, inAt, 1)[0] = v;
    new Float64Array(buf, inAt + 8, 1)[0] = d;
    k.nativeRows(inAt, 0, 0, 0, 0, tAt, low, count, outAt, 0, 0);
    return new Uint8Array(buf)[outAt];
  }, [bytes, room(16), room(8)])[0];
};

function outputSetup(planes, width, height, {x = 0, y = 0, alpha = null} = {}, into = null) {
  const pixels = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || !Number.isSafeInteger(pixels * 4))
    throw fault('JXL_INTERNAL', 'photo-output:dimensions');
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw fault('JXL_INTERNAL', 'photo-output:origin');
  if (!Array.isArray(planes) || planes.length !== 3 || planes.some(p => !(p instanceof Float32Array || p instanceof Float64Array) || p.length < pixels))
    throw fault('JXL_INTERNAL', 'photo-output:planes');
  if (alpha !== null && (!(alpha instanceof Uint8Array || alpha instanceof Uint8ClampedArray) || alpha.length < pixels))
    throw fault('JXL_INTERNAL', 'photo-output:alpha');
  const overlaps = (a, b) => a && b && a.buffer === b.buffer && a.byteOffset < b.byteOffset + b.byteLength && b.byteOffset < a.byteOffset + a.byteLength;
  if (into !== null && (!(into instanceof Uint8Array) || into.length !== pixels * 4 ||
      planes.some(p => overlaps(p, into)) || overlaps(alpha, into)))
    throw fault('JXL_INTERNAL', 'photo-output:into');
  return {alpha, rgba: into ?? new Uint8Array(pixels * 4), ox: (x % 32 + 32) % 32, oy: (y % 32 + 32) % 32};
}

function runNativeRows(planes, width, height, options, into, gamma) {
  if (Array.isArray(planes)) planes = planes.map(p => p?.arenaHandle ? p.view() : p);
  const {alpha, rgba, ox, oy} = outputSetup(planes, width, height, options, into);
  const {bytes, low, count} = tablePack(), pixels = width * height, mem = kernelBuffer(), [p0, p1, p2] = planes;
  const inMem = mem && p0 instanceof Float32Array && p0.buffer === mem && p1.buffer === mem && p2.buffer === mem, outMem = mem && rgba.buffer === mem;
  const high = Math.max(inMem ? Math.max(p0.byteOffset + p0.byteLength, p1.byteOffset + p1.byteLength, p2.byteOffset + p2.byteLength) : 0, outMem ? rgba.byteOffset + rgba.byteLength : 0);
  const mark = markArena(), pOffs = inMem && [p0.byteOffset, p1.byteOffset, p2.byteOffset], outOff = outMem ? rgba.byteOffset : -1;
  if (high) allocArenaTo(high);
  try {
    const direct = pOffs && pixels <= 1048576 && pOffs[1] - pOffs[0] === pixels * 4 && pOffs[2] - pOffs[1] === pixels * 4;
    const step = direct ? height : Math.min(height, Math.max(1, 262144 / width | 0)), maxM = step * width;
    kernelCall(k => (tAt, inAt, aAt, outAt) => {
      const buf = k.memory.buffer, f32 = new Float32Array(buf), u8 = new Uint8Array(buf);
      for (let y = 0; y < height; y += step) {
        const h = Math.min(step, height - y), m = h * width;
        if (!direct) for (let c = 0; c < 3; c++) pOffs ? u8.copyWithin(inAt + c * m * 4, pOffs[c] + y * width * 4, pOffs[c] + (y + h) * width * 4) : f32.set(planes[c].subarray(y * width, y * width + m), (inAt >> 2) + c * m);
        if (alpha) u8.set(alpha.subarray(y * width, y * width + m), aAt);
        k.nativeRows(direct ? pOffs[0] : inAt, width, h, ox, oy + y, tAt, low, count, outOff >= 0 ? outOff + y * width * 4 : outAt, alpha ? aAt : 0, gamma);
        if (outOff < 0) rgba.set(u8.subarray(outAt, outAt + m * 4), y * width * 4);
      }
    }, [bytes, room(direct ? 0 : maxM * 12), room(alpha ? maxM : 0), room(outOff >= 0 ? 0 : maxM * 4)]);
  } finally { releaseArena(mark); }
  return rgba;
}

export const nativeRGBA = (planes, width, height, options, into = null) => runNativeRows(planes, width, height, options, into, 0);
export const nativeGammaRGBA = (planes, width, height, options) => runNativeRows(planes, width, height, options, null, 1);
export const nativeBandOf = (width, origin = 0) => (linear, from, count, out, at, y = at / width) => nativeRGBA(
  linear.map(p => p.subarray(from, from + count)), width, count / width, {y: y + origin},
  new Uint8Array(out.buffer, out.byteOffset + at * 4, count * 4));
