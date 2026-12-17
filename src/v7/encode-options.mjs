// SPDX-License-Identifier: MIT
import {ENCODE_TABLE, ENCODE_FEATURES_TABLE, FULL_MODULE_WORDS, admitTable, admitUnknown} from './options-table.mjs';
import {ENCODE_DEFAULTS, TEN_DEFAULTS} from './defaults.mjs';
import {PIXELS, fail, object, unknownOption, optionSymbol} from './primitives.mjs';
import {encodeFidelity, encodeEffort, progressiveSetting} from './fidelity.mjs';
import {refuseDescription} from './describe.mjs';
import {featureless} from './first-region-option.mjs';
import {RESULT_REFERENCE, DEVICE_RAN} from './result-reference.mjs';
import {RETAIN_INPUT, MAX_PENDING_BYTES} from './ownership.mjs';
export const ENCODE_FEATURES = /* @__PURE__ */ optionSymbol('encode features');
export function publicVocabulary(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) return options;
  if ('features' in options) throw fail('JXL_OPTIONS', 'unknown option: features');
  const inner = options[ENCODE_FEATURES], region = 'firstRegion' in options ? options.firstRegion : undefined;
  if (inner === undefined && !('firstRegion' in options)) return options;
  const {firstRegion: _region, [ENCODE_FEATURES]: _inner, ...rest} = options;
  const features = inner !== undefined ? {...inner, ...(region !== undefined && {firstRegion: region})} : region !== undefined ? {firstRegion: region} : undefined;
  return features === undefined ? rest : {...rest, features};
}
export function encodeOptions(value, ten = false, full = false, rapier = false) {
  const isRapier = !ten && (rapier || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true));
  const options = featureless(object(value));
  refuseDescription(options);
  let fidelity, effort;
  admitTable(options, ENCODE_TABLE, key => unknownOption(key, options), '', {
    fidelity: value => { fidelity = encodeFidelity(value, isRapier); },
    effort: value => { effort = encodeEffort(value === undefined ? (ten ? TEN_DEFAULTS.effort : ENCODE_DEFAULTS.effort) : value, fidelity, ten, isRapier); },
    progressive: value => progressiveSetting(value, fidelity),
  });
  if ((typeof __RAPIER_JXL_RAPIER__ === 'undefined' ? !ten && rapier : __RAPIER_JXL_RAPIER__ === true)) {
    if (options.jpeg !== undefined) throw fail('JXL_UNSUPPORTED', 'jpeg: use jpegxl/jpeg or ' + FULL_MODULE_WORDS);
    if (options.gainMap !== undefined) throw fail('JXL_UNSUPPORTED', 'gainMap: use jpegxl/jpeg or ' + FULL_MODULE_WORDS);
    if (fidelity.quality < 100 && effort < 6) throw fail('JXL_UNSUPPORTED', effort < 4 ? 'lossy efforts 2-3: use jpegxl/upload or ' + FULL_MODULE_WORDS : 'lossy efforts 4-5: use ' + FULL_MODULE_WORDS);
    if (options.progressive === true) throw fail('JXL_UNSUPPORTED', 'progressive: use ' + FULL_MODULE_WORDS);
  }
  if (isRapier && options.features?.firstRegion !== undefined) throw fail('JXL_UNSUPPORTED', 'firstRegion: use ' + FULL_MODULE_WORDS);
  if (options.features !== undefined) {
    const named = Object.keys(options.features ?? {});
    if (fidelity.target !== undefined && (named.length !== 1 || named[0] !== 'firstRegion')) throw fail('JXL_OPTIONS', "features: only firstRegion with target");
    object(options.features, 'features');
    refuseDescription(options.features, 'features');
    admitUnknown(options.features, ENCODE_FEATURES_TABLE, key => fail('JXL_OPTIONS', `unknown features option: ${key}`));
    if (options.features.upsampling !== undefined && fidelity.quality === 100)
      throw fail('JXL_OPTIONS', "upsampling: not with exact");
  }
  const {[RESULT_REFERENCE]: _reference, [RETAIN_INPUT]: _retain, [MAX_PENDING_BYTES]: _pending, [DEVICE_RAN]: _ran, fidelity: _fidelity, signal, onProgress, features, readAs, jpeg, gainMap, webgpu, maxPixels, lexer: _lexer, ...codec} = options;
  return {...codec, ...fidelity, effort, webgpu, maxPixels};
}

export function callOptions({webgpu, maxPixels, ...codec}, hooks = {}) {
  return {codec, hooks: {...hooks, webgpu: webgpu ?? hooks.webgpu, maxPixels: Math.min(maxPixels ?? PIXELS, hooks.maxPixels ?? PIXELS)}};
}
