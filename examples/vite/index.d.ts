import type {Plugin} from 'vite';
import type {Fidelity, Effort} from 'jpegxl/max';

export interface JxlOptions {
  fidelity?: Fidelity;
  effort?: Exclude<Effort, 10>;
  folder?: string | string[];
  read?: (bytes: Uint8Array, file: string) => Promise<{width: number; height: number; data: Uint8Array | Uint8ClampedArray}>;
  cache?: boolean;
}
export function jxl(options?: JxlOptions): Plugin;
export default jxl;
