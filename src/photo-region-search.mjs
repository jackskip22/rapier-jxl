// SPDX-License-Identifier: MIT
import {qualitySteps} from './photo-quality-search.mjs';
import {lookFromScores, prepareCropScores, held, SMALLEST} from './photo-region-quality.mjs';
import {photoRegionTarget} from './photo-region-helpers.mjs';
import {measuredTarget} from './photo-browser-margin.mjs';
import {photoQualityMemo} from './photo-quality-cache.mjs';
import {photoScoreMemo} from './photo-score-cache.mjs';
import {complete} from './bits.mjs';
import {unit, journaling} from './step-journal.mjs';

const atStep = (step, cropProbe) => Object.assign((data, width, r, reading, intent, dx, dy, exactRects, colorSpace, frameQuality, boxes) =>
  searchQuality(data, width, r, reading, intent, dx, dy, exactRects, colorSpace, frameQuality, boxes, {step, cropProbe}),
{steps: (data, width, r, reading, intent, dx, dy, exactRects, colorSpace, frameQuality, boxes) =>
  searchQualitySteps(data, width, r, reading, intent, dx, dy, exactRects, colorSpace, frameQuality, boxes, {step, cropProbe})});

export function qualityLooks(owned) {
  const memo = photoQualityMemo(owned), scoreMemo = photoScoreMemo(owned);
  const fine = atStep(1, (args, quality, compute) => memo.crop(args, quality, compute));
  return {fine: Object.assign((...args) => memo.look(args, () => fine(...args)), {steps: fine.steps}), scoreMemo,
    destroy() { memo.destroy(); scoreMemo.destroy(); }};
}

export function searchQuality(data, width, r, reading, intent, dx = 0, dy = 0, exactRects = [], colorSpace = 'srgb', frameQuality = reading, boxes = [], options = {}) {
  return complete(searchQualitySteps(data, width, r, reading, intent, dx, dy, exactRects, colorSpace, frameQuality, boxes, options));
}
const regionLexer = carried => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  (globalThis.__RAPIER_JXL_REGION_LEXER === true || carried === true);

function* searchQualitySteps(data, width, r, reading, intent, dx = 0, dy = 0, exactRects = [], colorSpace = 'srgb', frameQuality = reading, boxes = [],
  {step = 4, cacheBytes = 16 << 20, cropProbe = null, layout = null, field = null, options = null, ycbcr = false, localLayout = false} = {}) {
  if (r.width < SMALLEST || r.height < SMALLEST || reading >= 100) return reading;
  const crops = held(r, boxes, width, data.length / 4 / width);
  if (!crops.length) return reading;
  let scores = null;
  const planOpts = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && regionLexer() ? {cacheBytes, layout, field, options, ycbcr, localLayout} : {cacheBytes};
  const ready = () => scores ??= prepareCropScores(data, width, r, crops, dx, dy, exactRects, colorSpace, frameQuality, planOpts);
  if (!journaling()) ready();
  const plainProbe = !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && regionLexer()) || (!layout && !field && !options && !ycbcr);
  const recipe = cropProbe && plainProbe && [data, width, r, crops, dx, dy, exactRects, colorSpace, frameQuality];
  const score = quality => recipe ? cropProbe(recipe, quality, () => ready()(quality)) : ready()(quality);
  let search, next, reply;
  try {
    const sides = crops.map(c => Math.min(c.width, c.height)), side = Math.min(...sides);
    const floors = sides.map(s => measuredTarget(photoRegionTarget(intent, s, true))), floor = measuredTarget(photoRegionTarget(intent, side, true));
    const start = lookFromScores(reading, intent, yield* unit('quality-probe', () => score(reading)), {side, sides, measured: true});
    const imageAt = function* (quality) { return {quality}; };
    search = qualitySteps(imageAt, {ssimulacra2: floor}, {start, low: 1, high: 99, probes: step > 1 ? 6 : 12});
    while (!(next = search.next(reply)).done) {
      const quality = next.value.measure.quality, measured = yield* unit('quality-probe', () => score(quality));
      reply = {ssimulacra2: Math.min(...measured.map((s, i) => s + (floor - floors[i])))};
    }
    return next.value.quality;
  } finally {
    try { search?.return(); }
    finally { scores?.destroy(); }
  }
}
