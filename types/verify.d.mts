import type {AnimationInput, CaptureRect, EncodedInput, ErrorCode, ImageInput, JobOptions, ReadAs, PackageDecode, JpegRestore, JpegRecompress} from './types.mjs';
import type {ExtraChannelType, PlanarImage} from './codec/channels.mjs';
export type {EncodedInput};
import type {Digest, ImageResult, ResultOtherDecoders, ResultSource, ResultTransform} from './result.mjs';

export function configureDecoder(decode: PackageDecode | null, restore?: JpegRestore | null, recompress?: JpegRecompress | null): void;

export interface VerifyProtection {
  readonly exactRects?: ReadonlyArray<CaptureRect & {solidText?: never; edge?: never}>;
  readonly mask?: Uint8Array;
}
export type VerifyOptions = Pick<JobOptions, 'signal' | 'onProgress' | 'maxPixels'> & {
  protection?: VerifyProtection;
  original?: Blob | Uint8Array | ArrayBuffer};
export interface ProtectionEvidence {
  readonly digest: Digest;
  readonly pixels: number;
  readonly exact: boolean;
}
export interface ExtraChannelEvidence {
  readonly type: ExtraChannelType | 'unknown';
  readonly name: string;
  readonly maxError: number;
  readonly meanError: number;
}
export interface NormalEvidence {
  readonly name: string;
  readonly maxAngle: number;
  readonly meanAngle: number;
}
interface VerificationDetails {
  readonly source: ResultSource | null;
  readonly outputDigest: Digest;
  readonly referenceDigest?: Digest;
  readonly restoredDigest?: Digest;
  readonly width: number;
  readonly height: number;
  readonly format: 'jxl' | 'jpeg' | 'png';
  readonly kept: 'jpeg-bytes' | 'pixels' | 'lossy';
  readonly fidelity: ImageResult['fidelity'];
  readonly transform?: ResultTransform;
  readonly readAs?: ReadAs;
  readonly otherDecoders?: ResultOtherDecoders;
  readonly protection?: ProtectionEvidence;
  readonly extraChannels?: readonly ExtraChannelEvidence[];
  readonly normals?: readonly NormalEvidence[];
  readonly metric?: 'unified-look' | 'ssimulacra2' | 'max-error';
  readonly scale?: string;
  readonly score?: number;
  readonly arithmetic?: 'binary64';
  readonly libjxlScore?: number;
  readonly unchecked?: readonly {readonly metric: 'ssimulacra2' | 'max-error' | 'unified-look' | 'unified-jod'; readonly region?: {readonly x: number; readonly y: number; readonly width: number; readonly height: number}}[];
  readonly view?: 'display' | 'without-noise';
  readonly decodedScore?: number;
  readonly notChecked?: 'noise' | 'original';
  readonly floor?: number;
  readonly limit?: number;
  readonly colorScope?: 'opaque';
  readonly domain?: 'decoded-output';
  readonly targetOrigin?: 'explicit' | 'quality-prediction';
  readonly floorClaimed?: false;
}
export interface VerificationReceipt extends VerificationDetails {
  readonly source: ResultSource;
  readonly verified: true;
  readonly protection?: ProtectionEvidence & {readonly exact: true};
  readonly kind: 'jpeg-restore' | 'pixels' | 'score' | 'max-error';
}
export interface FailedVerificationReceipt extends VerificationDetails {
  readonly verified: false;
  readonly kind?: VerificationReceipt['kind'];
  readonly reason: {readonly code: ErrorCode; readonly message: string};
}
export interface VerificationError extends Error {
  readonly code: ErrorCode;
  readonly verification?: FailedVerificationReceipt;
}
export function verify(original: ImageInput | PlanarImage | AnimationInput | EncodedInput, output: ImageResult, options?: VerifyOptions): Promise<VerificationReceipt>;

export type {CodecError, ErrorCode} from './types.mjs';
