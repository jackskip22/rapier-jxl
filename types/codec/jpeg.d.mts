// SPDX-License-Identifier: MIT
import type {Bytes, Job, Limits} from './index.mjs';
export type {Bytes, Limits, ErrorCode, EncoderError, Job} from './index.mjs';
export const LIMITS: Limits;
export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export interface Transcoded {
    bytes: Bytes;
    width: number; height: number;
    orientation: Orientation;
}
export interface TranscodeOptions {
  effort?: number | undefined;
  icc?: 'preserve' | undefined;
  iccCompression?: 'auto' | 'prefix' | 'lz77' | undefined;
}
export function transcode(jpeg: Uint8Array, options?: TranscodeOptions): Transcoded;
export interface TranscodeJob extends Job { width?: number; height?: number; orientation?: Orientation; }
export function transcodeSteps(jpeg: Uint8Array, options?: TranscodeOptions): TranscodeJob;
export function reconstructJPEG(bytes: Uint8Array): Bytes | null;
