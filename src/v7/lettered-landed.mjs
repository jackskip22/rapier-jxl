// SPDX-License-Identifier: MIT
import {photoTextLayersSteps} from '../photo-text-layers.mjs';
import {gradientPageLayers} from '../capture-gradient-page.mjs';
import {gradientRegions} from '../screen-gradient-regions.mjs';
import {screenPhotoRegions} from '../screen-photo-regions.mjs';
import {photoMasks, releasePhotoMasks} from '../screen-photo-mask.mjs';
import {searchQuality} from '../photo-region-search.mjs';
import {qualitySteps} from '../photo-quality-search.mjs';
import {regionPhotoFrameSteps} from '../photo-rgb.mjs';
import {SHARED_PHOTO_SEARCH as search} from '../photo-plane-measured.mjs';
import {measuredLook} from '../photo-quality-table.mjs';
import {lookMetadata} from '../look-table.mjs';
import {CAPTURE_TOOLS_COMPLETE} from '../capture-ans.mjs';
import {stage} from '../step-journal.mjs';
import {spannedSteps} from '../photo-measured-steps.mjs';

const PROBES = 12;

export function* landedLetteredSteps({data, width, height}, found, codec, intent, signal, {directBase = false} = {}) {
  const floor = measuredLook(intent);
  const grad = gradientPageLayers(data, width, height, intent, codec.effort, CAPTURE_TOOLS_COMPLETE, signal,
    {measured: true, found, targetFloor: floor});
  if (grad) {
    return {bytes: grad.bytes, measurements: [{...lookMetadata(), score: grad.score, floor: grad.floor, domain: 'encoder-reconstruction'}]};
  }
  let mask = found.mask;
  const rect = {x: 0, y: 0, width, height};
  if (screenPhotoRegions(data, width, height).length > 0) {
    const pms = photoMasks(data, width, height, [rect], [], 4096, false);
    try {
      const pm = pms[0];
      if (pm) {
        let foundPx = 0, pmPx = 0;
        for (let i = 0; i < mask.length; i++) { foundPx += mask[i]; pmPx += pm.exact[i]; }
        if (pmPx > 0 && pmPx <= foundPx) {
          let allInk = true;
          for (const l of found.lines) {
            for (let y = l.y0; allInk && y <= l.y1; y++) for (let x = l.x0; x <= l.x1; x++) {
              const i = y * width + x;
              if (((data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2]) === l.ink && !pm.exact[i]) { allInk = false; break; }
            }
          }
          if (allInk) mask = Uint8Array.from(pm.exact);
        }
      }
    } finally { releasePhotoMasks(pms); }
  }
  if (mask === found.mask && found.lines?.length && gradientRegions(data, width, height).length > 0) {
    const lined = Uint8Array.from(found.mask);
    for (const l of found.lines) for (let y = Math.max(0, l.y0); y <= Math.min(height - 1, l.y1); y++)
      lined.fill(1, y * width + Math.max(0, l.x0), y * width + Math.min(width - 1, l.x1) + 1);
    let foundPx = 0, linePx = 0;
    for (let i = 0; i < found.mask.length; i++) { foundPx += found.mask[i]; linePx += lined[i]; }
    if (linePx * 2 <= foundPx * 3) mask = lined;
  }
  const first = Math.min(6, codec.effort), passes = Math.max(1, codec.effort - first + 1);
  let measurements = [];
  const basePlacement = directBase ? {alphaChannel: true, isLastFrame: false, saveAsReference: 1} : {alphaChannel: true};
  const frame = (filled, quality, effort, from, span) => stage('lettered-frame', function* () {
    let passed = false, measured = [];
    const photoAdmission = {record(bytes, ok, m) { passed = ok; measured = m ?? []; return bytes; }};
    const bytes = yield* spannedSteps(regionPhotoFrameSteps((top, count) => filled.subarray(top * width * 4, (top + count) * width * 4), width, height, {
      quality, colorSpace: 'srgb', placement: basePlacement, effort, photoBlockEffort: effort < 6 ? 4 : effort,
      readingIntent: intent, readingLook: floor, photoSearch: search, photoAdmission, signal,
      referenceRows: (top, count) => data.subarray(top * width * 4, (top + count) * width * 4),
      exactRows: (top, count) => mask.subarray(top * width, (top + count) * width),
      project: (rgba, top) => { for (let i = 0; i < rgba.length / 4; i++) if (mask[top * width + i]) rgba.set(data.subarray((top * width + i) * 4, (top * width + i) * 4 + 4), i * 4); }}),
      from, from + span);
    return {bytes, quality, passed, measurements: measured};
  });
  const base = function* (filled) {
    const start = searchQuality(filled, width, rect, codec.quality, intent, 0, 0, [], 'srgb', codec.quality, [], {step: 1});
    let best = null;
    for (let effort = first; effort <= codec.effort; effort++) {
      const maxProbes = codec.effort < 6 ? 4 : PROBES;
      const passFrom = (effort - first) / passes, passSpan = 1 / (passes * maxProbes);
      const target = best?.measurements[0].score;
      const landing = qualitySteps(function* (quality) { return {quality}; }, {ssimulacra2: 0},
        {start: best?.quality ?? start, low: 1, high: 99, probes: maxProbes});
      let next, score, probe = 0;
      try {
        while (!(next = landing.next(score)).done) {
          const candidate = yield* frame(filled, next.value.measure.quality, effort, passFrom + Math.min(maxProbes - 1, probe++) * passSpan, passSpan);
          const readings = candidate.measurements;
          if (!readings.length || readings.some(m => !Number.isFinite(m.score) || !Number.isFinite(m.floor))) break;
          score = {ssimulacra2: Math.min(...readings.map(m => m.score - Math.max(m.floor, target ?? m.floor)))};
          if (candidate.passed && score.ssimulacra2 >= 0 && (!best || candidate.bytes.length < best.bytes.length)) best = candidate;
        }
      } finally { landing.return(); }
    }
    if (!best) return null;
    measurements = best.measurements;
    return best.bytes;
  };
  if (directBase) base.direct = true;
  const bytes = yield* photoTextLayersSteps(data, width, height, mask, codec.quality, codec.effort, CAPTURE_TOOLS_COMPLETE, base);
  return bytes && {bytes, measurements};
}
