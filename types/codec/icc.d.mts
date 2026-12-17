// SPDX-License-Identifier: MIT
import type {Pixels, Bytes, EncodeOptions, Job, Limits} from './index.mjs';
import type {BitWriter} from './writer.mjs';
export type {Pixels, Bytes, Job} from './index.mjs';
export const LIMITS: Limits;

export type ICCCompression = 'auto' | 'prefix' | 'lz77';
export type Chromaticity = readonly [x: number, y: number];
export type RenderingIntent = 'perceptual' | 'relative' | 'saturation' | 'absolute';
export type ExtendedTransferFunction = 'srgb' | 'linear' | 'pq' | 'hlg' | 'bt709' | 'dci';
export type OriginalColorSpace = 'rgb' | 'gray' | 'xyb' | 'unknown';

export interface ColorEncoding {
  space?: OriginalColorSpace | undefined;
  whitePoint?: 'd65' | 'e' | 'dci' | Chromaticity | undefined;
  primaries?: 'srgb' | 'display-p3' | 'rec2020' | readonly [Chromaticity, Chromaticity, Chromaticity] | undefined;
  transferFunction?: ExtendedTransferFunction | undefined;
  gamma?: number | undefined;
  renderingIntent?: RenderingIntent | undefined;
}

export interface ToneMapping {
  intensityTarget?: number | undefined;
  minNits?: number | undefined;
  relativeToMaxDisplay?: boolean | undefined;
  linearBelow?: number | undefined;
}

export interface ProfileOptions extends EncodeOptions {
  icc?: Uint8Array | undefined;
  iccCompression?: ICCCompression | undefined;
  colorEncoding?: ColorEncoding | undefined;
  toneMapping?: ToneMapping | undefined;
  effort?: 1 | 2 | undefined;
  level?: 5 | 10 | undefined;
}

export function encodeProfile(data: Pixels, width: number, height: number, options?: ProfileOptions): Bytes;
export function encodeProfileSteps(data: Pixels, width: number, height: number, options?: ProfileOptions): Job;

export interface PreparedICC {
  colorData: BitWriter;
  iccData: BitWriter;
  colorChannels: 1 | 3;
  level: 5 | 10;
}
export function prepareICC(profile: Uint8Array, options?: {
  level?: 5 | 10;
  compression?: ICCCompression;
  colorSpace?: 'rgb' | 'gray' | 'cmyk';
  colorEncoding?: {space: OriginalColorSpace};
}): PreparedICC;
