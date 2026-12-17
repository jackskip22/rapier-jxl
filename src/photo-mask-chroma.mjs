// SPDX-License-Identifier: MIT
export const maskChroma = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_MASK_CHROMA === true;

export function maskChromaThresholds(dead, c, z, out = [0, 0]) {
  const d0 = dead ? dead[c * 2] : 0.5, d1 = dead ? dead[c * 2 + 1] : 0.5;
  if (z === 1) { out[0] = d0; out[1] = d1; }
  else if (z > 1) {
    const u = z - 1;
    if (c === 1) { out[0] = d0 * (1 + 0.72 * u); out[1] = d1 * (1 + u); }
    else if (c === 0) { out[0] = d0 * (1 + 0.12 * u); out[1] = d1 * (1 + 0.22 * u); }
    else { out[0] = d0 * (1 + 0.2 * u); out[1] = d1 * (1 + 0.4 * u); }
  } else {
    const v = 1 - z;
    if (c === 0) { out[0] = Math.max(0.50, d0 * (1 - 0.55 * v)); out[1] = Math.max(0.50, d1 * (1 - 0.55 * v)); }
    else if (c === 1) { out[0] = d0 * z; out[1] = Math.max(0.50, d1 * (1 - 0.85 * v)); }
    else { out[0] = d0 * z; out[1] = Math.max(0.50, d1 * (1 - 0.65 * v)); }
  }
  return out;
}
