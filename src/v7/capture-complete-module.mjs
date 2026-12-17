// SPDX-License-Identifier: MIT
import {configuredDecoder, DECODER_SNAPSHOT} from '../decoder-setting.mjs';
import {captureWith} from './capture-core.mjs';
import {imageResult} from './result.mjs';
import {readTexture} from './texture.mjs';
import {admitCapturePhoto, captureRectangles} from './capture-photo-options.mjs';
import {captureRunner, prepareCapturePhoto} from './run-capture-photo.mjs';
import {stillWholeLowCaptureSteps, prepareStillWholeLow} from './still-whole-low.mjs';
import {CAPTURE_TOOLS_COMPLETE} from '../capture-ans.mjs';
import {CAPTURE_COMPLETE, carriedBy} from './capture-levels.mjs';
import {declared, preparedAlone} from './primitives.mjs';
import {captureSupported} from './capture-support.mjs';
import {photoKernels} from '../capture-kernels.mjs';
import {verbSteps, STEPS} from './verb-steps.mjs';
export const supported = async feature => {
  if (feature === 'webgpu') return false;
  if (!await captureSupported(feature)) return false;
  try { return !!await photoKernels().prepare(); } catch { return false; }
};
export const prepare = preparedAlone(() => prepareCapturePhoto().catch(error => { throw declared(error); }));
const carried = carriedBy('rapier-jxl/capture-complete', CAPTURE_COMPLETE);
const runCaptureCompleteCpu = captureRunner(CAPTURE_TOOLS_COMPLETE, {wholeLow: stillWholeLowCaptureSteps, prepareWholeLow: prepareStillWholeLow});
export const capture = captureWith(readTexture, {admit: options => { const f = admitCapturePhoto(options, carried); if (f && typeof f === 'object') f[DECODER_SNAPSHOT] = configuredDecoder(); return f; }, rectangles: captureRectangles, run: runCaptureCompleteCpu}, imageResult);
if (!(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true)) Object.defineProperty(capture, STEPS, {value: verbSteps('capture-complete:rapier-jxl', capture,
  {taken: ['fidelity', 'effort', 'exactRects', 'photoRects', 'textComplete', 'maxPixels'], rows: true})});
