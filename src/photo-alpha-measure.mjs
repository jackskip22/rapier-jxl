// SPDX-License-Identifier: MIT
import {alphaLooks} from './photo-alpha-looks.mjs';
import {wholeRebuildMeasure} from './photo-whole-rebuild.mjs';
import {offloading, offloadWorkers} from './offload.mjs';

function alphaMeasure(data, width, height, color, signal, plan) {
  const looks = alphaLooks(data, width, height, color, signal, plan);
  let zoneReader = null;
  return {
    ...looks,
    *zoneSteps(image) {
      if (color?.transform || !offloading('score-band') || offloadWorkers() < 2) return null;
      zoneReader ??= wholeRebuildMeasure(data, width, height, color, signal, plan);
      return yield* zoneReader.zoneSteps(image);
    },
    destroy() { zoneReader?.destroy(); looks.destroy(); },
  };
}
export const alphaRebuildMeasure = /* @__PURE__ */ (() => Object.assign((data, width, height, color, signal, plan) => alphaMeasure(data, width, height, color, signal, plan), {[Symbol.for('rapier-jxl.alpha-rebuild')]: true}))();
