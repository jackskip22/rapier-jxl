// SPDX-License-Identifier: MIT
import type {Bytes, Job} from './index.mjs';
export type SplinePoint = readonly [number, number];
export interface QuantizedSpline {
  controlPoints: readonly SplinePoint[];
  colorDct: readonly [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>];
  sigmaDct: ArrayLike<number>;
  quantizationAdjustment?: number;
}
export interface SplineStrokeOptions {
  colorXYB: readonly [number, number, number];
  sigma: number;
  quantizationAdjustment?: number;
}
export interface SplineOptions {
  splines: readonly QuantizedSpline[];
  quantizationAdjustment?: number;
  quality?: number;
  effort?: number;
  filter?: 'auto' | 'off';
  orientation?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  level?: 5 | 10;
}
export function splineStroke(controlPoints: readonly SplinePoint[], options: SplineStrokeOptions): QuantizedSpline;
export function encodeSplines(data: Uint8Array | Uint8ClampedArray, width: number, height: number, options: SplineOptions): Bytes;
export function encodeSplinesSteps(data: Uint8Array | Uint8ClampedArray, width: number, height: number, options: SplineOptions): Job;
