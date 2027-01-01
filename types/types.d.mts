import type {EncodeOptions as CoreOptions, ColorSpace} from './codec/index.mjs';
import type {AdvancedPhotoOptions} from './codec/photo-advanced.mjs';
import type {DecodedImage as CoreDecodedImage, DecodeOptions as CoreDecodeOptions, DecodedExtraChannel, DecodedExtraChannelPlane, DecodedExtraChannelType} from './codec/decode.mjs';
export type {DecodedExtraChannel, DecodedExtraChannelPlane, DecodedExtraChannelType};
import type {Metadata, BrotliCodec as CoreBrotliCodec} from './codec/metadata.mjs';
import type {ContainerInspection, ReframeOptions} from './codec/container-advanced.mjs';
import type {Animation as CoreAnimation} from './codec/animation.mjs';
import type {FormatRequest, FormatOptions} from './format.mjs';
export type {ImageJob, ImageVerb, Digest, ResultSource, ResultReason, ResultTransform, ResultFidelity, ResultMeasurement, ResultOtherDecoders, ResultOmitted, ResultOmittedItem, ImageResult, EncodedResult} from './result.mjs';

export interface Float16Samples extends ArrayBufferView { readonly [Symbol.toStringTag]: 'Float16Array'; readonly length: number; [index: number]: number; }
export type Samples = Uint8Array | Uint8ClampedArray | Uint16Array | Float16Samples | Float32Array;
export type Bytes = Uint8Array<ArrayBuffer>;
export type EncodedInput = ArrayBuffer | ArrayBufferView;
type BrotliCodec = (bytes: Bytes, options: Parameters<CoreBrotliCodec>[1]) => Uint8Array | PromiseLike<Uint8Array>;
export type Effort = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export interface Pixels extends SampleDescription { data: Samples; width: number; height: number; }
export interface CanvasSurface {
  readonly width: number; readonly height: number;
  getContext(contextId: '2d', options?: {willReadFrequently?: boolean}): unknown;
}
export interface BitmapSurface { readonly width: number; readonly height: number; close(): void; }
export interface FrameSurface { readonly displayWidth: number; readonly displayHeight: number; close(): void; }
export interface VideoSurface { readonly videoWidth: number; readonly videoHeight: number; readonly readyState: number; }
export type ImageInput = Pixels | DecodedImage | CanvasSurface | BitmapSurface | FrameSurface | VideoSurface | Blob | RowSource | TextureInput;
export type UploadInput = Exclude<ImageInput, TextureInput>;
export interface CapturePixels extends Pixels {
  data: Uint8Array | Uint8ClampedArray;
  colorSpace?: 'srgb' | 'display-p3';
  transferFunction?: 'srgb';
  bitDepth?: 8;
  sampleFormat?: 'uint';
  intensityTarget?: 255;
  alphaPremultiplied?: false;
  icc?: never;
  orientation?: 1;
  extraChannels?: readonly [];
}
type CaptureDecodedImage = DecodedImage & {readonly format: 'uint8'; readonly data: Uint8ClampedArray};
export type CaptureInput = Exclude<ImageInput, Pixels | DecodedImage | RowSource> | CapturePixels | CaptureDecodedImage | CaptureRowSource;
export type UploadCaptureInput = Exclude<CaptureInput, TextureInput>;
export type PreparationInput = Exclude<ImageInput, RowSource>;
export interface GPUTextureLike {readonly width: number; readonly height: number; readonly format: string; readonly usage: number; readonly dimension: string; readonly sampleCount: number; readonly depthOrArrayLayers?: number}
export type TextureChannel = Omit<NonNullable<AdvancedPhotoOptions['extraChannels']>[number], 'data' | 'bitDepth' | 'sampleFormat' | 'exponentBits'> & {texture: GPUTextureLike; data?: never};
export interface TextureInput extends Omit<SampleDescription, 'extraChannels'> {
  texture: GPUTextureLike;
  device: {
    readonly queue: {submit(commandBuffers: Iterable<unknown>): void};
    createBuffer(descriptor: {size: number; usage: number}): {
      mapAsync(mode: number): Promise<void>;
      getMappedRange(): ArrayBuffer;
      unmap(): void;
      destroy(): void;
    };
    createCommandEncoder(): {
      copyTextureToBuffer(source: unknown, destination: unknown, copySize: unknown): void;
      finish(): unknown;
    };
    pushErrorScope(filter: 'validation'): void;
    popErrorScope(): Promise<unknown>;
  };
  layer?: number;
  extraChannels?: readonly ((NonNullable<AdvancedPhotoOptions['extraChannels']>[number] & {texture?: never}) | TextureChannel)[];
}
export interface RowSource extends Omit<SampleDescription, 'orientation' | 'extraChannels'> {
  width: number; height: number;
  orientation?: never; extraChannels?: never;
  rows(y: number, count: number): RowBand | PromiseLike<RowBand>;
}
export type RowBand = {data: Samples} | CanvasSurface | BitmapSurface | FrameSurface;
export type CaptureRowBand = {data: CapturePixels['data']} | CanvasSurface | BitmapSurface | FrameSurface;
export interface CaptureRowSource extends RowSource {
  colorSpace?: 'srgb' | 'display-p3';
  transferFunction?: 'srgb';
  bitDepth?: 8;
  sampleFormat?: 'uint';
  intensityTarget?: 255;
  alphaPremultiplied?: false;
  icc?: never;
  rows(y: number, count: number): CaptureRowBand | PromiseLike<CaptureRowBand>;
}
export interface JobOptions {
  signal?: AbortSignal | undefined;
  onProgress?: ((fraction: number) => void) | ((fraction: number) => PromiseLike<void>) | undefined;
  maxPixels?: number;
}

export type PixelFidelity = 'exact' | Sole<'quality'>;
export type MeasuredFidelity = Sole<'ssimulacra2'>;
export type Fidelity = PixelFidelity | MeasuredFidelity;
export type MaxError = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type CaptureFidelity = 'exact' | Sole<'maxError', MaxError>;
type FidelityKey = 'quality' | 'ssimulacra2' | 'maxError';
type Sole<K extends FidelityKey, V = number> = {[P in K]: V} & {[P in Exclude<FidelityKey, K>]?: never};
export interface SampleDescription {
  colorSpace?: CoreOptions['colorSpace'];
  colorEncoding?: ColorEncoding;
  transferFunction?: CoreOptions['transferFunction'];
  bitDepth?: CoreOptions['bitDepth'];
  sampleFormat?: CoreOptions['sampleFormat'];
  intensityTarget?: CoreOptions['intensityTarget'];
  alphaPremultiplied?: CoreOptions['alphaPremultiplied'];
  icc?: CoreOptions['icc'];
  orientation?: AdvancedPhotoOptions['orientation'];
  extraChannels?: AdvancedPhotoOptions['extraChannels'];
}
type Described = {[K in keyof SampleDescription]?: never};
type Handed = {
  transfer?: true | undefined};
export interface GainMapChannel {
  gainMapMin: number;
  gainMapMax: number;
  gamma: number;
  baseOffset: number;
  alternateOffset: number;
}
export interface GainMapMetadata {
  baseHdrHeadroom: number;
  alternateHdrHeadroom: number;
  useBaseColorSpace?: boolean;
  channels: readonly [GainMapChannel] | readonly [GainMapChannel, GainMapChannel, GainMapChannel];
}
export type AppleGainMapMetadata =
  | { format: 'apple'; headroom: number; maker33?: never; maker48?: never }
  | { format: 'apple'; maker33: number; maker48: number; headroom?: never };
export interface GainMapInput {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  metadata: Uint8Array | GainMapMetadata | AppleGainMapMetadata;
  alternativeColorEncoding?: ColorEncoding;
  alternativeICC?: Uint8Array;
}
export interface Region { x: number; y: number; width: number; height: number; }
export type ReadAs = 'srgb' | 'display-p3';
type PixelEncoding = {
  fidelity?: PixelFidelity};
type MeasuredEncoding = {
  fidelity: MeasuredFidelity};
interface Kept {
  metadata?: boolean;
  location?: boolean;
  original?: Blob | Uint8Array | ArrayBuffer;
}
type EncodingExecution = JobOptions & Described & Handed & Kept & {
  jpeg?: 'pixels';
  gainMap?: boolean | GainMapInput;
  effort?: Effort;
  progressive?: boolean;
  readAs?: ReadAs;
  webgpu?: 'required' | false;
  firstRegion?: Region};
type StillEncoding = EncodingExecution & (PixelEncoding | MeasuredEncoding);
export type EncodeOptions = StillEncoding;
export type FitFidelity = 'exact' | Sole<'quality', number | {min: number; max: number}>;
export type FitOptions = EncodingExecution & {
  maxBytes: number;
  fidelity?: FitFidelity};
export type OutputSize = {width: number; height?: number} | {width?: number; height: number};
export type VariantRequest = OutputSize & {  effort?: Effort;   progressive?: boolean;   jpeg?: 'pixels';   upscale?: boolean} & (
  {  maxBytes: number;   fidelity?: FitFidelity} |
  ({maxBytes?: never} & (PixelEncoding | MeasuredEncoding))
);
export type VariantsOptions = StillEncoding & {
  outputs: readonly VariantRequest[]};
export type UploadOptions = JobOptions & Described & Handed & Kept & {
  jpeg?: 'pixels';
  gainMap?: boolean;
  fidelity?: PixelFidelity;
  effort?: 1 | 2 | 3;
  progressive?: boolean;
  readAs?: ReadAs;
  maxPixels?: number};
type Animation = Omit<CoreAnimation, 'frames'> & {
  frames: readonly CoreAnimation['frames'][number][] | AsyncIterable<CoreAnimation['frames'][number]> | Iterable<CoreAnimation['frames'][number]>};
export type AnimationInput = Animation & Omit<SampleDescription, 'orientation' | 'extraChannels'> &
  {orientation?: never; extraChannels?: never};
export type AnimationOptions = JobOptions & Described & Handed & Kept & {
  fidelity?: PixelFidelity;
  effort?: Effort;
  webgpu?: 'required' | false};
export type CaptureEffort = 1 | 2 | 3 | 4 | 5;
export type CaptureOptions = JobOptions & Described & Handed & {
  fidelity?: CaptureFidelity;
  effort?: CaptureEffort;
  readAs?: ReadAs};
export type CapturePhotoFidelity = CaptureFidelity | PixelFidelity;
export type CaptureRect = {x: number; y: number; width: number; height: number};
export type ExactRect = CaptureRect & {solidText?: boolean; edge?: boolean};
type PhotoRect = CaptureRect & {solidText?: never; edge?: never};
export type CapturePhotoOptions = Omit<CaptureOptions, 'fidelity' | 'effort'> & {
  fidelity?: CapturePhotoFidelity;
  effort?: Effort;
  exactRects?: ReadonlyArray<ExactRect>;
  photoRects?: ReadonlyArray<PhotoRect>;
  readonly textComplete?: true;
  withoutText?: Pick<CapturePixels, 'data' | 'width' | 'height'> & {rects?: ReadonlyArray<CaptureRect>};
};
export type UploadCaptureOptions = Omit<CapturePhotoOptions, 'effort'> & {
  effort?: 1 | 2 | 3};
export interface JPEGOptions extends JobOptions {
  effort?: Effort;
}
type DecodeInternals = 'maxSamples' | 'maxRetainedSamples' | 'maxModularWork' | 'maxFeatureBytes' | 'maxFeatureWork';
export type DecodeOptions = Omit<CoreDecodeOptions, DecodeInternals> & JobOptions;
export type InspectOptions = Pick<CoreDecodeOptions, 'maxPixels' | 'maxDimension' | 'maxMetadataBytes' | 'maxInputBytes' | 'maxBoxes'> &
  {
    details?: readonly ('metadata' | 'layout')[];
    decompress?: BrotliCodec | undefined};
export type ImageInfo = Omit<ImageHeader, 'icc'> & {metadata?: Metadata; layout?: ContainerInspection};
export interface ColorEncoding {
  space: 'rgb' | 'gray' | 'xyb' | 'cmyk' | 'unknown';
  whitePoint?: 'd65' | 'e' | 'dci' | 'd50' | [number, number];
  primaries?: 'srgb' | 'display-p3' | 'rec2020' | [[number, number], [number, number], [number, number]];
  transferFunction?: 'srgb' | 'linear' | 'bt709' | 'dci' | 'pq' | 'hlg' | 'gamma' | 'unknown' | 'icc';
  gamma?: number;
  renderingIntent?: 0 | 1 | 2 | 3;
  iccSpace?: string;
  invertedCMYK?: boolean;
}
export interface HeaderBitDepth {bits: number; exponentBits: number; float: boolean}
export interface ExtraChannelInfo {type: number; bitDepth: HeaderBitDepth; dimShift: number; name: string; associated: boolean;
  spotColor?: [number, number, number, number]; cfaChannel?: number}
export interface ImageHeader {
  width: number; height: number;
  orientation: number;
  intrinsicSize: {width: number; height: number} | null;
  preview: {width: number; height: number} | null;
  animation: {numerator: number; denominator: number; loops: number; timecodes: boolean} | null;
  bitDepth: HeaderBitDepth;
  extraChannels: ExtraChannelInfo[];
  colorEncoding: ColorEncoding;
  toneMapping: {intensityTarget: number; minNits: number; relativeToMaxDisplay: boolean; linearBelow: number};
  reconstruction: boolean;
  icc?: Uint8Array;
}
export type HeaderOptions = Omit<InspectOptions, 'details' | 'decompress' | 'maxMetadataBytes'>;
type Edits = {
  compression?: 'auto' | 'brotli';
  compress?: BrotliCodec | undefined; exif?: ArrayBufferView | null; xmp?: string | ArrayBufferView | null; jumb?: ArrayBufferView | readonly ArrayBufferView[] | null;
  orientation?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8} &
  Pick<ReframeOptions, 'chunkSize' | 'fragmentOrder' | 'minorVersion' | 'frameStarts' | 'allowBufferedFrameEnds' | 'iccBitLength' | 'extended' | 'level'>;
export type EditChanges = {[K in keyof Edits]-?: Edits & {[P in K]-?: Exclude<Edits[P], undefined>}}[keyof Edits] &
  {maxInputBytes?: number; maxBoxes?: number};
export type DecodedSamples = Uint8ClampedArray<ArrayBuffer> | Uint16Array<ArrayBuffer> | Float32Array<ArrayBuffer>;
type Clamped<T> = Omit<T, 'data' | 'colorEncoding' | 'rgbaColorEncoding'> & {data: DecodedSamples; colorEncoding: ColorEncoding; rgbaColorEncoding: ColorEncoding};
export type DecodedImage<E extends boolean = false> = Omit<CoreDecodedImage<E>, 'data' | 'frames' | 'preview' | 'metadata' | 'colorEncoding' | 'rgbaColorEncoding'> & {data: DecodedSamples;
  colorEncoding: ColorEncoding; rgbaColorEncoding: ColorEncoding; header: ImageHeader;
  frames: Clamped<CoreDecodedImage<E>['frames'][number]>[]; preview: Clamped<NonNullable<CoreDecodedImage<E>['preview']>> | null;
  bitDepth: 8 | 16 | 32; sampleFormat: 'uint' | 'float32'; colorSpace?: ColorSpace; transferFunction?: CoreOptions['transferFunction']};
type FormattedFrame<F, Data, E extends boolean = false> = Omit<DecodedImage<E>['frames'][number], 'format' | 'data'> & {format: F; data: Data};
type FormattedImage<F, Data, E extends boolean = false> = Omit<DecodedImage<E>, 'format' | 'data' | 'frames' | 'preview'> & {
  format: F; data: Data; frames: FormattedFrame<F, Data, E>[]; preview: FormattedFrame<F, Data, E> | null;
};
export type DecodedImageOf<F, E extends boolean = false> = F extends 'uint8' ? FormattedImage<'uint8', Uint8ClampedArray<ArrayBuffer>, E>
  : F extends 'uint16' ? FormattedImage<'uint16', Uint16Array<ArrayBuffer>, E>
  : F extends 'float32' ? FormattedImage<'float32', Float32Array<ArrayBuffer>, E> : DecodedImage<E>;
export type ErrorCode =
  | 'JXL_OPTIONS' | 'JXL_INPUT' | 'JXL_DIMENSIONS' | 'JXL_JPEG' | 'JXL_DECODE' | 'JXL_RECONSTRUCTION' | 'JXL_TARGET' | 'JXL_PLATFORM'
  | 'JXL_MEMORY' | 'JXL_LIMIT' | 'JXL_WASM' | 'JXL_WEBGPU' | 'JXL_WORKER'
  | 'JXL_IO' | 'JXL_CLOSED' | 'JXL_UNSUPPORTED' | 'JXL_INTERNAL' | 'JXL_SETUP';
export interface CodecError extends Error { readonly code: ErrorCode; }
export type {Animation, FormatRequest, FormatOptions};
export type WorkerLike = {
  postMessage(message: unknown, transfer?: any[]): void;
  terminate(): void | PromiseLike<unknown>;
} & ({
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener(type: string, listener: (event: any) => void): void;
} | {
  on(type: string, listener: (...args: any[]) => void): unknown;
  off(type: string, listener: (...args: any[]) => void): unknown;
});
export interface CodecConfig {
  workerFactory?: (() => WorkerLike) | undefined;
  workerStartupTimeout?: number;
  maxPendingBytes?: number;
  maxPixels?: number;
  maxPendingJobs?: number;
  helpers?: true | { count: 0; memoryBytes?: number } | { count: number; memoryBytes: number };
  webgpu?: 'required' | false;
}

type CapturePicture = {data: Uint8Array | Uint8ClampedArray | Float32Array, width: number, height: number};
export type CaptureDecoder = (bytes: Bytes, options: {colorSpace: 'srgb' | 'display-p3', format: 'uint8' | 'float32', signal?: AbortSignal}) =>
  CapturePicture | PromiseLike<CapturePicture>;
export type PackageDecode = (input: Bytes, options: DecodeOptions & {extraChannels?: false}) =>
  DecodedImageOf<NonNullable<DecodeOptions['format']>, boolean> | PromiseLike<DecodedImageOf<NonNullable<DecodeOptions['format']>, boolean>>;
type RestoredJPEG = {bytes: Uint8Array} | import('./result.mjs').ImageResult;
export type JpegRestore = (file: Bytes, options: {maxPixels?: number, signal?: AbortSignal}) => RestoredJPEG | PromiseLike<RestoredJPEG>;
export type JpegRecompress = (file: Bytes, options: {effort?: Effort, maxPixels?: number, signal?: AbortSignal}) => {bytes: Uint8Array | null} | PromiseLike<{bytes: Uint8Array | null}>;
