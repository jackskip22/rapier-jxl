// SPDX-License-Identifier: MIT
import type {Pixels, Bytes, EncodeOptions, Job, Limits} from './index.mjs';
export type {Pixels, Bytes, ColorSpace, SampleFormat, TransferFunction, Limits, EncodeOptions, ErrorCode, EncoderError, Job} from './index.mjs';
export const LIMITS: Limits;
export interface PhotoOptions extends Omit<EncodeOptions, 'photo'> {
  effort?: number | undefined;
}
export function encodePhoto(data: Pixels, width: number, height: number, options?: PhotoOptions): Bytes;
export function encodePhotoSteps(data: Pixels, width: number, height: number, options?: PhotoOptions): Job;
