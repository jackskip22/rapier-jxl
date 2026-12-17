// SPDX-License-Identifier: MIT
import type {ColorEncoding, EncodedInput} from './types.mjs';
export type {EncodedInput};

export interface HdrPicture {
  data: Uint16Array | Float32Array;
  width: number;
  height: number;
  bitDepth: 16 | 32;
  sampleFormat: 'float16' | 'float32';
  colorSpace?: 'srgb' | 'display-p3' | 'rec2020' | undefined;
  colorEncoding?: Pick<ColorEncoding, 'space' | 'whitePoint' | 'primaries'>;
  transferFunction: 'linear';
  alphaPremultiplied: boolean;
  intensityTarget?: number | undefined;
  parts?: number | undefined;
}
export interface HdrOptions {
  window?: 'data' | 'display' | undefined;
  maxPixels?: number;
}
export function read(input: EncodedInput | Blob, options?: HdrOptions): Promise<HdrPicture>;

export type {CodecError, ErrorCode} from './types.mjs';
