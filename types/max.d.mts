import type {PackageDecode, JpegRestore, JpegRecompress, Effort as StillEffort, EncodeOptions as StillOptions,
  ImageInput, PreparationInput, FitOptions, VariantsOptions, CodecConfig} from './types.mjs';
import type {EncodedResult, ImageResult, ImageJob as StillJob} from './result.mjs';
import type {ResumableFunction} from './resumable.mjs';
export type * from './types.mjs';
export type {CaptureCompleteOptions, CapturePhotoFidelity as CaptureFidelity} from './capture-complete.mjs';
export type Effort = StillEffort | 10;
export type EncodeOptions = Omit<StillOptions, 'effort'> & {
  effort?: Effort};
export type ImageJob = Exclude<StillJob, {readonly verb: 'encode'}> |
  {readonly verb: 'encode'; readonly options?: EncodeOptions};
export const encode: ResumableFunction<(input: ImageInput, options?: EncodeOptions) => Promise<EncodedResult>>;
export const fit: ResumableFunction<(input: PreparationInput, options: FitOptions) => Promise<ImageResult>>;
export const variants: ResumableFunction<(input: PreparationInput, options: VariantsOptions) => Promise<ImageResult[]>>;
export function prepare(): Promise<void>;
export function supported(feature?: 'webgpu'): Promise<boolean>;
export function configureDecoder(decode: PackageDecode | null, restore?: JpegRestore | null, recompress?: JpegRecompress | null): void;
export function configure(settings?: CodecConfig): void;
export function close(): Promise<void>;
