import kernels from './kernels.wasm';
import general from './general.wasm';
import {provideWasm} from './wasm-modules.mjs';
provideWasm({kernels,general});
export * from './jpeg.precompiled.mjs';
