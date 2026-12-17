// SPDX-License-Identifier: MIT
import {BESPOKE_DISPLAY_25, planPyramid25, unifiedMeterBands, unifiedMeterJoin} from './unified-meter.mjs';
import {createStripCoordinator} from './unified-meter-strip-coordinator.mjs';
import {runStripTask} from './unified-meter-strip-transport.mjs';

export function unifiedMeterStripLayout(width, height, options = {}) {
  return planPyramid25(width, height, options.ppd ?? (options.display ?? BESPOKE_DISPLAY_25).ppd);
}

const canStrip = options => !options.wantCells && !options.linear && !options.linearInput;

function fullRead(reference, picture, width, height, options) {
  const stream = unifiedMeterBands(width, height, options);
  try {
    const step = options.bandRows ?? 64;
    for (let y = stream.first; y < stream.end; y += step) {
      const n = Math.min(step, stream.end - y), start = y * width * 4, end = (y + n) * width * 4;
      stream.push(y, n, reference.subarray(start, end), picture.subarray(start, end));
    }
    return stream.finish();
  } finally { stream.release(); }
}

export const unifiedMeterStripBackend = /* @__PURE__ */ Object.freeze({
  unifiedMeterBands(width, height, options) {
    return canStrip(options) ? unifiedMeterBands(width, height, options) : undefined;
  },
  unifiedMeterJoin,
  whole: fullRead,
});

export function unifiedMeterStripsReference(reference, width, height, options = {}) {
  if (options.linear || options.linearInput) throw new TypeError('unified meter strip transport requires RGBA8 input');
  const layout = unifiedMeterStripLayout(width, height, options);
  const backend = canStrip(options) ? unifiedMeterStripBackend : {whole: fullRead};
  return createStripCoordinator(reference, width, height, {layout, options, backend});
}

export function runUnifiedMeterStrip(task) {
  return runStripTask(task, unifiedMeterStripBackend);
}
