// SPDX-License-Identifier: MIT
import {onCallEnd} from './call-scope.mjs';
let depth = 0, workers = 1, stage = null, slowStages = 0;
onCallEnd(() => { slowStages = 0; }, () => { slowStages = 0; });
export const offloading = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? () => false : kind => depth > 0 && (stage === null || stage === kind);
export const offloadWorkers = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? () => 1 : () => depth > 0 ? workers : 1;
export const callerIsSlow = () => slowStages >= 2;
export function noteCallerPace(callerAvg, helperAvg) {
  if (!(callerAvg > 0 && helperAvg > 0)) return false;
  const ratio = callerAvg / helperAvg;
  if (ratio > 2.2) { slowStages = 2; return true; }
  if (ratio > 1.5) { slowStages++; return true; }
  if (ratio < 1.3 && slowStages > 0) slowStages = 0;
  return false;
}
export const stepOffloaded = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? null : function stepOffloaded(steps, reply, count = 1, only = null) {
  const outer = [workers, stage]; depth++; workers = count; stage = only;
  try { return steps.next(reply); } finally { depth--; [workers, stage] = outer; }
}
export const sharing = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? () => false : kind => offloading(kind) && typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated !== false;
export const shareable = (Type, length) => (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && sharing()) ? new Type(new SharedArrayBuffer(length * Type.BYTES_PER_ELEMENT)) : new Type(length);
