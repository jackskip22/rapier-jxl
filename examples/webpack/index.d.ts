import type {Fidelity, Effort} from 'jpegxl/max';

export interface JxlOptions {
  fidelity?: Fidelity;
  effort?: Exclude<Effort, 10>;
  read?: (bytes: Uint8Array, file: string) => Promise<{width: number; height: number; data: Uint8Array | Uint8ClampedArray}>;
  cache?: boolean;
  beside?: boolean | RegExp;
}
export function jxl(options?: JxlOptions): {apply(compiler: unknown): void};
export function jxlGenerator(options?: Omit<JxlOptions, 'beside'>): (original: {filename: string; data: Uint8Array; warnings: Error[]; errors: Error[]; info: object}) => Promise<object | null>;

export default function loader(this: {
  resourcePath: string;
  rootContext?: string;
  async(): (error: Error | null, source?: string) => void;
  emitFile(name: string, bytes: Uint8Array): void;
}, content: Uint8Array): Promise<void>;
export const raw: true;
