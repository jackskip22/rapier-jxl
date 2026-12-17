// SPDX-License-Identifier: MIT
import {uintConfig} from './prefix.mjs';

export const SCREEN_INTEGER_CONFIGS = /* @__PURE__ */ [
  [4], [0], [1], [2], [3], [6], [8],
  [4, 0, 1], [4, 0, 2], [4, 0, 3], [4, 0, 4],
  [4, 1, 3], [4, 1, 1], [4, 2, 2], [3, 0, 1]
].map(a => uintConfig(...a));
import {SCREEN_SPECIAL_DISTANCES} from './screen-distances.mjs';
export {SCREEN_SPECIAL_DISTANCES};
export function screenDistanceMap(width) {
  const map = new Map();
  for (let i = SCREEN_SPECIAL_DISTANCES.length - 2; i >= 0; i -= 2)
    map.set(Math.max(1, SCREEN_SPECIAL_DISTANCES[i] + width * SCREEN_SPECIAL_DISTANCES[i + 1]), i / 2);
  return map;
}
