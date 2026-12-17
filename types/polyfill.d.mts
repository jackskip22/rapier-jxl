import type {Bytes, WorkerLike, DecodeOptions, DecodedImage} from './types.mjs';
export interface PolyfillOptions {
  document?: Document;
  root?: Document | Element | ShadowRoot;
  probeURL?: string;
  force?: boolean;
  workers?: 1 | 2 | 3 | 4;
  maxDecodedBytes?: number;
  maxInputBytes?: number;
  rootMargin?: string;
  workerFactory?: (() => WorkerLike) | undefined;
  decode?: ((bytes: Bytes, options: DecodeOptions) => DecodedImage | PromiseLike<DecodedImage>) | undefined;
  onError?: ((error: unknown, element: Element) => void) | ((error: unknown, element: Element) => PromiseLike<void>) | undefined;
}
export interface PolyfillController {
  readonly status: 'active' | 'native' | 'probe-blocked' | 'unavailable' | 'closed';
  readonly stats?: {elements: number; resources: number; active: number; queued: number};
  refresh(): void;
  disconnect(): void;
}
export function supportsJXL(document?: Document, probeURL?: string): Promise<boolean | null>;
export function supportsAnimatedJXL(document?: Document): Promise<boolean | null>;
export function install(options?: PolyfillOptions): Promise<PolyfillController>;

export type {CodecError, ErrorCode} from './types.mjs';
