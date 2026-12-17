import {timedSteps} from '../stage-trace.mjs';
// SPDX-License-Identifier: MIT
import {admitOptions, admitPixels, admitPhotoFilter} from '../admit.mjs';
import {admitSampleFormat} from '../admit-samples.mjs';
import {opaquePixels} from '../lossless.mjs';
import {screenLike} from '../screen-samples.mjs';
import {preferXYB} from '../photo-xyb.mjs';
import {MEASURED_EFFORT, STILL_MEASURED_EFFORT} from '../effort-level.mjs';
import {lowPhotoPictureSteps, lowOtherPhotoSteps} from '../photo-low.mjs';
import {gradient} from './intent-quality.mjs';
import {grainSample, singleGroup, smallPictures} from '../photo-v6-settings.mjs';
export {encodeLowSplit, makeLowUpload, finishLowUpload, closeLowUpload} from '../photo-low.mjs';

export const smoothDecides = ({quality}, width = Infinity, height = Infinity) => quality < 80 || (smallPictures() && singleGroup(width, height));
export const smoothPhoto = (data, width, height, facts = null) => (facts?.gradient ?? gradient({data, width, height})) < 8 ||
  grainSample(data, width, height).curvature > 1.25;
export function lowPhotoSteps(data, width, height, options, route = lowPhotoRoute(data, width, height, options), lexer = null) {
  const steps = route === 'xyb' || route === 'xyb-smooth' ? lowPhotoPictureSteps(data, width, height, {...options, screen: false, smooth: route === 'xyb-smooth',
      ...((lexer?.lfGroup && options.effort >= 3) && {chooseLfGroup: () => lexer.lfGroup(data, width, height, options.lowIntent)})})
    : route === 'other' ? lowOtherPhotoSteps(data, width, height, options) : null;
  return steps && timedSteps('low-encode', steps);
}
export function lowPhotoRoute(data, width, height, options, facts = null) {
  if (options.lowIntent === undefined || options.effort < 1 || options.effort >= MEASURED_EFFORT || options.quality >= 100) return null;
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) return null;
  const samples = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? {native8: true} : admitSampleFormat(data, options);
  if (!samples.native8 || samples.iccSpace || (options.colorSpace ?? 'srgb') !== 'srgb' ||
      options.photo === false || options.orientation !== undefined || options.extraChannels !== undefined) return null;
  admitPixels(data, width, height); admitOptions(options); admitPhotoFilter(options);
  if (facts ? facts.screenLike : screenLike(data, width, height)) return null;
  const xyb = (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) &&
    !(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) &&
    !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
    options.effort === STILL_MEASURED_EFFORT && Number.isFinite(options.measuredScore)) || (facts ? facts.preferXYB : Math.min(width, height) < 128 || preferXYB(data, width, height));
  if (!xyb && options.effort < 4) return null;
  if (facts) { if (facts.alpha) return null; }
  else if (!opaquePixels(data)) return null;
  return xyb ? smoothDecides(options, width, height) && smoothPhoto(data, width, height, facts) ? 'xyb-smooth' : 'xyb' : 'other';
}
