// SPDX-License-Identifier: MIT
import {wasmModule, hasWasmModule, compileWasm} from './wasm-modules.mjs';
import {wasmBytes} from './wasm-text.mjs';
import {REBUILD_KERNELS} from './rebuild-kernels-bytes.mjs';
import {createKernelEngine, KERNEL_ARENA} from './kernel-engine.mjs';
import {kernelInstance, arenaHolder, takeArena, markArena, allocArena, releaseArena, arenaTop, growArena, shrinkSharedKernels} from './kernel-runtime.mjs';
import {warmRealm} from './memory-device.mjs';
import {idleDrop, onCallEnd} from './call-scope.mjs';
import {fault} from './fault.mjs';

export const REBUILD_EXPORTS = /* @__PURE__ */ Object.freeze(['setBase', 'dequant', 'cfl', 'cfl64', 'llf', 'lfPrepare',
  'idct', 'idct8', 'small', 'store', 'block8', 'blocks8', 'varBlock', 'gabRows', 'epf', 'upsample', 'xyb', 'xybTransform', 'srgb8Build', 'srgb8', 'rgba', 'transposeCells8']);
let engine, hdrMem = null, rawExports = null, hdrBase = 0, hdrMark = 0, holder = null;
const dropRebuild = () => {
  if (!engine) return;
  engine = undefined;
  if (hdrBase + KERNEL_ARENA === arenaTop()) releaseArena(hdrMark);
};
onCallEnd(() => {}, () => { engine = undefined; });
export const prepareRebuildKernels = () => hasWasmModule('decode') || compileWasm('rebuild', () => wasmBytes(REBUILD_KERNELS));
export function rebuildKernels() {
  const {memory} = kernelInstance();
  holder ??= arenaHolder(() => {}, () => engine?.views(), null, () => { engine = undefined; hdrMem = null; rawExports = null; },
    newTop => { if (hdrBase + KERNEL_ARENA > newTop) engine = undefined; });
  if (engine && hdrMem === memory && hdrBase + KERNEL_ARENA <= arenaTop()) { takeArena(holder); return engine; }
  hdrMark = markArena();
  hdrBase = allocArena(KERNEL_ARENA, 65536);
  const mod = () => hasWasmModule('decode')
    ? wasmModule('decode', () => { throw fault('JXL_INTERNAL', 'rebuild-kernels:decode'); })
    : wasmModule('rebuild', () => wasmBytes(REBUILD_KERNELS));
  if (hdrMem !== memory || !rawExports) {
    rawExports = new WebAssembly.Instance(mod(), {env: {memory}}).exports;
    hdrMem = memory;
  }
  takeArena(holder);
  return engine = createKernelEngine(mod, {memory, exports: rawExports, base: hdrBase, top: arenaTop, grow: growArena, take: () => takeArena(holder)});
}
export const releaseRebuildKernels = () => { dropRebuild(); };
const armRebuildDrop = idleDrop(() => { dropRebuild(); shrinkSharedKernels(4 << 20); });
export const shrinkRebuildKernels = (maxBytes = warmRealm() ? 16 << 20 : 0) => {
  if (engine && engine.memory.buffer.byteLength > maxBytes) dropRebuild();
  else if (engine) armRebuildDrop();
};
