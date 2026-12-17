// SPDX-License-Identifier: MIT
import type {Bytes, Job} from './index.mjs';
import type {PlanarImage, ChannelOptions} from './channels.mjs';
export type PatchBlend = 'none' | 'replace' | 'add' | 'multiply' | 'blend-above' | 'blend-below'
  | 'alpha-weighted-add-above' | 'alpha-weighted-add-below';
export const PATCH_BLEND_MODES: readonly PatchBlend[];
export interface PatchPosition {
  x: number;
  y: number;
  blend?: PatchBlend;
  alphaBlend?: PatchBlend;
  clamp?: boolean;
  alphaClamp?: boolean;
}
export interface AuthoredPatch {
  sourceX: number;
  sourceY: number;
  width: number;
  height: number;
  positions: readonly PatchPosition[];
}
export interface PatchOptions {
  atlas: {data: Uint8Array | Uint8ClampedArray; width: number; height: number};
  patches: readonly AuthoredPatch[];
  colorSpace?: 'srgb' | 'display-p3';
  effort?: number;
  baseError?: number;
  orientation?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  level?: 5 | 10;
}
export function encodePatches(data: Uint8Array | Uint8ClampedArray, width: number, height: number, options: PatchOptions): Bytes;
export function encodePatchesSteps(data: Uint8Array | Uint8ClampedArray, width: number, height: number, options: PatchOptions): Job;

export interface PatchChannelBlend {
  blend?: PatchBlend;
  alpha?: number;
  clamp?: boolean;
}
export interface PatchCompositionPosition extends PatchChannelBlend {
  x: number;
  y: number;
  extraBlending?: readonly (PatchBlend | PatchChannelBlend)[];
}
export interface CompositionPatch {
  reference?: 0 | 1 | 2 | 3;
  sourceX: number;
  sourceY: number;
  width: number;
  height: number;
  positions: readonly PatchCompositionPosition[];
}
export interface PatchFrameSource {
  image?: PlanarImage;
  bytes?: Uint8Array;
  options?: Pick<ChannelOptions, 'groupSize' | 'predictor' | 'weightedPredictor' | 'upsampling' | 'transforms' |
    'squeeze' | 'progressive' | 'maxTransformBytes'>;
}
export interface PatchReferenceSource extends PatchFrameSource {slot: 0 | 1 | 2 | 3}
export interface PatchComposition {
  base: PatchFrameSource;
  references: readonly PatchReferenceSource[];
  patches: readonly CompositionPatch[];
}
export interface PatchCompositionOptions extends Omit<ChannelOptions, 'preview'> {
  preview?: PlanarImage;
}
export function encodePatchComposition(image: PatchComposition, options?: PatchCompositionOptions): Bytes;
export function encodePatchCompositionSteps(image: PatchComposition, options?: PatchCompositionOptions): Job;
