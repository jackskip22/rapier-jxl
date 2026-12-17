// SPDX-License-Identifier: MIT
export const HELPER_PIXELS = 2 << 20;

export function adaptiveScoreBandRows(height, workers, multiplier = 1) {
  if (!(workers > 1)) return 256;
  const target = workers + Math.min(workers, 3);
  for (const step of [256, 128, 64]) {
    if (multiplier * Math.max(1, Math.ceil((height - 8) / step)) >= target) return step;
  }
  return 64;
}
