// SPDX-License-Identifier: MIT
import {unboxedMarks} from './capture-patched.mjs';
import {captureTextDiff} from './capture-kernels.mjs';
import {smoothColors} from './capture-smooth-quantize.mjs';
import {ssimulacra2, ssimulacra2Reference} from './ssimulacra2.mjs';
import {lookWhole} from './photo-look.mjs';
import {S2_LOOK} from './look-table.mjs';
import {askedLook, measuredLook} from './photo-quality-table.mjs';
import {findText} from './v7/letters-found.mjs';
import {photoCells, photoCellText} from './screen-photo-regions.mjs';
import {gradientRegions, gradientProtectionRects} from './screen-gradient-regions.mjs';

const STEPS = [3, 4, 6, 8, 10, 12, 14, 16], KEEP = 0.01;
const PREDICTED = [[50, 16], [58, 14], [64, 12], [74, 10], [80, 8], [82, 6], [86, 4], [92, 3]];
const predicted = floor => PREDICTED.find(([most]) => floor <= most)?.[1] ?? null;

const MARGIN = 2;
const marginZero = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_PAGE_PALETTE_MARGIN_ZERO === true;
export function pagePalette(data, width, height, intent, signal, measured = false, near = true) {
  const floor = measured ? measuredLook(intent) : askedLook(intent), n = width * height, start = predicted(floor);
  if (start === null) return null;
  const found = findText(data, width, height);
  if (!found) return null;
  const exact = found.mask;
  for (const l of found.lines) for (let y = Math.max(0, l.y0); y <= Math.min(height - 1, l.y1); y++) exact.fill(1, y * width + Math.max(0, l.x0), y * width + Math.min(width - 1, l.x1) + 1);
  const cells = photoCells(data, width, height), text = photoCellText(cells, 0, 0, cells.cols - 1, cells.rows - 1);
  for (let ty = 0; ty < cells.rows; ty++) for (let tx = 0; tx < cells.cols; tx++) if (text[ty * cells.cols + tx] === 1)
    for (let y = ty * 32; y < (ty + 1) * 32; y++) exact.fill(1, y * width + tx * 32, y * width + (tx + 1) * 32);
  if ((found.lines.length || text.includes(1)) && gradientRegions(data, width, height).length)
    for (const r of gradientProtectionRects(data, width, height))
      for (let y = r.y; y < r.y + r.height; y++) exact.fill(1, y * width + r.x, y * width + r.x + r.width);
  let textSamples = 0, held = 0;
  for (let i = 0; i < n; i++) { textSamples += exact[i]; if (data[i * 4 + 3] !== 255) exact[i] = 1; held += exact[i]; }
  const palette = smoothColors(data, exact), keep = Math.max(2, Math.ceil(KEEP * (n - held)));
  if (palette.size < 256) { palette.close(); return null; }
  const samples = data.subarray(0, n * 4);
  const cache = Math.min(16 << 20, n * 48), reference = ssimulacra2Reference({rgba: samples}, width, height, {immutable: true, cacheBytes: cache});
  let wholeRef = null;
  const scoreCandidate = pixels => {
    const s2 = ssimulacra2(reference, {rgba: pixels}, width, height).score;
    if (S2_LOOK || s2 < floor) return s2;
    wholeRef ??= lookWhole(samples, width, height);
    const stream = wholeRef.begin();
    for (let y = 0; y < height; y += 64) {
      const rows = Math.min(64, height - y);
      stream.push(y, rows, [pixels.subarray(y * width * 4, (y + rows) * width * 4)]);
    }
    return Math.min(s2, stream.finish()[0]);
  };
  try {
    const probe = at => {
      if (signal?.aborted) throw signal.reason;
      const step = STEPS[at], pixels = palette.remap(step, keep), score = scoreCandidate(pixels);
      return score >= floor ? {pixels, step, score, floor, textSamples} : null;
    };
    let at = STEPS.indexOf(start);
    const passing = [], first = probe(at);
    if (first) passing.push(first);
    if (!first) { if (at > 0 && (measured || n <= 2e6)) { const finer = probe(at - 1); if (finer) passing.push(finer); } }
    else if (measured) for (let more = 0; more < 3 && at + 1 < STEPS.length; more++) { const next = probe(++at); if (!next) break; passing.push(next); }
    const zero = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && marginZero(), reads = c => c.score >= floor + MARGIN || (c.score >= floor && (zero || measured && near));
    const qualified = passing.slice().reverse().filter(reads);
    if (!qualified.length) return null;
    const marks = unboxedMarks(samples, width, height);
    if (!marks) return null;
    if (!marks.length) return qualified[0];
    let repairedAllMarks = false;
    for (const chosen of qualified) {
      const {diff, count: changedCount} = captureTextDiff(samples, chosen.pixels, n);
      let pixels;
      for (const r of marks) for (let y = r.y; y < r.y + r.height; y++) {
        const rowAt = y * width + r.x, end = rowAt + r.width;
        if (!diff.subarray(rowAt, end).includes(1)) continue;
        pixels ??= chosen.pixels.slice();
        pixels.set(samples.subarray(rowAt * 4, end * 4), rowAt * 4);
        diff.fill(0, rowAt, end);
      }
      if (!pixels) return chosen;
      if (!diff.includes(1)) {
        if (changedCount > 0 && width * height <= 500000) repairedAllMarks = true;
        if (qualified.length === 1 && width * height > 500000) break;
        continue;
      }
      const repaired = {pixels, step: chosen.step, floor, textSamples,
        score: scoreCandidate(pixels), originalPixels: chosen.pixels};
      if (reads(repaired)) return repaired;
    }
    return measured && repairedAllMarks ? {exactOnly: true, floor, textSamples} : null;
  } finally { wholeRef?.release(); reference.release(); palette.close(); }
}
