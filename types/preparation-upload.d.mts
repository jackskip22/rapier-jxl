import type {ImageResult} from './result.mjs';
import type {UploadInput, UploadOptions, FitOptions, FitFidelity, PixelFidelity, PreparationInput, TextureInput, Bytes, OutputSize} from './types.mjs';
export type UploadPreparationInput = Exclude<PreparationInput, TextureInput>;
export type UploadFitOptions = Omit<FitOptions, 'effort' | 'firstRegion' | 'webgpu' | 'gainMap'> & {
  gainMap?: UploadOptions['gainMap'];
  effort?: 1 | 2 | 3;
  firstRegion?: never;
  webgpu?: never};
export type UploadVariantRequest = OutputSize & {effort?: 1 | 2 | 3;   progressive?: boolean;   jpeg?: 'pixels';   upscale?: boolean} & (
  {maxBytes: number; fidelity?: FitFidelity} |
  {maxBytes?: never; fidelity?: PixelFidelity}
);
export type UploadVariantsOptions = UploadOptions & {
  outputs: readonly UploadVariantRequest[]};
export interface UploadPreparation {
  fit(input: UploadPreparationInput, options: UploadFitOptions): Promise<ImageResult>;
  variants(input: UploadPreparationInput, options: UploadVariantsOptions): Promise<ImageResult[]>;
}
export function preparationUpload(encode: (input: UploadInput, options?: UploadOptions) => Promise<Bytes>, hooks?: object): UploadPreparation;
