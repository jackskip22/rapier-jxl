// SPDX-License-Identifier: MIT
export const WEIGHTED_PREDICTOR = 6, WEIGHTED_PROPERTY = 15;
export const WEIGHTED_CUTS = /* @__PURE__ */ (() => {
  const magnitudes = [];
  for (let value = 1, i = 0; i < 16; i++) {
    magnitudes.push(value);
    const square = 2 * value * value;
    do { value++; } while (value * value < square);
  }
  return [...magnitudes.slice().reverse().map(value => -value), 0, ...magnitudes];
})();
export const WEIGHTED_BUCKET = /* @__PURE__ */ Int8Array.from({length: 1003}, (_, i) => WEIGHTED_CUTS.filter(cut => cut < i - 501).length);

const WEIGHTED_DIV = /* @__PURE__ */ Int32Array.from({length: 64}, (_, i) => Math.floor(16777216 / (i + 1)));
const WEIGHTED_SUMS = /* @__PURE__ */ (() => {
  const out = new Int32Array(4096);
  for (let most = 12; most <= 13; most++) for (let sum = 0; sum < 2048; sum++) {
    const shift = Math.max(0, 26 - Math.clz32(sum + 1));
    out[(most - 12) * 2048 + sum] = 4 + ((most * WEIGHTED_DIV[sum >> shift]) >> shift);
  }
  return out;
})();

export function weightedTables(i32, div, weights) {
  i32.set(WEIGHTED_DIV, div >> 2);
  i32.set(WEIGHTED_SUMS, weights >> 2);
}
