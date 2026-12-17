import type {EncodedResult, ImageResult} from './result.mjs';
import type {CaptureInput, Effort, CapturePhotoOptions, CaptureDecoder, PackageDecode, JpegRestore, JpegRecompress} from './types.mjs';
import type {ResumableFunction} from './resumable.mjs';
import type {CodecConfig} from './types.mjs';
export type {ImageInput, CaptureInput, CapturePixels, Bytes, MaxError, Effort} from './types.mjs';
export type {CapturePhotoFidelity, CapturePhotoOptions, CaptureRect, ExactRect, CaptureDecoder} from './types.mjs';
export type CaptureCompleteOptions = Omit<CapturePhotoOptions, 'effort'> & {
  effort?: Effort};
export const capture: ResumableFunction<(input: CaptureInput, options?: CaptureCompleteOptions) => Promise<EncodedResult>>;
export function prepare(): Promise<void>;
export function supported(feature?: 'webgpu'): Promise<boolean>;
export function configureDecoder(decode: PackageDecode | CaptureDecoder | null, restore?: JpegRestore | null, recompress?: JpegRecompress | null): void;

export type {ImageJob, ImageVerb, Digest, ResultSource, ResultReason, ResultTransform, ResultFidelity, ResultMeasurement, ImageResult, EncodedResult} from './result.mjs';

export function configure(settings?: Omit<CodecConfig, 'webgpu'>): void;
export function close(): Promise<void>;

export type {CodecError, ErrorCode} from './types.mjs';
