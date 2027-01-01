import type {capture} from './capture.mjs';
import type {capture as captureComplete, CaptureCompleteOptions} from './capture-complete.mjs';
import type {recompress, restore, RecompressOptions, RestoreOptions} from './jpeg.mjs';
import type * as root from './max.mjs';
import type * as upload from './upload.mjs';
import type {Bytes, CaptureOptions, JobOptions, Pixels} from './types.mjs';
import type {VerificationReceipt} from './verify.mjs';
import type {verify} from './verify.mjs';
import type {ImageResult} from './result.mjs';


type Awaitable<T> = T | PromiseLike<T>;

declare const operationSteps: unique symbol;
export type ResumableFunction<Call extends (...args: never[]) => unknown> = Call & {readonly [operationSteps]: unknown};

export interface ResumableInput {
  readonly generation: string;
  readonly sha256: string;
  readonly byteLength: number;
  readonly kind?: 'pixels' | 'file' | 'decode';
  readonly width?: number;
  readonly height?: number;
  readonly colorSpace?: Pixels['colorSpace'];
  readonly renderingIntent?: 0 | 1 | 2 | 3;
}

export interface ResumablePixels extends ResumableInput {
  readonly kind?: 'pixels';
  readonly width: number;
  readonly height: number;
}
export interface ResumableFile extends ResumableInput {
  readonly kind: 'file';
}

export interface ResumableDecode extends ResumableInput {
  readonly kind: 'decode';
}

export interface PartRef {
  readonly hash: string;
  readonly length: number;
}

interface StoreReads {
  readSource(offset: number, length: number): Awaitable<Uint8Array>;
  read(ref: PartRef): Awaitable<Uint8Array>;
  readMany?(refs: readonly PartRef[]): Awaitable<readonly Uint8Array[]>;
}
export type ResumableStore = StoreReads & (
  {write(ref: PartRef, bytes: Bytes): Awaitable<void>; writeMany?(parts: readonly {readonly ref: PartRef; readonly bytes: Bytes}[]): Awaitable<void>} |
  {write?(ref: PartRef, bytes: Bytes): Awaitable<void>; writeMany(parts: readonly {readonly ref: PartRef; readonly bytes: Bytes}[]): Awaitable<void>});

declare const checkpointBrand: unique symbol;
export interface Checkpoint {
  readonly revision: number;
  readonly [checkpointBrand]: true;
}

type Uploads = typeof root.encode | typeof root.fit | typeof root.variants | typeof upload.encode | typeof upload.fit | typeof upload.variants;
export type ResumableOperation = typeof capture | typeof captureComplete | typeof recompress | typeof restore | typeof verify | Uploads;

type OptionKeys = keyof CaptureOptions | keyof RecompressOptions | keyof RestoreOptions;
type SavedOptions<Options, Keys extends keyof Options> = Readonly<Pick<Options, Keys>> & {
  readonly [K in Exclude<OptionKeys, Keys>]?: never;
};
export type ResumableCaptureOptions = SavedOptions<CaptureOptions, 'fidelity' | 'effort'>;
export type ResumableCaptureCompleteOptions = Saved<CaptureCompleteOptions, 'fidelity' | 'effort' | 'exactRects' | 'photoRects' | 'textComplete' | 'maxPixels'>;
export type ResumableJPEGOptions = SavedOptions<RecompressOptions, 'effort' | 'maxPixels' | 'gainMap'>;
export type ResumableRestoreOptions = SavedOptions<RestoreOptions, 'maxPixels' | 'partial'>;
type StoredResult<Result> = Result extends {readonly bytes: Bytes} ? Omit<Result, 'bytes'> & {readonly bytes?: never; readonly verification?: never} : never;
export interface ResumableVerificationOptions {
  readonly result: StoredResult<ImageResult>;
  readonly parts: readonly PartRef[];
  readonly maxPixels?: number;
}
type Saved<Options, Keys extends PropertyKey> = Options extends unknown ? Readonly<Pick<Options, Extract<Keys, keyof Options>>> & {
  readonly [K in Exclude<keyof Options, Keys>]?: never;
} : never;
export type ResumableUploadOptions<Operation extends Uploads> =
  Saved<NonNullable<Parameters<Operation>[1]>, 'fidelity' | 'effort' | 'progressive' | 'jpeg' | 'gainMap' | 'readAs' | 'maxPixels' | 'firstRegion' | 'webgpu' | 'maxBytes' | 'outputs'>;

type OptionsOf<Operation extends ResumableOperation> = NonNullable<Parameters<Operation>[1]>;
export type ResumableOptions<Operation extends ResumableOperation> = Operation extends unknown
  ? Operation extends typeof verify ? ResumableVerificationOptions
  : Operation extends Uploads ? ResumableUploadOptions<Operation>
  : Operation extends typeof captureComplete ? ResumableCaptureCompleteOptions
  : 'fidelity' extends keyof OptionsOf<Operation> ? ResumableCaptureOptions
  : 'effort' extends keyof OptionsOf<Operation> ? ResumableJPEGOptions
  : ResumableRestoreOptions
  : never;
type InputOf<Operation extends ResumableOperation> = Operation extends unknown
  ? Operation extends typeof root.encode | typeof root.fit | typeof upload.encode | typeof upload.fit ? ResumablePixels | ResumableFile | ResumableDecode
  : Operation extends typeof verify | Uploads ? ResumablePixels | ResumableFile
  : 'fidelity' extends keyof OptionsOf<Operation> ? ResumablePixels & {readonly colorSpace?: 'srgb' | 'display-p3'} : ResumableInput
  : never;

interface OperationContext<Operation extends ResumableOperation = ResumableOperation> {
  readonly operation: Operation;
  readonly store: ResumableStore;
  readonly memoryBytes?: number;
}
export type StartOptions<Operation extends ResumableOperation = ResumableOperation> = Operation extends unknown ? OperationContext<Operation> & {
  readonly input: InputOf<NoInfer<Operation>>;
  readonly verify?: Operation extends typeof verify ? never : typeof verify;
} & (undefined extends Parameters<NoInfer<Operation>>[1]
  ? {readonly options?: ResumableOptions<NoInfer<Operation>>}
  : {readonly options: ResumableOptions<NoInfer<Operation>>}) : never;
export interface FinishOptions<Operation extends ResumableOperation = ResumableOperation> extends OperationContext<Operation> {
  readonly input: InputOf<NoInfer<Operation>>;
  readonly signal?: AbortSignal | undefined;
}
export interface AdvanceOptions<Operation extends ResumableOperation = ResumableOperation> extends FinishOptions<Operation> {
  readonly budget?: {readonly ms: number; readonly reads?: number};
  readonly verify?: typeof verify;
}
export interface AdvanceResult {
  readonly checkpoint: Checkpoint;
  readonly done: boolean;
  readonly released: readonly PartRef[];
}

export function start<Operation extends ResumableOperation>(options: OperationContext<Operation> & StartOptions<Operation>): Promise<Checkpoint>;
export function advance<Operation extends ResumableOperation>(checkpoint: Checkpoint, options: AdvanceOptions<Operation>): Promise<AdvanceResult>;
type VerifiedResult<Result> = Result extends readonly (infer Item)[] ? Array<VerifiedResult<Item>>
  : Result & {readonly verification?: VerificationReceipt};
export function finish<Operation extends ResumableOperation>(checkpoint: Checkpoint, options: FinishOptions<Operation>): Promise<
  Operation extends typeof verify ? VerificationReceipt : VerifiedResult<Awaited<ReturnType<Operation>>>>;

export interface WorkerAdmission {
  readonly admitted: boolean;
  readonly measured: {readonly pixels: number; readonly estimate: number | null} | null;
}
export function workerAdmission<Operation extends ResumableOperation>(options: {readonly operation: Operation; readonly options?: ResumableOptions<NoInfer<Operation>>; readonly width: number; readonly height: number; readonly kind?: ResumableInput['kind']}): WorkerAdmission;

export {};

export type {CodecError, ErrorCode} from './types.mjs';
