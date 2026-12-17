// SPDX-License-Identifier: MIT
import type {Buffer} from 'node:buffer';
import type {Config, Payload, PayloadRequest, SanitizedCollectionConfig} from 'payload';

export interface JxlCollectionOptions {
  effort?: number;
  fidelity?: 'exact' | {quality: number};
  spaceSaver?: boolean;
}

export interface JxlPayloadOptions extends JxlCollectionOptions {
  collections?: string[] | Record<string, boolean | JxlCollectionOptions>;
  sharp?: unknown;
}

export interface JxlRenditionMetadata {
  filename: string;
  filesize: number;
  width?: number;
  height?: number;
  mimeType: 'image/jxl';
  url: string;
  externalUrl?: string;
  sha256?: string;
  originalSha256?: string;
  originalFilesize?: number;
}

export interface JxlSpaceSaverError {
  code: 'JXL_PLATFORM' | 'JXL_RECONSTRUCTION' | 'JXL_IO' | 'JXL_INPUT';
  message: string;
}

export interface JxlDocumentMetadata extends JxlRenditionMetadata {
  fidelity: string;
  spaceSaved: boolean;
  originalFilesize: number;
  spaceSaverError?: JxlSpaceSaverError;
  sizes: Record<string, JxlRenditionMetadata>;
}

export interface JxlAtomicRestoreUploadArgs {
  collection: SanitizedCollectionConfig;
  data: Record<string, unknown> & {filename: string};
  file: {
    buffer: Buffer;
    filename: string;
    filesize: number;
    mimeType: 'image/jpeg';
  };
  req: Pick<PayloadRequest, 'payload' | 'context'>;
}

export interface JxlAtomicRestoreCapability {
  handleUploadIfAbsent(args: JxlAtomicRestoreUploadArgs): boolean | Promise<boolean>;
}

export interface RestoreOriginalsOptions {
  collections?: string | string[];
}

export interface RestoreOriginalsResult {
  restored: number;
  skipped: number;
  collections: Record<string, number>;
}

export interface RestoreLocalOriginalsResult {
  restored: number;
  skipped: number;
}

export interface JxlTransformerCollectionOptions {
  effort?: number;
  fidelity?: 'exact' | {quality: number};
  onUpload?: boolean;
}

export interface JxlTransformerOptions extends JxlTransformerCollectionOptions {
  slug?: string;
  collections?: string[] | Record<string, boolean | JxlTransformerCollectionOptions>;
  sharp?: unknown;
}

export interface PayloadUploadTransformer {
  slug: string;
  mimeTypes: string[];
  init?: (config: Config) => Config | Promise<Config>;
  canTransform?: (args: Record<string, unknown>) => boolean | {canTransform: true; options?: unknown};
  transformFile?: (args: Record<string, unknown>) => Promise<{file?: File; status: 'continue' | 'complete'}>;
  handleRequest?: (args: Record<string, unknown>) => Promise<{response?: Response; status: 'continue' | 'complete'}>;
}

export declare function jxlTransformer(options?: JxlTransformerOptions): PayloadUploadTransformer;
export declare function jxl(options?: JxlPayloadOptions): ((config: Config) => Config) & {order: number};
export default jxl;

export declare function restoreOriginals(
  payload: Payload,
  options?: RestoreOriginalsOptions,
): Promise<RestoreOriginalsResult>;

export declare function restoreLocalOriginals(
  staticDir: string,
): Promise<RestoreLocalOriginalsResult>;

export declare function varyAccept(headers?: HeadersInit): Headers;
export declare function jxlFilename(filename: string): string | null;
