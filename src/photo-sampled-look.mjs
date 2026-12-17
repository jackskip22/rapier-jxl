// SPDX-License-Identifier: MIT
import {complete} from './bits.mjs';
import {photoXYBBands} from './photo-bands.mjs';
import {rebuildShown} from './photo-rebuild.mjs';
import {meterReference} from './photo-look-meter.mjs';
import {fault} from './fault.mjs';

function sample(data, width, height) {
  const tiles = Math.min(width * height > 5e6 ? 6 : 4, Math.floor(Math.min(width, height) / 64));
  if (tiles < 2 || tiles * tiles * 4096 >= width * height) return {data, width, height};
  const side = tiles * 64, pixels = new Uint8Array(side * side * 4);
  for (let ty = 0; ty < tiles; ty++) {
    const y0 = Math.min(height - 64, Math.max(0, Math.round((ty + 0.5) * (height - 64) / tiles) & ~7));
    for (let tx = 0; tx < tiles; tx++) {
      const x0 = Math.min(width - 64, Math.max(0, Math.round((tx + 0.5) * (width - 64) / tiles) & ~7));
      for (let dy = 0; dy < 64; dy++) {
        const from = ((y0 + dy) * width + x0) * 4, to = ((ty * 64 + dy) * side + tx * 64) * 4;
        pixels.set(data.subarray(from, from + 256), to);
      }
    }
  }
  return {data: pixels, width: side, height: side};
}

export function sampledLookNodes(data, width, height, candidates, makePictureOpts, check = () => {}) {
  check();
  const src = sample(data, width, height), reference = meterReference(src.data, src.width, src.height);
  try {
    return candidates.map(q => {
      check();
      const picture = complete(photoXYBBands(src.data, src.width, src.height, q, makePictureOpts(q)));
      const score = reference.read(rebuildShown(picture).rgba);
      check();
      if (!Number.isFinite(score)) throw fault('JXL_INTERNAL', 'sampled-look:reading');
      return {q, score};
    });
  } finally { reference.release(); }
}

export function settleSampledLook(data, width, height, aim, startQ, makePictureOpts, flat, check) {
  const qMid = Math.max(58, Math.min(95.5, Math.round((startQ - 2.5) * 100) / 100));
  const qLo = Math.max(50, Math.round((qMid - 8) * 100) / 100), qHi = Math.min(99.2, Math.round((qMid + 6.5) * 100) / 100);
  const pts = sampledLookNodes(data, width, height, [qLo, qMid, qHi], makePictureOpts, check);
  const q0 = pts[0].q, q1 = pts[1].q, q2 = pts[2].q;
  const s0 = pts[0].score, s1 = Math.max(s0 + 0.02, pts[1].score), s2 = Math.max(s1 + 0.02, pts[2].score);
  const slope = Math.max(0.35, Math.min(2.2, (s2 - s0) / Math.max(0.5, q2 - q0)));
  let quality;
  if (aim <= s0) {
    quality = Math.max(36, q0 - Math.min(14, (s0 - aim) / Math.max(0.35, (s1 - s0) / Math.max(0.5, q1 - q0))));
    if (!flat && q0 >= 85 && quality < 85) quality = 85;
  } else if (aim <= s1) quality = q0 + (aim - s0) / Math.max(0.02, s1 - s0) * (q1 - q0);
  else if (aim <= s2) quality = q1 + (aim - s1) / Math.max(0.02, s2 - s1) * (q2 - q1);
  else quality = Math.min(99.3, q2 + Math.min(6.5, (aim - s2) / Math.max(0.30, (s2 - s1) / Math.max(0.5, q2 - q1))));
  quality = Math.max(36, Math.min(99.3, Math.round(quality * 100) / 100));
  return {quality, slope, nodes: pts.map(({q, score}) => [q, score])};
}
