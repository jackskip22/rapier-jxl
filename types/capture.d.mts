import type {EncodedResult, ImageResult} from './result.mjs';
import type {CaptureInput as FullCaptureInput, TextureInput, CaptureOptions} from './types.mjs';
import type {ResumableFunction} from './resumable.mjs';
import type {CodecConfig} from './types.mjs';
export type {CaptureOptions, CaptureFidelity, MaxError, ImageInput, CapturePixels, Bytes} from './types.mjs';
export type CaptureInput = Exclude<FullCaptureInput, TextureInput>;
export const capture: ResumableFunction<(input: CaptureInput, options?: CaptureOptions) => Promise<EncodedResult>>;
export function prepare(): Promise<void>;
export function supported(feature?: 'webgpu'): Promise<boolean>;

export type {ImageJob, ImageVerb, Digest, ResultSource, ResultReason, ResultTransform, ResultFidelity, ResultMeasurement, ImageResult, EncodedResult} from './result.mjs';

export function configure(settings?: Omit<CodecConfig, 'webgpu' | 'helpers'>): void;
export function close(): Promise<void>;

export type {CodecError, ErrorCode} from './types.mjs';
