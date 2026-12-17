// SPDX-License-Identifier: MIT
export const mergedQuantField = (options, image) => (options?.pooledField ?? image?.pooledField) === true ||
  ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)
    && (options?.teachMergedQuantField ?? image?.teachMergedQuantField ?? globalThis.__RAPIER_JXL_MERGED_QUANT_FIELD) === true);

export const isPooledQuantField = (options, image) => (options?.pooledField ?? image?.pooledField) === true;

export function blockQuantField(fields, stride, bx, by, bw = 1, bh = 1, pool = false) {
  let q = fields[by * stride + bx];
  if (pool && (bw > 1 || bh > 1)) {
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const cell = fields[(by + y) * stride + bx + x];
      if (cell > q) q = cell;
    }
  }
  return q;
}

export function copyMergedQuantFields(fields, stride, blocks, out, offset = 0) {
  for (const {bx, by, bw, bh} of blocks) {
    const q = blockQuantField(fields, stride, bx, by, bw, bh, true);
    for (let y = 0; y < bh; y++) out.fill(q, offset + (by + y) * stride + bx, offset + (by + y) * stride + bx + bw);
  }
}

export function compatibleQuantFieldMerge(fields, stride, bx, by, bw, bh) {
  const q0 = fields[by * stride + bx];
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const q = fields[(by + y) * stride + bx + x];
    if (q > q0 || q0 - q >= 4) return false;
  }
  return true;
}

export function compatiblePooledMerge(fields, stride, bx, by, bw, bh) {
  let lo = 65536, hi = 0;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const q = fields[(by + y) * stride + bx + x];
    if (q < lo) lo = q;
    if (q > hi) hi = q;
  }
  return hi - lo <= (bw * bh <= 4 ? 6 : 5);
}
