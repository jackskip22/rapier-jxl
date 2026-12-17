// SPDX-License-Identifier: MIT
import type {Bytes, Job, Limits} from './index.mjs';
import type {DeltaPaletteOptions} from './delta-palette.mjs';
export type {Bytes, Job, EncoderError, ErrorCode} from './index.mjs';

export const LIMITS: Limits;
export interface GraphicsOptions extends Pick<DeltaPaletteOptions,
  'colorSpace' | 'deltaPredictor' | 'maxPaletteColors' | 'groupSize' | 'screenEffort'> {
  preset?: 'exact' | 'screen' | 'dither' | undefined;
  maxColorError?: number | undefined;
  paletteColors?: number | undefined;
  preserveEdges?: boolean | undefined;
  undither?: boolean | undefined;
  protectedMask?: Uint8Array | Uint8ClampedArray | undefined;
}

export function encodeGraphics(data: Uint8Array | Uint8ClampedArray, width: number, height: number, options?: GraphicsOptions): Bytes;
export function encodeGraphicsSteps(data: Uint8Array | Uint8ClampedArray, width: number, height: number, options?: GraphicsOptions): Job;
