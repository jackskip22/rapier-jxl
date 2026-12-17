// SPDX-License-Identifier: MIT
import {bandedRGBA} from './photo-reconstruct-bands.mjs';
import {selectedYCbCrRGBA} from './photo-ycbcr-shown.mjs';
import {nativeBandOf} from './photo-output.mjs';
import {lookOf, jodAt, meterScorer, meterWhole, meterWholeCacheBytes, meterTiles} from './photo-look-meter.mjs';
import {uploadCacheBudget} from './memory-device.mjs';
import {fault} from './fault.mjs';

const GUARD = 1e-9;
export function bespokeLookMeasure(data, width, height, signal) {
  const tiled = meterTiles(width, height).length > 1, native = nativeBandOf(width);
  if (tiled) {
    const whole = meterWhole(data, width, height, uploadCacheBudget(width * height) >= meterWholeCacheBytes(width, height));
    return {
      measure(image, want) {
        signal?.throwIfAborted();
        if (want?.arithmetic || want?.butteraugli) throw fault('JXL_INTERNAL', 'photo-look:want');
        const shown = image.ycbcr ? selectedYCbCrRGBA(image, {space: 'srgb'}, signal, true) : bandedRGBA(image, 512, native);
        const read = whole.begin();
        try {
          for (let y = 0; y < height; y += 64) {
            const rows = Math.min(64, height - y);
            read.push(y, rows, [shown.subarray(y * width * 4, (y + rows) * width * 4)]);
          }
          return {ssimulacra2: read.finish()[0]};
        } finally { read.release(); }
      },
      destroy() { whole.release(); },
    };
  }
  const meter = meterScorer(data, width, height);
  return {
    measure(image, want) {
      signal?.throwIfAborted();
      if (want?.arithmetic || want?.butteraugli) throw fault('JXL_INTERNAL', 'photo-look:want');
      const shown = image.ycbcr ? selectedYCbCrRGBA(image, {space: 'srgb'}, signal, true) : bandedRGBA(image, 512, native);
      return {ssimulacra2: lookOf(want?.minScore === undefined ? meter.score(shown) : meter.scoreBounded(shown, jodAt(want.minScore) - GUARD).jod)};
    },
    destroy() { meter.release(); },
  };
}
