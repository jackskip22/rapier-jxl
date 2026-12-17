// SPDX-License-Identifier: MIT
import type {Pixels, Bytes, Limits} from './index.mjs';
export type {Pixels, Bytes, ColorSpace, SampleFormat, TransferFunction, Limits, EncodeOptions, ErrorCode, EncoderError} from './index.mjs';
import type {EncodeOptions} from './index.mjs';
export const LIMITS: Limits & {readonly frames: number};
export interface Frame {
  data: Pixels;
  duration: number;
}
export interface Animation {
  width: number;
  height: number;
  loops?: number | undefined;
  frames: Frame[];
}
export interface AnimationOptions extends EncodeOptions {
    lossless?: boolean | undefined;
    effort?: number | undefined;
  photo?: boolean | undefined;
    filter?: 'auto' | 'off' | undefined;
    signal?: AbortSignal | undefined;
    progress?: ((fraction: number) => void) | undefined;
}
export function encodeAnimation(animation: Animation, options?: AnimationOptions): Bytes;
export interface AnimationJob extends Generator<number, Bytes | undefined, boolean | undefined> {
  bytes: Bytes | null;
  hurry: boolean;
  [Symbol.iterator](): this;
}
export function encodeAnimationSteps(animation: Animation, options?: AnimationOptions): AnimationJob;
