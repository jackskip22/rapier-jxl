import kernels from './kernels.wasm?module';
import general from './general.wasm?module';
import {provideWasm} from './wasm-modules.mjs';
provideWasm({kernels,general});
export * from './jpeg.precompiled.mjs';
