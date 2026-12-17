// SPDX-License-Identifier: MIT
import {unifiedMeterBands, planPyramid25} from './unified-meter.mjs';
import {METER} from './look-table.mjs';
import {configuredUnifiedLookScale} from './unified-look-scale.mjs';

const rows = x => Array.isArray(x) ? {planes: x} : x?.planes ? x : x?.rgba ?? x;
const KEEP_MASKS_PIXELS = 1 << 24;

export function meterLook(reference, width, height) {
  const scale = configuredUnifiedLookScale(), pyrHeight = planPyramid25(width, height, METER.display.ppd).pyrHeight;
  const streams = [null, null], done = [false, false];
  let given = reference, ref = null, released = false;
  const slice = (input, y, n) => input.planes
    ? {colorSpace: 'linear-srgb', planes: input.planes.map(p => p.subarray(y * width, (y + n) * width))}
    : input.subarray(y * (input.length / height), (y + n) * (input.length / height));
  const run = (slot, shown) => {
    if (released) throw new Error('meterLook released');
    ref ??= rows(typeof given === 'function' ? given() : given);
    given = null;
    const view = rows(shown), linear = !!(ref.planes || view.planes);
    if (streams[slot] && done[slot]) streams[slot].rewind();
    else {
      streams[slot]?.release();
      streams[slot] = unifiedMeterBands(width, height, {...METER, bandRows: 64, keepMasks: width * height <= KEEP_MASKS_PIXELS, ...(linear && {linearInput: true}), ...(slot && {coarse: true})});
    }
    done[slot] = false;
    for (let y = 0; y < height; y += 64) {
      const n = Math.min(64, height - y);
      streams[slot].push(y, n, slice(ref, y, n), slice(view, y, n));
    }
    const jod = streams[slot].finish().jod;
    done[slot] = true;
    return scale.toLook(jod);
  };
  return {
    look: shown => run(0, shown),
    bounded(shown, minLook) {
      if (pyrHeight && Number.isFinite(minLook)) {
        const upper = run(1, shown);
        if (upper < minLook) return upper;
      }
      return run(0, shown);
    },
    release() { released = true; ref = given = null; for (let i = 0; i < 2; i++) { streams[i]?.release(); streams[i] = null; done[i] = false; } },
  };
}
