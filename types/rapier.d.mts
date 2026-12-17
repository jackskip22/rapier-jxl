import type {PackageDecode, JpegRestore, JpegRecompress, Effort as StillEffort, EncodeOptions as StillOptions,
  PreparationInput, TextureInput, FitOptions as StillFitOptions, VariantsOptions as StillVariantsOptions,
  PixelFidelity, FitFidelity, OutputSize, CodecConfig} from './types.mjs';
import type {EncodedResult, ImageResult} from './result.mjs';
export type * from './types.mjs';
export type {CaptureCompleteOptions, CapturePhotoFidelity as CaptureFidelity} from './capture-complete.mjs';
export type Effort = Exclude<StillEffort, 1>;
export type RapierInput = Exclude<PreparationInput, TextureInput>;
type LossyEffort = 6 | 7 | 8 | 9;
type ExactFidelity = 'exact' | {quality: 100; ssimulacra2?: never; maxError?: never};
export type EncodeOptions = Omit<StillOptions, 'effort' | 'fidelity' | 'firstRegion' | 'progressive' | 'jpeg' | 'gainMap'> & (
  {effort?: LossyEffort; fidelity?: PixelFidelity} |
  {effort?: Effort; fidelity: ExactFidelity});
export type FitOptions = Omit<StillFitOptions, 'effort' | 'firstRegion'> & {
  effort?: Effort};
export type VariantRequest = OutputSize & {
  effort?: Effort;
  progressive?: boolean;
  jpeg?: 'pixels';
  upscale?: boolean} & (
  {maxBytes: number; fidelity?: FitFidelity} |
  {maxBytes?: never; fidelity?: PixelFidelity});
export type VariantsOptions = Omit<StillVariantsOptions, 'outputs' | 'effort' | 'fidelity' | 'firstRegion'> & {
  outputs: readonly VariantRequest[];
  effort?: Effort;
  fidelity?: PixelFidelity};
export function encode(input: RapierInput, options?: EncodeOptions): Promise<EncodedResult>;
export function fit(input: RapierInput, options: FitOptions): Promise<ImageResult>;
export function variants(input: RapierInput, options: VariantsOptions): Promise<ImageResult[]>;
export function prepare(): Promise<void>;
export function supported(feature?: 'webgpu'): Promise<boolean>;
export function configureDecoder(decode: PackageDecode | null, restore?: JpegRestore | null, recompress?: JpegRecompress | null): void;
export function configure(settings?: CodecConfig): void;
export function close(): Promise<void>;
