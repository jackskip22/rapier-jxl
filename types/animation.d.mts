import type {PackageDecode, JpegRestore, JpegRecompress} from './types.mjs';
import type {EncodedResult, ImageResult} from './result.mjs';
import type {ImageInput, EncodeOptions as StillOptions, AnimationInput, AnimationOptions, VideoSurface} from './types.mjs';
import type {CodecConfig} from './types.mjs';
export type * from './types.mjs';
export type EncodeOptions = StillOptions;
export {supported} from './rapier.mjs';
export function prepare(): Promise<void>;
export function encode(input: AnimationInput | Blob | VideoSurface, options?: AnimationOptions): Promise<EncodedResult>;
export function encode(input: ImageInput, options?: EncodeOptions): Promise<EncodedResult>;

export function configureDecoder(decode: PackageDecode | null, restore?: JpegRestore | null, recompress?: JpegRecompress | null): void;

export function configure(settings?: CodecConfig): void;
export function close(): Promise<void>;
