import type {Effort, CaptureInput, CaptureCompleteOptions, ImageResult} from 'jpegxl/capture-complete';

export type CaptureEncoder = {capture(input: CaptureInput, options?: CaptureCompleteOptions): Promise<ImageResult>};
export type SvgJxlOptions = {
  fidelity?: 'exact' | {quality: number};
  effort?: Effort;
  webgpu?: false | 'required';
  signal?: AbortSignal | undefined;
  onProgress?: ((fraction: number) => void) | undefined;
  codec?: CaptureEncoder;
  cache?: Map<string, unknown>};
export type SvgJxlPicture = {kind: string; bytes?: number; jxl?: number; route: 'jpeg' | 'lossless' | 'quality' | 'kept'; tries?: {quality?: number; jpeg?: number; lossless?: number}; kept?: string; alpha?: boolean; reader?: string; url?: string};
export type SvgJxlRecord = {bytes: number; jxl: number; pictures: SvgJxlPicture[]; fonts: number};
export function svgJxl<T extends string | Blob>(input: T, options?: SvgJxlOptions): Promise<{
  svg: T extends string ? string : T extends File ? File : Blob;
  record: SvgJxlRecord;
}>;
