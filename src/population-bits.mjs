// SPDX-License-Identifier: MIT
const NLOG2 = /* @__PURE__ */ new Float64Array(65536);
export const populationBits = n => n < 2 ? 0 : n < NLOG2.length
  ? NLOG2[n] || (NLOG2[n] = n * Math.log2(n)) : n * Math.log2(n);
