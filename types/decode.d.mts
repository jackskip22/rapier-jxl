import type {DecodeOptions, DecodedImage, DecodedImageOf, DecodedExtraChannel, DecodedExtraChannelPlane, DecodedExtraChannelType, EncodedInput} from './types.mjs';
import type {CodecConfig} from './types.mjs';
export type {DecodeOptions, DecodedImage, DecodedImageOf, DecodedExtraChannel, DecodedExtraChannelPlane, DecodedExtraChannelType, EncodedInput};
export function decode<F extends NonNullable<DecodeOptions['format']> = 'auto', E extends boolean = false>(input: EncodedInput | Blob,
  options?: DecodeOptions & {format?: F; extraChannels?: E}): Promise<DecodedImageOf<F, E>>;
export function prepare(): Promise<void>;
export function supported(feature?: 'webgpu'): Promise<boolean>;

export function configure(settings?: Omit<CodecConfig, 'webgpu'>): void;
export function close(): Promise<void>;

export type {CodecError, ErrorCode} from './types.mjs';
