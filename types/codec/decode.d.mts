// SPDX-License-Identifier: MIT
export type DecodeFormat = 'auto' | 'uint8' | 'uint16' | 'float32';
export type DecodedPixels = Uint8Array | Uint16Array | Float32Array;
export interface DecodeColorTarget {
  space: 'rgb' | 'gray' | 'xyb';
  whitePoint?: 'd65' | 'dci' | 'e' | 'd50' | [number, number];
  primaries?: 'srgb' | 'display-p3' | 'rec2020' | [[number, number], [number, number], [number, number]];
  transferFunction?: 'srgb' | 'linear' | 'bt709' | 'dci' | 'pq' | 'hlg' | 'gamma';
  gamma?: number;
  renderingIntent?: 0 | 1 | 2 | 3;
}
export interface DecodeLimits {
  maxPixels: number;
  maxDimension: number;
  maxSamples: number;
  maxRetainedSamples: number;
  maxTotalSamples: number;
  maxModularWork: number;
  maxFrames: number;
  maxBoxes: number;
  maxMetadataBytes: number;
  maxInputBytes: number;
  maxFeatureBytes: number;
  maxFeatureWork: number;
}
export const DECODE_LIMITS: Readonly<DecodeLimits>;
export interface DecodeOptions extends Partial<DecodeLimits> {
  format?: DecodeFormat;
  colorSpace?: 'original' | 'srgb' | 'linear-srgb' | 'display-p3' | 'rec2020' | 'xyb' | DecodeColorTarget;
  applyOrientation?: boolean;
  unpremultiplyAlpha?: boolean;
  renderSpotColors?: boolean;
  planes?: boolean;
  extraChannels?: boolean;
  region?: DecodeRegion;
  partial?: boolean;
  components?: boolean;
  firstFrame?: boolean;
  onFrame?: (frame: DecodedFrame, index: number) => void | PromiseLike<void>;
}
export interface DecodeRegion {x: number; y: number; width: number; height: number}
export interface DecodedBitDepth {bits: number; exponentBits: number; float: boolean}
export interface DecodedColorEncoding {
  space: string;
  spaceId?: number;
  wantICC?: boolean;
  whitePoint?: string | number[];
  primaries?: string | number[][];
  transferFunction?: string;
  gamma?: number;
  renderingIntent?: number;
  invertedCMYK?: boolean;
  iccSpace?: string | null;
  [key: string]: unknown;
}
export type DecodedExtraChannelType = 'alpha' | 'depth' | 'spot' | 'selection' | 'black' | 'cfa' | 'thermal' | 'unknown' | 'optional';
export interface DecodedExtraChannelPlane {
  type: DecodedExtraChannelType;
  name: string;
  data: Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer> | Float32Array<ArrayBuffer>;
  width: number;
  height: number;
  bitDepth: number;
  sampleFormat: 'uint' | 'float32';
  alphaPremultiplied?: boolean;
  spotColor?: [number, number, number, number];
  cfaChannel?: number;
}
export interface DecodedExtraChannel {
  type: number;
  bitDepth: DecodedBitDepth;
  dimShift: number;
  name: string;
  associated: boolean;
  spotColor?: number[];
  cfaChannel?: number;
  width: number;
  height: number;
  data: Float32Array;
}
export interface DecodedFrame<E extends boolean = false> {
  width: number;
  height: number;
  data: DecodedPixels;
  format: Exclude<DecodeFormat, 'auto'>;
  components?: 1 | 3 | 4;
  planes: Float32Array[];
  extraChannels: (E extends true ? DecodedExtraChannelPlane : DecodedExtraChannel)[];
  colorEncoding: DecodedColorEncoding;
  icc: Uint8Array | null;
  rgbaColorEncoding: DecodedColorEncoding;
  rgbaICC: Uint8Array | null;
  duration: number;
  durationSeconds: number;
  timecode: number;
  name: string;
  alphaPremultiplied: boolean;
}
export interface DecodedBox {type: string; data: Uint8Array; compressed: boolean}
export interface DecodedAnimation {numerator: number; denominator: number; loops: number; timecodes: boolean}
export interface DecodedImage<E extends boolean = false> extends DecodedFrame<E> {
  frames: DecodedFrame<E>[];
  preview: DecodedFrame<E> | null;
  orientation: number;
  orientationApplied: boolean;
  region?: DecodeRegion;
  partial?: {scale: 8};
  animation: DecodedAnimation | null;
  boxes: DecodedBox[];
  exif: Uint8Array[];
  xmp: Uint8Array[];
  metadata: {
    width: number;
    height: number;
    bitDepth: DecodedBitDepth;
    colorEncoding: DecodedColorEncoding;
    icc?: Uint8Array;
    extraChannels: Omit<DecodedExtraChannel, 'data' | 'width' | 'height'>[];
    [key: string]: unknown;
  };
}
export function decode<E extends boolean = false>(bytes: Uint8Array, options?: DecodeOptions & {extraChannels?: E}): DecodedImage<E>;
