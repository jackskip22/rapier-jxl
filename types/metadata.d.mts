import type {ContainerStreamOptions} from './codec/container-stream.mjs';
import type {Bytes, EncodedInput, ImageHeader, ImageInfo, InspectOptions, HeaderOptions, EditChanges} from './types.mjs';
export type {ContainerStreamOptions, EncodedInput, ImageHeader, ImageInfo, InspectOptions, HeaderOptions, EditChanges};
export function header(input: EncodedInput, options?: HeaderOptions): Omit<ImageHeader, 'icc'>;
export function inspect(input: EncodedInput, options?: InspectOptions): Promise<ImageInfo>;
export function edit(input: EncodedInput, changes: EditChanges | null): Promise<Bytes>;
export function sourceMetadata(input: Uint8Array | Blob): Promise<{exif: Uint8Array; xmp?: string} | {exif?: Uint8Array; xmp: string} | null>;
export function stream(source: Iterable<EncodedInput | PromiseLike<EncodedInput>> | AsyncIterable<EncodedInput | PromiseLike<EncodedInput>>, options?: ContainerStreamOptions): AsyncGenerator<Bytes>;

export interface PlaceholderOptions {
  format?: "jxl" | "dataUrl"; }
export interface PlaceholderResult { bytes: Bytes; width: number; height: number; previewWidth: number; previewHeight: number; scale: 8; dataUrl?: string; }
export interface SliceOptions {
  scale?: 1 | 2 | 4 | 8;
  maxWidth?: number;
  maxBytes?: number; }
export interface SliceResult { bytes: Bytes; scale: 1 | 2 | 4 | 8; width: number; height: number; renderedWidth: number; renderedHeight: number; }
export function placeholder(input: EncodedInput, options?: PlaceholderOptions): PlaceholderResult;
export function slice(input: EncodedInput, options?: SliceOptions): SliceResult;
export type {CodecError, ErrorCode} from './types.mjs';
