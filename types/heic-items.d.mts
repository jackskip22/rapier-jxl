export interface Box {type: string; start: number; body: number; end: number}
export function tag4(b: Uint8Array, o: number): string;
export function u16be(b: Uint8Array, o: number): number;
export function u32be(b: Uint8Array, o: number): number;
export function readBox(bytes: Uint8Array, offset: number, end: number): Box | null;
export interface HeicItems {
  primaryId: number | null;
  kinds: Map<number, 'exif' | 'xmp' | 'picture'>;
  describes: Map<number, number[]>;
  madeOf: Map<number, number[]>;
  aux: Map<number, string>;
  tones: number | null;
  partsOf(id: number): Uint8Array[] | null;
}
export function heicItems(bytes: Uint8Array): HeicItems | null;
