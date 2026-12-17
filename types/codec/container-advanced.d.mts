// SPDX-License-Identifier: MIT
import type {Bytes} from './index.mjs';
import type {ColorEncoding, ICCCompression} from './icc.mjs';

export interface ContainerBounds {
  maxBytes?: number;
  maxBoxes?: number;
}
export interface ContainerWriteOptions extends ContainerBounds {
  extended?: boolean;
  level?: 5 | 10;
}
export interface ContainerFragment {
  sequence: number;
  last: boolean;
  byteOffset: number;
  byteLength: number;
  headerLength: 8 | 16;
}
export interface ContainerInspection {
  codestream: Bytes;
  level: 5 | 10;
  minorVersion: 0 | 1;
  fragments: ContainerFragment[];
  auxiliary: {boxType: string; data: Bytes; extended: boolean}[];
}
export function containerBoxHeader(boxType: string, bodyByteLength: number, options?: {extended?: boolean}): Bytes;
export function inspectContainer(bytes: Uint8Array, options?: ContainerBounds): ContainerInspection;

export interface ReframeOptions extends ContainerWriteOptions {
  chunkSize?: number;
  fragmentOrder?: readonly number[];
  minorVersion?: 0 | 1;
  frameStarts?: readonly number[];
  allowBufferedFrameEnds?: boolean;
  iccBitLength?: number;
}
export function reframeContainer(bytes: Uint8Array, options?: ReframeOptions): Bytes;

export type IndexInteger = number | bigint;
export interface FrameIndexEntry {
  byteOffset: IndexInteger;
  duration: IndexInteger;
  framesToNext: IndexInteger;
}
export interface FrameIndex {
  tickNumerator: number;
  tickDenominator: number;
  frames: readonly FrameIndexEntry[];
}
export function frameIndexPayload(index: FrameIndex, options?: ContainerBounds): Bytes;
export function withFrameIndex(bytes: Uint8Array, index: FrameIndex | null, options?: ContainerWriteOptions): Bytes;
export function readFrameIndex(bytes: Uint8Array, options?: ContainerBounds): FrameIndex | null;

export interface GainMapBundle {
  version?: 0;
  gainMapMetadata: Uint8Array;
  gainMap: Uint8Array;
  alternativeColorEncoding?: ColorEncoding;
  alternativeColorEncodingBytes?: Uint8Array;
  alternativeICC?: Uint8Array;
  iccCompression?: ICCCompression;
  alternativeICCCompressed?: Uint8Array;
}
export interface ReadGainMapBundle {
  version: 0;
  gainMapMetadata: Bytes;
  gainMap: Bytes;
  alternativeColorEncodingBytes: Bytes;
  alternativeICCCompressed: Bytes;
}
export function gainMapPayload(bundle: GainMapBundle, options?: ContainerWriteOptions): Bytes;
export function withGainMap(bytes: Uint8Array, bundle: GainMapBundle | null, options?: ContainerWriteOptions): Bytes;
export function readGainMap(bytes: Uint8Array, options?: ContainerBounds): ReadGainMapBundle | null;
