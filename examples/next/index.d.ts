import type {Fidelity, Effort} from 'jpegxl/max';

export interface NextJxlOptions {
  root?: string;
  fidelity?: Fidelity;
  effort?: Exclude<Effort, 10>;
  log?: (line: string) => void;
}
export function writeNextJxl(options?: NextJxlOptions): Promise<{pictures: number; files: number; left: string[]; widths: number[]; fileQualities: number[]; inputBytes: number; outputBytes: number; ms: number; exported: boolean}>;
export const JXL_DIR: string;
export function jxlPath(url: string, width: number, quality: number): string;
