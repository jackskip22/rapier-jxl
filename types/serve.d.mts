import type {Bytes, EncodedInput} from './types.mjs';
export type {Bytes, EncodedInput};

export interface ServeOptions {
  cacheControl?: string;
  etag?: string;
  maxPixels?: number;
  width?: number;
  maxBytes?: number;
  responsive?: boolean;
  fallback?: {type: string; bytes: EncodedInput | Blob | (() => EncodedInput | Blob | Promise<EncodedInput | Blob>)};
  signal?: AbortSignal | undefined;
}

export interface ServeRequest {
  readonly method?: string | undefined;
  readonly headers: {get(name: string): string | null} | Readonly<Record<string, string | readonly string[] | undefined>>;
}

export interface ServeNodeResponse {
  writeHead(statusCode: number, headers?: Record<string, string>): unknown;
  end(chunk?: Uint8Array): unknown;
}

export function serve(stored: EncodedInput | Blob, request: ServeRequest, options?: ServeOptions): Promise<Response>;
export function serve(stored: EncodedInput | Blob, request: ServeRequest, response: ServeNodeResponse, options?: ServeOptions): Promise<undefined>;

export function acceptsJxl(accept: string | null | undefined, alternative?: string): boolean;

export type {CodecError, ErrorCode} from './types.mjs';
