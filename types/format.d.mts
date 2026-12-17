import type {PackageDecode, JpegRestore, JpegRecompress} from './types.mjs';
import type {Pixels, JobOptions, Effort, Animation, PixelFidelity, SampleDescription} from './types.mjs';
import type {PlanarImage, ChannelOptions} from './codec/channels.mjs';
import type {LayeredImage, LayerOptions} from './codec/layers.mjs';
import type {PatchComposition, PatchOptions, PatchCompositionOptions} from './codec/patches.mjs';
import type {SplineOptions} from './codec/splines.mjs';
import type {GraphicsOptions} from './codec/graphics.mjs';
import type {HybridOptions} from './codec/hybrid.mjs';
import type {DeltaPaletteOptions} from './codec/delta-palette.mjs';
import type {AdvancedPhotoOptions} from './codec/photo-advanced.mjs';
import type {ProfileOptions} from './codec/icc.mjs';
import type {AnimationAtlasOptions} from './codec/animation-atlas.mjs';
import type {CodecConfig} from './types.mjs';
import type {ImageInput, EncodeOptions} from './types.mjs';
import type {EncodedResult} from './result.mjs';
type ByteDescription = {
  colorSpace?: 'srgb' | 'display-p3';
  transferFunction?: 'srgb';
  bitDepth?: 8;
  sampleFormat?: 'uint';
  intensityTarget?: 255;
  alphaPremultiplied?: false;
  icc?: never;
};
type BytePixels = Omit<Pixels, 'data' | 'extraChannels' | keyof ByteDescription> & ByteDescription & {
  data: Uint8Array | Uint8ClampedArray; extraChannels?: readonly [];
};
type SplinePixels = Omit<BytePixels, 'colorSpace'> & {colorSpace?: 'srgb'};
type HybridPixels = Omit<BytePixels, 'extraChannels'> & {extraChannels?: never};
type UnorientedBytePixels = Omit<BytePixels, 'orientation'> & {orientation?: 1};
type ProfilePixels = Omit<Pixels, 'orientation' | 'extraChannels'> & {orientation?: 1; extraChannels?: readonly []};
export type FormatRequest =
  {kind: 'channels'; image: PlanarImage} | {kind: 'layers'; image: LayeredImage} |
  {kind: 'patch-composition'; image: PatchComposition} | {kind: 'atlas'; image: Animation} |
  ({kind: 'patches'} & BytePixels) | ({kind: 'splines'} & SplinePixels) | ({kind: 'graphics'} & UnorientedBytePixels) |
  ({kind: 'hybrid'} & HybridPixels) | ({kind: 'palette'} & UnorientedBytePixels) |
  ({kind: 'photo'} & Pixels) | ({kind: 'profile'} & ProfilePixels);
type ExactKind = 'channels' | 'layers' | 'patch-composition' | 'patches' | 'graphics' | 'palette';
type KindFidelity<K extends FormatKind> = K extends ExactKind ? 'exact' | (Exclude<PixelFidelity, 'exact'> & {quality: 100}) :
  K extends 'splines' ? Exclude<PixelFidelity, 'exact'> : PixelFidelity;
export type FormatOptions<K extends FormatKind = FormatKind> = K extends unknown ?
  JobOptions & {effort?: Effort; fidelity?: KindFidelity<K>} &
  Omit<KindOptions[K], 'effort' | EncoderSet | (K extends PixelKind ? keyof SampleDescription : never)> &
  {[P in EncoderSet | (K extends PixelKind ? keyof SampleDescription : never)]?: never} : never;
export type FormatKind = FormatRequest['kind'];
type PixelKind = 'patches' | 'splines' | 'graphics' | 'hybrid' | 'palette' | 'photo' | 'profile';
interface KindOptions {
  channels: ChannelOptions; layers: LayerOptions; 'patch-composition': PatchCompositionOptions; atlas: AnimationAtlasOptions;
  patches: PatchOptions; splines: SplineOptions; graphics: GraphicsOptions; hybrid: HybridOptions; palette: DeltaPaletteOptions;
  photo: Omit<AdvancedPhotoOptions, 'iccCompression'> & {iccCompression?: never}; profile: ProfileOptions;
}
type EncoderSet = 'quality' | 'lossless' | 'target' | 'maxError' | 'photo' | 'filter' | 'losslessProfile' | 'mode' | 'acceleration' | 'progress' | 'screenEffort';
export {supported} from './rapier.mjs';
export function encode(input: ImageInput, options?: EncodeOptions): Promise<EncodedResult>;
export function prepare(operation?: 'format' | 'encode'): Promise<void>;
type FormatCall = {[K in FormatKind]: [input: Extract<FormatRequest, {kind: K}>,
  ...options: {} extends FormatOptions<K> ? [options?: FormatOptions<K>] : [options: FormatOptions<K>]]}[FormatKind];
export function format(...args: FormatCall): Promise<import('./result.mjs').EncodedResult>;

export function configureDecoder(decode: PackageDecode | null, restore?: JpegRestore | null, recompress?: JpegRecompress | null): void;
export type {ImageJob, ImageVerb, Digest, ResultSource, ResultReason, ResultTransform, ResultFidelity, ResultMeasurement, ImageResult, EncodedResult} from './result.mjs';

export function configure(settings?: CodecConfig): void;
export function close(): Promise<void>;

export type {CodecError, ErrorCode} from './types.mjs';
