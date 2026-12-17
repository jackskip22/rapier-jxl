// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';
import {warmRealm} from './memory-device.mjs';
import {idleDrop, inCall, arenaLeased, onCallEnd} from './call-scope.mjs';
import {KERNELS, SIMD_PROBE} from './kernels-bytes.mjs';
import {wasmBytes} from './wasm-text.mjs';
import {wasmModule, compileWasm, hasWasmModule} from './wasm-modules.mjs';

const validates = bytes => { try { return WebAssembly.validate(bytes); } catch { return false; } };
export const kernelsSupported = () => typeof WebAssembly === 'object' &&
  new Uint8Array(new Uint32Array([1]).buffer)[0] === 1 &&
  (hasWasmModule('kernels') || validates(wasmBytes(SIMD_PROBE)));
export const kernelModule = () => wasmModule('kernels', () => wasmBytes(KERNELS));
export const compileKernels = () => compileWasm('kernels', () => wasmBytes(KERNELS));

let instance = null, holder = null;
export const SH_ARGS = 65536, SH_LOG2 = SH_ARGS + 64, SH_SYM = SH_LOG2 + 4097 * 8, SH_LOGLEN = SH_SYM + 4097 * 8,
  SH_REPEATS = SH_LOGLEN + 64, SH_FREQS = SH_REPEATS + 64, SH_SCRATCH = SH_FREQS + 2048, SH_BEST = SH_SCRATCH + 24576,
  SHAPE_END = SH_SCRATCH + 28672;
const holders = [];

export function kernelInstance() {
  if (!instance) {
    const memory = new WebAssembly.Memory({initial: 48});
    instance = {memory, exports: new WebAssembly.Instance(kernelModule(), {env: {memory}}).exports};
  }
  return instance;
}
export const kernelFlat = () => { const i = kernelInstance(); return i.flat ??= {...i.exports, memory: i.memory}; };
export const kernelBuffer = () => instance?.memory.buffer ?? null;
export function arenaHolder(lose, refresh = null, gain = null, retire = null, release = null) {
  const h = {lose, refresh, gain, retire, release};
  holders.push(h);
  return h;
}
const DROPPED = {};
export function dropHolder(h) {
  const i = holders.indexOf(h);
  if (i >= 0) holders.splice(i, 1);
  if (holder === h) holder = DROPPED;
}
export function takeArena(h) {
  if (holder === h) return;
  const was = holder;
  holder = h;
  for (const other of holders) if (other !== h) other.lose();
  if (was) h.gain?.();
}
export function heldExports(exports, h) {
  const out = {};
  for (const [name, value] of Object.entries(exports)) out[name] = typeof value === 'function' ? (...args) => { takeArena(h); return value(...args); } : value;
  return out;
}
export const ARENA_FLOOR = 4194304;
let top = ARENA_FLOOR;
export const arenaTop = () => top;
export const markArena = () => top;
export const ARENA_LIMIT = 0x80000000;
const arenaCount = (value, what) => {
  if (!(Number.isSafeInteger(value) && value >= 0)) throw fault('JXL_MEMORY', `kernel arena: invalid ${what}`);
  return value;
};
export function arenaEnd(start, bytes) {
  const end = arenaCount(start, 'start') + arenaCount(bytes, 'size');
  if (end > ARENA_LIMIT) throw fault('JXL_MEMORY', 'kernel arena: over 2 GiB');
  return end;
}
export function allocArena(bytes, align = 16) {
  if (!(Number.isSafeInteger(align) && align > 0)) throw fault('JXL_MEMORY', 'kernel arena: invalid alignment');
  const start = Math.ceil(top / align) * align, end = arenaEnd(start, bytes);
  growArena(end);
  top = end;
  return start;
}
export function allocArenaTo(end) {
  arenaEnd(end, 0);
  if (end > top) { growArena(end); top = end; }
  return top;
}
export function releaseArena(mark) {
  if (mark < top) {
    top = Math.max(ARENA_FLOOR, mark);
    for (const h of holders) h.release?.(top);
  }
}
class ArenaHandle {
  constructor(T, offset, length) {
    this.T = T;
    this.offset = offset;
    this.length = length;
    this.byteLength = length * T.BYTES_PER_ELEMENT;
    this._b = null;
    this._v = null;
  }
  get buffer() { return kernelInstance().memory.buffer; }
  get byteOffset() { return this.offset; }
  view() {
    const b = kernelInstance().memory.buffer;
    return this._b === b ? this._v : (this._b = b, this._v = new this.T(b, this.offset, this.length));
  }
  subarray(from = 0, to = this.length) {
    const n = this.length, s = from < 0 ? Math.max(n + from, 0) : Math.min(from, n);
    const e = to < 0 ? Math.max(n + to, 0) : Math.min(to, n);
    return new ArenaHandle(this.T, this.offset + s * this.T.BYTES_PER_ELEMENT, Math.max(0, e - s));
  }
  slice(from = 0, to = this.length) { return this.view().slice(from, to); }
}
ArenaHandle.prototype.arenaHandle = true;
export const arenaHandle = (T, offset, length) => new ArenaHandle(T, offset, length);
export function allocPlaneTrio(length, T = Float64Array) {
  const bytes = length * T.BYTES_PER_ELEMENT, base = allocArena(bytes * 3, 16);
  return [arenaHandle(T, base, length), arenaHandle(T, base + bytes, length), arenaHandle(T, base + bytes * 2, length)];
}
onCallEnd(() => {}, () => { releaseArena(ARENA_FLOOR); shrinkSharedKernels(); });
let arenaBusy = false;
export const setArenaBusy = v => { arenaBusy = !!v; };
export function retireKernels() {
  if (!instance) { releaseArena(ARENA_FLOOR); return; }
  top = ARENA_FLOOR;
  for (const h of holders) h.lose();
  instance = null; holder = null;
  for (const h of holders) h.retire?.();
}
const armKernelDrop = idleDrop(() => { if (arenaBusy || top > ARENA_FLOOR) armKernelDrop(); else shrinkSharedKernels(4 << 20); });
export function shrinkSharedKernels(maxBytes = warmRealm() ? 32 << 20 : 4 << 20) {
  if (!arenaBusy && !inCall() && !arenaLeased() && top <= ARENA_FLOOR && instance && instance.memory.buffer.byteLength > maxBytes) retireKernels();
  else if (instance && instance.memory.buffer.byteLength > (4 << 20)) armKernelDrop();
}
export function growMemory(memory, bytes, msg = 'kernel arena: grow failed', limit = Infinity) {
  if (bytes > limit) throw fault('JXL_MEMORY', 'arena: too large');
  const have = memory.buffer.byteLength;
  if (bytes <= have) return false;
  try { memory.grow(Math.ceil((bytes - have) / 65536)); }
  catch (cause) { throw Object.assign(fault('JXL_MEMORY', msg), {cause}); }
  return true;
}
export function growArena(bytes) {
  if (growMemory(kernelInstance().memory, bytes, 'kernel arena: grow failed', ARENA_LIMIT)) for (const h of holders) h.refresh?.();
}
export function tryGrowArena(bytes) {
  try { growArena(bytes); return true; } catch (error) { if (error?.code === 'JXL_MEMORY') return false; throw error; }
}
