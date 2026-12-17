import type {CaptureOptions} from 'jpegxl/capture';
import type {UploadCaptureOptions} from 'jpegxl/upload';
import type {Effort, CaptureInput, CaptureCompleteOptions, ImageResult} from 'jpegxl/capture-complete';
import type {CaptureInput as LeanInput} from 'jpegxl/capture';
import type {UploadCaptureInput} from 'jpegxl/upload';

export type LeanCaptureModule = 'rapier-jxl/capture' | 'rapier-jxl/upload' | 'jpegxl/capture' | 'jpegxl/upload';
export type CompleteCaptureModule = 'rapier-jxl/capture-complete' | 'jpegxl/capture-complete';
export type CaptureModule = LeanCaptureModule | CompleteCaptureModule;
export type CaptureEffort = CaptureOptions['effort'];
export type UploadEffort = UploadCaptureOptions['effort'];
export type {Effort};
export type CaptureEncoder =
  {capture(input: CaptureInput, options?: CaptureCompleteOptions): Promise<ImageResult>; prepare(): Promise<void>} |
  {capture(input: LeanInput, options?: CaptureOptions): Promise<ImageResult>; prepare(): Promise<void>} |
  {capture(input: UploadCaptureInput, options?: UploadCaptureOptions): Promise<ImageResult>; prepare(operation?: 'encode' | 'capture'): Promise<void>};
export type JxlOptions =
  {module: 'rapier-jxl/capture' | 'jpegxl/capture'; codec: CaptureEncoder; effort?: CaptureEffort} |
  {module: 'rapier-jxl/upload' | 'jpegxl/upload'; codec: CaptureEncoder; effort?: UploadEffort} |
  {module?: CompleteCaptureModule; codec?: undefined; effort?: Effort} |
  {codec: CaptureEncoder; module?: CompleteCaptureModule; effort?: Effort};
export type JxlRecord = {readonly exact: boolean; readonly textMarks?: 'skipped'};
export type JxlExportOptions = Pick<CaptureOptions, 'onProgress'> & {onEncoded?: ((record: JxlRecord) => void) | ((record: JxlRecord) => PromiseLike<void>) | undefined} &
  {quality?: number; scale?: number; width?: number; height?: number; dpr?: number;
  backgroundColor?: string | null; filename?: string; format?: string; effort?: Effort; signal?: AbortSignal | undefined};
export type JxlContext = {element?: Element; nodeMap?: unknown; outerTransforms?: boolean; width?: number; height?: number;
  meta?: {clip?: {x?: number; y?: number; width?: number; height?: number} | null; contentX?: number; contentY?: number; vbW?: number; vbH?: number;
    targetW?: number; targetH?: number};
  export?: {requestedOptions?: JxlExportOptions}};
export type SnapDOMExports = {canvas?(options: JxlExportOptions): Promise<HTMLCanvasElement>; blob?(options: JxlExportOptions): Promise<Blob>};
export interface JxlPlugin {
  name: string;
  pure: true;
  afterClone?(context: JxlContext): void;
  defineExports(context: {exports?: SnapDOMExports}): {
    jxl(context: JxlContext, options?: JxlExportOptions): Promise<HTMLImageElement>;
    blob(context: JxlContext, options?: JxlExportOptions): Promise<Blob>;
    download(context: JxlContext, options?: JxlExportOptions): Promise<void>;
  };
}
export function jxl(options?: JxlOptions): JxlPlugin;

declare module '@zumer/snapdom' {
  interface CaptureResult {
    toJxl(options?: JxlExportOptions): Promise<HTMLImageElement>;
    toBlob(options: JxlExportOptions & {format: 'jxl'}): Promise<Blob>;
    download(options: JxlExportOptions & {format: 'jxl'}): Promise<void>;
  }
}
