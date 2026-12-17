// SPDX-License-Identifier: MIT
export const SCREEN_SPECIAL_DISTANCES = /* @__PURE__ */ (() => {
  const pairs = [];
  for (let dy = 0; dy < 8; dy++) for (let dx = -7; dx < 9; dx++) if (dy || dx > 0) pairs.push([dx, dy]);
  return Int8Array.from(pairs.sort(([a, b], [c, d]) => a * a + b * b - c * c - d * d || Math.abs(a) - Math.abs(c) || c - a).flat());
})();
