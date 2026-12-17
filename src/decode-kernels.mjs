// SPDX-License-Identifier: MIT
import {wasmModule} from './wasm-modules.mjs';
import {wasmBytes} from './wasm-text.mjs';
import {DECODE_KERNELS} from './decode-kernels-bytes.mjs';
import {createKernelEngine} from './kernel-engine.mjs';
import {fillPaddedDither} from './dither-table.mjs';

const DITHER_OFFSET = 3543040;
let kernelEngine;
const module = () => wasmModule('decode', () => wasmBytes(DECODE_KERNELS));
export function decodeKernels() {
  if (!kernelEngine) {
    const e = createKernelEngine(module), reserve = e.reserve;
    fillPaddedDither(new Float32Array(e.buffer, e.base + DITHER_OFFSET, 1152));
    e.top = e.end = e.arena; e.epoch = 0;
    e.reserve = (sizes, at) => {
      if (at === undefined) { e.epoch++; e.m = undefined; at = e.top; }
      const offsets = reserve(sizes, at), last = sizes.length - 1;
      e.end = last >= 0 ? offsets[last] + sizes[last] + (-sizes[last] & 15) : at;
      return offsets;
    };
    kernelEngine = e;
  }
  return kernelEngine;
}
export function xybDitherRows(kernels, rows, width, x, y, b, {root, bias, m}, out, ox = 0, oy = 0) {
  const c = kernels.constsF32;
  c[0] = root[0]; c[1] = root[1]; c[2] = root[2];
  c[3] = bias[0]; c[4] = bias[1]; c[5] = bias[2];
  for (let i = 0; i < 9; i++) c[6 + i] = m[i];
  kernels.srgbTables();
  kernels.xybDither(rows, width, x.byteOffset, y.byteOffset, b.byteOffset, c.byteOffset, out.byteOffset, ox, oy);
}
export function streamKernels() { return decodeKernels(); }
export function trimDecodeKernels() {
  if (!kernelEngine) return;
  kernelEngine.top = kernelEngine.end = kernelEngine.arena;
  kernelEngine.m = kernelEngine._mod = undefined;
  if (kernelEngine.buffer.byteLength > 35651584) kernelEngine = undefined;
}
