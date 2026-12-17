// SPDX-License-Identifier: MIT
import {s2CellSums, s2CellStream} from './s2-cells.mjs';
import {bandedRGBA, bandedRGBAStream} from './photo-reconstruct-bands.mjs';
import {rebuildPicture} from './photo-rebuild.mjs';
import {rebuildKernels, releaseRebuildKernels} from './rebuild-kernels.mjs';
import {xybKernelConstants} from './vardct-render-base.mjs';
import {DEFAULT_OPSIN} from './opsin.mjs';
import {nativeTables, nativeByte} from './photo-output.mjs';
import {trialDue, tryStage, leftDevice, phoneLumaSkip, currentDeviceGeneration, hasActiveDevice} from './device-trial.mjs';
import {hostGPU} from './gpu-gate.mjs';
import {retainsWhole, ONE_PLANE_BYTES, smallHost} from './memory-device.mjs';
import {shrinkSharedKernels} from './kernel-runtime.mjs';
import {dropTransientPools} from './call-scope.mjs';
import {phoneGpuOn, ipRebuildCells} from './int-phone.mjs';

export function* pictureCellSums(picture, reference, width, height, yOnly, held, fuse = false) {
  const pixels = width * height, refBytes = reference?.rgba;
  const canGpuCells = !!(refBytes && (refBytes instanceof Uint8Array || refBytes instanceof Uint8ClampedArray) && width >= 8 && height >= 8);
  if (phoneGpuOn() && picture?._ipPacked && canGpuCells) {
    const gpuSums = yield {gpu: {kind: 'phone-rebuild-cells', image: picture, reference: refBytes, yOnly, held: held.cells}};
    return gpuSums ?? ipRebuildCells(picture, reference, yOnly);
  }
  let rgba = null;
  const hasGpu = hasActiveDevice() || !!hostGPU();
  if (hasGpu && canGpuCells && !leftDevice('photo-rebuild', pixels) && !trialDue('photo-rebuild', pixels)) {
    held.constants ??= xybKernelConstants(DEFAULT_OPSIN.inverseMatrix.map(Math.fround), DEFAULT_OPSIN.opsinBiases, 255);
    const cells = fuse && !leftDevice('s2-cells', pixels) && !trialDue('s2-cells', pixels);
    const built = yield {gpu: {kind: 'photo-rebuild', image: picture, rebuild: rebuildPicture, kernels: rebuildKernels(), constants: held.constants, native: {nativeTables, nativeByte}, held: held.rebuild, keep: cells,
      ...(cells && {cells: {reference: refBytes, width, height, yOnly, held: held.cells}})}};
    if (built?.cells) return built.cells;
    if (built?.rgba) rgba = built.rgba;
    else if (built?.readAll) rgba = (yield {await: built.readAll()})?.rgba ?? null;
  }
  if (!rgba && picture.zoneSteps) {
    const streamed = yield* picture.zoneSteps(yOnly);
    if (streamed?.scales) return streamed;
    rgba = streamed;
  }
  const cpuCells = !hasGpu || !canGpuCells || currentDeviceGeneration() === 0 || leftDevice('s2-cells', pixels) || phoneLumaSkip(pixels, yOnly);
  const leanSlice = smallHost() && !retainsWhole(pixels, ONE_PLANE_BYTES);
  if (!rgba && cpuCells && ArrayBuffer.isView(refBytes) && pixels > 524288) {
    const step = leanSlice ? 64 : 512;
    const stream = s2CellStream(reference, width, height, yOnly, !leanSlice && pixels <= 524288, true, undefined, true);
    for (let s0 = 0; s0 < height; s0 += step) {
      bandedRGBAStream(picture, step, (y, rows, band) => stream.push(y, rows, band), s0, Math.min(height, s0 + step));
      if (leanSlice ? (s0 & 255) === 0 : s0 > 0) yield 0;
    }
    picture = null;
    if (leanSlice) {
      releaseRebuildKernels();
      dropTransientPools();
      shrinkSharedKernels();
    }
    return stream.finish(null);
  }
  rgba ??= bandedRGBA(picture);
  picture = null;
  if (cpuCells) return s2CellSums(reference, {rgba}, width, height, yOnly);
  const req = {gpu: {kind: 's2-cells', reference: refBytes, decoded: rgba, width, height, yOnly, held: held.cells}};
  return trialDue('s2-cells', pixels)
    ? yield* tryStage('s2-cells', pixels, req, function* () { return s2CellSums(reference, {rgba}, width, height, yOnly); })
    : (yield req) ?? s2CellSums(reference, {rgba}, width, height, yOnly);
}

export function* pictureCellSumsBatch(rgbaList, reference, width, height, yOnly, held, allowGpu = true) {
  if (!rgbaList.length) return [];
  const pixels = width * height, refBytes = reference?.rgba;
  const canGpuCells = allowGpu && !!(refBytes && (refBytes instanceof Uint8Array || refBytes instanceof Uint8ClampedArray) && width >= 8 && height >= 8);
  if (!(hasActiveDevice() || !!hostGPU()) || !canGpuCells || leftDevice('s2-cells', pixels) || phoneLumaSkip(pixels, yOnly)) return rgbaList.map(rgba => s2CellSums(reference, {rgba}, width, height, yOnly));
  const maxBatch = Math.max(1, Math.floor((64 * 1024 * 1024) / Math.max(8, pixels * 8)));
  const out = [];
  for (let i = 0; i < rgbaList.length; i += maxBatch) {
    const chunk = rgbaList.slice(i, i + maxBatch);
    const req = {gpu: {kind: 's2-cells', reference: refBytes, decodedList: chunk, width, height, yOnly, held: held.cells}};
    const res = trialDue('s2-cells', pixels)
      ? yield* tryStage('s2-cells', pixels, req, function* () { return chunk.map(rgba => s2CellSums(reference, {rgba}, width, height, yOnly)); })
      : (yield req) ?? chunk.map(rgba => s2CellSums(reference, {rgba}, width, height, yOnly));
    out.push(...res);
  }
  return out;
}
