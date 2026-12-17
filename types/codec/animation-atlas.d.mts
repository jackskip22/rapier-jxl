// SPDX-License-Identifier: MIT
import type {Animation, AnimationOptions, AnimationJob} from './animation.mjs';
import type {Bytes} from './index.mjs';

export interface AtlasSearchOptions {
  strategy?: 'auto' | 'glyphs' | 'tiles';
  tileSize?: 4 | 8 | 16 | 32 | 64;
  maxEntries?: number;
  maxPixels?: number;
  minUses?: number;
}
export interface AnimationAtlasPlan {
  atlas: {data: Uint8Array | Uint8ClampedArray; width: number; height: number};
  patches: readonly {
    sourceX: number;
    sourceY: number;
    width: number;
    height: number;
    positions: readonly {frame: number; x: number; y: number}[];
  }[];
}
export interface AnimationAtlasOptions extends AnimationOptions {
  atlas?: AnimationAtlasPlan;
  atlasMode?: 'auto' | 'force' | 'off';
  atlasSearch?: AtlasSearchOptions;
}

export function buildAnimationAtlas(animation: Animation, options?: AtlasSearchOptions): AnimationAtlasPlan | null;
export function encodeAnimationAtlas(animation: Animation, options?: AnimationAtlasOptions): Bytes;
export function encodeAnimationAtlasSteps(animation: Animation, options?: AnimationAtlasOptions): AnimationJob;
