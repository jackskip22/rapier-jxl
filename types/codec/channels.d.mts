// SPDX-License-Identifier: MIT
import type {Bytes, Job, Limits} from './index.mjs';
import type {ColorEncoding, ToneMapping, ICCCompression, ExtendedTransferFunction} from './icc.mjs';
export type {Bytes, Job} from './index.mjs';
export const LIMITS: Limits;
export const EXTRA_CHANNEL_TYPES: Readonly<{alpha: 0; depth: 1; spot: 2; selection: 3; black: 4; cfa: 5; thermal: 6; optional: 16}>;
export type ExtraChannelType = keyof typeof EXTRA_CHANNEL_TYPES;
export type ChannelSamples = Uint8Array | Uint8ClampedArray | Uint16Array | Uint32Array | Float32Array;
export interface ChannelPrecision {
  bitDepth?: number;
  sampleFormat?: 'uint' | 'float16' | 'float32' | 'float';
  exponentBits?: number;
}
export interface ExtraChannel extends ChannelPrecision {
  type: ExtraChannelType;
  data: ChannelSamples;
  dimShift?: 0 | 1 | 2 | 3;
  upsampling?: 1 | 2 | 4 | 8;
  name?: string;
  alphaPremultiplied?: boolean;
  spotColor?: readonly [number, number, number, number];
  cfaChannel?: number;
  tolerance?: number;
}
export interface PlanarImage {
  width: number;
  height: number;
  color: readonly [ChannelSamples] | readonly [ChannelSamples, ChannelSamples, ChannelSamples];
  extraChannels?: readonly ExtraChannel[];
}
export interface SqueezeStep {
  axis: 'x' | 'y';
  inPlace?: boolean;
  beginChannel?: number;
  channelCount?: number;
}
export interface WeightedPredictor {
  p1?: number;
  p2?: number;
  p3?: ArrayLike<number>;
  weights?: ArrayLike<number>;
}
export interface PlanarRCT {
  type: 'rct';
  beginChannel?: number;
  rctType?: number;
}
export interface PlanarPalette {
  type: 'palette';
  beginChannel?: number;
  channelCount?: number;
  mode?: 'colors' | 'implicit' | 'explicit' | 'hybrid';
  predictor?: 'zero' | 'left' | 'top' | 'average' | 'select' | 'gradient' | 'weighted';
  colors?: readonly ArrayLike<number>[];
  deltas?: readonly ArrayLike<number>[];
  maxColors?: number;
  maxDeltaEntries?: number;
}
export type PlanarTransform = PlanarRCT | PlanarPalette;
export interface ChannelOptions extends ChannelPrecision {
  quality?: 100;
  effort?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  groupSize?: 128 | 256 | 512 | 1024;
  predictor?: 'auto' | 'zero' | 'left' | 'top' | 'average' | 'gradient' | 'weighted';
  transforms?: false | readonly PlanarTransform[];
  squeeze?: false | 'default' | readonly SqueezeStep[];
  progressive?: boolean | 'resolution' | {passes: readonly (1 | 2 | 4 | 8)[]};
  weightedPredictor?: WeightedPredictor;
  maxTransformBytes?: number;
  upsampling?: 1 | 2 | 4 | 8;
  upsamplingWeights?: {2?: ArrayLike<number>; 4?: ArrayLike<number>; 8?: ArrayLike<number>};
  orientation?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  intrinsicSize?: {width: number; height: number};
  preview?: {maxDimension: number} | PlanarImage;
  colorSpace?: 'srgb' | 'display-p3' | 'rec2020';
  transferFunction?: ExtendedTransferFunction;
  colorEncoding?: ColorEncoding;
  toneMapping?: ToneMapping;
  intensityTarget?: number;
  icc?: Uint8Array;
  iccCompression?: ICCCompression;
  level?: 5 | 10;
}
export function encodeChannels(image: PlanarImage, options?: ChannelOptions): Bytes;
export function encodeChannelsSteps(image: PlanarImage, options?: ChannelOptions): Job;
