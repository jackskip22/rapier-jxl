// SPDX-License-Identifier: MIT
import {ssimulacra2, ssimulacra2Reference} from './ssimulacra2.mjs';
import {linearFromRGBA} from './srgb-levels.mjs';
import {finitePlanes} from './ssimulacra2-input.mjs';
import {s2Stream, s2Dims, scoresFromSums} from './photo-s2-stream.mjs';
import {RESIDUALS} from './look-table.mjs';
import {prepareMeterLook, meterReference, meterReferenceLinear, meterWhole, meterWholeCacheBytes, meterTiles} from './photo-look-meter.mjs';
import {fault} from './fault.mjs';
import {uploadCacheBudget} from './memory-device.mjs';

export const prepareLook = () => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? Promise.resolve(true) : prepareMeterLook();
export function over(group, value) {
  if ((typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true)) return value;
  const priced = RESIDUALS[group];
  if (!priced) throw fault('JXL_INTERNAL', 'photo-look:residual');
  return priced[0] + priced[1] * value;
}
export const overFrom = (group, base, value) => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? value : base + over(group, value - base);

const s2Handle = (reference, width, height) => ({
  read: shown => ssimulacra2(reference, finitePlanes(linearFromRGBA(shown, width * height)), width, height).score,
  readLinear: planes => ssimulacra2(reference, planes, width, height).score,
  release() { reference.release?.(); },
});
const s2Reference = (planes, width, height, cacheBytes) =>
  s2Handle(cacheBytes > 0 ? ssimulacra2Reference(planes, width, height, {cacheBytes, immutable: true}) : planes, width, height);

export const lookReference = (rgba, width, height, cacheBytes = 0) => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true)
  ? s2Reference(finitePlanes(linearFromRGBA(rgba, width * height)), width, height, cacheBytes) : meterReference(rgba, width, height);
export const lookReferenceLinear = (planes, width, height, cacheBytes = 0) => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true)
  ? s2Reference(planes, width, height, cacheBytes) : meterReferenceLinear(planes, width, height);
export const lookTiles = (width, height) => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? [] : meterTiles(width, height);
const WARM_PIXELS = 3 << 20;
export const lookWhole = (rgba, width, height, cacheBytes = uploadCacheBudget(width * height)) => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true)
  ? {begin: () => s2Stream({rgba}, width, height, 1), release() {}}
  : meterWhole(rgba, width, height, width * height > WARM_PIXELS && cacheBytes >= meterWholeCacheBytes(width, height));
export const lookTileStream = (ref, width, height) => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? s2Stream(ref, width, height, 1) : null;
export const lookTileDims = (width, height) => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? s2Dims(width, height) : null;
export const lookTileScores = (dims, sums) => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? scoresFromSums(dims, sums) : null;
