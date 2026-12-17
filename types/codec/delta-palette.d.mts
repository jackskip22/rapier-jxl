// SPDX-License-Identifier: MIT
import type {Bytes, Job} from './index.mjs';

export interface DeltaPaletteOptions {
  colorSpace?: 'srgb' | 'display-p3' | undefined;
  paletteMode?: 'auto' | 'implicit' | 'explicit' | 'hybrid' | undefined;
  deltaPredictor?: 'auto' | 'left' | 'top' | 'average' | 'gradient' | 'weighted' | undefined;
  maxDeltaEntries?: number | undefined;
  maxPaletteColors?: number | undefined;
  groupSize?: 128 | 256 | 512 | 1024 | undefined;
  screenEffort?: number | undefined;
}

export function encodeDeltaPalette(data: Uint8Array | Uint8ClampedArray, width: number, height: number, options?: DeltaPaletteOptions): Bytes;
export function encodeDeltaPaletteSteps(data: Uint8Array | Uint8ClampedArray, width: number, height: number, options?: DeltaPaletteOptions): Job;
