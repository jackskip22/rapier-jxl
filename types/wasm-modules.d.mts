export type WasmModuleName = 'kernels' | 'jpeg' | 'decode' | 'rebuild' | 'general' | 'unified';
export type WasmModules = Partial<Record<WasmModuleName, WebAssembly.Module>>;

export function provideWasm(modules: WasmModules): void;
