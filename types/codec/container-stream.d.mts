// SPDX-License-Identifier: MIT
import type {Bytes} from './index.mjs';

export interface ContainerOptions {
  chunkSize?: number;
  maxBytes?: number;
  maxBoxes?: number;
  signal?: AbortSignal | undefined;
}
export interface ContainerStreamOptions extends ContainerOptions {
  level?: 5 | 10;
}
export function containerChunks(bytes: Uint8Array, options?: ContainerOptions): Generator<Bytes, void, unknown>;
export function withContainer(bytes: Uint8Array, options?: ContainerOptions): Bytes;
export function streamContainer(source: Iterable<Uint8Array> | AsyncIterable<Uint8Array>, options?: ContainerStreamOptions): AsyncGenerator<Bytes, void, unknown>;
