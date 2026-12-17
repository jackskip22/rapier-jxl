// SPDX-License-Identifier: MIT
const EXACT = [20, 20, 20, 20, 36, 36, 36, 140, 140, 140];
const LOSSY = [15, 15, 15, 15, 215, 231, 231, 335, 490, 490];
const MIB = 1048576, FLOOR = 512;

export const fileBytes = (pixels, effort, exact) => (FLOOR + (exact ? EXACT : LOSSY)[Math.min(10, Math.max(1, effort)) - 1] * pixels / 1e6) * MIB;

export function freeBytes(os) {
  let free = Infinity;
  try { free = globalThis.process?.availableMemory?.() ?? os.freemem(); } catch { try { free = os.freemem(); } catch {} }
  try {
    const limit = globalThis.process?.constrainedMemory?.();
    if (limit > 0 && limit < Number.MAX_SAFE_INTEGER) free = Math.min(free, limit);
  } catch {}
  return free;
}

export function largestPixels(tasks) {
  let most = 0;
  for (const task of tasks) if (task._pixels > most) most = task._pixels;
  return most;
}

export function folderJobs(cores, free, largestPixels, effort, exact) {
  if (!(largestPixels > 0) || !Number.isFinite(free)) return cores;
  return Math.max(1, Math.min(cores, Math.floor(free * 0.85 / fileBytes(largestPixels, effort, exact))));
}
