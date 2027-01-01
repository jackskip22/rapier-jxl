import type {Bytes, EncodeOptions, ErrorCode, Fidelity, FitFidelity, FitOptions, JobOptions, ReadAs, VariantsOptions} from './types.mjs';
import type {CaptureCompleteOptions} from './capture-complete.mjs';
import type {RecompressOptions, RestoreOptions} from './jpeg.mjs';

export type ImageJob =
  | {readonly verb: 'encode'; readonly options?: EncodeOptions}
  | {readonly verb: 'capture'; readonly options?: CaptureCompleteOptions}
  | {readonly verb: 'fit'; readonly options: FitOptions}
  | {readonly verb: 'variants'; readonly options: VariantsOptions}
  | {readonly verb: 'recompress'; readonly options?: RecompressOptions}
  | {readonly verb: 'restore'; readonly options?: RestoreOptions};
export type ImageVerb = ImageJob['verb'];

type OutputFidelity = Fidelity | ({readonly maxError: number} &
  {readonly [K in 'quality' | 'ssimulacra2']?: never});
export type ResultFidelity = OutputFidelity | FitFidelity;

export type Digest = `sha256:${string}`;
export interface ResultSource {
  readonly kind: 'bytes' | 'pixels';
  readonly digest: Digest;
}
export interface ResultReason {
  readonly code: ErrorCode;
  readonly message: string;
}
export interface ResultTransform {readonly width: number; readonly height: number; readonly frame?: number;}
export type ResultMeasurement = ({
  readonly score: number;
  readonly domain: 'encoder-reconstruction' | 'decoded-output';
  readonly view?: 'display' | 'without-noise' | 'pu21';
  readonly region?: {readonly x: number; readonly y: number; readonly width: number; readonly height: number};
} & (
  {readonly metric: 'ssimulacra2' | 'unified-jod'; readonly floor?: number; readonly limit?: never} |
  {readonly metric: 'unified-look'; readonly scale: string; readonly floor?: number; readonly limit?: never} |
  {readonly metric: 'max-error'; readonly limit?: number; readonly floor?: never}
)) |
  ({readonly domain: 'predicted'; readonly floor: number; readonly view?: 'display' | 'without-noise' | 'pu21'; readonly score?: never; readonly limit?: never; readonly region?: never} & (
    {readonly metric: 'ssimulacra2'; readonly scale?: never} |
    {readonly metric: 'unified-look'; readonly scale: string}
  ));
interface ResultDescription<F = ResultFidelity> {
  readonly width: number;
  readonly height: number;
  readonly format: 'jxl' | 'jpeg' | 'png';
  readonly source: ResultSource | null;
  readonly fidelity: F;
  readonly measurements: readonly ResultMeasurement[];
  readonly transform?: ResultTransform;
  readonly readAs?: ReadAs;
  readonly originalBytes?: number;
  readonly largerThanOriginal?: boolean;
  readonly otherDecoders?: ResultOtherDecoders;
  readonly timing?: 'exact' | 'rounded';
  readonly textMarks?: 'skipped';
  readonly unproved?: readonly {readonly frame: number; readonly done: 'raised' | 'exact file'}[];
  readonly usedWebGPU?: boolean;
  readonly omitted?: readonly ResultOmitted[];
}
export type ResultOmittedItem =
  | 'gain-map'
  | 'auxiliary-image'
  | 'exif'
  | 'xmp'
  | 'jumbf'
  | 'color-profile'
  | 'hdr-metadata'
  | 'frame-names'
  | 'preview'
  | 'timecodes'
  | 'live-photo-video'
  | 'location'
  | 'metadata'
  | 'see-through-colors';
export interface ResultOmitted {
  readonly item: ResultOmittedItem;
  readonly status: 'lost' | 'jpeg-bytes-only';
  readonly reason: string;
}
export interface ResultOtherDecoders {
  readonly missing: number;
  readonly reason: 'past-jbrd';
}
export type EncodedResult = ResultDescription<OutputFidelity> & (
  {readonly bytes: Bytes; readonly kept: 'jpeg-bytes' | 'pixels' | 'lossy';
   readonly meetsTarget: true; readonly reason?: never} |
  {readonly bytes: Bytes; readonly kept: 'jpeg-bytes' | 'pixels' | 'lossy';
   readonly meetsTarget: false; readonly reason: ResultReason}
);
export type ImageResult = EncodedResult | (ResultDescription &
  {readonly bytes: null; readonly kept: null; readonly meetsTarget: false;
   readonly reason: ResultReason & {readonly code: 'JXL_TARGET'}}
);
