export interface HeicGainMap {id: number; metadata: Uint8Array | {format: 'apple'; maker33: number; maker48: number}}
export function heicGainMap(bytes: Uint8Array): HeicGainMap | null;
