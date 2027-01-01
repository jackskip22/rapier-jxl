export interface SourcePart {name: string; at: number; data: Uint8Array}
export function sourceParts(bytes: Uint8Array): {exif?: Uint8Array; xmp?: Uint8Array; other: SourcePart[]};
