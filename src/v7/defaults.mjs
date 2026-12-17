// SPDX-License-Identifier: MIT
const PHOTO_FIDELITY = /* @__PURE__ */ Object.freeze({quality: 90});
export const ENCODE_DEFAULTS = /* @__PURE__ */ Object.freeze({effort: 7, fidelity: PHOTO_FIDELITY});
export const UPLOAD_DEFAULTS = /* @__PURE__ */ Object.freeze({effort: 3, fidelity: PHOTO_FIDELITY});
export const CAPTURE_DEFAULTS = /* @__PURE__ */ Object.freeze({effort: 3, fidelity: 'exact'});
export const TEN_DEFAULTS = /* @__PURE__ */ Object.freeze({effort: 7, fidelity: PHOTO_FIDELITY});
export const JPEG_DEFAULTS = /* @__PURE__ */ Object.freeze({effort: ENCODE_DEFAULTS.effort});
export const HELPER_DEFAULTS = /* @__PURE__ */ Object.freeze({count: 0});
const frozen = value => Object.isFrozen(value) ? value : Object.freeze(Object.fromEntries(Object.entries(value).map(([k, v]) =>
  [k, v && typeof v === 'object' ? frozen(v) : v])));
export const CLI_DEFAULTS = /* @__PURE__ */ frozen({effort: 7, fidelity: {quality: 90}, helpers: 0});
export const PRODUCT_DEFAULTS = /* @__PURE__ */ frozen({
  cli: CLI_DEFAULTS,
  editor: {effort: 7, fidelity: {quality: 90}, jpeg: {effort: 7}},
  website: {exact: {effort: 2, fidelity: 'exact'}, fast: {effort: 3, fidelity: {quality: 90}},
    small: {effort: 7, fidelity: {quality: 90}}},
  emdash: {effort: 7, fidelity: {quality: 90}},
  wordpress: {effort: 7, jpeg: {effort: 7}},
  payload: {effort: 3, jpeg: {effort: 7}},
  obsidian: {effort: 7, fidelity: {quality: 90}, animation: {effort: 3}},
  vscode: {effort: 7, fidelity: {quality: 90}},
  figma: {effort: 3, fidelity: {quality: 90}},
  workers: {effort: 3},
  snapdom: {effort: 3, fidelity: {quality: 92}},
});
export const CODEC_DEFAULTS = /* @__PURE__ */ Object.freeze({encode: ENCODE_DEFAULTS, upload: UPLOAD_DEFAULTS,
  capture: CAPTURE_DEFAULTS, animation: ENCODE_DEFAULTS, '10': TEN_DEFAULTS, jpeg: JPEG_DEFAULTS,
  helpers: HELPER_DEFAULTS, products: PRODUCT_DEFAULTS});
