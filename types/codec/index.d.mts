// SPDX-License-Identifier: MIT
export type Pixels = Uint8Array | Uint8ClampedArray | Uint16Array | Float32Array;
export type Bytes = Uint8Array<ArrayBuffer>;
export type ColorSpace = 'srgb' | 'display-p3' | 'rec2020';
export type SampleFormat = 'uint' | 'float16' | 'float32';
export type TransferFunction = 'srgb' | 'linear' | 'pq' | 'hlg';
export interface Limits { readonly pixels: number; readonly edge: number; }
export const LIMITS: Limits;
export interface EncodeOptions {
    quality?: number | undefined;
  photo?: boolean | undefined;
  filter?: 'auto' | 'off' | undefined;
    colorSpace?: ColorSpace | undefined;
  
 bitDepth?: 8 | 10 | 12 | 16 | 32 | undefined;
  sampleFormat?: SampleFormat | undefined;
  transferFunction?: TransferFunction | undefined;
  intensityTarget?: number | undefined;
  alphaPremultiplied?: boolean | undefined;
  icc?: Uint8Array | undefined;
  iccCompression?: 'auto' | 'prefix' | 'lz77' | undefined;
}
export type ErrorCode = 'JXL_INPUT' | 'JXL_DIMENSIONS' | 'JXL_SIZE' | 'JXL_MEMORY' | 'JXL_JPEG' | 'JXL_RECONSTRUCTION' | 'JXL_TARGET';
export interface EncoderError extends Error { code: ErrorCode; }
export function encode(data: Pixels, width: number, height: number, options?: EncodeOptions): Bytes;
export interface Job<Output extends Uint8Array = Bytes> extends Generator<number, Output | undefined, undefined> {
  bytes: Output | null;
  hurry: boolean;
  return(value?: Output): IteratorResult<number, Output | undefined>;
  [Symbol.iterator](): this;
}
export function encodeSteps(data: Pixels, width: number, height: number, options?: EncodeOptions): Job;
export function encodeAsync(data: Pixels, width: number, height: number, options?: EncodeOptions & {gpu?: boolean | object}): Promise<Bytes>;
