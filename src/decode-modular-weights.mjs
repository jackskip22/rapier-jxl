// SPDX-License-Identifier: MIT
export const RECIPROCAL = /* @__PURE__ */ Uint32Array.from({length: 65}, (_, i) => i ? Math.floor(16777216 / i) : 0);
export const RECIPROCAL_WP = /* @__PURE__ */ (() => {
  const out = new Uint32Array(65 + 4096);
  out.set(RECIPROCAL, 0);
  for (let s = 0; s < 2048; s++) {
    const k = 26 - Math.clz32((s + 1) | 63);
    const r = RECIPROCAL[(s >>> k) + 1];
    out[65 + s] = 4 + (Math.imul(13, r) >>> k);
    out[65 + 2048 + s] = 4 + (Math.imul(12, r) >>> k);
  }
  return out;
})();
export const DEFAULT_WEIGHTED = [16, 10, 7, 7, 7, 0, 0, 13, 12, 12, 12];
