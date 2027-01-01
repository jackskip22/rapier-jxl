import type {EncodedResult, ImageResult} from './result.mjs';
import type {Bytes} from './types.mjs';
import type {JPEGOptions, JobOptions, EncodedInput} from './types.mjs';
import type {ResumableFunction} from './resumable.mjs';
import type {CodecConfig} from './types.mjs';
export type {JPEGOptions, JobOptions, EncodedInput};
export interface RecompressOptions extends JPEGOptions {
  gainMap?: boolean; }
export const recompress: ResumableFunction<(input: EncodedInput | Blob, options?: RecompressOptions) => Promise<EncodedResult>>;
export interface RestoreOptions extends JobOptions {
  partial?: boolean;
}
export const restore: ResumableFunction<(input: EncodedInput | Blob, options?: RestoreOptions) => Promise<EncodedResult>>;
export interface SmallerOptions extends JobOptions {
  quality?: number;
  subsampling?: '4:2:0' | '4:4:4';
  progressive?: boolean;
  method?: 'rewrite' | 'pixels';
}
export interface SmallerResult {
  readonly bytes: Bytes | null;
  readonly method: 'rewrite' | 'pixels' | null;
  readonly width: number;
  readonly height: number;
  readonly originalBytes?: number;
  readonly progressive?: boolean;
  readonly jpegQuality?: number;
  readonly subsampling?: '4:2:0' | '4:4:4' | 'gray';
  readonly look?: number;
  readonly target: number;
}
export function smaller(input: EncodedInput | Blob | {data: Uint8Array | Uint8ClampedArray; width: number; height: number}, options?: SmallerOptions): Promise<SmallerResult>;
export function prepare(): Promise<void>;
export function supported(feature?: 'webgpu'): Promise<boolean>;

export type {ImageJob, ImageVerb, Digest, ResultSource, ResultReason, ResultTransform, ResultFidelity, ResultMeasurement, ResultOtherDecoders, ResultOmitted, ResultOmittedItem, ImageResult, EncodedResult} from './result.mjs';

export function configure(settings?: Omit<CodecConfig, 'webgpu' | 'helpers'>): void;
export function close(): Promise<void>;

export type {CodecError, ErrorCode} from './types.mjs';
