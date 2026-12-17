// SPDX-License-Identifier: MIT
import {configuredUnifiedLookScale} from './unified-look-scale.mjs';
import {unifiedRebuildMeasure, alphaUnifiedMeasure} from './photo-unified-measure.mjs';
import {createUnifiedDeadzones, blockSmoothShare} from './unified-deadzone-map.mjs';
export {blockSmoothShare};
import {fault} from './fault.mjs';

const STOCK_WHOLE_MEASURE = Symbol.for('rapier-jxl.whole-rebuild'), STOCK_ALPHA_MEASURE = Symbol.for('rapier-jxl.alpha-rebuild');
const STATED_COLORS = Symbol.for('rapier-jxl.stated-colors');
export const unifiedWholeRange = (width, height, options) => width >= 1 && height >= 1 &&
  options.effort >= (options._measureFive ? 5 : 6) && options.effort <= 10 && options.readingIntent < 1 &&
  ((options.colorSpace ?? 'srgb') === 'srgb' || options.imageMeasure?.[STATED_COLORS] === true) &&
  !options.fit && !options.measureOutput && !options.photoSearch &&
  (!options.imageMeasure || options.imageMeasure[options.alpha ? STOCK_ALPHA_MEASURE : STOCK_WHOLE_MEASURE] === true);

export function unifiedWholeOptions(options) {
  const look = configuredUnifiedLookScale();
  let current = null;
  const admission = options.photoAdmission;
  return {...options, _unifiedLook: true,
    imageMeasure: (data, width, height, color, signal, plan) => current = (options.alpha ? alphaUnifiedMeasure : unifiedRebuildMeasure)(data, width, height, color, signal, plan, look),
    deadzones: createUnifiedDeadzones(() => current),
    photoAdmission: admission && {record(bytes, passed, measurements) {
      const actual = measurements.map(measurement => {
        if (measurement.metric !== 'ssimulacra2') throw fault('JXL_INTERNAL', 'unified admission: unexpected metric');
        return {...measurement, metric: 'unified-look', scale: look.id};
      });
      admission.record(bytes, passed, actual);
    }},
  };
}
