import type {EncodedInput, RestoreOptions} from './jpeg.mjs';
import type {EncodedResult} from './result.mjs';
export type {EncodedInput, RestoreOptions};
export const restore: (input: EncodedInput | Blob, options?: RestoreOptions) => Promise<EncodedResult>;
export type {CodecError, ErrorCode} from './types.mjs';
