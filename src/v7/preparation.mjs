// SPDX-License-Identifier: MIT
import {inspectPhone} from './phone-container.mjs';
import {preparationWith} from './preparation-with.mjs';
import {retainedFit} from './preparation-plan.mjs';
import {readTexture} from './texture.mjs';


import {FULL_MODULE_WORDS} from './options-table.mjs';
export function preparation(encode, hooks, rapier = false) {
  const noTex = rapier || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true);
  return preparationWith(encode, {retainedFit: (typeof __RAPIER_JXL_STILL__ !== 'undefined' && __RAPIER_JXL_STILL__ === true) ? undefined : retainedFit, readTexture: noTex ? undefined : readTexture, phone: inspectPhone, device: true, ...hooks});
}
