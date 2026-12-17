// SPDX-License-Identifier: MIT
import type {Bytes, Job, Limits} from './index.mjs';
import type {PlanarImage, ChannelOptions} from './channels.mjs';
export type {Bytes, Job, PlanarImage} from './channels.mjs';
export const LIMITS: Limits;
export const LAYER_BLEND_MODES: Readonly<{replace: 0; add: 1; blend: 2; muladd: 3; multiply: 4}>;
export type LayerBlendMode = keyof typeof LAYER_BLEND_MODES;
export interface LayerBlend {
  blend?: LayerBlendMode;
  source?: 0 | 1 | 2 | 3;
  alpha?: number;
  clamp?: boolean;
}
export interface Layer extends LayerBlend {
  image?: PlanarImage;
  bytes?: Uint8Array;
  x?: number;
  y?: number;
  saveAs?: 0 | 1 | 2 | 3;
  referenceOnly?: boolean;
  skipProgressive?: boolean;
  beforeColorTransform?: boolean;
  name?: string;
  extraBlending?: readonly (LayerBlendMode | LayerBlend)[];
  options?: Pick<ChannelOptions, 'groupSize' | 'predictor' | 'upsampling'>;
}
export interface LayeredImage {width: number; height: number; layers: readonly Layer[]}
export interface LayerOptions extends Omit<ChannelOptions, 'preview'> {
  preview?: PlanarImage;
}
export function encodeLayers(image: LayeredImage, options?: LayerOptions): Bytes;
export function encodeLayersSteps(image: LayeredImage, options?: LayerOptions): Job;
