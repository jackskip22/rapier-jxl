// SPDX-License-Identifier: MIT
import type {Pixels, Bytes, Job, Limits} from './index.mjs';
import type {PhotoOptions} from './photo.mjs';
import type {ExtraChannel} from './channels.mjs';
export type {Pixels, Bytes, ColorSpace, SampleFormat, TransferFunction, Limits, ErrorCode, EncoderError, Job} from './index.mjs';
export type {PhotoOptions} from './photo.mjs';

export type TransformName = 'dct8' | 'identity' | 'dct2' | 'dct4' | 'dct16' | 'dct32'
  | 'dct16x8' | 'dct8x16' | 'dct32x8' | 'dct8x32' | 'dct32x16' | 'dct16x32' | 'dct4x8' | 'dct8x4'
  | 'afv0' | 'afv1' | 'afv2' | 'afv3' | 'dct64' | 'dct64x32' | 'dct32x64' | 'dct128'
  | 'dct128x64' | 'dct64x128' | 'dct256' | 'dct256x128' | 'dct128x256';
export interface Transform {
  readonly name: TransformName;
  readonly id: number;
  readonly width: number;
  readonly height: number;
  readonly table: number;
}
export const TRANSFORMS: readonly Transform[];
export type CoefficientOrderBucketName = 'dct8' | 'small' | 'dct16' | 'dct32' | 'dct16x8' | 'dct32x8'
  | 'dct32x16' | 'dct64' | 'dct64x32' | 'dct128' | 'dct128x64' | 'dct256' | 'dct256x128';
export interface CoefficientOrderBucket {
  readonly name: CoefficientOrderBucketName;
  readonly id: number;
  readonly width: number;
  readonly height: number;
  readonly lowFrequencyCount: number;
  readonly strategies: readonly TransformName[];
}
export const COEFFICIENT_ORDER_BUCKETS: readonly CoefficientOrderBucket[];
export type CoefficientOrderChannels = readonly [ArrayLike<number> | null, ArrayLike<number> | null, ArrayLike<number> | null];
export type CoefficientOrderMap = Partial<Record<CoefficientOrderBucketName, CoefficientOrderChannels>>;
export type CoefficientOrders = CoefficientOrderMap | {passes: readonly CoefficientOrderMap[]};
export const LIMITS: Limits;
export interface ProgressivePass { downsample: 1 | 2 | 4 | 8; shift: 0 | 1 | 2 | 3; }
export interface ProgressivePlan { passes: readonly ProgressivePass[]; }
export type QuantizationVectors = readonly [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>];
export type CompactQuantization =
  | {mode: 'library'}
  | {mode: 'identity'; weights: QuantizationVectors}
  | {mode: 'dct2'; weights: QuantizationVectors}
  | {mode: 'dct4'; bands: QuantizationVectors; multipliers: QuantizationVectors}
  | {mode: 'dct4x8'; bands: QuantizationVectors; multipliers: ArrayLike<number>}
  | {mode: 'afv'; weights: QuantizationVectors; bands4x8: QuantizationVectors; bands4x4: QuantizationVectors}
  | {mode: 'dct'; bands: QuantizationVectors};
export type Quantization = Partial<Record<TransformName, QuantizationVectors | CompactQuantization>>
  & {dc?: ArrayLike<number> | undefined};
export type Noise = false | 'photon' | {iso: number} | readonly number[] | Float32Array | Float64Array;
export interface AdvancedPhotoOptions extends PhotoOptions {
  extraChannels?: readonly ExtraChannel[] | undefined;
  level?: 5 | 10 | undefined;
  upsampling?: 1 | 2 | 4 | 8 | undefined;
  upsamplingWeights?: Partial<Record<2 | 4 | 8, readonly number[] | Float32Array | Float64Array>> | undefined;
  transforms?: 'auto' | TransformName | readonly TransformName[] | undefined;
  quantization?: Quantization | undefined;
  coefficientOrders?: CoefficientOrders | undefined;
  progressive?: boolean | 'spectral' | 'successive' | 'responsive' | ProgressivePlan | undefined;
  noise?: Noise | undefined;
  lfFrames?: boolean | 1 | 2 | 3 | 4 | undefined;
  orientation?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | undefined;
}
export function photonNoise(width: number, height: number, iso?: number): Float64Array;
export function encodePhoto(data: Pixels, width: number, height: number, options?: AdvancedPhotoOptions): Bytes;
export function encodePhotoSteps(data: Pixels, width: number, height: number, options?: AdvancedPhotoOptions): Job;
