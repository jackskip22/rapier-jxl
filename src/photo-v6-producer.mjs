// SPDX-License-Identifier: MIT
import {complete} from './bits.mjs';
import {GABORISH, v6For} from './photo-v6-settings.mjs';
import {photoXYBBands} from './photo-bands.mjs';
import {photoXYBSteps} from './photo-xyb.mjs';

export function* photoV6Producer(data, width, height, quality, gaborish = true, effort = 7) {
  const v6 = v6For(width, height);
  if (gaborish && effort <= 3) { yield 0; return complete(photoXYBSteps(data, width, height, quality, {...v6, fast: true, fastBand: true})); }
  if (gaborish) return yield* photoXYBBands(data, width, height, quality, {...v6, ...GABORISH});
  yield 0;
  return complete(photoXYBSteps(data, width, height, quality, v6));
}
