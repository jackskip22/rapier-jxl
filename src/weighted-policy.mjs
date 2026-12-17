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
export const WEIGHTED_BUCKET = /* @__PURE__ */ (() => {
  const b = new Int8Array(1003), n = WEIGHTED_CUTS.length;
  for (let i = 0, c = 0; i < 1003; i++) {
    const v = i - 501;
    while (c < n && WEIGHTED_CUTS[c] < v) c++;
    b[i] = c;
  }
  return b;
})();

const WEIGHTED_DIV = /* @__PURE__ */ Int32Array.from({length: 64}, (_, i) => Math.floor(16777216 / (i + 1)));
let weightedSums = null;
function getWeightedSums() {
  if (!weightedSums) {
    weightedSums = new Int32Array(4096);
    for (let most = 12; most <= 13; most++) for (let sum = 0; sum < 2048; sum++) {
      const shift = Math.max(0, 26 - Math.clz32(sum + 1));
      weightedSums[(most - 12) * 2048 + sum] = 4 + ((most * WEIGHTED_DIV[sum >> shift]) >> shift);
    }
  }
  return weightedSums;
}

export function weightedTables(i32, div, weights) {
  i32.set(WEIGHTED_DIV, div >> 2);
  i32.set(getWeightedSums(), weights >> 2);
}
