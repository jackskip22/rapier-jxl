import type {Fidelity, Effort} from 'jpegxl/max';

export interface JxlFilesOptions {
  fidelity?: Fidelity;
  effort?: Exclude<Effort, 10>;
  read?: (bytes: Uint8Array, file: string, wanted: {width?: number}) => Promise<{width: number; height: number; data: Uint8Array | Uint8ClampedArray}>;
  cacheDir?: string;
}
export const IMAGE: RegExp;
export const JPEG: RegExp;
export function jxlName(name: string): string;
export function jxlFiles(options?: JxlFilesOptions): {
  toJxl(file: string, options?: {width?: number; bytes?: Uint8Array}): Promise<{key: string; bytes: Uint8Array}>;
};
