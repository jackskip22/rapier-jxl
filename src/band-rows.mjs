// SPDX-License-Identifier: MIT
import {rebuildPicture} from './photo-rebuild.mjs';
import {bandScratch} from './band-scratch.mjs';

export function joinedBand(strips) {
  const first = strips[0], last = strips[strips.length - 1];
  const components = first.components.map((c, k) => {
    const coeffs = bandScratch(Int16Array, 'band-coeffs' + k, strips.reduce((n, t) => n + t.components[k].coeffs.length, 0));
    let at = 0;
    for (const t of strips) { coeffs.set(t.components[k].coeffs, at); at += t.components[k].coeffs.length; }
    return {...c, rows: strips.reduce((n, t) => n + t.components[k].rows, 0), coeffs};
  });
  const out = {...first, height: strips.reduce((n, t) => n + t.height, 0), components};
  if (first.cfl) {
    const join = key => { const a = bandScratch(Int8Array, 'band-cfl-' + key, strips.reduce((n, t) => n + t.cfl[key].length, 0)); let at = 0; for (const t of strips) { a.set(t.cfl[key], at); at += t.cfl[key].length; } return a; };
    out.cfl = {...first.cfl, x: join('x'), b: join('b')};
  }
  if (first.nonZero) out.nonZero = first.nonZero.map((_, c) => { const a = bandScratch(Uint8Array, 'band-nz-' + c, strips.reduce((n, t) => n + t.nonZero[c].length, 0)); let at = 0; for (const t of strips) { a.set(t.nonZero[c], at); at += t.nonZero[c].length; } return a; });
  return out;
}

export function rebuildRows(stripAt, width, height, from, to, step, out = new Uint8Array((to - from) * width * 4)) {
  for (let y = Math.floor(from / 64) * 64; y < to; y += 64) {
    const y1 = Math.min(height, y + 64), b0 = Math.max(0, y - 64), b1 = Math.min(height, y1 + 64);
    const band = joinedBand(Array.from({length: Math.ceil((b1 - b0) / 64)}, (_, i) => stripAt(b0 + 64 * i)));
    for (let r = y; r < y1; r += step) {
      const r1 = Math.min(y1, r + step), lo = Math.max(r, from), hi = Math.min(r1, to);
      if (lo >= hi) continue;
      const skip = (r - b0) * width, count = (r1 - r) * width;
      const made = rebuildPicture(band, {views: true, sliceFrom: skip, sliceCount: count});
      const rows = made.sliced ? made.rgba : made.rgba.subarray(skip * 4, (skip + count) * 4);
      out.set(rows.subarray((lo - r) * width * 4, (hi - r) * width * 4), (lo - from) * width * 4);
    }
  }
  return out;
}

export function ownedStrip(t) {
  const out = {...t, components: t.components.map(c => ({...c, coeffs: c.coeffs.slice()}))};
  if (t.cfl) out.cfl = {...t.cfl, x: t.cfl.x.slice(), b: t.cfl.b.slice()};
  if (t.nonZero) out.nonZero = t.nonZero.map(nz => nz.slice());
  return out;
}
