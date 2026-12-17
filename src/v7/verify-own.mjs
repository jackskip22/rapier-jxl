// SPDX-License-Identifier: MIT
import {decode} from './decode.mjs';
import {restoreJPEG} from '../jpeg-reconstruction.mjs';
import {brotliDictionary} from '../brotli-dictionary.mjs';
import {decodeJpegPixels} from '../jpeg-scaled-decode.mjs';
import {prepareKernels} from '../kernels.mjs';
import {compileJpegKernels} from '../jpeg-kernels.mjs';
import {fromDecoded} from './describe.mjs';
import {check, PIXELS} from './primitives.mjs';
import {restoreSteps} from './jpeg-restore-steps.mjs';
import {jpegAnswer, jpegJob, jpegSteps} from '../jpeg-job.mjs';
import {part} from '../bits.mjs';
import {varDCTSteps} from '../vardct.mjs';
const effortOneSteps = parsed => part(varDCTSteps(parsed, {}), 0, 1);
import {answer} from '../admit.mjs';

const referenceSteps = Object.freeze({prepare:prepareKernels,
  normalize:({maxPixels}) => ({maxPixels:Math.min(maxPixels,PIXELS)}),
  *open(plan,bytes) {
    return {bytes:answer(yield* jpegSteps(bytes,{effort:1,maxPixels:plan.maxPixels,bands:{from:0,packed:0}},effortOneSteps))};
  }});

export const ownDecoder = {
  decode,
  restoreSteps,
  readJPEGSteps:() => referenceSteps,
  restore: (bytes, {maxPixels}) => restoreJPEG(bytes, brotliDictionary, {maxPixels}),
  readJPEGPixels: (bytes, options) => decodeJpegPixels(bytes, {maxPixels: Math.min(options.maxPixels, PIXELS), signal: options.signal, scale: 8}),
  async readJPEG(bytes, options) {
    await prepareKernels(); await compileJpegKernels(); check(options.signal);
    return fromDecoded(await decode(jpegAnswer(jpegJob(bytes, {effort: 1, maxPixels: Math.min(options.maxPixels, PIXELS)}, effortOneSteps)).bytes,
      {maxPixels: options.maxPixels, signal: options.signal}));
  },
};
