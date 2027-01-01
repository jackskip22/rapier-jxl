import type {ContainerStreamOptions} from './codec/container-stream.mjs';
import type {Bytes, EncodedInput, ImageHeader, ImageInfo, InspectOptions, HeaderOptions, EditChanges, GainMapInput} from './types.mjs';
export type {ContainerStreamOptions, EncodedInput, ImageHeader, ImageInfo, InspectOptions, HeaderOptions, EditChanges};
export function header(input: EncodedInput, options?: HeaderOptions): Omit<ImageHeader, 'icc'>;
export function inspect(input: EncodedInput, options?: InspectOptions): Promise<ImageInfo>;
export function edit(input: EncodedInput, changes: EditChanges | null): Promise<Bytes>;
export function sourceMetadata(input: Uint8Array | Blob): Promise<{exif: Uint8Array; xmp?: string} | {exif?: Uint8Array; xmp: string} | null>;
export interface CarriedPart {
  name: string;
  type?: string;
  at?: number;
  data: Uint8Array;
}
export interface CarriedGainMap {
  image: Uint8Array;
  metadata: Uint8Array;
  alternativeColorEncoding?: GainMapInput['alternativeColorEncoding'];
  alternativeICC?: Uint8Array;
  alternativeColorEncodingBytes?: Uint8Array;
  alternativeICCCompressed?: Uint8Array;
}
export interface CarryParts {
  exif?: Uint8Array | readonly Uint8Array[] | null;
  xmp?: string | Uint8Array | readonly (string | Uint8Array)[] | null;
  jumb?: Uint8Array | readonly Uint8Array[] | null;
  gainMap?: GainMapInput | (Omit<GainMapInput, 'metadata'> & {metadata: {format: 'apple'}}) | CarriedGainMap | null;
  other?: readonly CarriedPart[] | null;
}
export interface CarryOptions {
  encode?: (map: {data: Bytes; width: number; height: number; orientation?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}) => Uint8Array | {bytes: Uint8Array} | PromiseLike<Uint8Array | {bytes: Uint8Array}>;
  location?: boolean;
  signal?: AbortSignal | undefined;
}
export interface CarryResult { bytes: Bytes; omitted: string[]; }
export function carry(input: EncodedInput, parts: CarryParts, options?: CarryOptions): Promise<CarryResult>;
export function carried(input: EncodedInput, options?: {maxBytes?: number}): Promise<{exif?: Bytes | Bytes[]; xmp?: Bytes | Bytes[]; jumb?: Bytes[];
  gainMap?: {image: Bytes; metadata: Bytes; alternativeColorEncodingBytes?: Bytes; alternativeICCCompressed?: Bytes}; other?: (CarriedPart & {data: Bytes})[]}>;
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
