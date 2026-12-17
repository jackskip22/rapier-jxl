// SPDX-License-Identifier: MIT
import type {Bytes} from './index.mjs';

export interface MetadataOptions {
  maxBytes?: number;
  maxBoxes?: number;
  exif?: Uint8Array | null | undefined;
  xmp?: string | Uint8Array | null | undefined;
  jumb?: Uint8Array | readonly Uint8Array[] | null | undefined;
}
export type BrotliCodec = (bytes: Uint8Array, options: {maxOutputLength?: number}) => Uint8Array | Promise<Uint8Array>;
export interface CompressedMetadataOptions extends MetadataOptions {
  compression?: 'auto' | 'brotli';
  compress?: BrotliCodec | undefined;
}
export interface MetadataReadOptions {
  maxBytes?: number;
  maxBoxes?: number;
  maxDecodedBytes?: number;
  decompress?: BrotliCodec | undefined;
}
export interface Metadata {
  exif: Bytes[];
  xmp: Bytes[];
  jumb: Bytes[];
  compressed: {boxType: number; data: Bytes}[];
}
export function withMetadata(bytes: Uint8Array, options?: MetadataOptions): Bytes;
export function withCompressedMetadata(bytes: Uint8Array, options?: CompressedMetadataOptions): Promise<Bytes>;
export function readMetadata(bytes: Uint8Array, options?: Pick<MetadataReadOptions, 'maxBytes' | 'maxBoxes' | 'maxDecodedBytes'>): Metadata;
export function readMetadataAsync(bytes: Uint8Array, options?: MetadataReadOptions): Promise<Metadata>;
