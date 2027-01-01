import type {PackageDecode, JpegRestore, JpegRecompress} from './types.mjs';
import type {EncodedResult, ImageResult} from './result.mjs';
import type {UploadInput, UploadCaptureInput, UploadOptions, UploadCaptureOptions} from './types.mjs';
import type {UploadPreparationInput, UploadFitOptions, UploadVariantsOptions} from './preparation-upload.mjs';
import type {ResumableFunction} from './resumable.mjs';
import type {CodecConfig} from './types.mjs';
export type {UploadOptions, UploadInput, UploadCaptureInput, CapturePixels, MaxError, UploadInput as ImageInput, Bytes} from './types.mjs';
export type {UploadCaptureOptions, CapturePhotoFidelity as CaptureFidelity} from './types.mjs';
export type {UploadPreparationInput, UploadFitOptions, UploadVariantRequest, UploadVariantsOptions, UploadPreparation} from './preparation-upload.mjs';
export function configureDecoder(decode: PackageDecode | null, restore?: JpegRestore | null, recompress?: JpegRecompress | null): void;
export const encode: ResumableFunction<(input: UploadInput, options?: UploadOptions) => Promise<EncodedResult>>;
export function capture(input: UploadCaptureInput, options?: UploadCaptureOptions): Promise<EncodedResult>;
export const fit: ResumableFunction<(input: UploadPreparationInput, options: UploadFitOptions) => Promise<ImageResult>>;
export const variants: ResumableFunction<(input: UploadPreparationInput, options: UploadVariantsOptions) => Promise<ImageResult[]>>;
export function prepare(operation?: 'encode' | 'capture'): Promise<void>;
export function supported(feature?: 'webgpu'): Promise<boolean>;

export type {ImageJob, ImageVerb, Digest, ResultSource, ResultReason, ResultTransform, ResultFidelity, ResultMeasurement, ResultOtherDecoders, ResultOmitted, ResultOmittedItem, ImageResult, EncodedResult} from './result.mjs';

export function configure(settings?: Omit<CodecConfig, 'webgpu'>): void;
export function close(): Promise<void>;

export type {CodecError, ErrorCode} from './types.mjs';
