// SPDX-License-Identifier: MIT
let nlog2 = null;
export const populationBits = n => {
  if (n < 2) return 0;
  if (n >= 65536) return n * Math.log2(n);
  const table = nlog2 ??= new Float64Array(65536);
  return table[n] || (table[n] = n * Math.log2(n));
};
