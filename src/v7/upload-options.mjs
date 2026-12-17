// SPDX-License-Identifier: MIT
import {UPLOAD_DEFAULTS} from './defaults.mjs';
import {encodeOptions} from './encode-options.mjs';
import {fail, object} from './primitives.mjs';
import {featureless} from './first-region-option.mjs';

export function uploadOptions(value, preparation = false) {
  const options = featureless(object(value)), fields = {...options}, {effort = UPLOAD_DEFAULTS.effort} = options;
  if ('webgpu' in options) throw fail('JXL_OPTIONS', 'unknown option: webgpu');
  if (effort === 10) throw fail('JXL_OPTIONS', "effort 10: import {encode} from 'jpegxl/max'");
  const read = encodeOptions({...fields, effort});
  if (read.effort > 3) throw fail('JXL_UNSUPPORTED', preparation ? 'effort 4-9: use jpegxl/max'
    : read.quality < 100 && read.effort < 6 ? 'lossy efforts 4-5: use jpegxl/max'
    : read.quality < 100 ? 'effort 6-9: use jpegxl/rapier' : 'effort 4-9: use jpegxl/rapier');
  if (read.target !== undefined) throw fail('JXL_OPTIONS', 'measured fidelity: use jpegxl/max');
  if (options.features?.firstRegion !== undefined) throw fail('JXL_UNSUPPORTED', 'firstRegion: pass top-level firstRegion on encode() from jpegxl/max');
  if (options.features !== undefined) throw fail('JXL_OPTIONS', 'features: use format({kind: \'photo\'}) from jpegxl/format');
  return read;
}

