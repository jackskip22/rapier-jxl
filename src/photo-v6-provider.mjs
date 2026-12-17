// SPDX-License-Identifier: MIT
import {complete} from './bits.mjs';
import {photoXYBSteps} from './photo-xyb.mjs';
import {photoXYBBands} from './photo-bands.mjs';
import {smallHost} from './memory-device.mjs';
import {v6Image, v6Options} from './photo-v6-planes.mjs';
import {v6For} from './photo-v6-settings.mjs';
import {fixedStrategyImage, lazyStrategyImage, materialize} from './varblock-core.mjs';
import {estimateBytes} from './coefficient-ans.mjs';
import {writeImageSteps} from './photo-image-write.mjs';
import {spannedSteps} from './photo-measured-steps.mjs';
import {journaling} from './step-journal.mjs';
export {S2_MARGIN} from './photo-whole-policy.mjs';

export function searchTransforms() { return null; }

export function stillPhotoProvider(prepared) {
  const {rgba, width, height} = prepared;
  return {
    width, height,
    base(quality, {filter = 'gaborish', fieldScale, lowScale, sharpness, keepPlanes = false, noLevels = false} = {}) {
      const recipe = arguments[1]?.recipe ?? null;
      if (filter === 'plain') {
        const plainOpts = {...v6For(width, height), ...prepared.color, ...(fieldScale !== undefined && {fieldScale}), ...(lowScale !== undefined && {lowScale}), ...(recipe && {recipe}), ...(sharpness && {sharpness}), ...(noLevels && {noLevels: true})};
        if (width * height > 2097152 && smallHost() && !prepared.whole && !prepared.retain && fieldScale === undefined && !keepPlanes) return complete(photoXYBBands(rgba, width, height, quality, plainOpts));
        return complete(photoXYBSteps(rgba, width, height, quality, {...plainOpts, dctCache: prepared.dctPlain, ...(keepPlanes && {keepPlanes})}));
      }
      return v6Image(prepared, quality, {...(fieldScale !== undefined && {fieldScale}), ...(lowScale !== undefined && {lowScale}), ...(recipe && {recipe}), ...(sharpness && {sharpness}), ...(keepPlanes && {keepPlanes}), ...(noLevels && {noLevels})});
    },
    *image(quality, options) { return this.base(quality, options); },
    blockOptions(base) { return {deadzone: base?.deadzone ?? v6Options(prepared, 75).deadzone, transforms: prepared.transforms ??= searchTransforms(prepared)}; },
    *layout(base, layout, options) {
      if (base.planeRows) return lazyStrategyImage(base, width, height, options, layout);
      const {transforms, ...deviceOptions} = options;
      const exact = yield {varblocks: {kind: 'layout', base, width, height, options: deviceOptions, layout}};
      return fixedStrategyImage(base, width, height, {...options, layout, ...(exact ? {exact} : {})}).image;
    },
    *write(image, effort) { return yield* (journaling() ? writeImageSteps(image, effort) : quietWriteSteps(image, effort)); },
    estimate(image) { return estimateBytes(materialize(image)); },
  };
}

const quietWriteSteps = (image, effort) => spannedSteps(writeImageSteps(image, effort));
