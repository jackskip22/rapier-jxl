// SPDX-License-Identifier: MIT
import {LOOK_SCALE} from './look-scale-data.mjs';
import {configuredUnifiedLookScale} from './unified-look-scale.mjs';
export const S2_LOOK = typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true;
export const LOOK_METRIC = S2_LOOK ? 'ssimulacra2' : 'unified-look';
export const lookMetadata = () => (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? {metric: 'ssimulacra2'}
  : {metric: 'unified-look', scale: (typeof __RAPIER_JXL_UNIFIED_LOOK__ !== 'undefined' && __RAPIER_JXL_UNIFIED_LOOK__) ? configuredUnifiedLookScale().id : 'fitted:' + LOOK_SCALE.source.scale};
export const METER = /* @__PURE__ */ Object.freeze({display: /* @__PURE__ */ Object.freeze({maxLuminance: 200, contrast: 1000, ambientLux: 250, reflectivity: 0.005, exposure: 1, ppd: 25.23}),
  asymC0: 1, asymStrength: 0.45});
export const SCALE = (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? null : LOOK_SCALE, RESIDUALS = (typeof __RAPIER_JXL_S2_LOOK__ !== 'undefined' && __RAPIER_JXL_S2_LOOK__ === true) ? null : /* @__PURE__ */ (() => LOOK_SCALE.residuals)();
export const LAND_READS_ALL = true;

export const lowLexer = () => (typeof __RAPIER_JXL_TEACH__ !== 'undefined' && __RAPIER_JXL_TEACH__ === false) ||
  globalThis.__RAPIER_JXL_LOW_LEXER !== false;
