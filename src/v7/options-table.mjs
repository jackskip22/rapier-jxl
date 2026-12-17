// SPDX-License-Identifier: MIT
import {fail, admitSignal} from './primitives.mjs';

const MAX_SAFE = 9007199254740991;
const MAX_TIMEOUT = 2147483647;
const SPACES = ['srgb', 'display-p3'];
const WEBGPU = ['required', false];
const PIXELS_ONLY = ['pixels'];
const DECODE_FORMATS = ['auto', 'uint8', 'uint16', 'float32'];
const EFFORT_TEN_WORDS = "=effort 10: import {encode} from 'jpegxl/max'";

export const KIND_FN = 1, KIND_BOOL = 2, KIND_SIGNAL = 3, KIND_ENUM = 4, KIND_INT = 5, KIND_NUM = 6, KIND_REFUSE = 7;

export const FN_RULE = [KIND_FN, 0, 'function'];
export const BOOL_RULE = [KIND_BOOL, 0, 'boolean'];
export const SIGNAL_RULE = [KIND_SIGNAL, 0, 'AbortSignal'];
export const POS_INT_RULE = [KIND_INT, [1, MAX_SAFE], 'positive integer'];
export const POS_SAFE_RULE = [KIND_INT, [1, MAX_SAFE], 'positive safe integer'];
export const NONNEG_INT_RULE = [KIND_INT, [0, MAX_SAFE], 'nonnegative integer'];
export const READ_AS_RULE = [KIND_ENUM, SPACES, 'srgb or display-p3'];
export const READ_AS_DOOR_RULE = [KIND_ENUM, SPACES, 'srgb|display-p3'];
export const WEBGPU_RULE = [KIND_ENUM, WEBGPU, "'required', false or omitted"];
export const WEBGPU_CONFIG_RULE = [KIND_ENUM, WEBGPU, 'required|false|omit'];
export const FULL_MODULE_WORDS = 'jpegxl/max';
export const EFFORT_9_RULE = [KIND_INT, [1, 9, EFFORT_TEN_WORDS], 'integer 1-9'];
export const EFFORT_RAPIER_RULE = [KIND_INT, [2, 9, EFFORT_TEN_WORDS], 'integer 2-9'];
export const EFFORT_10_RULE = [KIND_INT, [1, 10], 'integer 1-10'];
export const QUALITY_RULE = [KIND_NUM, [1, 100], 'number 1-100'];
export const FINITE_RULE = [KIND_NUM, [-1 / 0, 1 / 0], 'finite number'];
export const MAX_ERROR_RULE = [KIND_INT, [0, 8], 'integer 0-8'];
const CAPTURE_COMPLETE_REFUSE = [KIND_REFUSE, 0, 'use jpegxl/capture-complete', 'JXL_UNSUPPORTED'];
const INPLACE_WHOLE = '=Invalid $; use a positive whole number.';

export const ENCODE_TABLE = {
  onProgress: FN_RULE,
  signal: SIGNAL_RULE,
  fidelity: 0,
  effort: 0,
  readAs: READ_AS_RULE,
  gainMap: BOOL_RULE,
  jpeg: [KIND_ENUM, PIXELS_ONLY, "'pixels' or omitted"],
  progressive: 0,
  webgpu: WEBGPU_RULE,
  maxPixels: POS_INT_RULE,
  features: 0,
};

export const ENCODE_FEATURES_TABLE = {
  level: 0,
  upsampling: 0,
  upsamplingWeights: 0,
  transforms: 0,
  quantization: 0,
  coefficientOrders: 0,
  progressive: 0,
  noise: 0,
  lfFrames: 0,
  firstRegion: 0,
};

export const ENCODE_DOOR_TABLE = {
  fidelity: 0,
  effort: 0,
  readAs: READ_AS_DOOR_RULE,
  jpeg: [KIND_ENUM, PIXELS_ONLY, 'pixels or omit'],
  gainMap: BOOL_RULE,
  progressive: 0,
  webgpu: WEBGPU_RULE,
  maxPixels: POS_INT_RULE,
  firstRegion: 0,
  signal: 0,
  onProgress: 0,
};

export const CAPTURE_TABLE = {
  readAs: READ_AS_RULE,
  maxPixels: POS_INT_RULE,
  effort: EFFORT_9_RULE,
  fidelity: 0,
  features: 0,
  signal: 0,
  onProgress: 0,
};

export const CAPTURE_RECTS_TABLE = {
  exactRects: CAPTURE_COMPLETE_REFUSE,
  photoRects: CAPTURE_COMPLETE_REFUSE,
};

export const CAPTURE_DOOR_TABLE = {
  readAs: READ_AS_DOOR_RULE,
  maxPixels: POS_INT_RULE,
  effort: EFFORT_9_RULE,
  fidelity: 0,
  signal: 0,
  onProgress: 0,
};

export const VARIANT_OUTPUT_TABLE = {
  fidelity: 0,
  effort: 0,
  progressive: 0,
  jpeg: 0,
  maxBytes: 0,
};

export const SMALLER_TABLE = {
  quality: QUALITY_RULE,
  subsampling: [KIND_ENUM, ['4:2:0', '4:4:4'], "'4:2:0' or '4:4:4'"],
  progressive: BOOL_RULE,
  method: [KIND_ENUM, ['rewrite', 'pixels'], "'rewrite' or 'pixels'"],
  maxPixels: POS_SAFE_RULE,
  signal: SIGNAL_RULE,
  onProgress: FN_RULE,
};

export const CODEC_CONFIG_TABLE = {
  workerFactory: FN_RULE,
  webgpu: WEBGPU_CONFIG_RULE,
  maxPendingBytes: POS_SAFE_RULE,
  maxPixels: POS_SAFE_RULE,
  helpers: 0,
  maxPendingJobs: POS_SAFE_RULE,
  workerStartupTimeout: [KIND_INT, [1, MAX_TIMEOUT], 'positive safe integer', 'JXL_OPTIONS', '<=2147483647 ms'],
};

export const INPLACE_QUEUE_TABLE = {
  workerFactory: [KIND_FN, 0, '=Invalid $; pass a function.'],
  workerStartupTimeout: [KIND_INT, [1, MAX_TIMEOUT], INPLACE_WHOLE],
  maxPendingBytes: [KIND_INT, [1, MAX_SAFE], INPLACE_WHOLE],
  maxPendingJobs: [KIND_INT, [1, MAX_SAFE], INPLACE_WHOLE],
};

export const HELPER_TABLE = {
  count: NONNEG_INT_RULE,
  memoryBytes: 0,
};

export const DECODE_TABLE = {
  applyOrientation: BOOL_RULE,
  unpremultiplyAlpha: BOOL_RULE,
  renderSpotColors: BOOL_RULE,
  planes: BOOL_RULE,
  extraChannels: BOOL_RULE,
  partial: BOOL_RULE,
  firstFrame: BOOL_RULE,
  components: BOOL_RULE,
  format: [KIND_ENUM, DECODE_FORMATS, 'auto|uint8|uint16|float32'],
  maxInputBytes: POS_SAFE_RULE,
  maxPixels: 0,
  maxDimension: POS_SAFE_RULE,
  maxFrames: POS_SAFE_RULE,
  maxTotalSamples: POS_SAFE_RULE,
  maxBoxes: POS_SAFE_RULE,
  maxMetadataBytes: POS_SAFE_RULE,
  signal: SIGNAL_RULE,
  colorSpace: 0,
  region: 0,
  onFrame: 0,
  onProgress: 0,
};

export const HEADER_LIMITS_TABLE = {
  maxInputBytes: POS_SAFE_RULE,
  maxBoxes: POS_SAFE_RULE,
  maxPixels: POS_SAFE_RULE,
  maxDimension: POS_SAFE_RULE,
  maxMetadataBytes: POS_SAFE_RULE,
};

const bad = (name, words, code = 'JXL_OPTIONS') => {
  throw fail(code, words[0] === '=' ? words.slice(1).replace('$', name) : `${name}: ${words}`);
};

export function checkField(name, value, rule, prefix = '') {
  if (!rule || value === undefined) return value;
  const [kind, range, words, code, highWords] = rule;
  const label = prefix ? prefix + name : name;
  if (kind === KIND_REFUSE) bad(label, words, code);
  else if (kind === KIND_FN) { if (typeof value !== 'function') bad(label, words, code); }
  else if (kind === KIND_BOOL) { if (typeof value !== 'boolean') bad(label, words, code); }
  else if (kind === KIND_SIGNAL) admitSignal(value);
  else if (kind === KIND_ENUM) { if (!range.includes(value)) bad(label, words, code); }
  else if (kind === KIND_INT) {
    if (value === 10 && range[2]) bad(label, range[2], code);
    if (!Number.isSafeInteger(value) || value < range[0]) bad(label, words, code);
    if (value > range[1]) bad(label, highWords ?? words, code);
  } else if (!(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) && kind === KIND_NUM && (typeof value !== 'number' || !Number.isFinite(value) || value < range[0] || value > range[1])) {
    bad(label, words, code);
  }
  return value;
}

export function admitUnknown(options, table, unknown) {
  for (const key of Object.keys(options)) if (!Object.hasOwn(table, key)) throw unknown(key);
}

export function admitTable(options, table, unknown, prefix = '', hooks = null) {
  if (unknown !== null) admitUnknown(options, table, unknown);
  for (const [key, rule] of Object.entries(table)) {
    if (rule) checkField(key, options[key], rule, prefix);
    if (hooks?.[key]) hooks[key](options[key]);
  }
  return options;
}
